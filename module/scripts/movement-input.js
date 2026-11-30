/**
 * Movement bonus input rule: after normalising pasted text, a value is either a
 * whole number in the accepted form or it is rejected. Nothing is cut out of it.
 *
 * Normalising only changes how characters are written, never what they mean:
 * full-width characters become ASCII (NFKC), the typographic minus, hyphens and
 * dashes become "-", and a comma becomes the decimal point.
 */
export function normalizeMovementInput(value) {
    return String(value ?? "")
        .normalize("NFKC")
        .replace(/[‐-―−﹘]/g, "-")
        .replace(/,/g, ".");
}

// Accepted: an optional sign and a decimal number ("2", "-2", "0.5", ".5", "2.").
// The operator shown in the effects list may lead the number in its own mode:
// "×0.5", "x0.5" or "*0.5" for Multiply, "+2" for Add.
const NUMBER = String.raw`-?(?:\d+\.?\d*|\.\d+)`;
const ACCEPTED = {
    multiply: new RegExp(String.raw`^(?:[x×*]\s*)?${NUMBER}$`, "i"),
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
    return Number(text.replace(/^[x×*+]\s*/i, ""));
}
