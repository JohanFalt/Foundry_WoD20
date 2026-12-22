import { findTrait, isMissingTrait, missingTraitLabel, traitsFor } from "../advantage-traits.js";

// Vampire Virtues whose slot carries the other name on a Path.
const pairs = {conscience: "conviction", selfcontrol: "instinct"};
const powerTypes = new Set(["wod.types.power", "wod.types.disciplinepower", "wod.types.combination"]);

function isVirtue(key) {
    return key in pairs || traitsFor("", "virtue").some(trait => trait.id === key);
}

function slotName(key) {
    const translate = id => game.i18n.localize("wod.advantages.virtue." + id);
    return pairs[key] ? translate(key) + " / " + translate(pairs[key]) : translate(key);
}

// Match the existing readers: Other Trait dice1 reads an Advantage directly;
// Power checks an Ability first. Legacy direct Advantages only contribute in dice1.
function traitSystem(actor, key, slot, otherTrait) {
    const attribute = actor.system?.attributes?.[key];
    if (attribute?.value != null) return attribute;
    if (actor.type === "PC") {
        if (!otherTrait) {
            const ability = actor.api?.getAbility?.(key);
            if (ability) return ability.system;
        }
        const advantage = actor.api?.getAdvantage?.(key) ??
            actor.items?.find(i => i.type === "Advantage" && i.system.id === key);
        return advantage?.system?.roll != null ? advantage.system : undefined;
    }
    const ability = actor.system?.abilities?.[key];
    if (!otherTrait && ability?.value != null) return {label: ability.altlabel || ability.label};
    const advantages = actor.system?.advantages;
    if (slot === "dice1" && advantages?.[key]?.roll != null) return advantages[key];
    const virtue = advantages?.virtues?.[key];
    return virtue?.roll != null ? virtue : undefined;
}

export function virtueLabel(actor, key, slot, type) {
    const otherTrait = type === "wod.types.othertraits" && slot === "dice1";
    if (!isVirtue(key) || !(otherTrait || powerTypes.has(type))) return;
    if (!actor) return slotName(key);
    if (isMissingTrait(actor, key)) return missingTraitLabel(key);
    const system = traitSystem(actor, key, slot, otherTrait);
    if (system) return game.i18n.localize(system.label);
    return slotName(key) + " (" + game.i18n.localize("wod.dialog.power.notset") + ")";
}

/** The PC's own Virtues, including a Demon's Conviction. A Hunter's Conviction is not in the Virtue group. */
export function getPCVirtues(actor) {
    return actor.items.filter(({type, system}) => type === "Advantage" && system.group === "virtue" &&
        system.id && system.settings?.isvisible !== false);
}

/** A PC offers its own Virtues, an unowned Power those of its game, and a legacy actor the three Vampire slots. */
export function appendVirtues(list, item, slot) {
    const actor = item.actor;
    const type = item.system.type;
    const otherTrait = type === "wod.types.othertraits";
    const group = game.i18n.localize("wod.advantages.virtue.headline");
    const virtues = actor?.type === "PC" ? getPCVirtues(actor).map(({system}) => system) :
        traitsFor(actor ? "vampire" : item.system.game, "virtue");
    for (const {id, label} of virtues) {
        if (actor && !traitSystem(actor, id, slot, otherTrait)) continue;
        if (!list.some(entry => entry.value === id)) {
            list.push({value: id, label: virtueLabel(actor, id, slot, type) ?? game.i18n.localize(label), group});
        }
    }
}

// A native single select submits its first option when no option matches its value.
export function retainSavedTrait(list, item, slot) {
    const value = item?.system?.[slot];
    if ((item?.type === "Power" || item?.type === "Trait") && value && !list.some(entry => entry.value === value)) {
        const {actor, system} = item;
        const missing = isMissingTrait(actor, value);
        // Legacy actors keep the raw value.
        const trait = missing || !actor ? findTrait(value, system.game) : undefined;
        const label = missing ? missingTraitLabel(value, system.game) :
            virtueLabel(actor, value, slot, system.type) ?? trait?.name ?? value;
        list.push(trait ? {value, label, group: trait.group} : {value, label});
    }
    return list;
}
