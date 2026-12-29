/**
 * The Renown, Virtues and Hunter Virtues of each game, as the Splats in `packs/splats` define them.
 *
 * The register is built by `loadAdvantageTraits` in `wodsetup.js` and stored at `ready` as
 * `game.worldofdarkness.advantageTraits`: `{ [game]: { renown, virtue, huntervirtue, pools } }`,
 * where every group is a list of `{ id, label }`. `pools` holds the targets of a capacity bonus.
 */

const GROUP_LABELS = {
    renown: "wod.advantages.renown",
    virtue: "wod.advantages.virtue.headline",
    huntervirtue: "wod.advantages.virtue.headline"
};

export const TRAIT_GROUPS = Object.keys(GROUP_LABELS);

/** The traits of one group in a game. Without a game: the group over all games, each id once. */
export function traitsFor(gameId, group) {
    const register = game.worldofdarkness?.advantageTraits ?? {};
    if (gameId) return register[gameId]?.[group] ?? [];

    const traits = new Map();
    for (const groups of Object.values(register)) {
        for (const trait of groups[group] ?? []) {
            if (!traits.has(trait.id)) traits.set(trait.id, trait);
        }
    }
    return [...traits.values()];
}

/** The Advantages a capacity bonus can target, as `{ id, label }`. Without a game: all games, each id once. */
export function poolsFor(gameId) {
    const register = game.worldofdarkness?.advantageTraits ?? {};
    const groups = gameId ? [register[gameId]] : Object.values(register);
    return [...new Map(groups.flatMap(group => group?.pools ?? []).map(pool => [pool.id, pool])).values()];
}

/** The registered trait with its localized name and option group. The given game is searched first. */
export function findTrait(id, gameId = "") {
    for (const source of gameId ? [gameId, ""] : [""]) {
        for (const group of TRAIT_GROUPS) {
            const trait = traitsFor(source, group).find(entry => entry.id === id);
            if (trait) return { id, name: game.i18n.localize(trait.label), group: game.i18n.localize(GROUP_LABELS[group]) };
        }
    }
    return undefined;
}

export function missingTraitLabel(id, gameId = "") {
    return `${findTrait(id, gameId)?.name ?? id} (${game.i18n.localize("wod.dialog.power.notset")})`;
}

/**
 * True when the id is a registered trait that the PC has no visible Advantage for.
 * An Ability with the same id is read before the Advantage, so it counts as present.
 */
export function isMissingTrait(actor, id) {
    if (!id || actor?.type !== "PC" || !findTrait(id)) return false;
    return !actor.items.some(({ type, system }) => system?.id === id &&
        (type === "Ability" || (type === "Advantage" && system.settings?.isvisible !== false)));
}
