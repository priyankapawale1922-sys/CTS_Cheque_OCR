import '@servicenow/sdk/global'
import { RestApi } from '@servicenow/sdk/core'
import { getConfig, processBatch } from '../../server/cheque/chequeProcessingService'
import {
    batchDetail,
    cheque,
    listBatches,
    originalFile,
    renderImage,
    verify,
} from '../../server/cheque/chequeQueryService'

/**
 * chequeOcrAPI — base URI /api/x_2093808_cts_appl/cheque_ocr (not versioned).
 *
 * Route paths mirror src/client/api/client.ts exactly.
 */
export const api_cheque_ocr = RestApi({
    $id: Now.ID['api_cheque_ocr'],
    name: 'chequeOcrAPI',
    serviceId: 'cheque_ocr',
    active: true,
    consumes: 'application/json',
    produces: 'application/json',
    shortDescription: 'CTS Cheque OCR backend consumed by the x_2093808_cts_appl_cheque_ocr UI Page.',
    routes: [
        {
            $id: Now.ID['route_cheques_config'],
            name: 'getConfig',
            method: 'GET',
            path: '/cheques/config',
            active: true,
            shortDescription: 'UI configuration: worker thread defaults, max cheques, accepted extensions.',
            script: getConfig,
        },
        {
            $id: Now.ID['route_cheques_batches'],
            name: 'listBatches',
            method: 'GET',
            path: '/cheques/batches',
            active: true,
            shortDescription: 'All cheque batches, newest first.',
            script: listBatches,
        },
        {
            $id: Now.ID['route_cheques_batch_detail'],
            name: 'getBatch',
            method: 'GET',
            path: '/cheques/batches/{batch_id}',
            active: true,
            shortDescription: 'One batch plus every cheque it contains.',
            script: batchDetail,
        },
        {
            $id: Now.ID['route_cheques_cheque'],
            name: 'getCheque',
            method: 'GET',
            path: '/cheques/batches/{batch_id}/cheques/{cheque_id}',
            active: true,
            shortDescription: 'One cheque record.',
            script: cheque,
        },
        {
            $id: Now.ID['route_cheques_verify'],
            name: 'verifyCheque',
            method: 'PATCH',
            path: '/cheques/batches/{batch_id}/cheques/{cheque_id}',
            active: true,
            shortDescription: 'Records the operator-confirmed account number.',
            requestExample: '{ "verifiedAccountNumber": "1234567890" }',
            script: verify,
        },
        {
            $id: Now.ID['route_cheques_image'],
            name: 'getChequeImage',
            method: 'GET',
            path: '/cheques/batches/{batch_id}/cheques/{cheque_id}/image',
            active: true,
            produces: 'application/json',
            shortDescription:
                'Rendered PNG of the cheque page as Base64 JSON { contentType, fileName, base64 }, falling back to the original file.',
            parameters: [
                {
                    $id: Now.ID['param_cheques_image_scale'],
                    name: 'scale',
                    exampleValue: '2.5',
                    required: false,
                    shortDescription: 'Render scale between 0.5 and 6. Defaults to 2.5.',
                },
            ],
            script: renderImage,
        },
        {
            $id: Now.ID['route_cheques_file'],
            name: 'getChequeFile',
            method: 'GET',
            path: '/cheques/batches/{batch_id}/cheques/{cheque_id}/file',
            active: true,
            produces: 'application/octet-stream',
            shortDescription: 'Streams the original uploaded attachment.',
            script: originalFile,
        },
        {
            $id: Now.ID['route_cheques_process'],
            name: 'processBatch',
            method: 'POST',
            path: '/cheques/process',
            active: true,
            shortDescription: 'Accepts a batch of cheque files for background OCR, or returns batch status.',
            requestExample:
                '{ "batch_id": "BATCH-001", "worker_threads": 4, "cheques": [{ "source_file_name": "cheque.pdf", "file_content_base64": "..." }] }',
            script: processBatch,
        },
    ],
})
