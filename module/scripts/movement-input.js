/**
 * Cleans a movement bonus value as it is typed: keeps digits, one decimal point
 * and a single leading minus, and turns a comma into a dot.
 * @param {string} value - Raw input value
 * @returns {string} Cleaned value
 */
export function cleanMovementInput(value) {
    const raw = String(value ?? "");
    const sign = raw.trimStart().startsWith("-") ? "-" : "";
    const [whole, ...fraction] = raw.replace(/,/g, ".").replace(/[^0-9.]/g, "").split(".");
    return sign + whole + (fraction.length ? "." + fraction.join("") : "");
}
