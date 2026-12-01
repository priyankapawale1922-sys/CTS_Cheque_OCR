import '@servicenow/sdk/global'
import { Record, ScriptAction } from '@servicenow/sdk/core'
import { onProcessBatch } from '../../server/cheque/chequeEventHandlers'

/**
 * x_2093808_cts_appl.process_batch — fired by the Scripted REST API after a
 * batch has been accepted, so OCR runs in the background.
 *
 *   parm1 = batchId
 *   parm2 = workerThreads
 *
 * Defect #10 — there is no parm3/5th argument. The OCR service URL lives on
 * the batch row's ocr_service_url column.
 */
export const evt_process_batch = Record({
    $id: Now.ID['evt_process_batch'],
    table: 'sysevent_register',
    data: {
        suffix: 'process_batch',
        event_name: 'x_2093808_cts_appl.process_batch',
        description: 'Fired when a cheque batch is accepted and needs background OCR processing.',
        table: 'x_2093808_cts_appl_batch',
        fired_by: 'Scripted REST API: chequeOcrAPI POST /cheques/process',
        priority: 100,
    },
})

ScriptAction({
    $id: Now.ID['sa_process_batch'],
    name: 'CTS Process Cheque Batch',
    eventName: 'x_2093808_cts_appl.process_batch',
    active: true,
    order: 100,
    description: 'Runs OCR over every PENDING cheque record in the batch, worker_threads cheques at a time.',
    script: onProcessBatch,
})
