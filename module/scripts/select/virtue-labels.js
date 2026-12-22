const pairs = {conscience: "conviction", selfcontrol: "instinct"};
const keys = new Set(["conscience", "selfcontrol", "conviction", "courage"]);
const powerTypes = new Set(["wod.types.power", "wod.types.disciplinepower", "wod.types.combination"]);

export const exactVirtues = ["conscience", "conviction", "selfcontrol", "instinct"];

export function supportsStrictVirtues(item) {
    return item.type === "Power" && powerTypes.has(item.system.type);
}

export function strictVirtueKey(item, slot) {
    if (supportsStrictVirtues(item) && item.flags?.worldofdarkness?.strictVirtue?.[slot] === true &&
        exactVirtues.includes(item.system[slot])) return item.system[slot];
}

export function resolveStrictVirtue(actor, key) {
    const label = "wod.advantages.virtue." + key;
    const sharedSlot = ["conscience", "conviction"].includes(key) ? "conscience" : "selfcontrol";
    let matches = [];
    if (actor?.type === "PC") {
        matches = actor.items.filter(({type, system}) => type === "Advantage" && system.group === "virtue" &&
            system.settings?.isvisible !== false &&
            ((system.id === sharedSlot && system.label === label) ||
             (key === "conviction" && system.id === "conviction")));
        matches = matches.map(item => item.system);
    } else if (actor && actor.type !== "Hunter" && actor.system.settings?.hasvirtue === true) {
        const virtues = actor.system.advantages?.virtues;
        const slots = actor.type === "Demon" && key === "conviction" ? ["conscience", "selfcontrol"] : [sharedSlot];
        matches = slots.map(slot => virtues?.[slot]).filter(system => system?.label === label);
    }

    const match = matches.length === 1 ? matches[0] : undefined;
    if (match?.roll != null) return {label: game.i18n.localize(match.label || label), value: Number(match.roll)};
}

export function missingVirtueLabel(key) {
    return game.i18n.localize("wod.advantages.virtue." + key) + " (" + game.i18n.localize("wod.dialog.power.notset") + ")";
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
    if (!keys.has(key) || !(otherTrait || powerTypes.has(type))) return;
    if (!actor) return slotName(key);
    const system = traitSystem(actor, key, slot, otherTrait);
    if (system) return game.i18n.localize(system.label);
    return slotName(key) + " (" + game.i18n.localize("wod.dialog.power.notset") + ")";
}

export function appendVirtues(list, item, slot) {
    const actor = item.actor;
    const type = item.system.type;
    const otherTrait = type === "wod.types.othertraits";
    const group = game.i18n.localize("wod.advantages.virtue.headline");
    const values = ["conscience", "selfcontrol", "courage"];
    if (actor?.type === "PC" && actor.items.some(i => i.type === "Advantage" &&
        i.system.id === "conviction" && i.system.group === "virtue" && i.system.settings?.isvisible !== false)) {
        values.splice(1, 0, "conviction");
    }
    for (const value of values) {
        if (actor && !traitSystem(actor, value, slot, otherTrait)) continue;
        if (!list.some(entry => entry.value === value)) {
            list.push({value, label: virtueLabel(actor, value, slot, type), group});
        }
    }
}

// A native single select submits its first option when no option matches its value.
export function retainSavedTrait(list, item, slot) {
    const value = item?.system?.[slot];
    if ((item?.type === "Power" || item?.type === "Trait") && value && !list.some(entry => entry.value === value)) {
        list.push({value, label: virtueLabel(item.actor, value, slot, item.system.type) ?? value});
    }
    return list;
}
