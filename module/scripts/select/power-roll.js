/**
 * Power roll selector lists used by `templates/sheets/parts/power_rollable.html`.
 *
 * Exposes:
 * - `getPowerDice1List(itemData)` -> `listData.Dice1List`
 * - `getPowerDice2List(itemData)` -> `listData.Dice2List`
 *
 * Returns arrays with optional `group` for optgroup support.
 * When the item is owned by a PC actor, Dice1List also includes that actor's
 * rollable Advantage items whose `system.id` is not already in the list.
 * For Power items both lists do, together with the actor's Renown and Hunter
 * Virtues. Charms keep their fixed list. Item and Trait documents keep the
 * fixed Dice2List, because their roll dialogs only read Abilities from dice2.
 *
 * Every `value` must be unique within a list. `selectOptions` marks all options
 * that share the saved value as selected, and the browser then shows the last one.
 */

import { appendVirtues, retainSavedTrait, virtueLabel } from "./virtue-labels.js";
import { selectPlaceholder } from "./utils.js";
import { isRenownTrack, resolvePCRenownTrait } from "../renown-helpers.js";

/** One option for Glamour and Mana, which share the same stored value. */
function glamourOption(group) {
  return {
    value: "glamour",
    label: `${game.i18n.localize("wod.advantages.glamour")} / ${game.i18n.localize("wod.advantages.mana")}`,
    group
  };
}

// Hunter Virtues add their permanent rating to a pool although they have no standalone roll.
const HUNTER_VIRTUES = ["mercy", "vision", "zeal"];

function isPCPower(itemData) {
  return itemData?.type === "Power" && itemData.actor?.type === "PC";
}

/**
 * Adds the rollable Advantages of a PC actor that are not already selectable.
 * Called once for the Virtue group and once for all others, to keep the group order.
 */
function addAdvantageOptions(list, itemData, slot, virtues) {
  const actor = itemData?.actor;
  if (actor?.type !== "PC") return;

  const existingValues = new Set(list.map((entry) => entry.value));
  const group = game.i18n.localize(virtues ? "wod.advantages.virtue.headline" : "wod.advantages.advantages");

  for (const item of actor.items) {
    if (item.type !== "Advantage") continue;

    const { id, label, settings, group: itemGroup } = item.system ?? {};
    if (!id || existingValues.has(id)) continue;
    if (itemData.system.type === "wod.types.gift" && itemGroup === "renown") continue;
    if ((itemGroup === "virtue" || itemGroup === "huntervirtue") !== virtues) continue;

    const isHunterVirtue = itemGroup === "huntervirtue" && HUNTER_VIRTUES.includes(id) && settings?.isvisible;
    if (!settings?.useroll && !(isHunterVirtue && isPCPower(itemData))) continue;

    list.push({
      value: id,
      label: virtueLabel(actor, id, slot, itemData.system?.type) ?? (game.i18n.localize(label) || item.name),
      group
    });
    existingValues.add(id);
  }
}

/** An embedded Gift always uses its owner, including a PC stored in a pack. */
function addRenownOptions(list, itemData) {
  const actor = itemData?.actor;
  const type = itemData?.system?.type;
  let tracks;
  if (isPCPower(itemData)) {
    tracks = actor.items.filter(item => item.system?.settings?.isvisible &&
      (type === "wod.types.gift" ? isRenownTrack(item) : resolvePCRenownTrait(item)));
  } else if (itemData?.pack && !actor && itemData.type === "Power" && type === "wod.types.gift") {
    tracks = game.worldofdarkness?.powers?.renown ?? [];
  } else {
    return;
  }

  const existingValues = new Set(list.map(entry => entry.value));
  const group = game.i18n.localize("wod.advantages.renown");
  for (const item of tracks) {
    if (existingValues.has(item.system.id)) continue;

    list.push({ value: item.system.id, label: game.i18n.localize(item.system.label), group });
    existingValues.add(item.system.id);
  }
}

