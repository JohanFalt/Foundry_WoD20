/**
 * Movement bonus input rule: after normalising pasted text, a value is either a
 * whole number in the accepted form or it is rejected. Nothing is cut out of it.
 *
 * Normalising is a short explicit list of rewrites, not general Unicode folding
 * (NFKC would turn a pasted "2²" into 22 or "①" into 1):
 * - full-width digits, point, comma, plus, asterisk and x become ASCII;
 * - the typographic minus, hyphens, dashes and small/full-width hyphen-minus become "-";
 * - a comma becomes the decimal point.
 * Every other character reaches validation unchanged and is rejected there.
 */
const FULL_WIDTH = /[＊＋，．０-９Ｘｘ]/g;
const MINUS_SIGNS = /[‐-―−﹘﹣－]/g;

export function normalizeMovementInput(value) {
    return String(value ?? "")
        .replace(FULL_WIDTH, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
        .replace(MINUS_SIGNS, "-")
        .replace(/,/g, ".");
}

// Accepted: an optional sign and a decimal number ("2", "-2", "0.5", ".5", "2.").
// The operator shown in the effects list may lead the number in its own mode:
// "×0.5", "x0.5" or "*0.5" for Multiply, "+2" for Add.
const NUMBER = String.raw`-?(?:\d+\.?\d*|\.\d+)`;
const ACCEPTED = {
    multiply: new RegExp(String.raw`^(?:[x\u00D7*]\s*)?${NUMBER}$`, "i"),
    add: new RegExp(String.raw`^(?:\+\s*)?${NUMBER}$`)
};

/**
 * @param {string} value - Raw input value
 * @param {string} mode - "multiply" (default) or "add"
 * @returns {number|null} The number, 0 for an empty field, or null when the input is rejected
 */
export function parseMovementInput(value, mode = "multiply") {
    const text = normalizeMovementInput(value).trim();
    if (text === "") return 0;
    const pattern = ACCEPTED[mode === "add" ? "add" : "multiply"];
    if (!pattern.test(text)) return null;
    return Number(text.replace(/^[x\u00D7*+]\s*/i, ""));
}
