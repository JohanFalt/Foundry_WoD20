import { advantageRollValue } from "./advantage-traits.js";

const SCOPE = "worldofdarkness";

const giftResources = {
    gnosis: {flag: "gnosisCostReceipt", lock: "GnosisFirstSpend", marker: "Gnosis balance"},
    rage: {flag: "rageCostReceipt", lock: "RageFirstPayment", marker: "Rage balance"},
    willpower: {flag: "willpowerCostReceipt", lock: "Willpower1stLock", marker: "Willpower balance"}
};

const resources = {
    ...giftResources,
    essence: {
        flag: "essenceReceipt", lock: "EssenceFirstLock", marker: "Essence balance",
        insufficient: "wod.charmEssence.insufficient", unconfirmed: "wod.charmEssence.unconfirmed"
    },
    pathos: {
        flag: "pathosReceipt", lock: "PathosFirstSpend", marker: "Pathos payment",
        insufficient: "wod.dialog.power.insufficientPathos", unconfirmed: "wod.dialog.power.pathosUnconfirmed"
    }
};

export function actorSystemChanges(before, after, type) {
    const {advantages, ...system} = foundry.utils.diffObject(before, after);
    // Balances are written with their receipts by writePowerBalance.
    const changedAdvantages = {...advantages};
    for (const resource of Object.keys(changedAdvantages)) {
        if (!isActorPowerResource(type, resource)) continue;
        const {temporary, ...other} = changedAdvantages[resource];
        if (Object.keys(other).length) changedAdvantages[resource] = other;
        else delete changedAdvantages[resource];
    }
    if (Object.keys(changedAdvantages).length) system.advantages = changedAdvantages;
    return {system};
}

export function isSpiritCharm(item) {
    return item?.type === "Power" && item.system?.type === "wod.types.charm";
}

export function isGift(item) {
    return item?.type === "Power" && item.system?.type === "wod.types.gift";
}

export function isGiftCostResource(resource) {
    return Object.hasOwn(giftResources, resource);
}

export function isActorPowerResource(type, resource) {
    return type !== "PC" && (isGiftCostResource(resource) ||
        (type === "Creature" && resource === "essence") || (type === "Wraith" && resource === "pathos"));
}

export function parsePowerCost(value) {
    if (value == null) return 0;
    if (typeof value === "string") value = Number(value.trim());
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function readPowerCost(item) {
    if (isSpiritCharm(item)) return {resource: "essence", amount: parsePowerCost(item.system.essenceCost)};
    if (item?.type === "Power" && item.system?.type === "wod.types.arcanoipower") {
        return {resource: "pathos", amount: item.flags?.[SCOPE]?.pathosCost === 1 ? 1 : 0};
    }
    if (isGift(item)) {
        const resource = item.system.giftCostResource ?? "";
        const amount = resource ? (isGiftCostResource(resource) ? parsePowerCost(item.system.giftCostAmount) : null) : 0;
        return {resource, amount, activateOnly: isGiftCostResource(resource) && item.system.isrollable === false};
    }
    return null;
}

export function warnPowerCost(key, resource) {
    const message = resources[resource]?.[key];
    if (message || !resource) {
        ui.notifications.warn(game.i18n.localize(message ?? `wod.powerCost.${key}`));
    } else {
        ui.notifications.warn(game.i18n.format(`wod.powerCost.${key}`, {
            resource: game.i18n.localize(`wod.advantages.${resource}`)
        }));
    }
}

function balance(data, resource, onActor) {
    return onActor ? data.system.advantages[resource]?.temporary : data.system.temporary;
}

export async function writePowerBalance(document, resource, remaining, changes = {}) {
    const {flag, lock, marker} = resources[resource];
    const onActor = document.type !== "Advantage";
    const actor = onActor ? document : document.parent;
    if (!actor?.isOwner) return false;

    try {
        if (!Number.isSafeInteger(remaining) || remaining < 0) throw new RangeError("Invalid resource balance");
        const previous = document.getFlag(SCOPE, flag);
        const receipt = foundry.utils.randomID();
        // Keep the first lock when the receipt rotates so a delayed first write still conflicts.
        const markers = (previous ? [receipt] : [lock, receipt]).map(_id => ({
            _id, name: marker, disabled: true, transfer: false, flags: {[SCOPE]: {[flag]: receipt}}
        }));
        const path = onActor ? `system.advantages.${resource}.temporary` : "system.temporary";
        const patch = {...changes, [path]: remaining, [`flags.${SCOPE}.${flag}`]: receipt};
        if (!onActor && document.system.settings?.useroll) {
            patch["system.roll"] = advantageRollValue({
                settings: document.system.settings,
                permanent: changes["system.permanent"] ?? document.system.permanent,
                temporary: remaining
            }, CONFIG.worldofdarkness.rollSettings);
        }
        const updateLast = actor.isToken === true;
        const token = updateLast && onActor ? document.parent : null;
        const update = token ? {
            action: "update", documentName: "Token", parent: token.parent, render: true,
            updates: [{
                _id: token.id,
                ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [`delta.${key}`, value])),
                // Merge the new receipt and the previous receipt's tombstone into the token delta.
                "delta.effects": [
                    ...(previous ? [{_id: previous, _tombstone: true}] : []),
                    ...markers
                ]
            }]
        } : {
            action: "update", documentName: onActor ? "Actor" : "Item", parent: document.parent,
            render: updateLast, updates: [{_id: document.id, ...patch}]
        };
        const create = {
            action: "create", documentName: "ActiveEffect", parent: document, keepId: true, render: !updateLast, data: markers
        };
        // Guard writes run first so a conflict prevents the token balance update.
        const operations = updateLast ? [create, update] : [update, create];
        if (previous) operations.unshift({
            action: "delete", documentName: "ActiveEffect", parent: document, render: false, ids: [previous]
        });

        const results = await foundry.documents.modifyBatch(operations);
        if (Array.isArray(results) && results.length === operations.length && results.every(Array.isArray)) {
            const balanceResults = results[operations.indexOf(update)];
            const [saved] = balanceResults;
            const updated = token ? saved?.actor : saved;
            const created = results[operations.indexOf(create)];
            const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === document && doc.id === id;
            if (balanceResults.length === 1 && updated?.uuid === document.uuid &&
                balance(updated._source, resource, onActor) === remaining &&
                updated.getFlag(SCOPE, flag) === receipt && document.getFlag(SCOPE, flag) === receipt &&
                (!token || (updated.effects.has(receipt) && updated.effects.has(lock) && !updated.effects.has(previous))) &&
                created.length === markers.length && markers.every(entry => created.some(doc =>
                    isMarker(doc, entry._id) && doc.getFlag(SCOPE, flag) === receipt)) &&
                (!previous || (results[0].length === 1 && isMarker(results[0][0], previous)))) return true;
        }
    } catch (error) {
        console.warn("WoD | Resource change could not be confirmed", error);
    }
    warnPowerCost("unconfirmed", resource);
    return false;
}

export async function payPowerCost(actor, {resource, amount}, onInsufficient = () => warnPowerCost("insufficient", resource)) {
    if (amount === 0) return true;
    const onActor = actor.type !== "PC";
    const document = onActor ? (isActorPowerResource(actor.type, resource) ? actor : null) :
        actor.items.find(item => item.type === "Advantage" && item.system.id === resource);
    const current = document ? Number(balance(document, resource, onActor)) : NaN;
    if (!Number.isSafeInteger(current) || current < amount) {
        onInsufficient();
        return false;
    }
    return writePowerBalance(document, resource, current - amount);
}
