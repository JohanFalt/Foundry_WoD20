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

// --- Pool preview, editor scope and transfer (follow-up fixes) ---

/** Simulates the dialog's form: Bonus field, specialty, Willpower and the weapon's own ticks. */
function form(dialog, fields) {
    dialog.element = { querySelector: selector => {
        const name = selector.match(/name="([^"]+)"/)?.[1];
        return name in fields ? fields[name] : null;
    } };
}

async function preview(dialog) {
    assert.equal(dialog._readFormValues(), true);
    return (await dialog._prepareContext()).preview;
}

test("preview: scope ticked and wound penalty -1 shows 5 dice at difficulty 5, the same as the roll", async () => {
    const { actor, cards } = setup();
    actor.system.health.damage.woundpenalty = -1;
    const dialog = open(actor, "A");
    form(dialog, { bonus: { value: "4" }, "localbonus-0": { checked: true }, "localbonus-1": { checked: true } });
    const shown = await preview(dialog);
    assert.deepEqual([shown.dice, shown.difficulty, shown.woundPenalty], [5, 5, -1]);
    const rolled = await roll(dialog, cards);
    assert.deepEqual([rolled.dice, rolled.difficulty], [shown.dice, shown.difficulty]);
});

test("preview: manual Bonus, specialty, wounds and both weapon bonuses match the chat", async () => {
    const { actor, cards } = setup();
    CONFIG.worldofdarkness.usespecialityReduceDiff = true;
    CONFIG.worldofdarkness.specialityReduceDiff = 1;
    actor.system.health.damage.woundpenalty = -2;
    const dialog = open(actor, "A");
    // Bonus typed as 5 (instead of Accuracy 4), specialty ticked, scope +2 ticked, engraving -1 left on.
    form(dialog, { bonus: { value: "5" }, specialty: { checked: true },
        "localbonus-0": { checked: true }, "localbonus-1": { checked: true } });
    const shown = await preview(dialog);
    assert.deepEqual([shown.dice, shown.difficulty], [5, 4]);
    // Reading the form again (as Roll does) must not lower the difficulty twice.
    const rolled = await roll(dialog, cards);
    assert.deepEqual([rolled.dice, rolled.difficulty], [5, 4]);
    CONFIG.worldofdarkness.usespecialityReduceDiff = false;
});

test("preview: an ignored wound penalty is not shown, as in the roll", async () => {
    const { actor, cards } = setup();
    actor.system.health.damage.woundpenalty = -2;
    actor.system.conditions.isignoringpain = true;
    const dialog = open(actor, "A");
    const shown = (await dialog._prepareContext()).preview;
    assert.deepEqual([shown.dice, shown.difficulty, shown.woundPenalty], [4, 5, 0]);
    assert.deepEqual(await roll(dialog, cards).then(r => [r.dice, r.difficulty]), [4, 5]);
});

test("preview follows a fire mode change and a difficulty button, and matches the roll", async () => {
    const { actor, cards } = setup();
    actor.items.find(item => item._id === "A").system.mode = { hasburst: true };
    const dialog = open(actor, "A");
    tick(dialog, "Scope");
    DialogWeaponV2.DEFAULT_OPTIONS.actions.setMode.call(dialog, {}, { value: "burst" });
    let shown = (await dialog._prepareContext()).preview;
    assert.deepEqual([shown.dice, shown.difficulty], [9, 6]);
    DialogWeaponV2.DEFAULT_OPTIONS.actions.setDifficulty.call(dialog, {}, { value: "7" });
    shown = (await dialog._prepareContext()).preview;
    // Button 7 + burst 1, engraving -1.
    assert.deepEqual([shown.dice, shown.difficulty], [9, 7]);
    assert.deepEqual(await roll(dialog, cards).then(r => [r.dice, r.difficulty]), [9, 7]);
});

test("preview names Willpower separately: +3 dice only if it is spent, otherwise +1 success", async () => {
    const { actor } = setup();
    const dialog = open(actor, "A");
    form(dialog, { bonus: { value: "4" }, useWillpower: { checked: true } });
    CONFIG.worldofdarkness.willpowerBonusDice = true;
    let shown = await preview(dialog);
    assert.deepEqual([shown.dice, shown.willpowerDice, shown.willpowerSuccess], [4, 3, false]);
    CONFIG.worldofdarkness.willpowerBonusDice = false;
    shown = await preview(dialog);
    assert.deepEqual([shown.dice, shown.willpowerDice, shown.willpowerSuccess], [4, 0, true]);
});

