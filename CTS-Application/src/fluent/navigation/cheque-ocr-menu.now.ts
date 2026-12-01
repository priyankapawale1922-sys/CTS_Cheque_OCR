import '@servicenow/sdk/global'
import { ApplicationMenu, Record } from '@servicenow/sdk/core'

/**
 * Application navigator entry for the CTS Cheque OCR application.
 */
export const menu_cheque_ocr = ApplicationMenu({
    $id: Now.ID['menu_cheque_ocr'],
    title: 'CTS Cheque OCR',
    hint: 'Cheque Truncation System OCR processing and verification',
    description: 'Submit cheque batches for OCR and verify the extracted account numbers.',
    roles: ['admin'],
    active: true,
    order: 100,
})

Record({
    $id: Now.ID['mod_cheque_ocr_app'],
    table: 'sys_app_module',
    data: {
        title: 'Cheque OCR Workspace',
        application: menu_cheque_ocr,
        link_type: 'DIRECT',
        query: 'x_2093808_cts_appl_cheque_ocr.do',
        hint: 'Open the CTS Cheque OCR workspace',
        active: true,
        order: 100,
    },
})

Record({
    $id: Now.ID['mod_cheque_batches'],
    table: 'sys_app_module',
    data: {
        title: 'Cheque Batches',
        application: menu_cheque_ocr,
        link_type: 'LIST',
        name: 'x_2093808_cts_appl_batch',
        hint: 'All submitted cheque batches',
        active: true,
        order: 200,
    },
})

Record({
    $id: Now.ID['mod_cheque_records'],
    table: 'sys_app_module',
    data: {
        title: 'Cheque Records',
        application: menu_cheque_ocr,
        link_type: 'LIST',
        name: 'x_2093808_cts_appl_record',
        hint: 'All individual cheque records',
        active: true,
        order: 300,
    },
})

Record({
    $id: Now.ID['mod_ocr_output'],
    table: 'sys_app_module',
    data: {
        title: 'OCR Output (JSON)',
        application: menu_cheque_ocr,
        link_type: 'LIST',
        name: 'x_2093808_cts_appl_ocr_output',
        hint: 'Per-batch JSON results of inbox folder batches — open a row and download the attached JSON',
        active: true,
        order: 400,
    },
})

Record({
    $id: Now.ID['mod_inbox_files'],
    table: 'sys_app_module',
    data: {
        title: 'Inbox Files',
        application: menu_cheque_ocr,
        link_type: 'LIST',
        name: 'x_2093808_cts_appl_inbox_file',
        hint: 'Every file taken from the inbox folder and whether it was copied to the processed folder',
        active: true,
        order: 500,
    },
})
