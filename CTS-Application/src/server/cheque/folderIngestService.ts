import { gs, GlideRecord, GlideDateTime, GlideSysAttachment } from '@servicenow/glide'
import { RESTMessageV2 } from '@servicenow/glide/sn_ws'
import {
    BATCH_TABLE,
    INBOX_CLAIMED,
    INBOX_COPIED,
    INBOX_COPY_FAILED,
    INBOX_FAILED,
    INBOX_FILE_TABLE,
    INBOX_INGESTED,
    OCR_OUTPUT_TABLE,
    PROP_BRIDGE_API_KEY,
    PROP_INBOX_ENABLED,
    PROP_INBOX_MAX_FILES,
    RECORD_TABLE,
    STATUS_OCR_FAILED,
    STATUS_PROCESSED,
    STATUS_PROCESSING,
} from './constants.ts'
import { resolveBaseUrl } from './ocrServiceClient.ts'
import { chequeDetailDto } from './chequeQueryService.ts'
import {
    BATCH_SOURCE_FOLDER,
    appendToBatch,
    batchExists,
    createAndQueueBatch,
    defaultWorkerThreads,
} from './chequeProcessingService.ts'

/* ------------------------------------------------------------------ *
 * Inbox folder ingest
 *
 * Employees drop cheque files into a folder on the OCR machine. ServiceNow
 * cannot reach that folder, so the OCR service exposes it (/inbox/*) and
 * this scheduled job drives everything from here:
 *
 *   every 2 min  pollInbox()        list -> keep only files not in the
 *                                   ledger -> claim -> one batch through the
 *                                   SAME path as a UI upload
 *   batch done   onBatchFinished()  copy files to the processed folder
 *                                   (originals stay) -> JSON to CTS OCR Output
 *                                   + a backup of the JSON in that folder
 * ------------------------------------------------------------------ */

// batch.storage_path = 'inbox:<batch sub-folder>' ('inbox:' for root files).
const INBOX_STORAGE_PREFIX = 'inbox:'
const BRIDGE_TIMEOUT_MS = 120000
const LIST_TIMEOUT_MS = 60000
// Ledger lookups are batched into IN queries of this many keys.
const KEY_QUERY_CHUNK = 200

function errorMessageOf(error: any): string {
    return String(error && error.message ? error.message : error)
}

function truncate(value: unknown, max: number): string {
    return String(value === null || value === undefined ? '' : value).substring(0, max)
}

/* ---------------- OCR service bridge calls ---------------- */

function bridgeCall(method: string, path: string, body: any, timeoutMs: number): any {
    const message = new RESTMessageV2()
    message.setHttpMethod(method)
    message.setEndpoint(resolveBaseUrl() + path)
    message.setRequestHeader('Accept', 'application/json')
    message.setRequestHeader('X-Api-Key', String(gs.getProperty(PROP_BRIDGE_API_KEY) || ''))
    // ngrok warning bypass, as for the OCR calls.
    message.setRequestHeader('ngrok-skip-browser-warning', 'true')
    message.setHttpTimeout(timeoutMs)
    if (body !== null) {
        message.setRequestHeader('Content-Type', 'application/json')
        message.setRequestBody(JSON.stringify(body))
    }

    const response = message.execute()
    const status = Number(response.getStatusCode())
    const text = String(response.getBody() || '')
    if (status < 200 || status >= 300) {
        throw new Error('OCR service ' + path + ' failed. HTTP ' + status + ': ' + text.substring(0, 1000))
    }
    try {
        return JSON.parse(text)
    } catch (parseError) {
        throw new Error('OCR service ' + path + ' returned invalid JSON: ' + text.substring(0, 500))
    }
}

/* ---------------- Ledger ---------------- */

/**
 * Same folder + name + size + modified time = the same file already taken.
 * The folder is part of the key because two batch folders can both hold a
 * cheque_00001.pdf.
 */
