import '@servicenow/sdk/global'
import {
    Table,
    Form,
    default_view,
    StringColumn,
    IntegerColumn,
    ChoiceColumn,
    DateTimeColumn,
    DecimalColumn,
} from '@servicenow/sdk/core'

/**
 * CTS Cheque Batch — one row per submitted batch of cheque files.
 */
export const x_2093808_cts_appl_batch = Table({
    name: 'x_2093808_cts_appl_batch',
    label: 'CTS Cheque Batch',
    display: 'batch_id',
    allowWebServiceAccess: true,
    audit: false,
    index: [{ name: 'batch_id', unique: true, element: 'batch_id' }],
    schema: {
        batch_id: StringColumn({ label: 'Batch ID', maxLength: 100, mandatory: true }),
        source_file_name: StringColumn({ label: 'Source File Name', maxLength: 255 }),
        storage_path: StringColumn({ label: 'Storage Path', maxLength: 500 }),
        total_files: IntegerColumn({ label: 'Total Files', default: 0 }),
        total_cheques: IntegerColumn({ label: 'Total Cheques', default: 0 }),
        processed_count: IntegerColumn({ label: 'Processed Count', default: 0 }),
        failed_count: IntegerColumn({ label: 'Failed Count', default: 0 }),
        worker_threads: IntegerColumn({ label: 'Worker Threads', default: 4 }),
        status: ChoiceColumn({
            label: 'Status',
            maxLength: 40,
            default: 'PROCESSING',
            dropdown: 'dropdown_without_none',
            choices: {
                PROCESSING: 'Processing',
                COMPLETED: 'Completed',
            },
        }),
        submitted_at: DateTimeColumn({ label: 'Submitted At' }),
        completed_at: DateTimeColumn({ label: 'Completed At' }),
        processing_time_seconds: DecimalColumn({ label: 'Processing Time (s)' }),
        // Plain decimal: the code does float arithmetic on this value.
        total_amount_in_figures: DecimalColumn({ label: 'Total Amount In Figures' }),
        ocr_service_url: StringColumn({ label: 'OCR Service URL', maxLength: 1024 }),
        error_message: StringColumn({ label: 'Error Message', maxLength: 1000 }),
        // Where the batch came from: uploaded in the UI, or taken from the
        // inbox folder by the scheduled job (which also copies + exports JSON).
        source: ChoiceColumn({
            label: 'Source',
            maxLength: 40,
            default: 'UI',
            dropdown: 'dropdown_without_none',
            choices: {
                UI: 'UI upload',
                FOLDER: 'Inbox folder',
            },
        }),
    },
})

Form({
    table: 'x_2093808_cts_appl_batch',
    view: default_view,
    sections: [
        {
            caption: 'CTS Cheque Batch',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'batch_id', type: 'table_field' },
                        { field: 'status', type: 'table_field' },
                        { field: 'source', type: 'table_field' },
                        { field: 'total_files', type: 'table_field' },
                        { field: 'total_cheques', type: 'table_field' },
                        { field: 'processed_count', type: 'table_field' },
                        { field: 'failed_count', type: 'table_field' },
                        { field: 'worker_threads', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'submitted_at', type: 'table_field' },
                        { field: 'completed_at', type: 'table_field' },
                        { field: 'processing_time_seconds', type: 'table_field' },
                        { field: 'total_amount_in_figures', type: 'table_field' },
                        { field: 'storage_path', type: 'table_field' },
                        { field: 'ocr_service_url', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'source_file_name', type: 'table_field' },
                        { field: 'error_message', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
