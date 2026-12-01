import { gs, GlideRecord, GlideDateTime, GlideSysAttachment } from '@servicenow/glide'
import { parseAmount } from './amountParser.ts'
import { clampScale, getAttachmentBase64, renderPage } from './ocrServiceClient.ts'
import { API_BASE_PATH, ATTACHMENT_TABLE, BATCH_TABLE, RECORD_TABLE } from './constants.ts'

/* ------------------------------------------------------------------ *
 * Small value helpers
 * ------------------------------------------------------------------ */

export function toIntOrNull(value: unknown): number | null {
    const text = String(value === null || value === undefined ? '' : value).trim()
    if (text === '') {
        return null
    }
    const parsed = parseInt(text, 10)
    return isFinite(parsed) ? parsed : null
}

export function toFloatOrNull(value: unknown): number | null {
    const text = String(value === null || value === undefined ? '' : value).trim()
    if (text === '') {
        return null
    }
    const parsed = parseFloat(text)
    return isFinite(parsed) ? parsed : null
}

function blankToNull(value: unknown): string | null {
    const text = String(value === null || value === undefined ? '' : value)
    return text === '' ? null : text
}

/**
 * Defect #2 — GlideRecord returns "1"/"0" for boolean columns, so the original
 * `=== "true"` comparison was permanently false. Accept both forms.
 */
export function readBoolean(value: unknown): boolean {
    const text = String(value === null || value === undefined ? '' : value)
        .trim()
        .toLowerCase()
    return text === '1' || text === 'true'
}

export function splitReviewReasons(value: unknown): string[] {
    const text = String(value === null || value === undefined ? '' : value).trim()
    if (text === '') {
        return []
    }
    return text
        .split(';')
        .map(function (entry) {
            return entry.trim()
        })
        .filter(function (entry) {
            return entry !== ''
        })
}

function round2(value: number): number {
    return Math.round(value * 100) / 100
}

/**
 * A FieldResult always drops the confidence when there is no value — there is
 * nothing to be confident about.
 */
export function fieldResult(rawValue: unknown, rawConfidence: unknown) {
    const value = blankToNull(rawValue)
    if (value === null) {
        return { value: null, confidencePercent: null }
    }
    const confidence = toFloatOrNull(rawConfidence)
    return { value: value, confidencePercent: confidence === null ? null : round2(confidence) }
}

/* Defect #4 — both URLs are built from the one API base path constant. */
function imageUrlFor(batchId: string, chequeId: string): string {
    return (
        API_BASE_PATH +
        '/batches/' +
        encodeURIComponent(batchId) +
        '/cheques/' +
        encodeURIComponent(chequeId) +
        '/image'
    )
}

function fileUrlFor(batchId: string, chequeId: string): string {
    return (
        API_BASE_PATH +
        '/batches/' +
        encodeURIComponent(batchId) +
        '/cheques/' +
        encodeURIComponent(chequeId) +
        '/file'
    )
}

/* ------------------------------------------------------------------ *
 * DTOs
 * ------------------------------------------------------------------ */

export function batchSummaryDto(batchRow: any, totalAmount: number | null) {
    return {
        batchId: batchRow.getValue('batch_id'),
        sourceFileName: blankToNull(batchRow.getValue('source_file_name')),
        totalFiles: toIntOrNull(batchRow.getValue('total_files')),
        totalCheques: toIntOrNull(batchRow.getValue('total_cheques')) || 0,
        processedCount: toIntOrNull(batchRow.getValue('processed_count')),
        failedCount: toIntOrNull(batchRow.getValue('failed_count')),
        workerThreads: toIntOrNull(batchRow.getValue('worker_threads')),
        status: batchRow.getValue('status'),
        submittedAt: blankToNull(batchRow.getValue('submitted_at')),
        completedAt: blankToNull(batchRow.getValue('completed_at')),
        processingTimeSeconds: toFloatOrNull(batchRow.getValue('processing_time_seconds')),
        // null means "no cheque in the batch had a readable amount".
        totalAmountInFigures: totalAmount,
    }
}