export function fileKey(file: { folder?: string; name: string; size: number; modifiedMs: number }): string {
    return (file.folder ? file.folder + '/' : '') + file.name + '|' + file.size + '|' + file.modifiedMs
}

function knownKeys(keys: string[]): { [key: string]: boolean } {
    const known: { [key: string]: boolean } = {}
    for (let i = 0; i < keys.length; i += KEY_QUERY_CHUNK) {
        const chunk = keys.slice(i, i + KEY_QUERY_CHUNK)
        const ledger = new GlideRecord(INBOX_FILE_TABLE)
        ledger.addQuery('file_key', 'IN', chunk.join(','))
        ledger.query()
        while (ledger.next()) {
            known[String(ledger.getValue('file_key'))] = true
        }
    }
    return known
}

/** Inserts the ledger row first; a failed insert means another poll got it. */
function claim(file: any, key: string): string {
    const row = new GlideRecord(INBOX_FILE_TABLE)
    row.initialize()
    row.setValue('file_key', key)
    row.setValue('folder', file.folder || '')
    row.setValue('file_name', file.name)
    row.setValue('size_bytes', file.size)
    row.setValue('modified_ms', String(file.modifiedMs))
    row.setValue('status', INBOX_CLAIMED)
    row.setValue('claimed_at', new GlideDateTime().getValue())
    return String(row.insert() || '')
}

function updateLedger(sysIds: string[], fields: { [name: string]: string }): void {
    for (let i = 0; i < sysIds.length; i++) {
        const row = new GlideRecord(INBOX_FILE_TABLE)
        if (!row.get('sys_id', sysIds[i])) {
            continue
        }
        for (const name in fields) {
            row.setValue(name, fields[name])
        }
        row.update()
    }
}

/** A batch id must be unique; a folder taken twice becomes BATCH_1, BATCH_1-2, ... */
function uniqueBatchId(base: string): string {
    let batchId = base
    let n = 2
    while (batchExists(batchId)) {
        batchId = base + '-' + n++
    }
    return batchId
}

/**
 * Batch sub-folder BATCH_1 -> batch id BATCH_1 (so the ServiceNow batch and
 * the processed folder carry the employees' own name). Files loose in the
 * inbox root -> INBOX-20261129-193012.
 */
function batchIdFor(folder: string): string {
    const cleaned = String(folder || '').replace(/[^A-Za-z0-9_\-]/g, '_').substring(0, 80)
    if (cleaned) {
        return uniqueBatchId(cleaned)
    }
    const stamp = new GlideDateTime().getValue().replace(/[^0-9]/g, '')
    return uniqueBatchId('INBOX-' + stamp.substring(0, 8) + '-' + stamp.substring(8, 14))
}

/* ---------------- Scheduled job entry point ---------------- */

