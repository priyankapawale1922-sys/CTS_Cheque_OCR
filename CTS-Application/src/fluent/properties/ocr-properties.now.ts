import '@servicenow/sdk/global'
import { Property } from '@servicenow/sdk/core'

/**
 * Runtime configuration for the CTS Cheque OCR backend.
 */

Property({
    $id: Now.ID['prop_ocr_batch_max_cheques'],
    name: 'x_2093808_cts_appl.ocr.batch.max_cheques',
    type: 'integer',
    value: 250,
    description: 'Maximum number of cheque files accepted in a single POST /cheques/process request. 0 or less means unlimited.',
})

Property({
    $id: Now.ID['prop_ocr_worker_pool_size'],
    name: 'x_2093808_cts_appl.ocr.worker.pool_size',
    type: 'integer',
    value: 4,
    description: 'Default worker_threads value reported to the UI and recorded on the batch.',
})

Property({
    $id: Now.ID['prop_ocr_worker_max_pool_size'],
    name: 'x_2093808_cts_appl.ocr.worker.max_pool_size',
    type: 'integer',
    value: 8,
    description: 'Ceiling applied to the requested worker_threads value.',
})

Property({
    $id: Now.ID['prop_ocr_service_url'],
    name: 'x_2093808_cts_appl.ocr.service_url',
    type: 'string',
    value: 'https://9fba-2409-40e6-1d-fbff-48ba-84df-56b1-712a.ngrok-free.app',
    description:
        'Base URL of the Python CTS Cheque OCR service. Precedence: request body ocr_service_url > batch row ocr_service_url > this property.',
})

Property({
    $id: Now.ID['prop_ocr_inbox_enabled'],
    name: 'x_2093808_cts_appl.ocr.inbox.enabled',
    type: 'boolean',
    value: true,
    description: 'When true, the "CTS Inbox Folder Poll" scheduled job picks up new cheque files from the OCR service inbox folder every 2 minutes.',
})

Property({
    $id: Now.ID['prop_ocr_inbox_max_files'],
    name: 'x_2093808_cts_appl.ocr.inbox.max_files_per_run',
    type: 'integer',
    value: 300,
    description: 'Most new inbox files taken into one batch per poll. Any extra files are taken by the next poll.',
})

Property({
    $id: Now.ID['prop_ocr_bridge_api_key'],
    name: 'x_2093808_cts_appl.ocr.bridge.api_key',
    type: 'string',
    value: 'Smpw1O92Cl7lCYNO4DA5AgY4QGtt2APTZ5x0WsGc2H8',
    description: 'Shared secret sent as X-Api-Key to the OCR service inbox endpoints. Must equal ocr.bridge.api-key in ocr-config.properties.',
})
