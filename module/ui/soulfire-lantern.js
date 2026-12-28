const pending = new WeakSet();

export function isSoulfireLantern(item) {
    return item?.type === "Item" && item.system.type === "wod.types.artifact" &&
        item.flags?.worldofdarkness?.soulfireLantern === true;
}

export function validLanternBalance(value) {
    return Number.isInteger(value) && value >= 0 && value <= 10;
}

export async function activateSoulfireLantern(actor, id) {
    const item = actor.items.get(id);
    if (!isSoulfireLantern(item) || pending.has(item)) return;

    function canSpend() {
        if (!actor.isOwner || actor.items.get(id) !== item || !isSoulfireLantern(item)) return false;
        const {value, max} = item.system.container;
        if (!validLanternBalance(value) || max !== 10) {
            ui.notifications.warn(game.i18n.localize("wod.soulfireLantern.invalidBalance"));
            return false;
        }
        if (!value) {
            ui.notifications.warn(game.i18n.localize("wod.soulfireLantern.empty"));
            return false;
        }
        return true;
    }

    if (!canSpend()) return;
    pending.add(item);
    try {
        const confirmed = await foundry.applications.api.DialogV2.confirm({
            window: {title: "wod.soulfireLantern.activate"},
            content: game.i18n.format("wod.soulfireLantern.confirm", item.system.container)
        });
        if (confirmed && canSpend()) {
            await item.update({"system.container.value": item.system.container.value - 1});
        }
    } finally {
        pending.delete(item);
    }
}
