const RENOWN_TRAIT_IDS = Object.freeze([
    "glory", "honor", "wisdom", "ferocity", "cunning", "infamy", "obligation", "chie",
    "toku", "kagayaki", "humor", "succor", "valor", "harmony", "innovation", "obedience"
]);

// Rank shares the Renown group in the Advantages pack.
export function isRenownTrack(item) {
    return item?.type === "Advantage" && item.system?.group === "renown" &&
        typeof item.system.id === "string" && item.system.id.trim() !== "" && item.system.id !== "rank";
}

export function resolvePCRenownTrait(advantage, powerType) {
    const system = advantage?.system;
    if (!isRenownTrack(advantage)) return null;
    if (powerType !== "wod.types.gift" && (!RENOWN_TRAIT_IDS.includes(system.id) || system.settings?.useroll === true)) {
        return null;
    }

    const permanent = Number.parseInt(system.permanent, 10);
    return {value: Number.isFinite(permanent) ? permanent : 0, label: system.label};
}