export function pollInbox(): void {
    if (String(gs.getProperty(PROP_INBOX_ENABLED, 'true')) !== 'true') {
        return
    }

    let listing: any
    try {
        listing = bridgeCall('GET', '/inbox/files', null, LIST_TIMEOUT_MS)
    } catch (listError) {
        gs.error('[CTS Inbox] Could not list the inbox: ' + errorMessageOf(listError))
        return
    }
    if (!listing || !listing.exists) {
        gs.warn('[CTS Inbox] Inbox folder does not exist on the OCR machine: ' + String(listing && listing.inboxDir))
        return
    }

    const files: any[] = Array.isArray(listing.files) ? listing.files : []
    const keys: string[] = []
    for (let i = 0; i < files.length; i++) {
        keys.push(fileKey(files[i]))
    }
    const known = knownKeys(keys)

    // New files only, grouped by batch folder.
    const groups: { [folder: string]: any[] } = {}
    const order: string[] = []
    let freshCount = 0
    for (let i = 0; i < files.length; i++) {
        if (known[keys[i]]) {
            continue
        }
        const folder = String(files[i].folder || '')
        if (!groups[folder]) {
            groups[folder] = []
            order.push(folder)
        }
        groups[folder].push({ file: files[i], key: keys[i] })
        freshCount++
    }

    const settlingFolders: string[] = Array.isArray(listing.settlingFolders) ? listing.settlingFolders : []
    gs.info(
        '[CTS Inbox] ' + files.length + ' file(s) in inbox, ' + freshCount + ' new in ' + order.length +
            ' folder(s)' + (settlingFolders.length ? '; still copying in, left for next poll: ' + settlingFolders.join(', ') : ''),
    )

    // Oldest folder first; within a folder, oldest file first.
    const oldest = function (folder: string): number {
        let min = Infinity
        for (let i = 0; i < groups[folder].length; i++) {
            min = Math.min(min, Number(groups[folder][i].file.modifiedMs))
        }
        return min
    }
    order.sort(function (a, b) {
        return oldest(a) - oldest(b) || (a < b ? -1 : 1)
    })

    // One run takes at most max_files_per_run files across all folders; the
    // rest of a large folder is taken next run as BATCH_x-2.
    let budget = parseInt(String(gs.getProperty(PROP_INBOX_MAX_FILES, '300')), 10) || 300
    for (let g = 0; g < order.length && budget > 0; g++) {
        const entries = groups[order[g]]
        entries.sort(function (a, b) {
            return a.file.modifiedMs - b.file.modifiedMs || (a.file.name < b.file.name ? -1 : 1)
        })
        const taking = entries.slice(0, budget)
        budget -= taking.length
        ingestFolder(order[g], taking)
    }
}

/** Claims the files, then builds ONE batch from them via the UI-upload path. */
/**
 * The batch an inbox sub-folder already became, if any — the oldest one, so
 * a folder keeps feeding the same ServiceNow batch. Root files never merge.
 */
function existingFolderBatch(folder: string): any {
    if (!folder) {
        return null
    }
    const batch = new GlideRecord(BATCH_TABLE)
    batch.addQuery('source', BATCH_SOURCE_FOLDER)
    batch.addQuery('storage_path', INBOX_STORAGE_PREFIX + folder)
    batch.orderBy('sys_created_on')
    batch.query()
    return batch.next() ? batch : null
}

function ingestFolder(folder: string, taking: any[]): void {
    // New files in a folder that is already a batch are ADDED to that batch.
    // While it is still being OCR'd they wait (unclaimed) for the next poll,
    // so two OCR runs never work on one batch at the same time.
    const existing = existingFolderBatch(folder)
    if (existing && String(existing.getValue('status') || '') === STATUS_PROCESSING) {
        gs.info(
            '[CTS Inbox] ' + taking.length + ' new file(s) for ' + String(existing.getValue('batch_id')) +
                ' wait until that batch finishes processing.',
        )
        return
    }

    const claimed: any[] = []
    for (let i = 0; i < taking.length; i++) {
        const sysId = claim(taking[i].file, taking[i].key)
        if (sysId) {
            claimed.push({ file: taking[i].file, ledgerSysId: sysId })
        }
    }
    if (claimed.length === 0) {
        return
    }

    const batchId = existing ? String(existing.getValue('batch_id')) : batchIdFor(folder)
    const ledgerIds: string[] = []
    const cheques: any[] = []
    for (let i = 0; i < claimed.length; i++) {
        const name = String(claimed[i].file.name)
        ledgerIds.push(claimed[i].ledgerSysId)
        cheques.push({
            source_file_name: name,
            // Fetched one at a time while the batch is built, never all at once.
            load: function () {
                return bridgeCall('POST', '/inbox/file', { name: name, folder: folder }, BRIDGE_TIMEOUT_MS)
            },
        })
    }

    try {
        if (existing) {
            const appended = appendToBatch(batchId, cheques)
            updateLedger(ledgerIds, { status: INBOX_INGESTED, batch_id: batchId })
            gs.info(
                '[CTS Inbox] ' + appended.addedCount + ' new cheque(s) from folder "' + folder + '" added to batch ' +
                    batchId + ' (now ' + appended.totalCheques + ' cheques).',
            )
            // Nothing left to OCR (every new file unreadable): refresh the
            // copy + JSON now, since no OCR run will finish to trigger it.
            if (appended.failedCount >= appended.addedCount) {
                onBatchFinished(batchId)
            }
            return
        }

        const queued = createAndQueueBatch(
            batchId,
            cheques,
            defaultWorkerThreads(),
            '',
            BATCH_SOURCE_FOLDER,
            // The batch remembers its folder so the finished files are copied
            // to the matching processed sub-folder.
            INBOX_STORAGE_PREFIX + folder,
        )
        updateLedger(ledgerIds, { status: INBOX_INGESTED, batch_id: batchId })
        gs.info(
            '[CTS Inbox] Batch ' + batchId + ' queued from folder "' + (folder || '(inbox root)') + '": ' +
                queued.totalCheques + ' cheque(s), ' + queued.failedCount + ' could not be read.',
        )
    } catch (batchError) {
        // Left FAILED, not CLAIMED: the file is not retried automatically, so
        // a bad file cannot loop. Delete its ledger row to retry it.
        const message = truncate(errorMessageOf(batchError), 1000)
        updateLedger(ledgerIds, { status: INBOX_FAILED, batch_id: batchId, error_message: message })
        gs.error('[CTS Inbox] Batch ' + batchId + ' could not be created: ' + message)
    }
}