export function chequeDetailDto(recordRow: any) {
    const batchId = String(recordRow.getValue('batch_id') || '')
    const chequeId = String(recordRow.getValue('cheque_id') || '')
    const verifiedBy = String(recordRow.getValue('verified_by') || '')

    return {
        batchId: batchId,
        chequeId: chequeId,
        fileName: blankToNull(recordRow.getValue('source_file_name')),
        pageNumber: toIntOrNull(recordRow.getValue('page_number')) || 1,
        status: recordRow.getValue('status'),

        accountNumber: fieldResult(
            recordRow.getValue('account_number'),
            recordRow.getValue('account_number_confidence_percent'),
        ),
        accountHolderName: fieldResult(
            recordRow.getValue('account_holder_name'),
            recordRow.getValue('account_holder_confidence_percent'),
        ),
        chequeDate: fieldResult(
            recordRow.getValue('cheque_date'),
            recordRow.getValue('cheque_date_confidence_percent'),
        ),
        amountInWords: fieldResult(
            recordRow.getValue('amount_in_words'),
            recordRow.getValue('amount_in_words_confidence_percent'),
        ),
        amountInFigures: fieldResult(
            recordRow.getValue('amount_in_figures'),
            recordRow.getValue('amount_in_figures_confidence_percent'),
        ),

        needsReview: readBoolean(recordRow.getValue('needs_review')),
        reviewReasons: splitReviewReasons(recordRow.getValue('review_reasons')),

        verifiedAccountNumber: blankToNull(recordRow.getValue('verified_account_number')),
        verifiedBy: verifiedBy === '' ? null : recordRow.getDisplayValue('verified_by'),
        verifiedAt: blankToNull(recordRow.getValue('verified_at')),

        workerThreadName: blankToNull(recordRow.getValue('worker_thread_name')),
        ocrDurationMs: toIntOrNull(recordRow.getValue('ocr_duration_ms')),
        errorMessage: blankToNull(recordRow.getValue('error_message')),

        imageUrl: imageUrlFor(batchId, chequeId),
        fileUrl: fileUrlFor(batchId, chequeId),
    }
}

/* ------------------------------------------------------------------ *
 * Lookup helpers
 * ------------------------------------------------------------------ */

function getBatchRow(batchId: string): any {
    const batch = new GlideRecord(BATCH_TABLE)
    batch.addQuery('batch_id', batchId)
    batch.query()
    return batch.next() ? batch : null
}

/**
 * `null` when no cheque in the batch carried a readable amount, which the UI
 * renders differently from a genuine zero total.
 */
export function sumBatchAmount(batchId: string): number | null {
    let total: number | null = null

    const records = new GlideRecord(RECORD_TABLE)
    records.addQuery('batch_id', batchId)
    records.query()

    while (records.next()) {
        const amount = parseAmount(records.getValue('amount_in_figures'))
        if (amount !== null) {
            total = (total === null ? 0 : total) + amount
        }
    }

    return total
}

function pathParam(request: any, name: string): string {
    const params = request && request.pathParams ? request.pathParams : {}
    return String(params[name] === null || params[name] === undefined ? '' : params[name]).trim()
}

function queryParam(request: any, name: string): string {
    const params = request && request.queryParams ? request.queryParams : {}
    const raw = params[name]
    if (raw === null || raw === undefined) {
        return ''
    }
    if (Array.isArray(raw)) {
        return raw.length ? String(raw[0]) : ''
    }
    return String(raw)
}

/**
 * Resolves a record by batch + cheque id, writing the 404 response itself when
 * the row does not exist.
 */