test("preview is shown for attacks only", async () => {
    const { actor } = setup();
    const dialog = new DialogWeaponV2(actor, structuredClone(actor.items.find(item => item._id === "A")), "damage");
    assert.equal((await dialog._prepareContext()).preview, undefined);
});

test("bonus editor: changing the type of an older entry on a weapon keeps its scope", async () => {
    const { DialogBonus } = await import("../module/dialogs/dialog-bonus.js");
    let dialog;
    DialogBonus.prototype.render = function () { dialog = this; };
    const rifle = { _id: "A", type: "Ranged Weapon", system: { bonuslist: [
        { name: "Old", settingtype: "TYPES.Item.Ranged Weapon", type: "attack_buff", value: 1, isactive: true },
        { name: "Vest", settingtype: "all", type: "soak_buff", value: 1, isactive: true },
        { name: "Soak", settingtype: "bashing", type: "soak_buff", value: 1, isactive: true },
        { name: "Str", settingtype: "strength", type: "attribute_buff", value: 1, isactive: true },
        { name: "Scope", settingtype: LOCAL, type: "attack_buff", value: 2, isactive: false }
    ] } };
    const event = (dataset, value) => ({ preventDefault() {}, currentTarget: { dataset, value } });
    const retype = async (index, type) => {
        BonusHelper.EditBonus(null, rifle, index);
        await dialog._onsheetChange(event({ source: "type" }, type));
        return dialog.object.bonus.settingtype;
    };

    assert.equal(await retype(0, "attack_diff"), "TYPES.Item.Ranged Weapon");
    assert.equal(await retype(1, "soak_diff"), "all");
    assert.equal(await retype(2, "soak_buff"), "all"); // 7.4.0 default for a new soak buff, not weapon_local
    assert.equal(await retype(3, "ability_buff"), "strength");
    assert.equal(await retype(4, "attack_diff"), LOCAL);

    // Older entries keep the full type list; the weapon's own entries offer attack types only.
    BonusHelper.EditBonus(null, rifle, 0);
    assert.ok((await dialog.getData()).listData.BonusLista.some(option => option.value === "soak_buff"));
    BonusHelper.EditBonus(null, rifle, 4);
    assert.deepEqual((await dialog.getData()).listData.BonusLista.map(option => option.value), ["", "attack_buff", "attack_diff"]);
});

test("moving or Ctrl-copying a weapon to another actor keeps its own default ticks; the rest resets as before", async () => {
    const { default: DropHelper } = await import("../module/scripts/drop-helpers.js");
    for (const copy of [false, true]) {
        const rifle = weapon("A", "Ranged Weapon", [scope, engraving,
            { name: "Old", type: "attack_buff", settingtype: "TYPES.Item.Ranged Weapon", value: 1, isactive: true }]);
        rifle.system.isactive = true;
        rifle.system.isequipped = true;
        const source = actorDocument(createPcActor({ _id: "src", items: [rifle] }));
        const deleted = [];
        source.deleteEmbeddedDocuments = async (_type, ids) => { deleted.push(...ids); };
        const target = actorDocument(createPcActor({ _id: "dst", items: [] }));
        const created = [];
        target.createEmbeddedDocuments = async (_type, data) => { created.push(...data); return data; };
        installFoundryEnv({ actors: [source, target] });
        game.user = { id: "player" };
        game.actors.get = id => [source, target].find(actor => actor._id === id);

        assert.equal(await DropHelper.DropToActor(source, { dataset: { itemid: "A" } }, "dst", { copy }), true);
        const moved = created[0];
        assert.deepEqual(moved.system.bonuslist.map(entry => [entry.name, entry.isactive]),
            [["Scope", false], ["Engraving", true], ["Old", false]], copy ? "copy" : "move");
        assert.deepEqual([moved.system.isactive, moved.system.isequipped], [false, false]);
        assert.deepEqual(deleted, copy ? [] : ["A"]);
    }
});

// --- Specialty is counted from the chosen base difficulty, whatever the order of clicks ---

