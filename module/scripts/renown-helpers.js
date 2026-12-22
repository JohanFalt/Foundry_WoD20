// Rank shares the Renown group in the Advantages pack.
export function isRenownTrack(item) {
    return item?.type === "Advantage" && item.system?.group === "renown" &&
        typeof item.system.id === "string" && item.system.id.trim() !== "" && item.system.id !== "rank";
}

/** Renown without a standalone roll contributes its permanent rating. */
export function resolvePCRenownTrait(advantage) {
    if (!isRenownTrack(advantage) || advantage.system.settings?.useroll === true) return null;

    const permanent = Number.parseInt(advantage.system.permanent, 10);
    return {value: Number.isFinite(permanent) ? permanent : 0, label: advantage.system.label};
}