function findRecordRow(request: any, response: any): any {
    const batchId = pathParam(request, 'batch_id')
    const chequeId = pathParam(request, 'cheque_id')

    const records = new GlideRecord(RECORD_TABLE)
    records.addQuery('batch_id', batchId)
    records.addQuery('cheque_id', chequeId)
    records.query()

    if (!records.next()) {
        response.setStatus(404)
        response.setBody({ error: 'No such cheque: ' + chequeId + ' in batch ' + batchId })
        return null
    }

    return records
}

/** Defect #5 — the per-batch OCR URL override, read back off the batch row. */
function batchOcrUrl(batchId: string): string {
    const batch = getBatchRow(batchId)
    return batch ? String(batch.getValue('ocr_service_url') || '') : ''
}

function streamOriginalAttachment(response: any, recordRow: any): void {
    const attachmentSysId = String(recordRow.getValue('attachment_sys_id') || '')
    const fileName = String(recordRow.getValue('source_file_name') || 'cheque')

    if (!attachmentSysId) {
        response.setStatus(404)
        response.setBody({ error: 'No ServiceNow attachment is associated with this cheque.' })
        return
    }

    const attachment = new GlideRecord(ATTACHMENT_TABLE)
    const contentType = attachment.get('sys_id', attachmentSysId)
        ? String(attachment.getValue('content_type') || '') || 'application/octet-stream'
        : 'application/octet-stream'

    response.setStatus(200)
    response.setContentType(contentType)
    response.setHeader('Content-Disposition', 'inline; filename="' + fileName + '"')
    response.getStreamWriter().writeStream(new GlideSysAttachment().getContentStream(attachmentSysId))
}

/* ------------------------------------------------------------------ *
 * Route handlers
 * ------------------------------------------------------------------ */

/** GET /cheques/batches */
export function listBatches(request: any, response: any): void {
    const batches: any[] = []

    const batch = new GlideRecord(BATCH_TABLE)
    // Newest first. sys_id is random, not chronological, so it cannot order rows;
    // batch_id breaks ties between batches created in the same second.
    batch.orderByDesc('sys_created_on')
    batch.orderByDesc('batch_id')
    batch.query()

    while (batch.next()) {
        batches.push(batchSummaryDto(batch, sumBatchAmount(String(batch.getValue('batch_id') || ''))))
    }

    response.setStatus(200)
    response.setBody(batches)
}

/** GET /cheques/batches/{batch_id} */
export function batchDetail(request: any, response: any): void {
    const batchId = pathParam(request, 'batch_id')
    const batch = getBatchRow(batchId)

    if (!batch) {
        response.setStatus(404)
        response.setBody({ error: 'No such batch: ' + batchId })
        return
    }

    const cheques: any[] = []
    let totalAmount: number | null = null

    const records = new GlideRecord(RECORD_TABLE)
    records.addQuery('batch_id', batchId)
    // Newest first; cheque_id breaks ties within the same second.
    records.orderByDesc('sys_created_on')
    records.orderByDesc('cheque_id')
    records.query()

    while (records.next()) {
        const amount = parseAmount(records.getValue('amount_in_figures'))
        if (amount !== null) {
            totalAmount = (totalAmount === null ? 0 : totalAmount) + amount
        }
        cheques.push(chequeDetailDto(records))
    }

    response.setStatus(200)
    response.setBody({ batch: batchSummaryDto(batch, totalAmount), cheques: cheques })
}

/** GET /cheques/batches/{batch_id}/cheques/{cheque_id} */
export function cheque(request: any, response: any): void {
    const records = findRecordRow(request, response)
    if (!records) {
        return
    }

    response.setStatus(200)
    response.setBody(chequeDetailDto(records))
}