export function getPowerDice1List(itemData) {
  const list = [
    {
      value: "",
      label: selectPlaceholder("wod.labels.power.noattribute")
    }
  ];

  const type = itemData?.system?.type;
  const actor = itemData?.actor;
  const attrSetting = CONFIG.worldofdarkness.attributeSettings;

  // Charms
  if (type === "wod.types.charm") {
    list.push({ value: "rage", label: game.i18n.localize("wod.advantages.rage") });
    list.push({ value: "gnosis", label: game.i18n.localize("wod.advantages.gnosis") });
    list.push({ value: "willpower", label: game.i18n.localize("wod.advantages.willpower") });
    return retainSavedTrait(list, itemData, "dice1");
  }

  // Attributes
  if (attrSetting === "5th") {
    for (const attribute in CONFIG.worldofdarkness.attributes) {
      list.push({
        value: attribute,
        label: game.i18n.localize(CONFIG.worldofdarkness.attributes[attribute])
      });
    }
  }
  if (attrSetting === "20th") {
    for (const attribute in CONFIG.worldofdarkness.attributes20) {
      list.push({
        value: attribute,
        label: game.i18n.localize(CONFIG.worldofdarkness.attributes20[attribute])
      });
    }
  }

  // Hekau Powers: allow abilities
  if (type === "wod.types.hekaupower") {
    list.push({
      value: "custom",
      label: selectPlaceholder("wod.labels.usesecondary")
    });

    for (const ability in CONFIG.worldofdarkness.talents) {
      if (ability === "technology") continue;
      list.push({
        value: ability,
        label: game.i18n.localize(CONFIG.worldofdarkness.talents[ability]),
        group: game.i18n.localize("wod.abilities.talents")
      });
    }
    for (const ability in CONFIG.worldofdarkness.skills) {
      if (ability === "technology") continue;
      list.push({
        value: ability,
        label: game.i18n.localize(CONFIG.worldofdarkness.skills[ability]),
        group: game.i18n.localize("wod.abilities.skills")
      });
    }
    for (const ability in CONFIG.worldofdarkness.knowledges) {
      if (ability === "research") continue;
      list.push({
        value: ability,
        label: game.i18n.localize(CONFIG.worldofdarkness.knowledges[ability]),
        group: game.i18n.localize("wod.abilities.knowledges")
      });
    }
  }

  // Advantages
  const advGroup = game.i18n.localize("wod.advantages.advantages");
  list.push({
    value: "willpower",
    label: game.i18n.localize("wod.advantages.willpower"),
    group: advGroup
  });

  if (actor && type === "wod.types.othertraits") {
    if (actor.type === "PC") {
      const advantages = actor.items.filter(item => item.type === "Advantage" && item.system.settings.isvisible);
      const existingValues = new Set(list.map((entry) => entry.value));
      if (actor.system?.settings?.hasvirtue) {
        // Listed in the Virtue group below
        for (const id of ["conscience", "selfcontrol", "courage"]) existingValues.add(id);
        // Only as a Virtue (Demon). A Hunter's Conviction is a resource and stays under Advantages.
        if (advantages.some(({ system }) => system.id === "conviction" && system.group === "virtue")) existingValues.add("conviction");
      }

      advantages.forEach(advantage => {
        const id = advantage.system.id;
        if (!id || existingValues.has(id)) return;

        list.push({ value: id, label: virtueLabel(actor, id, "dice1", type) ?? game.i18n.localize(advantage.system.label), group: advGroup });
        existingValues.add(id);
      });
    }
    else {
      if (actor.system?.settings?.hasrage)
        list.push({ value: "rage", label: game.i18n.localize("wod.advantages.rage"), group: advGroup });
      if (actor.system?.settings?.hasgnosis)
        list.push({ value: "gnosis", label: game.i18n.localize("wod.advantages.gnosis"), group: advGroup });
      if (actor.system?.settings?.hasglamour)
        list.push(glamourOption(advGroup));
      if (actor.system?.settings?.hasbanality)
        list.push({ value: "banality", label: game.i18n.localize("wod.advantages.banality"), group: advGroup });
      if (actor.system?.settings?.hasnightmare)
        list.push({ value: "nightmare", label: game.i18n.localize("wod.advantages.nightmare"), group: advGroup });
      if (actor.system?.settings?.hasfaith)
        list.push({ value: "faith", label: game.i18n.localize("wod.advantages.faith"), group: advGroup });
      if (actor.system?.settings?.hastorment)
        list.push({ value: "torment", label: game.i18n.localize("wod.advantages.torment"), group: advGroup });
      if (actor.type === CONFIG.worldofdarkness.sheettype.mage)
        list.push({ value: "arete", label: game.i18n.localize("wod.advantages.arete"), group: advGroup });
    }    

    if (actor.system?.settings?.haspath && !list.some((entry) => entry.value === "path"))
      list.push({ value: "path", label: game.i18n.localize("wod.advantages.path.headline"), group: advGroup });

    if (actor.system?.settings?.hasvirtue) {
      appendVirtues(list, itemData, "dice1");
    }
  }

  if (type === "wod.types.artpower" || type === "wod.types.power" || type === "wod.types.treasure") {
    list.push(glamourOption(advGroup));
    list.push({ value: "nightmare", label: game.i18n.localize("wod.advantages.nightmare"), group: advGroup });
    list.push({ value: "banality", label: game.i18n.localize("wod.advantages.banality"), group: advGroup });
  }

  if (type === "wod.types.relic") {
    list.push({ value: "faith", label: game.i18n.localize("wod.advantages.faith"), group: advGroup });
  }

  if (type === "wod.types.device" || type === "wod.types.talisman" || type === "wod.types.trinket") {
    list.push({ value: "arete", label: game.i18n.localize("wod.advantages.arete"), group: advGroup });
  }

  if (type === "wod.types.gift" || type === "wod.types.rite" || type === "wod.types.power") {
    list.push({ value: "rage", label: game.i18n.localize("wod.advantages.rage"), group: advGroup });
    list.push({ value: "gnosis", label: game.i18n.localize("wod.advantages.gnosis"), group: advGroup });
  }

  if (type === "wod.types.shapeform") {
    list.push({ value: "essence", label: game.i18n.localize("wod.advantages.essence"), group: advGroup });
  }

  addRenownOptions(list, itemData);

  if (type === "wod.types.disciplinepower" || type === "wod.types.combination" || type === "wod.types.power") {
    list.push({ value: "path", label: game.i18n.localize("wod.advantages.path.headline"), group: advGroup });

    appendVirtues(list, itemData, "dice1");
  }

  // Owned by a PC: append rollable advantages on the actor that are not already selectable
  addAdvantageOptions(list, itemData, "dice1", false);
  addAdvantageOptions(list, itemData, "dice1", true);

  return retainSavedTrait(list, itemData, "dice1");
}

