const RENOWN_TRAIT_IDS = Object.freeze([
    "glory", "honor", "wisdom", "ferocity", "cunning", "infamy", "obligation", "chie",
    "toku", "kagayaki", "humor", "succor", "valor", "harmony", "innovation", "obedience"
]);

export function resolvePCRenownTrait(advantage) {
    const system = advantage?.system;
    if (advantage?.type !== "Advantage" || system?.group !== "renown" ||
        !RENOWN_TRAIT_IDS.includes(system.id) || system.settings?.useroll === true) {
        return null;
    }

    const permanent = Number.parseInt(system.permanent, 10);
    return {value: Number.isFinite(permanent) ? permanent : 0, label: system.label};
}
