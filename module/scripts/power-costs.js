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

export function isSpiritCharm(item) {
    return item?.type === "Power" && item.system?.type === "wod.types.charm";
}

export function isGift(item) {
    return item?.type === "Power" && item.system?.type === "wod.types.gift";
}

export function isGiftCostResource(resource) {
    return Object.hasOwn(giftResources, resource);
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
        const patch = {...changes, _id: document.id, [path]: remaining, [`flags.${SCOPE}.${flag}`]: receipt};
        if (!onActor && document.system.settings?.useroll) {
            patch["system.roll"] = advantageRollValue({
                settings: document.system.settings,
                permanent: changes["system.permanent"] ?? document.system.permanent,
                temporary: remaining
            }, CONFIG.worldofdarkness.rollSettings);
        }
        const operations = [
            // Render after the final effect creation so legacy actor sheets have finished resetting.
            {action: "update", documentName: onActor ? "Actor" : "Item", parent: document.parent, render: false, updates: [patch]},
            {action: "create", documentName: "ActiveEffect", parent: document, keepId: true, data: markers}
        ];
        if (previous) operations.unshift({
            action: "delete", documentName: "ActiveEffect", parent: document, render: false, ids: [previous]
        });

        const results = await foundry.documents.modifyBatch(operations);
        if (Array.isArray(results) && results.length === operations.length && results.every(Array.isArray)) {
            const [updated] = results.at(-2);
            const created = results.at(-1);
            const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === document && doc.id === id;
            if (results.at(-2).length === 1 && updated?.uuid === document.uuid &&
                balance(updated._source, resource, onActor) === remaining &&
                updated.getFlag(SCOPE, flag) === receipt && document.getFlag(SCOPE, flag) === receipt &&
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

export async function payPowerCost(actor, {resource, amount}) {
    if (amount === 0) return true;
    const onActor = actor.type !== "PC";
    const document = onActor ? (resource !== "essence" || actor.type === "Creature" ? actor : null) :
        actor.items.find(item => item.type === "Advantage" && item.system.id === resource);
    const current = document ? Number(balance(document, resource, onActor)) : NaN;
    if (!Number.isSafeInteger(current) || current < amount) {
        warnPowerCost("insufficient", resource);
        return false;
    }
    return writePowerBalance(document, resource, current - amount);
}