export function getPowerDice2List(itemData) {
  const list = [
    {
      value: "",
      label: selectPlaceholder("wod.labels.power.noability")
    }
  ];

  const type = itemData?.system?.type;
  const attrSetting = CONFIG.worldofdarkness.attributeSettings;

  // Charms do not use dice2
  if (type === "wod.types.charm") return retainSavedTrait(list, itemData, "dice2");

  list.push({ value: "custom", label: selectPlaceholder("wod.labels.usesecondary") });

  for (const ability in CONFIG.worldofdarkness.talents) {
    list.push({
      value: ability,
      label: game.i18n.localize(CONFIG.worldofdarkness.talents[ability]),
      group: game.i18n.localize("wod.abilities.talents")
    });
  }
  for (const ability in CONFIG.worldofdarkness.skills) {
    if (ability === "technology") continue;
    list.push({
      value: ability,
      label: game.i18n.localize(CONFIG.worldofdarkness.skills[ability]),
      group: game.i18n.localize("wod.abilities.skills")
    });
  }
  for (const ability in CONFIG.worldofdarkness.knowledges) {
    if (ability === "research") continue;
    list.push({
      value: ability,
      label: game.i18n.localize(CONFIG.worldofdarkness.knowledges[ability]),
      group: game.i18n.localize("wod.abilities.knowledges")
    });
  }

  // Discipline powers can use attributes + path/virtues
  const usesVampireTraits = type === "wod.types.disciplinepower" || type === "wod.types.combination" || type === "wod.types.power";

  if (usesVampireTraits) {
    const attrGroup = game.i18n.localize("wod.attributes.attributes");

    if (attrSetting === "5th") {
      for (const attribute in CONFIG.worldofdarkness.attributes) {
        list.push({
          value: attribute,
          label: game.i18n.localize(CONFIG.worldofdarkness.attributes[attribute]),
          group: attrGroup
        });
      }
    }
    if (attrSetting === "20th") {
      for (const attribute in CONFIG.worldofdarkness.attributes20) {
        list.push({
          value: attribute,
          label: game.i18n.localize(CONFIG.worldofdarkness.attributes20[attribute]),
          group: attrGroup
        });
      }
    }

    list.push({
      value: "path",
      label: game.i18n.localize("wod.advantages.path.headline"),
      group: game.i18n.localize("wod.advantages.advantages")
    });
  }

  if (isPCPower(itemData)) addAdvantageOptions(list, itemData, "dice2", false);
  addRenownOptions(list, itemData);

  // Hunter virtues (for edges and some powers)
  if (type === "wod.types.edgepower" || type === "wod.types.power") {
    const virtueGroup = game.i18n.localize("wod.advantages.virtue.headline");
    list.push({ value: "mercy", label: game.i18n.localize("wod.advantages.virtue.mercy"), group: virtueGroup });
    list.push({ value: "vision", label: game.i18n.localize("wod.advantages.virtue.vision"), group: virtueGroup });
    list.push({ value: "zeal", label: game.i18n.localize("wod.advantages.virtue.zeal"), group: virtueGroup });
  }

  if (usesVampireTraits) {
    appendVirtues(list, itemData, "dice2");
  }

  if (isPCPower(itemData)) addAdvantageOptions(list, itemData, "dice2", true);

  // keep `attrSetting` to preserve signature parity (even if not used beyond above)
  void attrSetting;
  return retainSavedTrait(list, itemData, "dice2");
}
























