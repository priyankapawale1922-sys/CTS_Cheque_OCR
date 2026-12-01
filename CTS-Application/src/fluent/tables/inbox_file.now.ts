import '@servicenow/sdk/global'
import { Table, StringColumn, IntegerColumn, ChoiceColumn, DateTimeColumn } from '@servicenow/sdk/core'

/**
 * CTS Inbox File — the ledger of every file the scheduled job has taken from
 * the inbox folder. A file is "new" only if its key (batch folder + name +
 * size + modified time) is not in here, which is what stops a file being processed twice
 * even though the originals stay in the inbox forever.
 *
 * The unique index on file_key is also the claim: a poll inserts its rows
 * before fetching anything, so two overlapping polls cannot take one file.
 * Delete a FAILED row to have that file picked up again.
 */
export const x_2093808_cts_appl_inbox_file = Table({
    name: 'x_2093808_cts_appl_inbox_file',
    label: 'CTS Inbox File',
    display: 'file_name',
    allowWebServiceAccess: true,
    audit: false,
    index: [{ name: 'file_key', unique: true, element: 'file_key' }],
    schema: {
        file_key: StringColumn({ label: 'File Key', maxLength: 400, mandatory: true }),
        // Batch sub-folder the file sits in ("" when loose in the inbox root).
        folder: StringColumn({ label: 'Batch Folder', maxLength: 255 }),
        file_name: StringColumn({ label: 'File Name', maxLength: 255 }),
        size_bytes: IntegerColumn({ label: 'Size (bytes)' }),
        // Epoch milliseconds overflow an integer column, so kept as text.
        modified_ms: StringColumn({ label: 'Modified (epoch ms)', maxLength: 20 }),
        batch_id: StringColumn({ label: 'Batch ID', maxLength: 100 }),
        status: ChoiceColumn({
            label: 'Status',
            maxLength: 40,
            default: 'CLAIMED',
            dropdown: 'dropdown_without_none',
            choices: {
                CLAIMED: 'Claimed',
                INGESTED: 'Ingested',
                FAILED: 'Failed',
                COPIED: 'Copied to processed folder',
                COPY_FAILED: 'Copy failed',
            },
        }),
        claimed_at: DateTimeColumn({ label: 'Claimed At' }),
        error_message: StringColumn({ label: 'Error Message', maxLength: 1000 }),
    },
})
