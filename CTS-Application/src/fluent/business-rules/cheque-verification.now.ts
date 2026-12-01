import '@servicenow/sdk/global'
import { BusinessRule } from '@servicenow/sdk/core'
import { chequeVerification } from '../../server/cheque/verificationBusinessRule'

/**
 * Defect #8 — the verification logic exists exactly once, here, as a before
 * update rule on the cheque record table.
 */
export const br_cheque_verification = BusinessRule({
    $id: Now.ID['br_cheque_verification'],
    name: 'CTS Cheque Verification',
    table: 'x_2093808_cts_appl_record',
    when: 'before',
    action: ['update'],
    active: true,
    order: 100,
    filterCondition: 'verified_account_numberVALCHANGES^verified_account_numberISNOTEMPTY^EQ',
    description:
        'Stamps verified_at and clears needs_review whenever verified_account_number is populated and changes.',
    script: chequeVerification,
})
