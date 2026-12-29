const COST = 1;
const pending = new WeakSet();

export function isShroudedMoon(actor, item) {
    return actor?.type === "PC" && actor.system.settings.variant === "kindredeast" &&
        item?.type === "Power" && item.system.type === "wod.types.disciplinepower" &&
        (item.flags?.worldofdarkness?.shroudedMoon === true || item.name.trim().toLowerCase() === "shrouded moon");
}

function canAfford(yin) {
    return Number.isSafeInteger(yin?.system?.temporary) && yin.system.temporary >= COST;
}

export async function useShroudedMoon(actor, itemId) {
    const canUse = () => actor.isOwner && isShroudedMoon(actor, actor.items.get(itemId));
    if (!canUse() || pending.has(actor)) return;

    const yin = actor.api.getAdvantage("yinchi");
    if (!canAfford(yin)) {
        ui.notifications.warn(game.i18n.localize("wod.shroudedMoon.empty"));
        return;
    }

    const balance = yin.system.temporary;
    pending.add(actor);
    try {
        const confirmed = await foundry.applications.api.DialogV2.confirm({
            window: {title: "wod.shroudedMoon.name"},
            content: game.i18n.format("wod.shroudedMoon.cost", {cost: COST, balance})
        });
        if (!confirmed || !canUse()) return;

        const current = actor.api.getAdvantage("yinchi");
        if (!canAfford(current)) {
            ui.notifications.warn(game.i18n.localize("wod.shroudedMoon.empty"));
            return;
        }
        if (current === yin && yin.system.temporary === balance) {
            const updated = await yin.update({"system.temporary": balance - COST});
            if (updated?.system.temporary === balance - COST) return;
        }
    } catch (error) {
        console.warn("WoD | Shrouded Moon Yin Chi spend failed", error);
    } finally {
        pending.delete(actor);
    }
    ui.notifications.warn(game.i18n.localize("wod.shroudedMoon.unconfirmed"));
}
