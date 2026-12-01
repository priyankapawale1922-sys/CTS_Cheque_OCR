import '@servicenow/sdk/global'
import { Table, StringColumn, IntegerColumn, DateTimeColumn } from '@servicenow/sdk/core'

/**
 * CTS OCR Output — the "folder" of JSON results shared with employees.
 * One row per inbox batch; the full per-cheque JSON is the row's attachment
 * (<batch id>.json). Too large for a field at 250-300 cheques a batch.
 */
export const x_2093808_cts_appl_ocr_output = Table({
    name: 'x_2093808_cts_appl_ocr_output',
    label: 'CTS OCR Output',
    display: 'batch_id',
    allowWebServiceAccess: true,
    audit: false,
    index: [{ name: 'batch_id', unique: false, element: 'batch_id' }],
    schema: {
        batch_id: StringColumn({ label: 'Batch ID', maxLength: 100 }),
        json_file_name: StringColumn({ label: 'JSON File', maxLength: 255 }),
        total_cheques: IntegerColumn({ label: 'Total Cheques' }),
        processed_count: IntegerColumn({ label: 'Processed' }),
        failed_count: IntegerColumn({ label: 'Failed' }),
        copied_count: IntegerColumn({ label: 'Copied To Processed Folder' }),
        // The batch sub-folder in the inbox this batch came from.
        inbox_dir: StringColumn({ label: 'Batch Folder', maxLength: 500 }),
        processed_dir: StringColumn({ label: 'Processed Folder', maxLength: 500 }),
        completed_at: DateTimeColumn({ label: 'Completed At' }),
        error_message: StringColumn({ label: 'Error Message', maxLength: 1000 }),
    },
})
