const pending = new WeakSet();

export function ghostSoulPool(actor) {
    if (actor.type !== "PC" || actor.system.settings.splat !== "vampire" ||
        actor.system.settings.variant !== "relentlessage") return;
    const pools = actor.items.filter(item => item.type === "Advantage" && item.system.id === "chi");
    if (pools.length === 1) return pools[0];
}

export async function setGhostSoul(actor, active) {
    const pool = ghostSoulPool(actor);
    if (!actor.isOwner || !pool || pending.has(pool)) return;

    const canChange = () => {
        if (!actor.isOwner || ghostSoulPool(actor) !== pool ||
            (pool.getFlag("worldofdarkness", "ghostSoul") === true) === active) return false;
        if (active && pool.system.temporary < 1) {
            ui.notifications.warn(game.i18n.localize("wod.ghostSoul.noChi"));
            return false;
        }
        return true;
    };

    if (!canChange()) return;
    pending.add(pool);
    try {
        const confirmed = await foundry.applications.api.DialogV2.confirm({
            window: {title: "wod.ghostSoul.name"},
            content: game.i18n.localize(active ? "wod.ghostSoul.confirm" : "wod.ghostSoul.confirmEnd")
        });
        if (!confirmed || !canChange()) return;
        const changes = {"flags.worldofdarkness.ghostSoul": active};
        if (active) changes["system.temporary"] = pool.system.temporary - 1;
        await pool.update(changes);
    } finally {
        pending.delete(pool);
    }
}
