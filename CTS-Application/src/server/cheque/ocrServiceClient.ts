import { gs, GlideRecord, GlideSysAttachment } from '@servicenow/glide'
import { RESTMessageV2 } from '@servicenow/glide/sn_ws'
import { ATTACHMENT_TABLE, PROP_OCR_SERVICE_URL } from './constants.ts'

const DEFAULT_TIMEOUT_MS = 600000
const PAGE_COUNT_TIMEOUT_MS = 300000
const POOL_TIMEOUT_MS = 300000
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/

export interface AttachmentContent {
    base64: string
    fileName: string
    contentType: string
    sizeBytes: number
}

/**
 * Defect #5 — the OCR base URL is no longer hardcoded in a module variable.
 *
 * Precedence: per-request override / per-batch column (both arrive here as
 * `customUrl`) > the `x_2093808_cts_appl.ocr.service_url` system property.
 */
export function resolveBaseUrl(customUrl?: string): string {
    let url = customUrl ? String(customUrl).trim() : ''

    if (!url) {
        url = String(gs.getProperty(PROP_OCR_SERVICE_URL) || '').trim()
    }

    if (!url) {
        throw new Error(
            'No OCR service URL is configured. Set the ' + PROP_OCR_SERVICE_URL + ' system property.',
        )
    }

    return url.replace(/\/+$/, '')
}

export function getAttachmentRecord(attachmentSysId: string) {
    if (!attachmentSysId) {
        throw new Error('attachmentSysId is required.')
    }

    const attachment = new GlideRecord(ATTACHMENT_TABLE)
    if (!attachment.get('sys_id', attachmentSysId)) {
        throw new Error('Attachment not found: ' + attachmentSysId)
    }

    return attachment
}

function cleanBase64(raw: string, fileName: string): string {
    let base64 = String(raw || '').trim()

    // Protect against a data URI prefix the OCR service never needs to see.
    const marker = base64.indexOf('base64,')
    if (marker >= 0) {
        base64 = base64.substring(marker + 7)
    }

    // Remove accidental whitespace / newlines from chunked encoders.
    base64 = base64.replace(/\s+/g, '')

    if (!base64) {
        throw new Error('Base64 became empty after cleaning for ' + fileName)
    }

    if (!BASE64_PATTERN.test(base64)) {
        throw new Error('Invalid Base64 returned by ServiceNow for ' + fileName)
    }

    if (base64.length % 4 !== 0) {
        throw new Error('Invalid Base64 length for ' + fileName + ': ' + base64.length)
    }

    return base64
}

/**
 * Reads the ServiceNow attachment and converts it to raw Base64.
 *
 * ServiceNow never shares a filesystem with the OCR service, so the file
 * always travels as Base64 content.
 */
export function getAttachmentBase64(attachmentSysId: string): AttachmentContent {
    const attachment = getAttachmentRecord(attachmentSysId)

    const fileName = String(attachment.getValue('file_name') || '')
    const contentType = String(attachment.getValue('content_type') || '')
    const sizeBytes = parseInt(String(attachment.getValue('size_bytes') || '0'), 10) || 0

    if (!fileName) {
        throw new Error('Attachment has no file name: ' + attachmentSysId)
    }

    if (sizeBytes <= 0) {
        throw new Error('Attachment is empty: ' + fileName)
    }

    if (sizeBytes > MAX_ATTACHMENT_BYTES) {
        throw new Error(
            "Attachment '" +
                fileName +
                "' is " +
                sizeBytes +
                ' bytes. Maximum supported size is ' +
                MAX_ATTACHMENT_BYTES +
                ' bytes.',
        )
    }

    gs.info('[CTS OCR] Reading attachment: ' + fileName + ' bytes=' + sizeBytes)

    const raw = new GlideSysAttachment().getContentBase64(attachment)
    const base64 = cleanBase64(String(raw || ''), fileName)

    gs.info('[CTS OCR] Attachment Base64 ready. file=' + fileName + ' chars=' + base64.length)

    return {
        base64: base64,
        fileName: fileName,
        contentType: contentType || 'application/octet-stream',
        sizeBytes: sizeBytes,
    }
}

