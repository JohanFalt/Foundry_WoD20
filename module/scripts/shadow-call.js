import { DiceRollContainer, DiceRoller } from "./roll-dice.js";

// Keep the first lock so a delayed first spend cannot succeed after the receipt rotates.
async function commitAngstBalance(pool, {temporary, permanent}) {
    const scope = "worldofdarkness";
    const previous = pool.getFlag(scope, "angstReceipt");
    const receipt = foundry.utils.randomID();
    const markers = (previous ? [receipt] : ["AngstInitialLock", receipt]).map(_id => ({
        _id, name: "Angst payment", disabled: true, transfer: false, flags: {[scope]: {angstReceipt: receipt}}
    }));
    const operations = [
        {action: "update", documentName: "Item", parent: pool.parent, updates: [{
            _id: pool.id, "system.temporary": temporary, "system.permanent": permanent,
            "flags.worldofdarkness.angstReceipt": receipt
        }]},
        {action: "create", documentName: "ActiveEffect", parent: pool, keepId: true, data: markers}
    ];
    if (previous) operations.unshift({action: "delete", documentName: "ActiveEffect", parent: pool, ids: [previous]});

    const results = await foundry.documents.modifyBatch(operations);
    if (!Array.isArray(results) || results.length !== operations.length || !results.every(Array.isArray)) return false;
    const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === pool && doc.id === id;
    const [updated] = results.at(-2);
    return updated?.uuid === pool.uuid && updated._source.system.temporary === temporary &&
        updated._source.system.permanent === permanent &&
        updated.getFlag(scope, "angstReceipt") === receipt &&
        markers.every(marker => results.at(-1).some(doc => isMarker(doc, marker._id) &&
            doc.getFlag(scope, "angstReceipt") === receipt)) &&
        (!previous || results[0].some(doc => isMarker(doc, previous)));
}

export async function writeAngstBalance(pool, {temporary, permanent}) {
    try {
        if (Number.isSafeInteger(temporary) && temporary >= 0 &&
            Number.isSafeInteger(permanent) && permanent >= 0 &&
            await commitAngstBalance(pool, {temporary, permanent})) return true;
    } catch (error) {
        console.warn("WoD | Angst balance change could not be confirmed", error);
    }
    ui.notifications.warn(game.i18n.localize("wod.shadowCall.unconfirmed"));
    return false;
}

const pending = new WeakSet();

export async function rollShadowCall(actor) {
    if (!actor.isOwner || actor.type !== "PC" || actor.system.settings.variant !== "shadow") return;
    const pool = actor.items.find(item => item.type === "Advantage" && item.system.id === "angst");
    if (!pool || pool.system.temporary < 1) {
        ui.notifications.warn(game.i18n.localize("wod.shadowCall.empty"));
        return;
    }
    if (pending.has(pool)) return;
    pending.add(pool);
    try {
        const confirmed = await foundry.applications.api.DialogV2.confirm({
            window: {title: "wod.shadowCall.name"},
            content: game.i18n.format("wod.shadowCall.cost", {balance: pool.system.temporary})
        });
        if (!confirmed || !actor.isOwner || actor.items.get(pool.id) !== pool || actor.system.settings.variant !== "shadow") return;
        if (pool.system.temporary < 1) {
            ui.notifications.warn(game.i18n.localize("wod.shadowCall.empty"));
            return;
        }

        const permanent = pool.system.permanent;
        if (!await writeAngstBalance(pool, {temporary: pool.system.temporary - 1, permanent})) return;
        const roll = new DiceRollContainer(actor);
        roll.action = game.i18n.localize("wod.shadowCall.name");
        roll.dicetext = [game.i18n.localize("wod.advantages.angst") + ` (${permanent})`];
        roll.origin = "general";
        roll.numDices = permanent;
        roll.difficulty = 7;
        await DiceRoller(roll);
    } finally {
        pending.delete(pool);
    }
}