const clickDifficulty = (dialog, value) =>
    DialogWeaponV2.DEFAULT_OPTIONS.actions.setDifficulty.call(dialog, {}, { value: String(value), classList: { add() {} } });
const clickMode = (dialog, value) =>
    DialogWeaponV2.DEFAULT_OPTIONS.actions.setMode.call(dialog, {}, { value, classList: { add() {} } });

/** Dialog on weapon A (engraving -1 on) with the form wired, and a specialty that lowers difficulty by 1. */
function specialtyDialog() {
    const { actor, cards } = setup();
    CONFIG.worldofdarkness.usespecialityReduceDiff = true;
    CONFIG.worldofdarkness.specialityReduceDiff = 1;
    actor.items.find(item => item._id === "A").system.mode = { hasburst: true };
    const dialog = open(actor, "A");
    const fields = { bonus: { value: "4" }, specialty: { checked: false } };
    dialog.element = { querySelectorAll: () => [], querySelector: selector => {
        const name = selector.match(/name="([^"]+)"/)?.[1];
        return name in fields ? fields[name] : null;
    } };
    const setSpecialty = checked => { fields.specialty.checked = checked; dialog._onAttackFieldChange(); };
    const setMode = mode => { clickMode(dialog, mode); fields.bonus.value = String(dialog.object.bonus); };
    return { dialog, cards, setSpecialty, setMode };
}

async function previewAndRoll(dialog, cards) {
    const shown = (await dialog._prepareContext()).preview;
    const rolled = await roll(dialog, cards);
    CONFIG.worldofdarkness.usespecialityReduceDiff = false;
    return [shown.difficulty, rolled.difficulty];
}

test("specialty, then difficulty 7: difficulty 5 in the preview and the chat (7 - 1 specialty - 1 engraving)", async () => {
    const { dialog, cards, setSpecialty } = specialtyDialog();
    setSpecialty(true);
    clickDifficulty(dialog, 7);
    assert.deepEqual(await previewAndRoll(dialog, cards), [5, 5]);
});

test("difficulty 7, then specialty: the same 5", async () => {
    const { dialog, cards, setSpecialty } = specialtyDialog();
    clickDifficulty(dialog, 7);
    setSpecialty(true);
    assert.deepEqual(await previewAndRoll(dialog, cards), [5, 5]);
});

test("burst in either order with the specialty and difficulty 7: 6 (7 + 1 burst - 1 - 1)", async () => {
    for (const order of [["specialty", "burst", "7"], ["burst", "7", "specialty"], ["7", "specialty", "burst"]]) {
        const { dialog, cards, setSpecialty, setMode } = specialtyDialog();
        let expected = 6;
        for (const step of order) {
            if (step === "specialty") setSpecialty(true);
            else if (step === "burst") setMode("burst");
            else clickDifficulty(dialog, 7);
        }
        // setMode resets the base to the weapon's difficulty, as in 7.4.0: 6 + 1 burst - 1 - 1 = 5.
        if (order.at(-1) === "burst") expected = 5;
        assert.deepEqual(await previewAndRoll(dialog, cards), [expected, expected], order.join(" > "));
    }
});

test("unticking the specialty gives the difficulty back, also after a difficulty click", async () => {
    const { dialog, cards, setSpecialty } = specialtyDialog();
    setSpecialty(true);
    clickDifficulty(dialog, 7);
    setSpecialty(false);
    assert.deepEqual(await previewAndRoll(dialog, cards), [6, 6]);
    assert.equal(dialog.object.difficulty, 7);
});

