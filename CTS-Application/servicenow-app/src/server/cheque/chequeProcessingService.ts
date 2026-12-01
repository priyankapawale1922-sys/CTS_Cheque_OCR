import { gs, GlideRecord, GlideDateTime, GlideSysAttachment } from '@servicenow/glide'
import {
    ACCEPTED_EXTENSIONS,
    BATCH_TABLE,
    PROCESS_BATCH_EVENT,
    PROP_MAX_CHEQUES,
    PROP_MAX_POOL_SIZE,
    PROP_POOL_SIZE,
    RECORD_TABLE,
    STATUS_COMPLETED,
    STATUS_OCR_FAILED,
    STATUS_PENDING,
    STATUS_PROCESSED,
    STATUS_PROCESSING,
} from './constants.ts'
import { chequeDetailDto, toFloatOrNull, toIntOrNull } from './chequeQueryService.ts'

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/

/* ------------------------------------------------------------------ *
 * Configuration helpers
 * ------------------------------------------------------------------ */

function intProperty(name: string, fallback: number): number {
    const parsed = parseInt(String(gs.getProperty(name) || ''), 10)
    return isFinite(parsed) ? parsed : fallback
}

function maxCheques(): number {
    return intProperty(PROP_MAX_CHEQUES, 250)
}

export function defaultWorkerThreads(): number {
    const value = intProperty(PROP_POOL_SIZE, 4)
    return value < 1 ? 4 : value
}

export function maxWorkerThreads(): number {
    const value = intProperty(PROP_MAX_POOL_SIZE, 8)
    return value < 1 ? 8 : value
}

/** A configured maximum of 0 or less means "unlimited". */
function unlimited(): boolean {
    return maxCheques() <= 0
}

/* ------------------------------------------------------------------ *
 * Request / response helpers
 * ------------------------------------------------------------------ */

function readBody(request: any): any {
    if (!request || !request.body) {
        return {}
    }
    const body = request.body
    if (body.data !== undefined && body.data !== null) {
        return body.data
    }
    return body
}

function firstNonBlank(...values: unknown[]): string {
    for (let i = 0; i < values.length; i++) {
        const value = values[i]
        if (value !== null && value !== undefined && String(value).trim() !== '') {
            return String(value)
        }
    }
    return ''
}

function truncate(value: unknown, maxLength: number): string {
    return String(value === null || value === undefined ? '' : value).substring(0, maxLength)
}

function errorMessageOf(error: any): string {
    return String(error && error.message ? error.message : error)
}

function badRequest(response: any, message: string): void {
    response.setStatus(400)
    response.setBody({ error: { code: 'BAD_REQUEST', message: message } })
}

function serverError(response: any, message: string): void {
    response.setStatus(500)
    response.setBody({ error: { code: 'INTERNAL_SERVER_ERROR', message: message } })
}

/* ------------------------------------------------------------------ *
 * File helpers
 * ------------------------------------------------------------------ */

function extensionOf(fileName: unknown): string {
    const name = String(fileName || '')
    const dot = name.lastIndexOf('.')
    return dot > 0 ? name.substring(dot).toLowerCase() : ''
}

function contentTypeFor(extension: string): string {
    switch (String(extension || '').toLowerCase()) {
        case '.pdf':
            return 'application/pdf'
        case '.png':
            return 'image/png'
        case '.jpg':
        case '.jpeg':
            return 'image/jpeg'
        case '.tif':
        case '.tiff':
            return 'image/tiff'
        case '.bmp':
            return 'image/bmp'
        default:
            return 'application/octet-stream'
    }
}

function sanitizedBaseName(fileName: unknown): string {
    let name = String(fileName || 'cheque')

    const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'))
    if (slash > -1) {
        name = name.substring(slash + 1)
    }

    const extension = extensionOf(name)
    if (extension && name.length > extension.length) {
        name = name.substring(0, name.length - extension.length)
    }

    name = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^_+/, '')

    return name || 'cheque'
}

function uniqueChequeId(base: string, used: Record<string, boolean>): string {
    let candidate = base
    let suffix = 2

    while (used[candidate]) {
        candidate = base + '_' + suffix
        suffix++
    }

    used[candidate] = true
    return candidate
}

function fileNameOf(entry: any): string {
    return firstNonBlank(entry.source_file_name, entry.sourceFileName, entry.file_name, entry.fileName, entry.name)
}

function padLeft(value: string, length: number): string {
    let text = value
    while (text.length < length) {
        text = '0' + text
    }
    return text
}

