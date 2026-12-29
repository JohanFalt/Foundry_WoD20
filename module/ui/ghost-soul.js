const SCOPE = "worldofdarkness";
const RECEIPT = "chiReceipt";
const pending = new WeakSet();

export function ghostSoulPool(actor) {
    if (actor?.type !== "PC" || actor.system.settings.splat !== "vampire" ||
        actor.system.settings.variant !== "relentlessage") return;
    const pools = actor.items.filter(item => item.type === "Advantage" && item.system.id === "chi");
    if (pools.length === 1) return pools[0];
}

async function commitChiChange(pool, {temporary, permanent, active}) {
    const previous = pool.getFlag(SCOPE, RECEIPT);
    const receipt = foundry.utils.randomID();
    const expectedTemporary = temporary ?? pool.system.temporary;
    const expectedPermanent = permanent ?? pool.system.permanent;
    const expectedActive = active ?? pool.getFlag(SCOPE, "ghostSoul");
    const update = {_id: pool.id, [`flags.${SCOPE}.${RECEIPT}`]: receipt};
    if (temporary !== undefined) update["system.temporary"] = temporary;
    if (permanent !== undefined) update["system.permanent"] = permanent;
    if (active !== undefined) update[`flags.${SCOPE}.ghostSoul`] = active;

    // Keep the first lock when the receipt rotates so a delayed first write still conflicts.
    const markers = (previous ? [receipt] : ["GhostSoulChiLock", receipt]).map(_id => ({
        _id, name: "Chi balance", disabled: true, transfer: false, flags: {[SCOPE]: {[RECEIPT]: receipt}}
    }));
    const operations = [
        {action: "update", documentName: "Item", parent: pool.parent, updates: [update]},
        {action: "create", documentName: "ActiveEffect", parent: pool, keepId: true, data: markers}
    ];
    if (previous) operations.unshift({action: "delete", documentName: "ActiveEffect", parent: pool, ids: [previous]});

    const results = await foundry.documents.modifyBatch(operations);
    if (!Array.isArray(results) || results.length !== operations.length || !results.every(Array.isArray)) return false;
    const [updated] = results.at(-2);
    const created = results.at(-1);
    const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === pool && doc.id === id;
    return results.at(-2).length === 1 && updated?.uuid === pool.uuid &&
        updated._source.system.temporary === expectedTemporary && updated._source.system.permanent === expectedPermanent &&
        updated.getFlag(SCOPE, "ghostSoul") === expectedActive &&
        updated.getFlag(SCOPE, RECEIPT) === receipt && pool.getFlag(SCOPE, RECEIPT) === receipt &&
        created.length === markers.length && markers.every(marker => created.some(doc =>
            isMarker(doc, marker._id) && doc.getFlag(SCOPE, RECEIPT) === receipt)) &&
        (!previous || (results[0].length === 1 && isMarker(results[0][0], previous)));
}

export async function writeChiChange(pool, {temporary, permanent, active}) {
    if (!pool.parent?.isOwner || ghostSoulPool(pool.parent) !== pool) return false;

    try {
        const validRatings = [temporary, permanent].every(value => value === undefined || (Number.isSafeInteger(value) && value >= 0));
        if (validRatings && (active === undefined || typeof active === "boolean")) {
            const {usepermanent, usetemporary, highertemporary} = pool.system.settings;
            if (permanent !== undefined && usepermanent === true && usetemporary === true && highertemporary === false) {
                temporary = Math.min(temporary ?? pool.system.temporary, permanent);
            }
            if (await commitChiChange(pool, {temporary, permanent, active})) return true;
        }
    } catch (error) {
        console.warn("WoD | Chi change could not be confirmed", error);
    }
    ui.notifications.warn(game.i18n.localize("wod.ghostSoul.unconfirmed"));
    return false;
}

export async function setGhostSoul(actor, active) {
    const pool = ghostSoulPool(actor);
    if (!actor.isOwner || !pool || pending.has(pool)) return;

    const canChange = () => {
        if (!actor.isOwner || ghostSoulPool(actor) !== pool ||
            (pool.getFlag(SCOPE, "ghostSoul") === true) === active) return false;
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
        const temporary = active ? pool.system.temporary - 1 : undefined;
        return await writeChiChange(pool, {temporary, active});
    } finally {
        pending.delete(pool);
    }
}
