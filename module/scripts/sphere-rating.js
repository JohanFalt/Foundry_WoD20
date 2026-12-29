import { isEntryActive } from "./bonus-rating.js";

export function hasSpheres(actor) {
    return actor?.items?.some(item => item.type === "Sphere") ?? false;
}

// Magick is limited by Arete, and by permanent Willpower when that is lower (M20 p. 329).
// A missing Arete or Willpower Advantage sets no limit.
export function magickCap(actor) {
    const arete = actor.api.getAdvantage("arete");
    if (!arete) return Infinity;
    const willpower = actor.api.getAdvantage("willpower");
    return Math.min(arete.system?.permanent ?? 0, willpower ? willpower.system?.permanent ?? 0 : Infinity);
}

/** The dice a PC rolls for Arete, before modifiers and dice bonuses. */
export function areteDice(actor) {
    const roll = parseInt(actor.api.getAdvantage("arete")?.system?.roll ?? 0) || 0;
    return Math.min(roll, magickCap(actor));
}

/**
 * A Sphere's rating and what it is made of: the stored value, the active bonuses with their
 * sources and the limit, when the limit lowered the sum.
 */
export function sphereBreakdown(actor, sphere) {
    const {id, value, max} = sphere.system;
    const result = {rating: value, base: value, bonuses: [], limit: null};
    if (actor.type !== "PC") return result;

    const add = (item, entry, active) => {
        const amount = active && entry?.type === "sphere_buff" && entry.settingtype === id ? Number(entry.value) || 0 : 0;
        if (amount) result.bonuses.push({name: item.name, value: amount});
    };
    for (const item of actor.items) {
        if (item.type === "Bonus") add(item, item.system, item.system.isactive);
        const entries = Array.isArray(item.system.bonuslist) ? item.system.bonuslist : [];
        for (const entry of entries) {
            add(item, entry, isEntryActive(entry, item));
        }
    }

    const sum = result.bonuses.reduce((total, bonus) => total + bonus.value, value);
    const cap = magickCap(actor);
    const limit = Math.min(max ?? Infinity, cap);
    if (sum > limit) result.limit = {value: limit, magick: cap <= (max ?? Infinity)};
    result.rating = Math.max(0, Math.min(sum, limit));
    return result;
}

export function effectiveSphereRating(actor, sphere) {
    return sphereBreakdown(actor, sphere).rating;
}

/** Explains why the current rating differs from the stored one. */
export function sphereRatingHint({base, bonuses, limit}) {
    const parts = [game.i18n.format("wod.labels.bonus.spherebase", {value: base})];
    for (const bonus of bonuses) {
        parts.push(`${bonus.name} ${bonus.value > 0 ? "+" : ""}${bonus.value}`);
    }
    if (limit) {
        const key = limit.magick ? "spherelimit" : "spheremaxrating";
        parts.push(game.i18n.format(`wod.labels.bonus.${key}`, {value: limit.value}));
    }
    return parts.join(" · ");
}

export function visibleSpheres(actor) {
    return actor.items.filter(item => item.type === "Sphere" && item.system.settings.isvisible)
        .sort((a, b) => a.system.settings.order - b.system.settings.order)
        .map(sphere => {
            const breakdown = sphereBreakdown(actor, sphere);
            const {rating, base} = breakdown;
            return {
                _id: sphere._id, type: sphere.type, system: sphere.system,
                rating, breakdown,
                change: rating > base ? "raised" : rating < base ? "lowered" : ""
            };
        });
}

function sphereName(sphere) {
    return game.i18n.localize(sphere.system.label || sphere.name);
}

/** The name of a bonus target: the actor's own name for the Sphere, or else the standard one. */
export function sphereTargetLabel(actor, id) {
    if (!id) return "";
    const own = [...(actor?.items ?? [])].find(item => item.type === "Sphere" && item.system.id === id);
    if (own) return sphereName(own);
    const standard = CONFIG.worldofdarkness.allSpheres[id];
    return standard ? game.i18n.localize(standard) : id;
}

/** A PC chooses among its own Spheres. Without an actor the standard Spheres are offered. */
export function sphereTargetOptions(actor, saved) {
    if (actor && actor.type !== "PC") return [];
    const options = actor
        ? [...actor.items].filter(item => item.type === "Sphere" && item.system.settings.isvisible)
            .map(item => ({ value: item.system.id, label: sphereName(item) }))
        : Object.keys(CONFIG.worldofdarkness.allSpheres).map(id => ({ value: id, label: sphereTargetLabel(null, id) }));
    // A saved target stays selectable, otherwise the select would silently submit another one.
    if (saved && !options.some(option => option.value === saved)) {
        options.push({ value: saved, label: sphereTargetLabel(actor, saved) });
    }
    return options.sort((a, b) => a.label.localeCompare(b.label));
}