function executePost(
    endpointPath: string,
    payload: Record<string, unknown>,
    timeoutMs: number,
    customUrl?: string,
    accept?: string,
) {
    if (!endpointPath) {
        throw new Error('OCR endpoint path is empty.')
    }

    const endpoint = resolveBaseUrl(customUrl) + endpointPath

    const message = new RESTMessageV2()
    message.setHttpMethod('POST')
    message.setEndpoint(endpoint)
    message.setRequestHeader('Content-Type', 'application/json')
    message.setRequestHeader('Accept', accept || 'application/json')
    // ngrok warning bypass.
    message.setRequestHeader('ngrok-skip-browser-warning', 'true')
    message.setRequestHeader('User-Agent', 'CTS-Cheque-OCR-ServiceNow/4.0')
    message.setHttpTimeout(timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS)
    message.setRequestBody(JSON.stringify(payload))

    // NEVER log the Base64 itself — only its character count.
    const base64Chars = payload && payload.fileContentBase64 ? String(payload.fileContentBase64).length : 0

    gs.info(
        '[CTS OCR] POST ' +
            endpoint +
            ' fileName=' +
            String((payload && payload.fileName) || '') +
            ' base64Chars=' +
            base64Chars,
    )

    return message.execute()
}

function parseJsonResponse(endpointPath: string, response: any): any {
    const status = Number(response.getStatusCode())
    const body = String(response.getBody() || '')

    gs.info('[CTS OCR] HTTP ' + status + ' from ' + endpointPath)

    if (status < 200 || status >= 300) {
        throw new Error(
            'OCR service call ' + endpointPath + ' failed. HTTP ' + status + ': ' + body.substring(0, 3000),
        )
    }

    if (!body) {
        throw new Error('OCR service call ' + endpointPath + ' returned an empty response body.')
    }

    try {
        return JSON.parse(body)
    } catch (parseError) {
        throw new Error(
            'OCR service call ' + endpointPath + ' returned invalid JSON: ' + body.substring(0, 3000),
        )
    }
}

/**
 * JSON POST for the OCR endpoints that carry a cheque image.
 */
export function postJson(
    endpointPath: string,
    payload: Record<string, unknown>,
    timeoutMs: number,
    customUrl?: string,
): any {
    if (!payload || !payload.fileContentBase64) {
        gs.error('[CTS OCR] Base64 is MISSING from request.')
        throw new Error("Refusing to call " + endpointPath + ": the payload is missing 'fileContentBase64'.")
    }

    const response = executePost(
        endpointPath,
        payload,
        timeoutMs && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS,
        customUrl,
    )

    return parseJsonResponse(endpointPath, response)
}

export function normalisePageNumber(pageNumber: unknown): number {
    const page = parseInt(String(pageNumber), 10)
    if (!isFinite(page) || page < 1) {
        return 1
    }
    return page
}

export function clampScale(scale: unknown): number {
    let value = parseFloat(String(scale))
    if (!isFinite(value)) {
        value = 2.5
    }
    if (value < 0.5) {
        value = 0.5
    }
    if (value > 6) {
        value = 6
    }
    return value
}

/**
 * OCR a single cheque page.
 */
export function ocrPage(
    attachmentSysId: string,
    fileName: string,
    pageNumber: unknown,
    customUrl?: string,
): any {
    const attachment = getAttachmentBase64(attachmentSysId)
    const page = normalisePageNumber(pageNumber)

    gs.info(
        '[CTS OCR] Sending Base64 OCR request. file=' +
            attachment.fileName +
            ' page=' +
            page +
            ' bytes=' +
            attachment.sizeBytes +
            ' base64Chars=' +
            attachment.base64.length,
    )

    const result = postJson(
        '/ocr/page',
        {
            // ServiceNow must NOT send a filesystem path.
            pdfPath: '',
            fileName: fileName || attachment.fileName,
            contentType: attachment.contentType,
            fileContentBase64: attachment.base64,
            pageNumber: page,
        },
        DEFAULT_TIMEOUT_MS,
        customUrl,
    )

    if (!result || typeof result !== 'object') {
        throw new Error('OCR service returned an invalid result.')
    }

    return normalizeOcrResult(result)
}

export interface OcrBatchItem {
    attachmentSysId: string
    fileName: string
    pageNumber: unknown
}

/**
 * OCR several cheque pages in ONE call. The OCR service runs them in parallel
 * (up to `workerThreads` at a time) and answers results in request order, so
 * result[i] belongs to items[i].
 *
 * A cheque whose attachment cannot be read is not sent; its slot comes back
 * as { error } so one bad file never fails the rest of the group.
 */
