// Keep the first lock so a delayed first spend cannot succeed after the receipt rotates.
async function commitPathosBalance(pool, remaining) {
    const scope = "worldofdarkness";
    const previous = pool.getFlag(scope, "pathosReceipt");
    const receipt = foundry.utils.randomID();
    const markers = (previous ? [receipt] : ["PathosFirstSpend", receipt]).map(_id => ({
        _id, name: "Pathos payment", disabled: true, transfer: false, flags: {[scope]: {pathosReceipt: receipt}}
    }));
    const operations = [
        {action: "update", documentName: "Item", parent: pool.parent, updates: [{
            _id: pool.id, "system.temporary": remaining, "flags.worldofdarkness.pathosReceipt": receipt
        }]},
        {action: "create", documentName: "ActiveEffect", parent: pool, keepId: true, data: markers}
    ];
    if (previous) operations.unshift({action: "delete", documentName: "ActiveEffect", parent: pool, ids: [previous]});

    const results = await foundry.documents.modifyBatch(operations);
    if (!Array.isArray(results) || results.length !== operations.length || !results.every(Array.isArray)) return false;
    const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === pool && doc.id === id;
    const [updated] = results.at(-2);
    return updated?.uuid === pool.uuid && updated._source.system.temporary === remaining &&
        updated.getFlag(scope, "pathosReceipt") === receipt &&
        markers.every(marker => results.at(-1).some(doc => isMarker(doc, marker._id) &&
            doc.getFlag(scope, "pathosReceipt") === receipt)) &&
        (!previous || results[0].some(doc => isMarker(doc, previous)));
}

export async function writePathosBalance(pool, remaining) {
    try {
        if (Number.isSafeInteger(remaining) && remaining >= 0 && await commitPathosBalance(pool, remaining)) return true;
    } catch (error) {
        console.warn("WoD | Pathos balance change could not be confirmed", error);
    }
    ui.notifications.warn(game.i18n.localize("wod.dialog.power.pathosUnconfirmed"));
    return false;
}
