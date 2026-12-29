// The advantage_max_buff bonus raises or lowers how many temporary points an Advantage can hold.
// The limit is calculated when needed and never stored. No sheet imports, so data classes can use it.
import { bonusValue, isEntryActive } from "./bonus-rating.js";
import { poolsFor } from "./advantage-traits.js";

export const ADVANTAGE_MAX_BUFF = "advantage_max_buff";

// Quintessence and Paradox share one wheel of a fixed size, and the Corpus boxes are a damage track.
const WITHOUT_CAPACITY = new Set(["quintessence", "paradox", "corpus"]);

/** Whether a capacity bonus can target an Advantage. Takes the Advantage's system data. */
export function isCapacityPool(system) {
    const settings = system?.settings;
    if (!system?.id || !settings?.usetemporary || settings.highertemporary) return false;
    return !WITHOUT_CAPACITY.has(system.id);
}

/** The sum of the active capacity bonuses a PC has on an Advantage. */
export function capacityBonus(actor, id) {
    if (actor?.type !== "PC" || !id) return 0;
    let total = 0;
    for (const item of actor.items ?? []) {
        const entries = Array.isArray(item.system?.bonuslist) ? item.system.bonuslist : [];
        for (const entry of item.type === "Bonus" ? [item.system, ...entries] : entries) {
            if (entry?.type !== ADVANTAGE_MAX_BUFF || entry.settingtype !== id || !isEntryActive(entry, item)) continue;
            total += Number.parseInt(bonusValue(actor, item, entry), 10) || 0;
        }
    }
    return total;
}

/** The number of temporary points without any bonus: the permanent rating, or else the max. */
function baseCapacity(system) {
    const value = system.settings.usepermanent ? system.permanent : system.max;
    return value === undefined ? undefined : parseInt(value) || 0;
}

/**
 * The most temporary points a PC's Advantage can hold.
 * @param {Actor} actor
 * @param {object} system - The Advantage's system data.
 * @returns {number|undefined} undefined when a capacity bonus cannot apply, so the caller keeps its own limit.
 */
export function temporaryCap(actor, system) {
    if (actor?.type !== "PC" || !isCapacityPool(system)) return undefined;
    const base = baseCapacity(system);
    if (base === undefined) return undefined;
    return Math.max(0, base + capacityBonus(actor, system.id));
}

/** The temporary points that can be used: the stored value, but never above the limit. */
export function effectiveTemporary(actor, system) {
    const temporary = parseInt(system?.temporary) || 0;
    return Math.min(temporary, temporaryCap(actor, system) ?? temporary);
}

/**
 * Lowers temporary points that are above the limit, as part of the PC data preparation.
 * @param {Actor} actor
 * @param {Item[]} advantages - The actor's Advantage items.
 * @param {object[]} updates - Pending Item updates; changed in place.
 */
export function clampToCapacity(actor, advantages, updates) {
    for (const advantage of advantages) {
        const pending = updates.filter(update => update._id === advantage._id);
        const changes = Object.assign({}, ...pending);
        const system = {
            id: advantage.system.id,
            settings: advantage.system.settings,
            max: changes["system.max"] ?? advantage.system.max,
            permanent: changes["system.permanent"] ?? advantage.system.permanent
        };
        const cap = temporaryCap(actor, system);
        const temporary = parseInt(changes["system.temporary"] ?? advantage.system.temporary) || 0;
        if (cap === undefined || temporary <= cap) continue;

        if (pending.length) pending.forEach(update => update["system.temporary"] = cap);
        else updates.push({ _id: advantage._id, "system.temporary": cap });

        const prepared = Object.values(actor.system?.advantages ?? {}).find(entry => entry?._id === advantage._id);
        if (prepared) prepared.system.temporary = cap;
    }
}

function poolName(pool) {
    return game.i18n.localize(pool.system?.label || pool.label || pool.name);
}

function ownPools(actor) {
    return [...(actor?.items ?? [])].filter(item => item.type === "Advantage" && isCapacityPool(item.system));
}

/** The name of a bonus target, marked "(Not set)" when the actor has no such pool. */
export function capacityTargetLabel(actor, id) {
    if (!id) return "";
    const own = ownPools(actor).find(item => item.system.id === id);
    if (own) return poolName(own);
    const registered = poolsFor("").find(pool => pool.id === id);
    const name = registered ? game.i18n.localize(registered.label) : id;
    return actor ? `${name} (${game.i18n.localize("wod.dialog.power.notset")})` : name;
}

/** A PC chooses among its own pools. Without an actor the pools of all Splats are offered. */
export function capacityTargetOptions(actor, saved) {
    if (actor && actor.type !== "PC") return [];
    const pools = actor
        ? ownPools(actor).filter(item => item.system.settings.isvisible !== false)
            .map(item => ({ value: item.system.id, label: poolName(item) }))
        : poolsFor("").map(pool => ({ value: pool.id, label: game.i18n.localize(pool.label) }));
    const options = [...new Map(pools.map(option => [option.value, option])).values()];
    // A saved target stays selectable, otherwise the select would silently submit another one.
    if (saved && !options.some(option => option.value === saved)) {
        options.push({ value: saved, label: capacityTargetLabel(actor, saved) });
    }
    return options.sort((a, b) => a.label.localeCompare(b.label));
}