export function ocrBatch(
    batchId: string,
    items: OcrBatchItem[],
    workerThreads: number,
    customUrl?: string,
): any[] {
    const results: any[] = []
    const cheques: any[] = []
    const sentIndexes: number[] = []

    for (let i = 0; i < items.length; i++) {
        try {
            const attachment = getAttachmentBase64(items[i].attachmentSysId)
            cheques.push({
                pdfPath: '',
                fileName: items[i].fileName || attachment.fileName,
                contentType: attachment.contentType,
                fileContentBase64: attachment.base64,
                pageNumber: normalisePageNumber(items[i].pageNumber),
            })
            sentIndexes.push(i)
            results.push(null)
        } catch (readError) {
            results.push({ error: String(readError && (readError as any).message ? (readError as any).message : readError) })
        }
    }

    if (cheques.length === 0) {
        return results
    }

    gs.info('[CTS OCR] Sending ' + cheques.length + ' cheque(s) to /ocr/batch. batchId=' + batchId + ' workers=' + workerThreads)

    const response = executePost(
        '/ocr/batch',
        { batch_id: batchId, worker_threads: workerThreads, cheques: cheques },
        DEFAULT_TIMEOUT_MS,
        customUrl,
    )
    const parsed = parseJsonResponse('/ocr/batch', response)
    const returned = parsed && Array.isArray(parsed.results) ? parsed.results : null

    if (!returned || returned.length !== cheques.length) {
        throw new Error(
            '/ocr/batch returned ' + (returned ? returned.length : 'no') + ' result(s) for ' + cheques.length + ' cheque(s).',
        )
    }

    // The order-preserving /ocr/batch always sends an `error` key (null on
    // success). An older OCR service returns results in finishing order, which
    // would put one cheque's fields on another — refuse it so the caller falls
    // back to one-at-a-time instead.
    for (let k = 0; k < returned.length; k++) {
        if (!returned[k] || !Object.prototype.hasOwnProperty.call(returned[k], 'error')) {
            throw new Error('OCR service /ocr/batch is an old version (results not in request order). Restart it with the updated main.py.')
        }
    }

    for (let j = 0; j < sentIndexes.length; j++) {
        const raw = returned[j]
        results[sentIndexes[j]] = raw && raw.error ? { error: String(raw.error) } : normalizeOcrResult(raw)
    }

    return results
}

export function getPageCount(attachmentSysId: string, fileName: string, customUrl?: string): number {
    const attachment = getAttachmentBase64(attachmentSysId)

    const result = postJson(
        '/pdf/page-count',
        {
            pdfPath: '',
            fileName: fileName || attachment.fileName,
            contentType: attachment.contentType,
            fileContentBase64: attachment.base64,
        },
        PAGE_COUNT_TIMEOUT_MS,
        customUrl,
    )

    const pageCount = result ? Number(result.pageCount) : NaN
    return isFinite(pageCount) && pageCount > 0 ? pageCount : 1
}

/**
 * Renders one page as a PNG and returns it as Base64.
 *
 * Uses /render/page-base64 rather than /render/page: RESTMessageV2.getBody()
 * decodes the response as text, which corrupts binary PNG bytes and left the
 * reviewer UI showing a broken image. Base64 survives the string round trip.
 */
export function renderPage(
    attachmentSysId: string,
    fileName: string,
    pageNumber: unknown,
    scale: unknown,
    customUrl?: string,
): string {
    const attachment = getAttachmentBase64(attachmentSysId)

    const result = postJson(
        '/render/page-base64',
        {
            pdfPath: '',
            fileName: fileName || attachment.fileName,
            contentType: attachment.contentType,
            fileContentBase64: attachment.base64,
            pageNumber: normalisePageNumber(pageNumber),
            scale: clampScale(scale),
        },
        DEFAULT_TIMEOUT_MS,
        customUrl,
    )

    const imageBase64 = String((result && result.imageBase64) || '')
    if (!imageBase64) {
        throw new Error('Render failed: OCR service returned no imageBase64.')
    }

    return imageBase64
}

/**
 * Same as renderPage — kept as its own export because chequeEventHandlers
 * imports it under this name.
 */
export function renderPageBase64(
    attachmentSysId: string,
    fileName: string,
    pageNumber: unknown,
    scale: unknown,
    customUrl?: string,
): string {
    return renderPage(attachmentSysId, fileName, pageNumber, scale, customUrl)
}

/**
 * Defect #7 — declared before use, and exported as a declaration rather than
 * through a trailing `module.exports` that relied on hoisting.
 */