function summariseFileNames(fileNames: string[]): string {
    if (!fileNames.length) {
        return 'No files'
    }

    const first = fileNames[0] || 'unnamed.pdf'
    if (fileNames.length === 1) {
        return first
    }

    return first + ' (+' + (fileNames.length - 1) + ' more)'
}

/* ------------------------------------------------------------------ *
 * Batch helpers
 * ------------------------------------------------------------------ */

export function batchExists(batchId: string): boolean {
    const batch = new GlideRecord(BATCH_TABLE)
    batch.addQuery('batch_id', batchId)
    batch.setLimit(1)
    batch.query()
    return batch.next()
}

function nextBatchSequence(): number {
    const batches = new GlideRecord(BATCH_TABLE)
    batches.query()

    const count = batches.getRowCount() || 0
    return count + 1
}

function generateBatchId(requestedBatchId: string): string {
    if (requestedBatchId && requestedBatchId.trim()) {
        return requestedBatchId.trim()
    }
    return 'BATCH-' + padLeft(String(nextBatchSequence()), 3)
}

/* ------------------------------------------------------------------ *
 * Base64 / attachment helpers
 * ------------------------------------------------------------------ */

function cleanBase64Payload(raw: unknown, fileName: string): string {
    let base64 = String(raw === null || raw === undefined ? '' : raw).trim()

    // Allow a data URI such as "data:application/pdf;base64,JVBERi0x...".
    const marker = base64.indexOf('base64,')
    if (marker !== -1) {
        base64 = base64.substring(marker + 7)
    }

    // Remove accidental whitespace / newlines.
    base64 = base64.replace(/\s/g, '')

    if (!base64) {
        throw new Error('Invalid or empty Base64 content for ' + fileName)
    }

    if (!BASE64_PATTERN.test(base64)) {
        throw new Error('Invalid or empty Base64 content for ' + fileName)
    }

    return base64
}

/**
 * GlideSysAttachment.writeBase64 needs a persisted record, so the caller must
 * insert the cheque row before calling this.
 */
function createAttachment(
    record: any,
    fileName: string,
    rawBase64: unknown,
    suppliedContentType: string,
): string {
    const extension = extensionOf(fileName)
    if (ACCEPTED_EXTENSIONS.indexOf(extension) === -1) {
        throw new Error("Unsupported file type '" + extension + "' for " + fileName)
    }

    const base64 = cleanBase64Payload(rawBase64, fileName)
    const contentType = suppliedContentType || contentTypeFor(extension)

    const attachmentSysId = new GlideSysAttachment().writeBase64(record, fileName, contentType, base64)

    if (!attachmentSysId) {
        throw new Error('ServiceNow failed to create attachment for ' + fileName)
    }

    return String(attachmentSysId)
}

/* ------------------------------------------------------------------ *
 * GET /cheques/config
 * ------------------------------------------------------------------ */

export function getConfig(request: any, response: any): void {
    try {
        response.setStatus(200)
        response.setBody({
            defaultWorkerThreads: defaultWorkerThreads(),
            maxWorkerThreads: maxWorkerThreads(),
            maxCheques: maxCheques(),
            acceptedExtensions: ACCEPTED_EXTENSIONS.slice().sort(),
        })
    } catch (error) {
        gs.error('[CTS OCR] getConfig failed: ' + errorMessageOf(error))
        serverError(response, errorMessageOf(error))
    }
}

/* ------------------------------------------------------------------ *
 * POST /cheques/process
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * Shared by the UI upload (POST /cheques/process) and the inbox folder
 * scheduler: create the batch, one record + attachment per cheque, and
 * queue the same background OCR event. One path, so a folder batch behaves
 * exactly like an uploaded one everywhere in the app.
 * ------------------------------------------------------------------ */

export const BATCH_SOURCE_UI = 'UI'
export const BATCH_SOURCE_FOLDER = 'FOLDER'

/**
 * One record (+ attachment) per cheque, appended to batch `batchId`.
 * `used` holds cheque ids already in the batch so a re-added file name gets
 * a unique id (cheque_00001_2). Unsupported or unreadable files become
 * OCR_FAILED rows; they never abort the rest.
 */
