import { isEntryActive } from "./bonus-rating.js";

export function effectiveSphereRating(actor, sphere) {
    const {id, value, max} = sphere.system;
    if (actor.type !== "PC" || actor.system.settings?.splat !== "mage") return value;

    const contribution = (entry, active) => active && entry?.type === "sphere_buff" && entry.settingtype === id
        ? Number(entry.value) || 0 : 0;
    let bonus = 0;
    for (const item of actor.items) {
        if (item.type === "Bonus") bonus += contribution(item.system, item.system.isactive);
        const entries = Array.isArray(item.system.bonuslist) ? item.system.bonuslist : [];
        for (const entry of entries) {
            bonus += contribution(entry, isEntryActive(entry, item));
        }
    }
    const arete = actor.api.getAdvantage("arete")?.system?.permanent ?? 0;
    const willpower = actor.api.getAdvantage("willpower")?.system?.permanent ?? 0;
    return Math.max(0, Math.min(value + bonus, max ?? Infinity, arete, willpower));
}

export function visibleSpheres(actor) {
    return actor.items.filter(item => item.type === "Sphere" && item.system.settings.isvisible)
        .sort((a, b) => a.system.settings.order - b.system.settings.order)
        .map(sphere => ({
            _id: sphere._id, type: sphere.type, system: sphere.system,
            rating: effectiveSphereRating(actor, sphere)
        }));
}