test("the damage step has no specialty: a specialty ticked for the attack does not lower the damage difficulty", async () => {
    // Sheet path: the attack button of weapon A (ActionHelper.RollDialog), attack with the specialty ticked,
    // then the damage step the dialog moves to. The damage template has no specialty field.
    globalThis.Dialog = class {};
    globalThis.Application = class {};
    const { default: ActionHelper } = await import("../module/scripts/action-helpers.js");
    const { actor } = setup();
    const env = installFoundryEnv({ actors: [actor], config: { successesToDamageRolls: true, usespecialityReduceDiff: true, specialityReduceDiff: 1 } });
    installScriptedRoll([8, 8, 8, 8, 8, 8, ...Array(50).fill(2)]);
    opened.length = 0;
    await ActionHelper.RollDialog({ rollitem: "true", itemid: "A", object: "Ranged" }, actor);
    const dialog = opened.at(-1);
    const attackForm = { bonus: { value: "4" }, specialty: { checked: true } };
    dialog.element = { querySelectorAll: () => [], querySelector: selector => attackForm[selector.match(/name="([^"]+)"/)?.[1]] ?? null };
    clickDifficulty(dialog, 7);
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
    const attackCard = env.renderedTemplates.at(-1).data.data;
    // Attack: 7 - 1 specialty - 1 engraving.
    assert.ok(attackCard.info.includes("wod.labels.difficulty: 5"), attackCard.info.join(" | "));

    assert.equal(dialog.weaponState, "damage");
    assert.equal(dialog.object.useSpeciality, false);
    const damageForm = { bonus: { value: String(dialog.object.bonus) } };
    dialog.element = { querySelectorAll: () => [], querySelector: selector => damageForm[selector.match(/name="([^"]+)"/)?.[1]] ?? null };
    clickDifficulty(dialog, 7);
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
    const damageCard = env.renderedTemplates.at(-1).data.data;
    assert.ok(damageCard.info.includes("wod.labels.difficulty: 7"), damageCard.info.join(" | "));
});

test("the damage button on the sheet opens the damage step without a specialty: difficulty as chosen", async () => {
    globalThis.Dialog = class {};
    globalThis.Application = class {};
    const { default: ActionHelper } = await import("../module/scripts/action-helpers.js");
    const { actor, cards } = setup();
    CONFIG.worldofdarkness.usespecialityReduceDiff = true;
    CONFIG.worldofdarkness.specialityReduceDiff = 1;
    opened.length = 0;
    await ActionHelper.RollDialog({ rollitem: "true", itemid: "A", object: "Damage" }, actor);
    const dialog = opened.at(-1);
    assert.equal(dialog.weaponState, "damage");
    const damageForm = { bonus: { value: "4" } };
    dialog.element = { querySelectorAll: () => [], querySelector: selector => damageForm[selector.match(/name="([^"]+)"/)?.[1]] ?? null };
    clickDifficulty(dialog, 7);
    assert.equal(await roll(dialog, cards).then(r => r.difficulty), 7);
    CONFIG.worldofdarkness.usespecialityReduceDiff = false;
});

test("a field change updates the preview line in place, without a re-render that would replace the buttons", async () => {
    const { actor } = setup();
    const dialog = open(actor, "A");
    let renders = 0;
    dialog.render = () => { renders++; };
    const nodes = {
        "[data-preview-dice]": { textContent: "4" },
        "[data-preview-difficulty]": { textContent: "5" },
        "[data-preview-willpowerdice]": { hidden: true },
        "[data-preview-willpowersuccess]": { hidden: true },
        "[data-preview-wounds]": { hidden: true },
        "[data-preview-woundpenalty]": { textContent: "0" },
        "[data-pool-bonus]": { hidden: false },
        "[data-pool-bonus-value]": { textContent: "4" }
    };
    actor.system.health.damage.woundpenalty = -1;
    const fields = { bonus: { value: "5" }, "localbonus-0": { checked: true }, "localbonus-1": { checked: true }, useWillpower: { checked: true } };
    dialog.element = { querySelectorAll: () => [], querySelector: selector =>
        nodes[selector] ?? fields[selector.match(/name="([^"]+)"/)?.[1]] ?? null };
    CONFIG.worldofdarkness.willpowerBonusDice = true;
    await dialog._onAttackFieldChange();
    CONFIG.worldofdarkness.willpowerBonusDice = false;
    assert.equal(renders, 0);
    assert.equal(nodes["[data-preview-difficulty]"].textContent, "5");
    assert.deepEqual([nodes["[data-preview-willpowerdice]"].hidden, nodes["[data-preview-willpowersuccess]"].hidden], [false, true]);
    assert.deepEqual([nodes["[data-preview-wounds]"].hidden, nodes["[data-preview-woundpenalty]"].textContent], [false, "-1"]);
    assert.deepEqual([nodes["[data-pool-bonus]"].hidden, nodes["[data-pool-bonus-value]"].textContent], [false, "5"]);
    assert.equal(nodes["[data-preview-dice]"].textContent, "6");
});