function addChequeRecords(
    batchId: string,
    cheques: any[],
    fileNames: string[],
    used: Record<string, boolean>,
): { totalCheques: number; failedCount: number } {
    let totalCheques = 0
    let failedCount = 0

    for (let i = 0; i < cheques.length; i++) {
        const entry = cheques[i]
        if (!entry) {
            continue
        }

        const fileName = fileNames[i]
        const suppliedChequeId = firstNonBlank(entry.cheque_id, entry.chequeId).trim()
        const chequeId = uniqueChequeId(suppliedChequeId || sanitizedBaseName(fileName), used)
        const pageNumber = Number(firstNonBlank(entry.page_number, entry.pageNumber))
        const extension = extensionOf(fileName)

        totalCheques++

        const record = new GlideRecord(RECORD_TABLE)
        record.initialize()
        record.setValue('batch_id', batchId)
        record.setValue('cheque_id', chequeId)
        record.setValue('source_file_name', fileName)
        record.setValue('page_number', isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1)

        if (ACCEPTED_EXTENSIONS.indexOf(extension) === -1) {
            // One unsupported file must never abort the whole batch.
            record.setValue('status', STATUS_OCR_FAILED)
            record.setValue('error_message', "unsupported file type '" + extension + "'")
            record.setValue('needs_review', true)

            if (!record.insert()) {
                throw new Error('Failed to create cheque record for ' + fileName)
            }

            failedCount++
            continue
        }

        const recordSysId = String(record.insert() || '')
        if (!recordSysId) {
            throw new Error('Failed to create cheque record for ' + fileName)
        }

        // Re-read so the GlideRecord is definitely positioned on the row.
        const saved = new GlideRecord(RECORD_TABLE)
        if (!saved.get('sys_id', recordSysId)) {
            throw new Error('Could not reload cheque record ' + recordSysId)
        }

        try {
            // Folder ingest passes load() so each file is fetched only when its
            // record exists — 300 Base64 files are never held at once.
            const content = typeof entry.load === 'function' ? entry.load() : entry
            const attachmentSysId = createAttachment(
                saved,
                fileName,
                firstNonBlank(
                    content.file_content_base64,
                    content.fileContentBase64,
                    content.content_base64,
                    content.contentBase64,
                    content.base64,
                    content.content,
                ),
                firstNonBlank(content.content_type, content.contentType),
            )

            saved.setValue('attachment_sys_id', attachmentSysId)
            saved.setValue('status', STATUS_PENDING)
            saved.update()
        } catch (attachError) {
            saved.setValue('status', STATUS_OCR_FAILED)
            saved.setValue('error_message', truncate(errorMessageOf(attachError), 1000))
            saved.setValue('needs_review', true)
            saved.update()

            failedCount++
            gs.error(
                '[CTS OCR] Attachment creation failed for ' + chequeId + ': ' + errorMessageOf(attachError),
            )
        }
    }

    return { totalCheques: totalCheques, failedCount: failedCount }
}

/**
 * Adds cheques to an EXISTING finished batch (new files dropped later into
 * an inbox folder that was already processed) and queues OCR for just
 * those. Totals are recounted; finishBatch() recomputes processed/failed
 * over the whole batch when the new cheques are done.
 */
export function appendToBatch(
    batchId: string,
    cheques: any[],
): { totalCheques: number; failedCount: number; addedCount: number } {
    const batch = new GlideRecord(BATCH_TABLE)
    if (!batch.get('batch_id', batchId)) {
        throw new Error('Batch not found: ' + batchId)
    }

    const used: Record<string, boolean> = {}
    const existing = new GlideRecord(RECORD_TABLE)
    existing.addQuery('batch_id', batchId)
    existing.query()
    while (existing.next()) {
        used[String(existing.getValue('cheque_id') || '')] = true
    }

    const fileNames: string[] = []
    for (let i = 0; i < cheques.length; i++) {
        fileNames.push(fileNameOf(cheques[i] || {}) || 'unnamed.pdf')
    }

    const added = addChequeRecords(batchId, cheques, fileNames, used)

    const all = new GlideRecord(RECORD_TABLE)
    all.addQuery('batch_id', batchId)
    all.query()
    const totalCheques = all.getRowCount()

    const poolSize = parseInt(String(batch.getValue('worker_threads') || ''), 10) || defaultWorkerThreads()
    const anythingToOcr = added.failedCount < added.totalCheques

    batch.setValue('total_cheques', totalCheques)
    batch.setValue('total_files', (parseInt(String(batch.getValue('total_files') || '0'), 10) || 0) + cheques.length)
    if (anythingToOcr) {
        batch.setValue('status', STATUS_PROCESSING)
        batch.setValue('completed_at', '')
        batch.setValue('error_message', '')
    }
    batch.update()

    if (anythingToOcr) {
        gs.eventQueue(PROCESS_BATCH_EVENT, batch, batchId, String(poolSize))
    }

    return { totalCheques: totalCheques, failedCount: added.failedCount, addedCount: added.totalCheques }
}

