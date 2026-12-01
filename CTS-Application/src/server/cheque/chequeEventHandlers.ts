import { gs, GlideRecord, GlideDateTime } from '@servicenow/glide'
import { ensureEnginePool, ocrBatch, ocrPage } from './ocrServiceClient.ts'
import { sumBatchAmount } from './chequeQueryService.ts'
import { onBatchFinished } from './folderIngestService.ts'
import {
    BATCH_TABLE,
    RECORD_TABLE,
    STATUS_COMPLETED,
    STATUS_OCR_FAILED,
    STATUS_PENDING,
    STATUS_PROCESSED,
    STATUS_PROCESSING,
    WORKER_THREAD_NAME,
} from './constants.ts'

/* ------------------------------------------------------------------ *
 * Event entry point — x_2093808_cts_appl.process_batch
 *
 *   parm1 = batchId
 *   parm2 = workerThreads
 *
 * Defect #10 — there is no parm3. The OCR service URL is read back off the
 * batch row's ocr_service_url column.
 * ------------------------------------------------------------------ */

export function onProcessBatch(event: any): void {
    const batchId = event && event.parm1 ? String(event.parm1).trim() : ''

    let workerThreads = event && event.parm2 ? parseInt(String(event.parm2), 10) : 1
    if (!isFinite(workerThreads) || workerThreads < 1) {
        workerThreads = 1
    }

    if (!batchId) {
        gs.error('[CTS OCR] PROCESS_BATCH event received without batchId')
        return
    }

    const customOcrUrl = batchOcrUrl(batchId)

    gs.info(
        '[CTS OCR] PROCESS_BATCH event received. batchId=' +
            batchId +
            ' workerThreads=' +
            workerThreads +
            ' customOcrUrl=' +
            (customOcrUrl ? customOcrUrl : '(default)'),
    )

    try {
        processQueuedBatch(batchId, workerThreads, customOcrUrl)
    } catch (error) {
        const message = errorMessageOf(error)
        gs.error('[CTS OCR] PROCESS_BATCH failed. batchId=' + batchId + ' error=' + message)
        markBatchFailed(batchId, message)
    }
}

/**
 * Defect #5 / #10 — the per-batch OCR URL override lives on the batch row.
 */
function batchOcrUrl(batchId: string): string {
    const batch = new GlideRecord(BATCH_TABLE)
    batch.addQuery('batch_id', batchId)
    batch.setLimit(1)
    batch.query()

    if (!batch.next()) {
        return ''
    }

    if (!batch.isValidField('ocr_service_url')) {
        return ''
    }

    return String(batch.getValue('ocr_service_url') || '').trim()
}

/* ------------------------------------------------------------------ *
 * Batch
 * ------------------------------------------------------------------ */

/**
 * Runs the batch `workerThreads` cheques at a time. ServiceNow has no thread
 * pool of its own, so the parallelism lives in the OCR service: each group is
 * one /ocr/batch call whose cheques OCR concurrently on separate worker
 * processes. Rows flip to PROCESSING as a group, so the UI shows N in flight.
 */
export function processQueuedBatch(batchId: string, workerThreads: number, customOcrUrl: string): void {
    const batchStart = new GlideDateTime()

    const batch = new GlideRecord(BATCH_TABLE)
    if (!batch.get('batch_id', batchId)) {
        throw new Error('Batch not found: ' + batchId)
    }

    const groupSize = Math.max(1, workerThreads)

    // Load the OCR models for every worker before the first group, otherwise
    // the service starts with one worker and the first groups run serially.
    try {
        const pool = ensureEnginePool(groupSize, customOcrUrl)
        gs.info('[CTS OCR] OCR worker pool ready. requested=' + groupSize + ' poolSize=' + String(pool && pool.poolSize))
    } catch (poolError) {
        gs.warn('[CTS OCR] Could not pre-start OCR workers: ' + errorMessageOf(poolError))
    }

    const seen: { [sysId: string]: boolean } = {}
    let count = 0

    while (true) {
        const group = nextPendingGroup(batchId, groupSize, seen)
        if (group.length === 0) {
            break
        }
        count += group.length
        processGroup(batchId, group, groupSize, customOcrUrl)
    }

    gs.info('[CTS OCR] Batch ' + batchId + ' processed ' + count + ' pending record(s) with ' + groupSize + ' worker(s).')

    finishBatch(batchId, batchStart)
}

