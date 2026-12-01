/**
 * Shared constants for the CTS Cheque OCR backend.
 *
 * `BATCH_TABLE` / `RECORD_TABLE` are deliberately typed as `string` so the
 * GlideRecord generic resolves to the permissive overload.
 */
export const BATCH_TABLE: string = 'x_2093808_cts_appl_batch'
export const RECORD_TABLE: string = 'x_2093808_cts_appl_record'
export const ATTACHMENT_TABLE: string = 'sys_attachment'

export const PROCESS_BATCH_EVENT = 'x_2093808_cts_appl.process_batch'

export const PROP_MAX_CHEQUES = 'x_2093808_cts_appl.ocr.batch.max_cheques'
export const PROP_POOL_SIZE = 'x_2093808_cts_appl.ocr.worker.pool_size'
export const PROP_MAX_POOL_SIZE = 'x_2093808_cts_appl.ocr.worker.max_pool_size'
export const PROP_OCR_SERVICE_URL = 'x_2093808_cts_appl.ocr.service_url'

/**
 * Defect #4 — every server-built URL resolves against this single base path,
 * which is the real base URI of this scope's Scripted REST API.
 */
export const API_BASE_PATH = '/api/x_2093808_cts_appl/cheque_ocr/cheques'

export const ACCEPTED_EXTENSIONS: string[] = [
    '.pdf',
    '.png',
    '.jpg',
    '.jpeg',
    '.tif',
    '.tiff',
    '.bmp',
]

export const STATUS_PENDING = 'PENDING'
export const STATUS_PROCESSING = 'PROCESSING'
export const STATUS_PROCESSED = 'PROCESSED'
export const STATUS_OCR_FAILED = 'OCR_FAILED'
export const STATUS_COMPLETED = 'COMPLETED'

export const WORKER_THREAD_NAME = 'servicenow-bg-event'

/* Inbox folder ingest (ServiceNow scheduled job, every 2 minutes) */
export const INBOX_FILE_TABLE: string = 'x_2093808_cts_appl_inbox_file'
export const OCR_OUTPUT_TABLE: string = 'x_2093808_cts_appl_ocr_output'

export const PROP_INBOX_ENABLED = 'x_2093808_cts_appl.ocr.inbox.enabled'
export const PROP_INBOX_MAX_FILES = 'x_2093808_cts_appl.ocr.inbox.max_files_per_run'
export const PROP_BRIDGE_API_KEY = 'x_2093808_cts_appl.ocr.bridge.api_key'

export const INBOX_CLAIMED = 'CLAIMED'
export const INBOX_INGESTED = 'INGESTED'
export const INBOX_FAILED = 'FAILED'
export const INBOX_COPIED = 'COPIED'
export const INBOX_COPY_FAILED = 'COPY_FAILED'