export function createAndQueueBatch(
    batchId: string,
    cheques: any[],
    poolSize: number,
    customOcrUrl: string,
    source: string,
    storagePath: string,
): { status: string; totalFiles: number; totalCheques: number; failedCount: number; everythingFailed: boolean } {
    const fileNames: string[] = []
    for (let i = 0; i < cheques.length; i++) {
        const entry = cheques[i] || {}
        fileNames.push(fileNameOf(entry) || 'unnamed.pdf')
    }

    const totalFiles = cheques.length

    /* ---------------------------------------------------------- *
     * Create the batch
     * ---------------------------------------------------------- */

    const batch = new GlideRecord(BATCH_TABLE)
    batch.initialize()
    batch.setValue('batch_id', batchId)
    batch.setValue('source_file_name', summariseFileNames(fileNames))
    batch.setValue('storage_path', storagePath || 'sys_attachment:' + batchId)
    batch.setValue('source', source)
    batch.setValue('total_files', totalFiles)
    batch.setValue('total_cheques', totalFiles)
    batch.setValue('worker_threads', poolSize)
    // Persisted so the background worker can read the override back.
    batch.setValue('ocr_service_url', customOcrUrl)
    batch.setValue('status', STATUS_PROCESSING)
    batch.setValue('submitted_at', new GlideDateTime().getValue())

    const batchSysId = String(batch.insert() || '')
    if (!batchSysId) {
        throw new Error('Failed to create batch record')
    }

    /* ---------------------------------------------------------- *
     * Create the cheque records + attachments
     * ---------------------------------------------------------- */

    const added = addChequeRecords(batchId, cheques, fileNames, {})
    const totalCheques = added.totalCheques
    const failedCount = added.failedCount

    /* ---------------------------------------------------------- *
     * Update the batch totals
     * ---------------------------------------------------------- */

    const everythingFailed = totalCheques > 0 && failedCount === totalCheques
    const batchStatus = everythingFailed ? STATUS_COMPLETED : STATUS_PROCESSING

    const batchRecord = new GlideRecord(BATCH_TABLE)
    if (!batchRecord.get('sys_id', batchSysId)) {
        throw new Error('Could not reload batch ' + batchId)
    }

    batchRecord.setValue('total_cheques', totalCheques)
    batchRecord.setValue('total_files', totalFiles)
    batchRecord.setValue('worker_threads', poolSize)
    batchRecord.setValue('status', batchStatus)
    batchRecord.update()

    /* ---------------------------------------------------------- *
     * Queue the background OCR event
     * ---------------------------------------------------------- */

    if (failedCount < totalCheques) {
        /*
         * Defect #10 — gs.eventQueue's 5th argument is the event QUEUE
         * name, not parm3. Passing the OCR URL there would strand the
         * event in a queue no processor reads and the batch would hang in
         * PROCESSING forever. The handler reads the URL from the batch
         * row's ocr_service_url column instead (persisted above).
         */
        gs.eventQueue(PROCESS_BATCH_EVENT, batchRecord, batchId, String(poolSize))
    }

    return {
        status: batchStatus,
        totalFiles: totalFiles,
        totalCheques: totalCheques,
        failedCount: failedCount,
        everythingFailed: everythingFailed,
    }
}

