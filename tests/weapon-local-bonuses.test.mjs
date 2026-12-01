import assert from "node:assert/strict";
import test from "node:test";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { createBonus, createPcActor, actorDocument } from "./helpers/fake-actor.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

const opened = [];
installFoundryEnv();
foundry.applications.api.ApplicationV2 = class {
    constructor() { this.options = { window: {} }; }
    async _prepareContext() { return {}; }
    close() {}
    render() { opened.push(this); }
};
// Bonus editor base class; set before bonus-helpers.js loads dialog-bonus.js.
globalThis.FormApplication = class {
    constructor(object, options) { this.object = object; this.options = { ...options }; }
    getData() { return { object: this.object }; }
    render() {}
};
const { DialogWeaponV2 } = await import("../module/dialogs/dialog-weaponv2.js");
const { default: BonusHelper } = await import("../module/scripts/bonus-helpers.js");

const LOCAL = "weapon_local";
const scope = { name: "Scope", type: "attack_buff", settingtype: LOCAL, value: 2, isactive: false };
const engraving = { name: "Engraving", type: "attack_diff", settingtype: LOCAL, value: -1, isactive: true };

/** Base 4 dice (Accuracy 4, no attribute or ability) at difficulty 6, as in the acceptance test. */
function weapon(id, type = "Ranged Weapon", bonuslist = []) {
    return { _id: id, name: id, type, system: {
        isnatural: false, difficulty: 6, bonuslist: structuredClone(bonuslist),
        attack: { attribute: "", ability: "", accuracy: 4, isrollable: true },
        damage: { attribute: "", bonus: 4, type: "lethal", isrollable: true }
    } };
}

function setup(extraItems = [], actorOverrides = {}) {
    const items = [weapon("A", "Ranged Weapon", [scope, engraving]), weapon("B"), weapon("M", "Melee Weapon"), ...extraItems];
    const actor = actorDocument(createPcActor({ items, ...actorOverrides }));
    actor.getEmbeddedDocument = async (_type, id) => actor.items.find(item => item._id === id);
    const env = installFoundryEnv({ actors: [actor] });
    installScriptedRoll(Array(400).fill(2));
    return { actor, cards: env.renderedTemplates };
}

/** Opens the dialog the way ActionHelper.RollDialog does: on a copy of the item, in attack state. */
function open(actor, id) {
    return new DialogWeaponV2(actor, structuredClone(actor.items.find(item => item._id === id)), "attack");
}

async function roll(dialog, cards) {
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
    const card = cards.at(-1).data.data;
    const difficulty = card.info.find(line => String(line).startsWith("wod.labels.difficulty"));
    return { dice: card.multipleresult[0].dices.length, difficulty: parseInt(String(difficulty).split(":")[1]), info: card.info };
}

const tick = (dialog, name, checked = true) => {
    dialog.object.localBonuses.find(bonus => bonus.name === name).checked = checked;
};

test("acceptance: A 4/ST 5, with the scope 6/ST 5, next attack 4/ST 5 again; B and melee stay 4/ST 6", async () => {
    const { actor, cards } = setup();

    assert.deepEqual(await roll(open(actor, "A"), cards).then(r => [r.dice, r.difficulty]), [4, 5]);

    const withScope = open(actor, "A");
    tick(withScope, "Scope");
    assert.deepEqual(await roll(withScope, cards).then(r => [r.dice, r.difficulty]), [6, 5]);

    assert.deepEqual(await roll(open(actor, "A"), cards).then(r => [r.dice, r.difficulty]), [4, 5]);
    assert.deepEqual(await roll(open(actor, "B"), cards).then(r => [r.dice, r.difficulty]), [4, 6]);
    assert.deepEqual(await roll(open(actor, "M"), cards).then(r => [r.dice, r.difficulty]), [4, 6]);

    // A tick for one attack is not written to the weapon.
    assert.equal(actor.items.find(item => item._id === "A").system.bonuslist[0].isactive, false);
});

test("the dialog shows name, type, value and default tick of the weapon's own bonuses only", () => {
    const { actor } = setup();
    assert.deepEqual(open(actor, "A").object.localBonuses, [
        { name: "Scope", type: "attack_buff", value: 2, checked: false },
        { name: "Engraving", type: "attack_diff", value: -1, checked: true }
    ]);
    assert.deepEqual(open(actor, "B").object.localBonuses, []);
    assert.deepEqual(open(actor, "M").object.localBonuses, []);
});