export function ensureEnginePool(size: unknown, customUrl?: string): any {
    let poolSize = parseInt(String(size), 10)
    if (!isFinite(poolSize) || poolSize < 1) {
        poolSize = 1
    }

    const response = executePost('/pool/ensure', { size: poolSize }, POOL_TIMEOUT_MS, customUrl)
    return parseJsonResponse('/pool/ensure', response)
}

/**
 * Returns the first argument that is neither null, undefined nor empty string.
 */
export function firstDefined(...values: unknown[]): any {
    for (let i = 0; i < values.length; i++) {
        const value = values[i]
        if (value !== null && value !== undefined && value !== '') {
            return value
        }
    }
    return null
}

function toBoolean(value: unknown): boolean {
    if (value === true || value === 1) {
        return true
    }
    const text = String(value === null || value === undefined ? '' : value)
        .trim()
        .toLowerCase()
    return text === 'true' || text === '1' || text === 'yes'
}

function toReasonArray(value: unknown): string[] {
    if (value === null || value === undefined || value === '') {
        return []
    }

    if (Array.isArray(value)) {
        return value
            .map(function (entry) {
                return String(entry === null || entry === undefined ? '' : entry).trim()
            })
            .filter(function (entry) {
                return entry.length > 0
            })
    }

    return String(value)
        .split(';')
        .map(function (entry) {
            return entry.trim()
        })
        .filter(function (entry) {
            return entry.length > 0
        })
}

/**
 * The Python OCR service emits camelCase, snake_case and `*OcrConf` variants
 * depending on endpoint version. Normalise onto one shape while preserving
 * every field we do not know about.
 */
export function normalizeOcrResult(result: any): any {
    if (!result) {
        return result
    }

    const normalized: any = {}

    // Preserve unknown fields first; the canonical names below win.
    for (const key in result) {
        if (Object.prototype.hasOwnProperty.call(result, key)) {
            normalized[key] = result[key]
        }
    }

    normalized.pageNumber = firstDefined(result.pageNumber, result.page_number, 1)

    normalized.accountNumber = firstDefined(result.accountNumber, result.account_number)
    normalized.accountNumberConfidencePercent = firstDefined(
        result.accountNumberConfidencePercent,
        result.account_number_confidence_percent,
        result.accountNumberOcrConf,
        result.account_number_ocr_conf,
    )

    normalized.accountHolderName = firstDefined(result.accountHolderName, result.account_holder_name)

    const holderConfidence = firstDefined(
        result.accountHolderNameConfidencePercent,
        result.accountHolderConfidencePercent,
        result.accountHolderOcrConf,
        result.account_holder_confidence_percent,
        result.account_holder_ocr_conf,
    )
    // Mirrored so every downstream alias resolves to the same number.
    normalized.accountHolderNameConfidencePercent = holderConfidence
    normalized.accountHolderConfidencePercent = holderConfidence
    normalized.accountHolderOcrConf = holderConfidence

    normalized.chequeDate = firstDefined(result.chequeDate, result.cheque_date)
    normalized.chequeDateConfidencePercent = firstDefined(
        result.chequeDateConfidencePercent,
        result.cheque_date_confidence_percent,
        result.chequeDateOcrConf,
    )

    normalized.amountInWords = firstDefined(result.amountInWords, result.amount_in_words)
    normalized.amountInWordsConfidencePercent = firstDefined(
        result.amountInWordsConfidencePercent,
        result.amount_in_words_confidence_percent,
        result.amountInWordsOcrConf,
    )

    normalized.amountInFigures = firstDefined(result.amountInFigures, result.amount_in_figures)
    normalized.amountInFiguresConfidencePercent = firstDefined(
        result.amountInFiguresConfidencePercent,
        result.amount_in_figures_confidence_percent,
        result.amountInFiguresOcrConf,
    )

    normalized.needsReview = toBoolean(firstDefined(result.needsReview, result.needs_review, false))
    normalized.reviewReasons = toReasonArray(firstDefined(result.reviewReasons, result.review_reasons, []))

    const rawTextLines = firstDefined(result.rawTextLines, result.raw_text_lines, [])
    normalized.rawTextLines = Array.isArray(rawTextLines) ? rawTextLines : [String(rawTextLines)]

    normalized.ocrDurationMs = firstDefined(result.ocrDurationMs, result.ocr_duration_ms, 0)

    return normalized
}
