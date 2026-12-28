import { bonusValue, isEntryActive } from "./bonus-rating.js";

// A target is portable across actors. A source UUID is needed only to distinguish
// rollable Advantages sharing the same group and id (for example the Faith tracks).
export const ADVANTAGE_DICE_BUFF = "advantage_dice_buff";

function rollable(item) {
    return item?.type === "Advantage" && item.system?.settings?.useroll === true && !!item.system.id;
}

function sources(item) {
    return [item.system.settings.itemuuid, item._stats?.compendiumSource, item.pack && item.uuid].filter(Boolean);
}

function matching(tracks, group, id, source) {
    return tracks.filter(item => (item.system.group || "") === group && item.system.id === id &&
        (!source || sources(item).includes(source)));
}

function resolveTarget(tracks, value) {
    let target;
    try {
        target = JSON.parse(value);
    } catch {
        return;
    }
    if (!Array.isArray(target) || ![2, 3].includes(target.length) ||
        !target.every(part => typeof part === "string") || !target[1] ||
        (target.length === 3 && !target[2])) return;

    const matches = matching(tracks, ...target);
    if (matches.length === 1) return matches[0];
}

export function advantageTargetLabel(actor, value) {
    const track = resolveTarget(actor?.items?.filter(rollable) ?? [], value);
    if (track) return game.i18n.localize(track.system.label || track.name);
    try { return JSON.parse(value)?.[1] || value; } catch { return value; }
}

export async function advantageTargetOptions(actor, saved) {
    if (actor && actor.type !== "PC") return [];
    const pack = game.packs?.get("worldofdarkness.advantages");
    const catalog = (await pack?.getDocuments() ?? []).filter(rollable);
    const tracks = actor ? actor.items.filter(rollable) : catalog;
    const options = [];
    for (const track of tracks) {
        const {id, group = "", label} = track.system;
        const target = [group || "", id];
        const peers = matching(tracks, ...target);
        const catalogPeers = matching(catalog, ...target);
        if (peers.length > 1 || catalogPeers.length > 1) {
            const source = sources(track).find(uuid => matching(peers, ...target, uuid).length === 1 &&
                matching(catalogPeers, ...target, uuid).length <= 1);
            if (!source) continue;
            target.push(source);
        }
        const name = game.i18n.localize(label || track.name);
        const detail = target[2] && (track.name !== name ? track.name : target[2]);
        options.push({value: JSON.stringify(target), label: detail ? `${name} (${detail})` : name});
    }
    const savedTrack = saved && resolveTarget(tracks, saved);
    if (savedTrack && !options.some(option => option.value === saved) && JSON.parse(saved).length === 3) {
        options.push({value: saved, label: game.i18n.localize(savedTrack.system.label || savedTrack.name)});
    }
    return options.sort((a, b) => a.label.localeCompare(b.label));
}

// Count entries, not slots. The same document can be used twice in one saved power.
export function advantageDiceBonus(actor, ...used) {
    if (actor?.type !== "PC" || !used.some(rollable)) return 0;
    const tracks = actor.items.filter(rollable);
    let dice = 0;
    for (const item of actor.items) {
        const entries = Array.isArray(item.system?.bonuslist) ? item.system.bonuslist : [];
        for (const entry of item.type === "Bonus" ? [item.system, ...entries] : entries) {
            if (entry?.type !== ADVANTAGE_DICE_BUFF || !isEntryActive(entry, item)) continue;
            const target = resolveTarget(tracks, entry.settingtype);
            if (target && used.includes(target)) dice += Number.parseInt(bonusValue(actor, item, entry), 10) || 0;
        }
    }
    return dice;
}