/** Next `size` PENDING rows, oldest first, each as its own GlideRecord. */
function nextPendingGroup(batchId: string, size: number, seen: { [sysId: string]: boolean }): any[] {
    const records = new GlideRecord(RECORD_TABLE)
    records.addQuery('batch_id', batchId)
    records.addQuery('status', STATUS_PENDING)
    records.orderBy('sys_created_on')
    records.orderBy('cheque_id')
    records.query()

    const group: any[] = []
    while (records.next() && group.length < size) {
        const sysId = String(records.getUniqueValue())
        // A row that could not leave PENDING must not loop forever.
        if (seen[sysId]) {
            continue
        }
        seen[sysId] = true

        const row = new GlideRecord(RECORD_TABLE)
        if (row.get('sys_id', sysId)) {
            group.push(row)
        }
    }
    return group
}

function processGroup(batchId: string, group: any[], workerThreads: number, customOcrUrl: string): void {
    const start = new GlideDateTime()
    const items: any[] = []
    const rows: any[] = []

    for (let i = 0; i < group.length; i++) {
        const row = group[i]
        const attachmentSysId = String(row.getValue('attachment_sys_id') || '')
        if (!attachmentSysId) {
            markChequeFailed(row, start, 'No ServiceNow attachment is associated with this cheque.')
            continue
        }

        row.setValue('status', STATUS_PROCESSING)
        row.setValue('worker_thread_name', WORKER_THREAD_NAME + '-' + (rows.length + 1))
        row.setValue('ocr_start_time', start.getValue())
        row.setValue('error_message', '')
        row.update()

        rows.push(row)
        items.push({
            attachmentSysId: attachmentSysId,
            fileName: String(row.getValue('source_file_name') || ''),
            pageNumber: parseInt(String(row.getValue('page_number')), 10) || 1,
        })
    }

    if (rows.length === 0) {
        return
    }

    let results: any[]
    try {
        results = ocrBatch(batchId, items, workerThreads, customOcrUrl)
    } catch (batchError) {
        // Older OCR service without /ocr/batch, or the call itself failed —
        // fall back to one cheque at a time so the batch still completes.
        gs.warn('[CTS OCR] /ocr/batch failed, processing this group one by one: ' + errorMessageOf(batchError))
        // Shown in the UI's Worker column so a one-at-a-time run is obvious.
        for (let i = 0; i < rows.length; i++) {
            processOneCheque(rows[i], customOcrUrl, 'sequential (/ocr/batch unavailable)')
        }
        return
    }

    for (let i = 0; i < rows.length; i++) {
        const chequeId = String(rows[i].getValue('cheque_id') || '')
        const result = results[i]
        if (!result || result.error) {
            const message = result && result.error ? String(result.error) : 'OCR service returned an empty result.'
            markChequeFailed(rows[i], start, message)
            gs.error('[CTS OCR] OCR FAILED. chequeId=' + chequeId + ' error=' + message)
            continue
        }
        applyOcrResult(rows[i], result, start)
        gs.info('[CTS OCR] Cheque completed. chequeId=' + chequeId + ' status=' + STATUS_PROCESSED)
    }
}

/* ------------------------------------------------------------------ *
 * One cheque
 * ------------------------------------------------------------------ */