export function processBatch(request: any, response: any): void {
    try {
        const body = readBody(request)

        /*
         * STATUS MODE — the browser can poll batch progress through this same
         * POST resource with { "action": "status", "batch_id": "..." }.
         */
        if (String(body.action === null || body.action === undefined ? '' : body.action).toLowerCase() === 'status') {
            getBatchStatus(request, response)
            return
        }

        const cheques = body.cheques ? body.cheques : []

        if (!Array.isArray(cheques)) {
            badRequest(response, "The 'cheques' property must be an array")
            return
        }

        if (cheques.length === 0) {
            badRequest(response, "No cheques supplied. Send cheque files in the 'cheques' array.")
            return
        }

        if (!unlimited() && cheques.length > maxCheques()) {
            badRequest(response, cheques.length + ' files given — maximum ' + maxCheques() + ' per request')
            return
        }

        /* ---------------------------------------------------------- *
         * Worker threads — how many cheques the background job OCRs at once
         * ---------------------------------------------------------- */

        let poolSize = parseInt(
            String(
                body.worker_threads === null || body.worker_threads === undefined ? '' : body.worker_threads,
            ).trim(),
            10,
        )

        if (!isFinite(poolSize)) {
            poolSize = defaultWorkerThreads()
        }

        poolSize = Math.max(1, Math.min(poolSize, maxWorkerThreads()))

        /* ---------------------------------------------------------- *
         * OCR URL (defect #5)
         * ---------------------------------------------------------- */

        let customOcrUrl = ''
        const requestedUrl = firstNonBlank(body.ocr_service_url).trim()
        if (requestedUrl) {
            customOcrUrl = requestedUrl.replace(/\/+$/, '')
            gs.info('[CTS OCR] Request OCR URL: ' + customOcrUrl)
        }

        /* ---------------------------------------------------------- *
         * Batch ID
         * ---------------------------------------------------------- */

        const batchId = generateBatchId(firstNonBlank(body.batch_id))

        if (batchExists(batchId)) {
            badRequest(response, "Batch '" + batchId + "' already exists")
            return
        }

        const queued = createAndQueueBatch(batchId, cheques, poolSize, customOcrUrl, BATCH_SOURCE_UI, '')
        const totalFiles = queued.totalFiles
        const totalCheques = queued.totalCheques
        const failedCount = queued.failedCount
        const batchStatus = queued.status
        const everythingFailed = queued.everythingFailed

        response.setStatus(200)
        response.setBody({
            // Defect #3 — the frontend requires this flag to accept the batch.
            success: true,
            status: batchStatus,
            batchId: batchId,
            totalFiles: totalFiles,
            totalCheques: totalCheques,
            workerThreads: poolSize,
            failedCount: failedCount,
            message: everythingFailed
                ? 'No files could be queued for OCR.'
                : 'Batch accepted for OCR processing.',
        })
    } catch (error) {
        gs.error('[CTS OCR] processBatch failed: ' + errorMessageOf(error))
        serverError(response, errorMessageOf(error))
    }
}

/* ------------------------------------------------------------------ *
 * POST /cheques/process with { action: "status" }
 * ------------------------------------------------------------------ */

export function getBatchStatus(request: any, response: any): void {
    try {
        const body = readBody(request)
        const batchId = firstNonBlank(body.batch_id, body.batchId).trim()

        if (!batchId) {
            badRequest(response, 'batch_id is required')
            return
        }

        const batch = new GlideRecord(BATCH_TABLE)
        batch.addQuery('batch_id', batchId)
        batch.setLimit(1)
        batch.query()

        if (!batch.next()) {
            response.setStatus(404)
            response.setBody({ error: { code: 'BATCH_NOT_FOUND', message: 'No such batch: ' + batchId } })
            return
        }

        let processedCount = 0
        let failedCount = 0
        let stillRunning = 0
        const results: any[] = []

        const records = new GlideRecord(RECORD_TABLE)
        records.addQuery('batch_id', batchId)
        records.orderBy('sys_id')
        records.query()

        while (records.next()) {
            const status = String(records.getValue('status') || '')

            if (status === STATUS_PROCESSED) {
                processedCount++
            }
            if (status === STATUS_OCR_FAILED) {
                failedCount++
            }
            if (status === STATUS_PENDING || status === STATUS_PROCESSING) {
                stillRunning++
            }

            results.push(chequeDetailDto(records))
        }

        const totalCheques = results.length
        const totalFiles = toIntOrNull(batch.getValue('total_files'))
        const processingTimeSeconds = toFloatOrNull(batch.getValue('processing_time_seconds'))

        // A batch whose rows have all settled is complete, whatever the row says.
        const status =
            totalCheques > 0 && stillRunning === 0 ? STATUS_COMPLETED : String(batch.getValue('status') || STATUS_PROCESSING)

        let throughput: number | null = null
        if (
            processingTimeSeconds !== null &&
            processingTimeSeconds > 0 &&
            totalCheques > 0 &&
            status === STATUS_COMPLETED
        ) {
            throughput = Math.round((processedCount / processingTimeSeconds) * 10) / 10
        }

        response.setStatus(200)
        response.setBody({
            status: status,
            batchId: batchId,
            totalFiles: totalFiles === null ? totalCheques : totalFiles,
            totalCheques: totalCheques,
            processedCount: processedCount,
            failedCount: failedCount,
            processingTimeSeconds: processingTimeSeconds,
            throughputChequesPerSec: throughput,
            results: results,
        })
    } catch (error) {
        gs.error('[CTS OCR] getBatchStatus failed: ' + errorMessageOf(error))
        serverError(response, errorMessageOf(error))
    }
}