/* ---------------- Batch finished: copy + JSON ---------------- */

/**
 * Called by the OCR event handler when a batch has no open cheques left.
 * Only acts on inbox batches. Never throws — a copy or export problem is
 * recorded on the output row, it must not undo the OCR results.
 */
export function onBatchFinished(batchId: string): void {
    try {
        const batch = new GlideRecord(BATCH_TABLE)
        if (!batch.get('batch_id', batchId) || String(batch.getValue('source') || '') !== BATCH_SOURCE_FOLDER) {
            return
        }

        const storagePath = String(batch.getValue('storage_path') || '')
        const folder = storagePath.indexOf(INBOX_STORAGE_PREFIX) === 0 ? storagePath.substring(INBOX_STORAGE_PREFIX.length) : ''

        const names: string[] = []
        const cheques: any[] = []
        let processed = 0
        let failed = 0
        const records = new GlideRecord(RECORD_TABLE)
        records.addQuery('batch_id', batchId)
        records.orderBy('sys_created_on')
        records.orderBy('cheque_id')
        records.query()
        while (records.next()) {
            const name = String(records.getValue('source_file_name') || '')
            if (name && names.indexOf(name) === -1) {
                names.push(name)
            }
            const status = String(records.getValue('status') || '')
            if (status === STATUS_PROCESSED) processed++
            if (status === STATUS_OCR_FAILED) failed++
            cheques.push(chequeDetailDto(records))
        }

        // 1. Backup copy of the processed files. Originals are untouched.
        let copied = 0
        let processedDir = ''
        let copyError = ''
        try {
            const copy = bridgeCall(
                'POST',
                '/inbox/copy-processed',
                { batchId: batchId, folder: folder, names: names },
                BRIDGE_TIMEOUT_MS,
            )
            processedDir = String(copy.processedDir || '')
            copied = Number(copy.copied) || 0
            markCopied(batchId, copy.results || [])
        } catch (error) {
            copyError = errorMessageOf(error)
            gs.error('[CTS Inbox] Copy to processed folder failed for ' + batchId + ': ' + copyError)
        }

        // 2. The JSON shared with employees: every cheque of the batch.
        const completedAt = String(batch.getValue('completed_at') || new GlideDateTime().getValue())
        const output = {
            batchId: batchId,
            source: 'INBOX_FOLDER',
            inboxFolder: folder,
            processedDir: processedDir,
            submittedAt: String(batch.getValue('submitted_at') || ''),
            completedAt: completedAt,
            totalCheques: cheques.length,
            processedCount: processed,
            failedCount: failed,
            cheques: cheques,
        }

        const json = JSON.stringify(output, null, 2)

        // 3. Backup of the same JSON beside the processed cheques on the OCR
        //    machine: <Processed_Files>/<folder>/<batchId>.json.
        let jsonBackupError = ''
        try {
            bridgeCall('POST', '/inbox/save-json', { batchId: batchId, folder: folder, content: json }, BRIDGE_TIMEOUT_MS)
        } catch (error) {
            jsonBackupError = errorMessageOf(error)
            gs.error('[CTS Inbox] JSON backup to the OCR machine failed for ' + batchId + ': ' + jsonBackupError)
        }

        const problems: string[] = []
        if (copyError) problems.push('Copy failed: ' + copyError)
        if (jsonBackupError) problems.push('JSON backup failed: ' + jsonBackupError)

        // One output row per batch: a batch that grew is updated in place.
        const row = new GlideRecord(OCR_OUTPUT_TABLE)
        row.addQuery('batch_id', batchId)
        row.query()
        const isUpdate = row.next()
        if (!isUpdate) {
            row.initialize()
        }
        row.setValue('batch_id', batchId)
        row.setValue('json_file_name', batchId + '.json')
        row.setValue('total_cheques', cheques.length)
        row.setValue('processed_count', processed)
        row.setValue('failed_count', failed)
        row.setValue('copied_count', copied)
        row.setValue('inbox_dir', folder)
        row.setValue('processed_dir', processedDir)
        row.setValue('completed_at', completedAt)
        row.setValue('error_message', truncate(problems.join(' | '), 1000))
        let rowSysId = ''
        if (isUpdate) {
            row.update()
            rowSysId = String(row.getUniqueValue())
        } else {
            rowSysId = String(row.insert() || '')
        }

        const saved = new GlideRecord(OCR_OUTPUT_TABLE)
        if (rowSysId && saved.get('sys_id', rowSysId)) {
            removeAttachments(OCR_OUTPUT_TABLE, rowSysId)   // the old, smaller JSON
            new GlideSysAttachment().write(saved, batchId + '.json', 'application/json', json)
        }

        gs.info(
            '[CTS Inbox] Batch ' + batchId + ' finished: JSON saved (' + cheques.length + ' cheques), ' +
                copied + '/' + names.length + ' file(s) copied to ' + (processedDir || '(copy failed)') +
                (jsonBackupError ? ', JSON backup FAILED' : ', JSON backup saved there too'),
        )
    } catch (error) {
        gs.error('[CTS Inbox] Finishing ' + batchId + ' failed: ' + errorMessageOf(error))
    }
}

function removeAttachments(table: string, recordSysId: string): void {
    const attachments = new GlideRecord('sys_attachment')
    attachments.addQuery('table_name', table)
    attachments.addQuery('table_sys_id', recordSysId)
    attachments.query()
    while (attachments.next()) {
        new GlideSysAttachment().deleteAttachment(String(attachments.getUniqueValue()))
    }
}

function markCopied(batchId: string, results: any[]): void {
    const byName: { [name: string]: any } = {}
    for (let i = 0; i < results.length; i++) {
        byName[String(results[i].name)] = results[i]
    }
    const ledger = new GlideRecord(INBOX_FILE_TABLE)
    ledger.addQuery('batch_id', batchId)
    ledger.query()
    while (ledger.next()) {
        const result = byName[String(ledger.getValue('file_name'))]
        if (!result) {
            continue
        }
        ledger.setValue('status', result.copied ? INBOX_COPIED : INBOX_COPY_FAILED)
        ledger.setValue('error_message', result.copied ? '' : truncate(result.error, 1000))
        ledger.update()
    }
}
