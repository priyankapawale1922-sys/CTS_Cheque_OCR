import '@servicenow/sdk/global'
import { UiPage } from '@servicenow/sdk/core'
import page from '../../client/index.html'

/**
 * CTS Cheque OCR reviewer UI — the React app under src/client.
 */
export const ui_page_cheque_ocr = UiPage({
    $id: Now.ID['ui_page_cheque_ocr'],
    endpoint: 'x_2093808_cts_appl_cheque_ocr.do',
    description: 'CTS Cheque OCR batch processing and verification workspace.',
    html: page,
    direct: true,
})
