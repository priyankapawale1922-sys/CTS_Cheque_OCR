/**
 * Parses OCR amount strings using the CTS / en-IN rules.
 *
 * Behaviour is a faithful port of the original `amountParser.js`:
 *
 * - every character other than `[0-9.,]` is dropped (currency symbols, `/-`)
 * - commas are grouping separators and are removed
 * - when several dots survive, the LAST one is the decimal separator
 * - leading dots (`Rs. 4500/-` -> `.4500`) and a single trailing dot are dropped
 * - a blank or non-finite result yields `null`
 */
export function parseAmount(raw: unknown): number | null {
    if (raw === null || raw === undefined || String(raw).trim() === '') {
        return null
    }

    let cleaned = String(raw).replace(/[^0-9.,]/g, '')

    // Commas are grouping separators.
    cleaned = cleaned.replace(/,/g, '')

    // If multiple dots exist, the LAST dot is the decimal separator.
    const lastDot = cleaned.lastIndexOf('.')
    if (lastDot >= 0) {
        const beforeLastDot = cleaned.substring(0, lastDot).replace(/\./g, '')
        cleaned = beforeLastDot + cleaned.substring(lastDot)
    }

    // Currency-prefix OCR debris: ".4500" must become "4500".
    while (cleaned.indexOf('.') === 0) {
        cleaned = cleaned.substring(1)
    }

    if (cleaned.length > 0 && cleaned.charAt(cleaned.length - 1) === '.') {
        cleaned = cleaned.substring(0, cleaned.length - 1)
    }

    if (cleaned === '') {
        return null
    }

    const value = Number(cleaned)
    if (!isFinite(value)) {
        return null
    }

    return value
}