/** PATCH /cheques/batches/{batch_id}/cheques/{cheque_id} */
export function verify(request: any, response: any): void {
    const records = findRecordRow(request, response)
    if (!records) {
        return
    }

    const body = request && request.body ? request.body.data || request.body : {}
    const raw = body ? body.verifiedAccountNumber : ''
    const verifiedAccountNumber = String(raw === null || raw === undefined ? '' : raw).trim()

    if (verifiedAccountNumber === '') {
        response.setStatus(400)
        response.setBody({ error: 'verifiedAccountNumber is required' })
        return
    }

    const ocrAccountNumber = String(records.getValue('account_number') || '')

    records.setValue('verified_account_number', verifiedAccountNumber)
    records.setValue('verified_by', gs.getUserID())
    records.setValue('verified_at', new GlideDateTime().getValue())
    records.setValue('needs_review', false)
    records.update()

    gs.info(
        '[CTS Cheque] CHEQUE VERIFIED batchId=' +
            String(records.getValue('batch_id') || '') +
            ' chequeId=' +
            String(records.getValue('cheque_id') || '') +
            ' ocrRead=' +
            ocrAccountNumber +
            ' operatorConfirmed=' +
            verifiedAccountNumber +
            ' by=' +
            gs.getUserName(),
    )

    response.setStatus(200)
    response.setBody(chequeDetailDto(records))
}

/**
 * Original upload as Base64 JSON — the fallback when the page cannot be
 * rendered (no OCR service, or an image file rather than a PDF).
 */
function originalAttachmentAsJson(response: any, recordRow: any): void {
    const attachmentSysId = String(recordRow.getValue('attachment_sys_id') || '')
    if (!attachmentSysId) {
        response.setStatus(404)
        response.setBody({ error: 'No ServiceNow attachment is associated with this cheque.' })
        return
    }

    const original = getAttachmentBase64(attachmentSysId)
    response.setStatus(200)
    response.setBody({
        contentType: original.contentType,
        fileName: original.fileName,
        base64: original.base64,
    })
}

/**
 * GET /cheques/batches/{batch_id}/cheques/{cheque_id}/image
 *
 * Answers JSON { contentType, fileName, base64 } — never raw bytes. A scripted
 * REST script cannot write binary it received through RESTMessageV2 (the body
 * arrives as a string and the PNG gets corrupted), which is what produced the
 * broken image in the reviewer UI. ChequeViewer decodes the Base64 itself.
 */
export function renderImage(request: any, response: any): void {
    const records = findRecordRow(request, response)
    if (!records) {
        return
    }

    const attachmentSysId = String(records.getValue('attachment_sys_id') || '')
    if (!attachmentSysId) {
        originalAttachmentAsJson(response, records)
        return
    }

    const scaleParam = queryParam(request, 'scale')
    const scale = clampScale(scaleParam === '' ? 2.5 : scaleParam)

    try {
        const pngBase64 = renderPage(
            attachmentSysId,
            String(records.getValue('source_file_name') || ''),
            records.getValue('page_number'),
            scale,
            batchOcrUrl(String(records.getValue('batch_id') || '')),
        )

        response.setStatus(200)
        response.setBody({
            contentType: 'image/png',
            fileName: String(records.getValue('source_file_name') || 'cheque') + '.png',
            base64: pngBase64,
        })
    } catch (renderError) {
        // A render failure must never break the reviewer UI — fall back to the
        // original uploaded file.
        gs.warn(
            '[CTS Cheque] Render failed, returning the original attachment instead: ' +
                String(renderError && (renderError as any).message ? (renderError as any).message : renderError),
        )
        try {
            originalAttachmentAsJson(response, records)
        } catch (fallbackError) {
            response.setStatus(500)
            response.setBody({
                error:
                    'Could not load cheque image: ' +
                    String(
                        fallbackError && (fallbackError as any).message
                            ? (fallbackError as any).message
                            : fallbackError,
                    ),
            })
        }
    }
}

/** GET /cheques/batches/{batch_id}/cheques/{cheque_id}/file */
export function originalFile(request: any, response: any): void {
    const records = findRecordRow(request, response)
    if (!records) {
        return
    }

    streamOriginalAttachment(response, records)
}
