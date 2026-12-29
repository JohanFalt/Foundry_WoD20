const COST = 1;
const SCOPE = "worldofdarkness";
const RECEIPT = "yinChiReceipt";
const pending = new WeakSet();

export function isYinChi(actor, item) {
    return actor?.type === "PC" && actor.system.settings.variant === "kindredeast" &&
        item?.type === "Advantage" && item.system.id === "yinchi";
}

async function commitYinChiBalance(pool, temporary, permanent) {
    const previous = pool.getFlag(SCOPE, RECEIPT);
    const receipt = foundry.utils.randomID();
    // Keep the first lock when the receipt rotates so an older first write still conflicts.
    const markers = (previous ? [receipt] : ["YinChiFirstWrite", receipt]).map(_id => ({
        _id, name: "Yin Chi balance", disabled: true, transfer: false, flags: {[SCOPE]: {[RECEIPT]: receipt}}
    }));
    const operations = [
        {action: "update", documentName: "Item", parent: pool.parent, updates: [{
            _id: pool.id, "system.temporary": temporary, "system.permanent": permanent,
            [`flags.${SCOPE}.${RECEIPT}`]: receipt
        }]},
        {action: "create", documentName: "ActiveEffect", parent: pool, keepId: true, data: markers}
    ];
    if (previous) operations.unshift({action: "delete", documentName: "ActiveEffect", parent: pool, ids: [previous]});

    const results = await foundry.documents.modifyBatch(operations);
    if (!Array.isArray(results) || results.length !== operations.length || !results.every(Array.isArray)) return false;

    const [updated] = results.at(-2);
    const created = results.at(-1);
    const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === pool && doc.id === id;
    return results.at(-2).length === 1 && updated?.uuid === pool.uuid &&
        updated._source.system.temporary === temporary && updated._source.system.permanent === permanent &&
        updated.getFlag(SCOPE, RECEIPT) === receipt && pool.getFlag(SCOPE, RECEIPT) === receipt &&
        created.length === markers.length && markers.every(marker => created.some(doc =>
            isMarker(doc, marker._id) && doc.getFlag(SCOPE, RECEIPT) === receipt)) &&
        (!previous || (results[0].length === 1 && isMarker(results[0][0], previous)));
}

export async function writeYinChiBalance(pool, {temporary, permanent}) {
    if (!pool.parent?.isOwner || !isYinChi(pool.parent, pool)) return false;

    const {usepermanent, usetemporary, highertemporary} = pool.system.settings;
    const permanentRating = permanent === undefined ? pool.system.permanent : permanent;
    try {
        if (Number.isSafeInteger(temporary) && temporary >= 0 &&
            Number.isSafeInteger(permanentRating) && permanentRating >= 0) {
            // Only a manual edit can cap the balance by more than the power's cost.
            if (permanent !== undefined && usepermanent === true && usetemporary === true && highertemporary === false) {
                temporary = Math.min(temporary, permanentRating);
            }
            if (await commitYinChiBalance(pool, temporary, permanentRating)) return true;
        }
    } catch (error) {
        console.warn("WoD | Yin Chi balance change could not be confirmed", error);
    }
    ui.notifications.warn(game.i18n.localize("wod.shroudedMoon.unconfirmed"));
    return false;
}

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
    const receipt = yin.getFlag(SCOPE, RECEIPT);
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
        if (current === yin && yin.system.temporary === balance && yin.getFlag(SCOPE, RECEIPT) === receipt) {
            return await writeYinChiBalance(yin, {temporary: balance - COST});
        }
    } catch (error) {
        console.warn("WoD | Shrouded Moon Yin Chi spend failed", error);
    } finally {
        pending.delete(actor);
    }
    ui.notifications.warn(game.i18n.localize("wod.shroudedMoon.unconfirmed"));
}
