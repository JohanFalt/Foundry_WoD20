export function effectiveSphereRating(actor, sphere) {
    const {id, value, max} = sphere.system;
    if (actor.type !== "PC" || actor.system.settings?.splat !== "mage") return value;

    let bonus = 0;
    for (const item of actor.items) {
        const entries = Array.isArray(item.system.bonuslist) ? item.system.bonuslist : [];
        const bonuses = item.type === "Bonus" ? [item.system, ...entries] : entries;
        for (const entry of bonuses) {
            if (entry?.type === "sphere_buff" && entry.isactive && entry.settingtype === id) {
                bonus += Number(entry.value) || 0;
            }
        }
    }
    return bonus ? Math.max(0, Math.min(value + bonus, max ?? Infinity)) : value;
}

export function visibleSpheres(actor) {
    return actor.items.filter(item => item.type === "Sphere" && item.system.settings.isvisible)
        .sort((a, b) => a.system.settings.order - b.system.settings.order)
        .map(sphere => ({
            _id: sphere._id, type: sphere.type, system: sphere.system,
            rating: effectiveSphereRating(actor, sphere)
        }));
}
