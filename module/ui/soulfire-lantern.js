const pending = new WeakSet();

export function isSoulfireLantern(item) {
    return item?.type === "Item" && item.system.type === "wod.types.artifact" &&
        item.flags?.worldofdarkness?.soulfireLantern === true;
}

export function validLanternBalance(value) {
    return Number.isInteger(value) && value >= 0 && value <= 10;
}

async function commitBalance(item, value, previous, fields) {
    const scope = "worldofdarkness";
    const flag = "lanternReceipt";
    const receipt = foundry.utils.randomID();
    // Keep the first lock even after rotating the receipt: a delayed first spend must still conflict.
    const markers = (previous ? [receipt] : ["LanternFirstLock", receipt]).map(_id => ({
        _id, name: item.name, disabled: true, transfer: false, flags: {[scope]: {[flag]: receipt}}
    }));
    const operations = [
        {action: "update", documentName: "Item", parent: item.parent, pack: item.pack, updates: [{
            ...fields, _id: item.id, "system.container.value": value, [`flags.${scope}.${flag}`]: receipt
        }]},
        {action: "create", documentName: "ActiveEffect", parent: item, keepId: true, data: markers}
    ];
    if (previous) operations.unshift({action: "delete", documentName: "ActiveEffect", parent: item, ids: [previous]});

    const results = await foundry.documents.modifyBatch(operations);
    if (!Array.isArray(results) || results.length !== operations.length || !results.every(Array.isArray)) return false;
    const updated = results.at(-2)[0];
    const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === item && doc.id === id;
    return updated?.uuid === item.uuid && updated._source?.system.container.value === value &&
        updated.getFlag(scope, flag) === receipt &&
        markers.every(marker => results.at(-1).some(doc => isMarker(doc, marker._id) && doc.getFlag(scope, flag) === receipt)) &&
        (!previous || results[0].some(doc => isMarker(doc, previous)));
}

export async function writeLanternBalance(item, value, previous, fields = {}) {
    if (!validLanternBalance(value)) {
        ui.notifications.warn(game.i18n.localize("wod.soulfireLantern.invalidBalance"));
        return;
    }
    try {
        if (await commitBalance(item, value, previous, fields)) return item;
    } catch (error) {
        console.warn("WoD | Lantern balance change could not be confirmed", error);
    }
    ui.notifications.warn(game.i18n.localize("wod.soulfireLantern.unconfirmed"));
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
            await writeLanternBalance(item, item.system.container.value - 1, item.getFlag("worldofdarkness", "lanternReceipt"));
        }
    } finally {
        pending.delete(item);
    }
}