export function processOneCheque(recordRow: any, customOcrUrl: string, workerName?: string): void {
    const start = new GlideDateTime()

    const chequeId = String(recordRow.getValue('cheque_id') || '')
    const attachmentSysId = String(recordRow.getValue('attachment_sys_id') || '')
    const fileName = String(recordRow.getValue('source_file_name') || '')
    const pageNumber = parseInt(String(recordRow.getValue('page_number')), 10) || 1

    if (!attachmentSysId) {
        markChequeFailed(recordRow, start, 'No ServiceNow attachment is associated with this cheque.')
        return
    }

    gs.info(
        '[CTS OCR] Processing cheque. chequeId=' +
            chequeId +
            ' attachment=' +
            attachmentSysId +
            ' file=' +
            fileName +
            ' page=' +
            pageNumber,
    )

    recordRow.setValue('status', STATUS_PROCESSING)
    recordRow.setValue('worker_thread_name', workerName || WORKER_THREAD_NAME)
    recordRow.setValue('ocr_start_time', start.getValue())
    recordRow.setValue('error_message', '')
    recordRow.update()

    try {
        const result = ocrPage(attachmentSysId, fileName, pageNumber, customOcrUrl)

        if (!result) {
            throw new Error('OCR service returned an empty result.')
        }

        applyOcrResult(recordRow, result, start)

        gs.info('[CTS OCR] Cheque completed. chequeId=' + chequeId + ' status=' + STATUS_PROCESSED)
    } catch (error) {
        const message = errorMessageOf(error)
        markChequeFailed(recordRow, start, message)
        gs.error('[CTS OCR] OCR FAILED. chequeId=' + chequeId + ' error=' + message)
    }
}

function applyOcrResult(recordRow: any, result: any, start: any): void {
    setIfPresent(recordRow, 'account_number', result.accountNumber)
    setIfPresent(recordRow, 'account_number_confidence_percent', result.accountNumberConfidencePercent)

    setIfPresent(recordRow, 'account_holder_name', result.accountHolderName)
    setIfPresent(
        recordRow,
        'account_holder_confidence_percent',
        firstDefined(
            result.accountHolderNameConfidencePercent,
            result.accountHolderConfidencePercent,
            result.accountHolderOcrConf,
        ),
    )

    setIfPresent(recordRow, 'cheque_date', result.chequeDate)
    setIfPresent(recordRow, 'cheque_date_confidence_percent', result.chequeDateConfidencePercent)

    setIfPresent(recordRow, 'amount_in_words', truncate(result.amountInWords, 500))
    setIfPresent(recordRow, 'amount_in_words_confidence_percent', result.amountInWordsConfidencePercent)

    setIfPresent(recordRow, 'amount_in_figures', result.amountInFigures)
    setIfPresent(recordRow, 'amount_in_figures_confidence_percent', result.amountInFiguresConfidencePercent)

    recordRow.setValue('needs_review', result.needsReview ? true : false)
    recordRow.setValue('review_reasons', truncate(joinReasons(result.reviewReasons), 1000))

    recordRow.setValue('status', STATUS_PROCESSED)
    recordRow.setValue('error_message', '')

    const end = new GlideDateTime()
    recordRow.setValue('ocr_end_time', end.getValue())
    recordRow.setValue('ocr_duration_ms', durationMs(start, end))
    recordRow.update()
}

function markChequeFailed(recordRow: any, start: any, message: string): void {
    const end = new GlideDateTime()

    recordRow.setValue('status', STATUS_OCR_FAILED)
    recordRow.setValue('error_message', truncate(message, 1000))
    recordRow.setValue('needs_review', true)
    recordRow.setValue('ocr_end_time', end.getValue())
    recordRow.setValue('ocr_duration_ms', durationMs(start, end))
    recordRow.update()
}

/* ------------------------------------------------------------------ *
 * Finish batch
 * ------------------------------------------------------------------ */

