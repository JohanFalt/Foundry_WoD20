/**
 * Cleans a movement bonus value as it is typed: keeps digits, one decimal point
 * and a single leading minus, and turns a comma into a dot. Text pasted from
 * documents is normalised first: full-width characters become ASCII and the
 * typographic minus, hyphens and dashes become "-", so a pasted "−2" stays negative.
 * @param {string} value - Raw input value
 * @returns {string} Cleaned value
 */
export function cleanMovementInput(value) {
    const raw = String(value ?? "").normalize("NFKC").replace(/[\u2010-\u2015\u2212\uFE58]/g, "-");
    const sign = raw.trimStart().startsWith("-") ? "-" : "";
    const [whole, ...fraction] = raw.replace(/,/g, ".").replace(/[^0-9.]/g, "").split(".");
    return sign + whole + (fraction.length ? "." + fraction.join("") : "");
}
