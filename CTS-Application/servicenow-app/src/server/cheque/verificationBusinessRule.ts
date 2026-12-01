import { GlideDateTime } from '@servicenow/glide'

/**
 * CTS Cheque OCR — cheque verification stamp.
 *
 * Defect #8 — this is the ONE implementation of the verification rule. When
 * `verified_account_number` is populated and has actually changed:
 *
 * - stamp `verified_at`
 * - clear `needs_review`
 *
 * The PATCH handler sets the same values explicitly, so this rule is the
 * safety net for direct record edits. Setting the same values twice is
 * harmless.
 */
export function chequeVerification(current: any, previous: any): void {
    const verified = current.getValue('verified_account_number')

    if (!verified) {
        return
    }

    const previousValue = previous ? previous.getValue('verified_account_number') : ''

    if (verified !== previousValue) {
        current.setValue('verified_at', new GlideDateTime().getValue())
        current.setValue('needs_review', false)
    }
}