export function finishBatch(batchId: string, batchStart: any): void {
    if (countOpen(batchId) > 0) {
        gs.info('[CTS OCR] Batch ' + batchId + ' still has open records.')
        return
    }

    const processed = countByStatus(batchId, STATUS_PROCESSED)
    const failed = countByStatus(batchId, STATUS_OCR_FAILED)
    const total = countAll(batchId)
    const totalAmount = sumBatchAmount(batchId)

    const batch = new GlideRecord(BATCH_TABLE)
    if (!batch.get('batch_id', batchId)) {
        gs.error('[CTS OCR] Batch not found while finishing: ' + batchId)
        return
    }

    const end = new GlideDateTime()
    const seconds = durationMs(batchStart, end) / 1000.0

    batch.setValue('status', STATUS_COMPLETED)
    batch.setValue('completed_at', end.getValue())
    batch.setValue('processing_time_seconds', round2(seconds))
    batch.setValue('processed_count', processed)
    batch.setValue('failed_count', failed)
    batch.setValue('total_cheques', total)

    if (totalAmount !== null) {
        batch.setValue('total_amount_in_figures', totalAmount)
    }

    batch.update()

    gs.info(
        '[CTS OCR] Batch completed. batchId=' +
            batchId +
            ' total=' +
            total +
            ' processed=' +
            processed +
            ' failed=' +
            failed +
            ' amount=' +
            String(totalAmount),
    )

    // Inbox batches: copy files to the processed folder and save the JSON.
    onBatchFinished(batchId)
}

function markBatchFailed(batchId: string, message: string): void {
    try {
        const batch = new GlideRecord(BATCH_TABLE)
        if (!batch.get('batch_id', batchId)) {
            return
        }

        if (String(batch.getValue('status') || '') === STATUS_COMPLETED) {
            return
        }

        batch.setValue('status', STATUS_COMPLETED)
        batch.setValue('failed_count', countByStatus(batchId, STATUS_OCR_FAILED))
        batch.setValue('completed_at', new GlideDateTime().getValue())
        batch.setValue('error_message', truncate(message, 1000))
        batch.update()
        onBatchFinished(batchId)
    } catch (innerError) {
        gs.error('[CTS OCR] Could not mark failed batch: ' + errorMessageOf(innerError))
    }
}

/* ------------------------------------------------------------------ *
 * Counts
 * ------------------------------------------------------------------ */

function countRecords(batchId: string, statuses: string[] | null): number {
    const records = new GlideRecord(RECORD_TABLE)
    records.addQuery('batch_id', batchId)

    if (statuses && statuses.length) {
        records.addQuery('status', 'IN', statuses.join(','))
    }

    records.query()
    return records.getRowCount()
}

function countByStatus(batchId: string, status: string): number {
    return countRecords(batchId, [status])
}

function countOpen(batchId: string): number {
    return countRecords(batchId, [STATUS_PENDING, STATUS_PROCESSING])
}

function countAll(batchId: string): number {
    return countRecords(batchId, null)
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

function setIfPresent(recordRow: any, fieldName: string, value: unknown): void {
    if (value === null || value === undefined) {
        return
    }

    if (!recordRow.isValidField(fieldName)) {
        gs.warn('[CTS OCR] Field does not exist: ' + fieldName)
        return
    }

    recordRow.setValue(fieldName, value)
}

function firstDefined(...values: unknown[]): any {
    for (let i = 0; i < values.length; i++) {
        const value = values[i]
        if (value !== null && value !== undefined && value !== '') {
            return value
        }
    }
    return null
}

function joinReasons(reasons: unknown): string | null {
    if (!reasons) {
        return null
    }

    if (typeof reasons === 'string') {
        return reasons.trim() ? reasons : null
    }

    if (!Array.isArray(reasons) || reasons.length === 0) {
        return null
    }

    return reasons.join('; ')
}

function truncate(value: unknown, max: number): string | null {
    if (value === null || value === undefined) {
        return null
    }

    const text = String(value)
    return text.length <= max ? text : text.substring(0, max)
}

function durationMs(start: any, end: any): number {
    try {
        const elapsed = Number(end.getNumericValue()) - Number(start.getNumericValue())
        return isFinite(elapsed) && elapsed > 0 ? elapsed : 0
    } catch (error) {
        return 0
    }
}

function round2(value: number): number {
    return Math.round(Number(value) * 100) / 100
}

function errorMessageOf(error: any): string {
    return String(error && error.message ? error.message : error)
}
