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
    BooleanColumn,
    ReferenceColumn,
} from '@servicenow/sdk/core'

/**
 * CTS Cheque Record — one row per cheque page inside a batch.
 */
export const x_2093808_cts_appl_record = Table({
    name: 'x_2093808_cts_appl_record',
    label: 'CTS Cheque Record',
    display: 'cheque_id',
    allowWebServiceAccess: true,
    audit: false,
    index: [{ name: 'batch_cheque', unique: false, element: ['batch_id', 'cheque_id'] }],
    schema: {
        batch_id: StringColumn({ label: 'Batch ID', maxLength: 100 }),
        cheque_id: StringColumn({ label: 'Cheque ID', maxLength: 100 }),
        source_file_name: StringColumn({ label: 'Source File Name', maxLength: 255 }),
        page_number: IntegerColumn({ label: 'Page Number', default: 1 }),
        status: ChoiceColumn({
            label: 'Status',
            maxLength: 40,
            default: 'PENDING',
            dropdown: 'dropdown_without_none',
            choices: {
                PENDING: 'Pending',
                PROCESSING: 'Processing',
                PROCESSED: 'Processed',
                OCR_FAILED: 'OCR Failed',
            },
        }),
        account_number: StringColumn({ label: 'Account Number' }),
        account_number_confidence_percent: DecimalColumn({ label: 'Account Number Confidence %' }),
        account_holder_name: StringColumn({ label: 'Account Holder Name' }),
        account_holder_confidence_percent: DecimalColumn({ label: 'Account Holder Confidence %' }),
        cheque_date: StringColumn({ label: 'Cheque Date' }),
        cheque_date_confidence_percent: DecimalColumn({ label: 'Cheque Date Confidence %' }),
        amount_in_words: StringColumn({ label: 'Amount In Words', maxLength: 500 }),
        amount_in_words_confidence_percent: DecimalColumn({ label: 'Amount In Words Confidence %' }),
        amount_in_figures: DecimalColumn({ label: 'Amount In Figures' }),
        amount_in_figures_confidence_percent: DecimalColumn({ label: 'Amount In Figures Confidence %' }),
        needs_review: BooleanColumn({ label: 'Needs Review', default: false }),
        review_reasons: StringColumn({ label: 'Review Reasons', maxLength: 1000 }),
        verified_account_number: StringColumn({ label: 'Verified Account Number' }),
        verified_by: ReferenceColumn({ label: 'Verified By', referenceTable: 'sys_user' }),
        verified_at: DateTimeColumn({ label: 'Verified At' }),
        worker_thread_name: StringColumn({ label: 'Worker Thread Name' }),
        ocr_duration_ms: IntegerColumn({ label: 'OCR Duration (ms)' }),
        error_message: StringColumn({ label: 'Error Message', maxLength: 1000 }),
        attachment_sys_id: StringColumn({ label: 'Attachment Sys ID', maxLength: 32 }),
        ocr_start_time: DateTimeColumn({ label: 'OCR Start Time' }),
        ocr_end_time: DateTimeColumn({ label: 'OCR End Time' }),
    },
})

Form({
    table: 'x_2093808_cts_appl_record',
    view: default_view,
    sections: [
        {
            caption: 'CTS Cheque Record',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'batch_id', type: 'table_field' },
                        { field: 'cheque_id', type: 'table_field' },
                        { field: 'source_file_name', type: 'table_field' },
                        { field: 'page_number', type: 'table_field' },
                        { field: 'status', type: 'table_field' },
                        { field: 'account_number', type: 'table_field' },
                        { field: 'account_number_confidence_percent', type: 'table_field' },
                        { field: 'account_holder_name', type: 'table_field' },
                        { field: 'account_holder_confidence_percent', type: 'table_field' },
                        { field: 'cheque_date', type: 'table_field' },
                        { field: 'cheque_date_confidence_percent', type: 'table_field' },
                        { field: 'amount_in_figures', type: 'table_field' },
                        { field: 'amount_in_figures_confidence_percent', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'amount_in_words_confidence_percent', type: 'table_field' },
                        { field: 'needs_review', type: 'table_field' },
                        { field: 'verified_account_number', type: 'table_field' },
                        { field: 'verified_by', type: 'table_field' },
                        { field: 'verified_at', type: 'table_field' },
                        { field: 'worker_thread_name', type: 'table_field' },
                        { field: 'attachment_sys_id', type: 'table_field' },
                        { field: 'ocr_start_time', type: 'table_field' },
                        { field: 'ocr_end_time', type: 'table_field' },
                        { field: 'ocr_duration_ms', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'amount_in_words', type: 'table_field' },
                        { field: 'review_reasons', type: 'table_field' },
                        { field: 'error_message', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