test("a tick read from the form at roll time counts, and unticking a default bonus removes it", async () => {
    const { actor, cards } = setup();
    const dialog = open(actor, "A");
    const boxes = { bonus: { value: "4" }, 'localbonus-0': { checked: true }, 'localbonus-1': { checked: false } };
    dialog.element = { querySelector: selector => boxes[selector.match(/name="([^"]+)"/)?.[1]] ?? null };
    assert.deepEqual(await roll(dialog, cards).then(r => [r.dice, r.difficulty]), [6, 6]);
});

test("category bonuses keep working as today, alongside the weapon's own bonuses", async () => {
    // Actor-wide Bonus item for all ranged weapons, and an older entry with a category stored on weapon A.
    const actorBonus = createBonus({ type: "attack_buff", value: 2, settingtype: "TYPES.Item.Ranged Weapon" });
    const { actor, cards } = setup([actorBonus]);
    actor.items.find(item => item._id === "A").system.bonuslist.push(
        { name: "Old", type: "attack_buff", settingtype: "TYPES.Item.Ranged Weapon", value: 1, isactive: true });

    const a = open(actor, "A");
    tick(a, "Scope");
    assert.deepEqual(await roll(a, cards).then(r => [r.dice, r.difficulty]), [4 + 2 + 2 + 1, 5]);
    assert.deepEqual(await roll(open(actor, "B"), cards).then(r => [r.dice, r.difficulty]), [4 + 2 + 1, 6]);
    assert.deepEqual(await roll(open(actor, "M"), cards).then(r => [r.dice, r.difficulty]), [4, 6]);

    assert.equal(await BonusHelper.GetAttackBuff(actor, "Ranged Weapon"), 3);
    assert.equal(await BonusHelper.GetAttackDiff(actor, "Ranged Weapon"), 0);
});

test("the chat card shows the summed modifiers, not the bonus names", async () => {
    const { actor, cards } = setup([createBonus({ type: "attack_buff", value: 2, settingtype: "TYPES.Item.Ranged Weapon" })]);
    const dialog = open(actor, "A");
    tick(dialog, "Scope");
    const { info } = await roll(dialog, cards);
    assert.ok(info.includes("wod.dialog.weapon.attackbonuschat 4"), info.join(" | "));
    assert.ok(info.includes("wod.dialog.weapon.attackdiffchat -1"), info.join(" | "));
    assert.ok(!info.some(line => /Scope|Engraving/.test(String(line))), info.join(" | "));
});

test("a tick survives a fire mode change in the same dialog", async () => {
    const { actor, cards } = setup();
    const weaponA = actor.items.find(item => item._id === "A");
    weaponA.system.mode = { hasburst: true };
    const dialog = open(actor, "A");
    tick(dialog, "Scope");
    DialogWeaponV2.DEFAULT_OPTIONS.actions.setMode.call(dialog, {}, { value: "burst" });
    // Burst: +3 dice, +1 difficulty.
    assert.deepEqual(await roll(dialog, cards).then(r => [r.dice, r.difficulty]), [4 + 3 + 2, 6]);
});

test("the dialog uses the bonuses as they were when it opened", async () => {
    const { actor, cards } = setup();
    const dialog = open(actor, "A");
    tick(dialog, "Scope");
    // The GM removes and reorders the entries before the roll.
    actor.items.find(item => item._id === "A").system.bonuslist = [{ ...engraving, value: -3 }];
    assert.deepEqual(await roll(dialog, cards).then(r => [r.dice, r.difficulty]), [6, 5]);
});

test("attack successes still reach the damage roll the existing way", async () => {
    const { actor } = setup();
    const env = installFoundryEnv({ actors: [actor], config: { successesToDamageRolls: true } });
    // Scope ticked: 6 dice at difficulty 5; faces give 3 successes, so 2 extra damage dice.
    installScriptedRoll([8, 8, 8, 2, 2, 2, ...Array(50).fill(2)]);
    const dialog = open(actor, "A");
    tick(dialog, "Scope");
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
    assert.equal(dialog.weaponState, "damage");
    assert.equal(dialog.object.extraSuccesses, 2);
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
    // Damage: weapon bonus 4 + 2 extra successes; the weapon's own attack bonuses are not added to damage.
    assert.equal(env.renderedTemplates.at(-1).data.data.multipleresult[0].dices.length, 6);
});

test("dropping a Bonus on a weapon: matching or empty category becomes the weapon's own bonus, others are refused", async () => {
    class FakeItem {
        constructor(data) { Object.assign(this, data); }
        async update(data) { this.system = data.system; }
    }
    const rifle = () => new FakeItem({ _id: "r", id: "r", type: "Ranged Weapon", system: { isactive: false, bonuslist: [] } });
    const bonus = (type, settingtype, isactive) =>
        ({ _id: "b", id: "b", type: "Bonus", name: "Scope", system: { type, settingtype, value: 2, isactive } });

    let target = rifle();
    let result = await BonusHelper.applyDroppedBonus(target, bonus("attack_buff", "TYPES.Item.Ranged Weapon", false));
    assert.equal(result.success, true);
    assert.deepEqual(target.system.bonuslist, [{ name: "Scope", settingtype: LOCAL, type: "attack_buff", value: 2, isactive: false }]);

    target = rifle();
    result = await BonusHelper.applyDroppedBonus(target, bonus("attack_diff", "", true));
    assert.deepEqual([result.success, target.system.bonuslist[0].settingtype, target.system.bonuslist[0].isactive], [true, LOCAL, true]);

    target = rifle();
    assert.equal((await BonusHelper.applyDroppedBonus(target, bonus("attack_buff", "TYPES.Item.Melee Weapon", true))).reason, "weaponmismatch");
    assert.equal((await BonusHelper.applyDroppedBonus(target, bonus("soak_buff", "all", true))).reason, "weapontype");
    assert.deepEqual(target.system.bonuslist, []);

    const armor = new FakeItem({ _id: "ar", id: "ar", type: "Armor", system: { bonuslist: [] } });
    assert.equal((await BonusHelper.applyDroppedBonus(armor, bonus("soak_buff", "all", true))).reason, "unsupported");
});

test("the actor's effect list leaves out a weapon's own bonuses", () => {
    globalThis.Item = class { constructor(data) { Object.assign(this, data); } };
    const { actor } = setup();
    actor.items.find(item => item._id === "B").system.bonuslist.push(
        { name: "Old", type: "attack_buff", settingtype: "TYPES.Item.Ranged Weapon", value: 1, isactive: true });
    const listed = BonusHelper.GetAllAttributeBonus(actor, [], "attack_buff").concat(
        BonusHelper.GetAllAttributeBonus(actor, [], "attack_diff"));
    assert.deepEqual(listed.map(item => item.name), ["Old"]);
});

test("PC and legacy actor sheets reach the same dialog through ActionHelper.RollDialog", async () => {
    globalThis.Dialog = class {};
    globalThis.Application = class {};
    const { default: ActionHelper } = await import("../module/scripts/action-helpers.js");
    for (const type of ["PC", "Mortal"]) {
        const { actor, cards } = setup([], { type });
        opened.length = 0;
        await ActionHelper.RollDialog({ rollitem: "true", itemid: "A", object: "Ranged" }, actor);
        const dialog = opened.at(-1);
        assert.ok(dialog instanceof DialogWeaponV2, type);
        tick(dialog, "Scope");
        assert.deepEqual(await roll(dialog, cards).then(r => [r.dice, r.difficulty]), [6, 5], type);
    }
});

test("bonus editor on a weapon: only attack types, type change makes the bonus the weapon's own, default tick can be set", async () => {
    const { DialogBonus } = await import("../module/dialogs/dialog-bonus.js");
    const rifle = { _id: "A", type: "Ranged Weapon", system: { bonuslist: [
        { name: "", settingtype: LOCAL, type: "", value: 0, isactive: false },
        { name: "Old", settingtype: "TYPES.Item.Ranged Weapon", type: "attack_buff", value: 1, isactive: true }
    ] } };
    // EditBonus renders a DialogBonus; capture it.
    let dialog;
    DialogBonus.prototype.render = function () { dialog = this; };
    const edit = id => BonusHelper.EditBonus(null, rifle, id);
    edit(0);
    const data = await dialog.getData();
    assert.deepEqual(data.listData.BonusLista.map(option => option.value), ["", "attack_buff", "attack_diff"]);
    assert.equal(data.object.isWeaponLocal, true);

    const event = (dataset, value) => ({ preventDefault() {}, currentTarget: { dataset, value } });
    await dialog._onsheetChange(event({ source: "type" }, "attack_diff"));
    assert.equal(dialog.object.bonus.settingtype, LOCAL);
    dialog._actionForm({ preventDefault() {}, currentTarget: { dataset: { source: "isactive", value: "true", dtype: "Boolean" } } });
    assert.equal(dialog.object.bonus.isactive, true);

    edit(1);
    assert.equal((await dialog.getData()).object.isWeaponLocal, false);
});
