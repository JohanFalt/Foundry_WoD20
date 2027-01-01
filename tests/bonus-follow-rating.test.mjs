import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { createPcActor } from "./helpers/fake-actor.mjs";

installFoundryEnv();
const { default: BonusHelper } = await import("../module/scripts/bonus-helpers.js");
const { canFollowRating } = await import("../module/scripts/bonus-rating.js");
const { advantageDiceBonus } = await import("../module/scripts/advantage-dice-bonus.js");

const follow = (type, settingtype = "", value = 0) => ({ type, settingtype, value, isactive: true, followrating: true });

function discipline(value, bonuslist = [], _id = "celerity") {
    return { _id, type: "Power", name: "Celerity", system: { type: "wod.types.discipline", value, parentid: "", bonuslist } };
}

function power(parentid, bonuslist) {
    return { _id: "power", type: "Power", name: "Power", system: { type: "wod.types.disciplinepower", value: 0, parentid, bonuslist } };
}

test("a bonus on a Discipline follows its dots", async () => {
    const item = discipline(3, [follow("attribute_dice_buff", "dexterity")]);
    const actor = createPcActor({ items: [item] });

    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "dexterity"), 3);
    item.system.value = 5;
    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "dexterity"), 5);
});

test("a bonus on a power follows the dots of the Discipline it is placed under", async () => {
    const actor = createPcActor({ items: [discipline(4), power("celerity", [follow("attribute_auto_buff", "strength")])] });

    assert.equal(await BonusHelper.GetAttributeAutoBuff(actor, "strength"), 4);
});

test("a following bonus without a Discipline gives nothing", async () => {
    const actor = createPcActor({ items: [power("", [follow("attribute_dice_buff", "dexterity", 2)])] });

    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "dexterity"), 0);
});

test("soak and fixed bonuses keep working side by side", async () => {
    const fixed = { type: "soak_buff", settingtype: "all", value: 1, isactive: true };
    const actor = createPcActor({ items: [discipline(2, [follow("soak_buff", "all"), fixed])] });

    assert.equal(await BonusHelper.GetSoakBuff(actor, "all"), 3);
});

test("a type that cannot follow the rating keeps its value", async () => {
    const actor = createPcActor({ items: [discipline(4, [follow("attribute_diff", "dexterity", -1)])] });

    assert.equal(await BonusHelper.GetAttributeBonus(actor, "dexterity"), -1);
});

test("an Advantage dice bonus can follow the rating", () => {
    const willpower = { _id: "wp", type: "Advantage", name: "Willpower", system: { id: "willpower", group: "", settings: { useroll: true } } };
    const actor = createPcActor({ items: [willpower, discipline(3, [follow("advantage_dice_buff", '["","willpower"]')])] });

    assert.equal(advantageDiceBonus(actor, willpower), 3);
});

test("a health level bonus follows the dots, on the chosen level only", async () => {
    const item = discipline(3, [follow("health_buff", "bruised")]);
    const actor = createPcActor({ items: [item] });

    assert.equal(await BonusHelper.GetHealthlevelsBuff(actor, "bruised"), 3);
    assert.equal(await BonusHelper.GetHealthlevelsBuff(actor, "hurt"), 0);
    item.system.value = 5;
    assert.equal(await BonusHelper.GetHealthlevelsBuff(actor, "bruised"), 5);
});

test("a health level bonus on All gives every level the dots of the Discipline", async () => {
    const levels = Object.keys(CONFIG.worldofdarkness.woundLevels);
    const onPower = power("celerity", [follow("health_buff", "all")]);
    const actor = createPcActor({ items: [discipline(3), onPower] });

    assert.equal(levels.length, 7);
    for (const level of levels) assert.equal(await BonusHelper.GetHealthlevelsBuff(actor, level), 3, level);
});

test("main powers and the powers under them can follow a rating", () => {
    assert.equal(canFollowRating(discipline(1)), true);
    assert.equal(canFollowRating(power("celerity", [])), true);
    assert.equal(canFollowRating({ type: "Power", system: { type: "wod.types.combination" } }), false);
    assert.equal(canFollowRating({ type: "Feature", system: { type: "wod.types.merit" } }), false);
});

const off = { type: "attribute_dice_buff", settingtype: "strength", value: 2, isactive: false };

function toggled(isactive, bonuslist) {
    const item = power("celerity", bonuslist);
    item.system.isactive = isactive;
    return item;
}

test("an always active bonus counts while its item is off, and a normal one does not", async () => {
    const actor = createPcActor({ items: [toggled(false, [off, { ...off, value: 3, activation: "always" }])] });

    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "strength"), 3);
});

test("one power swaps Potence dice for automatic successes when it is activated", async () => {
    const dice = { ...follow("attribute_dice_buff", "strength"), activation: "inactive" };
    const autos = { ...follow("attribute_auto_buff", "strength"), isactive: false };
    const item = toggled(false, [dice, autos]);
    const actor = createPcActor({ items: [discipline(3), item] });

    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "strength"), 3);
    assert.equal(await BonusHelper.GetAttributeAutoBuff(actor, "strength"), 0);

    // What the sheet checkbox does
    item.system.isactive = true;
    for (const entry of item.system.bonuslist) entry.isactive = true;

    assert.equal(await BonusHelper.CheckAttributeDiceBuff(actor, "strength"), false);
    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "strength"), 0);
    assert.equal(await BonusHelper.GetAttributeAutoBuff(actor, "strength"), 3);
});

test("the effects list marks how each bonus is activated", () => {
    globalThis.Item = class { constructor(data) { Object.assign(this, data); } };
    const actor = createPcActor({ items: [
        discipline(2, [{ ...off, isactive: true }]),
        toggled(false, [off, { ...off, activation: "always" }, { ...off, activation: "inactive" }])
    ] });

    const list = BonusHelper.GetAllAttributeBonus(actor, [], "attribute_dice_buff");

    assert.deepEqual(list.map(item => [item.activation, item.system.isactive]),
        [["always", true], ["", false], ["always", true], ["inactive", true]]);
});

test("a Discipline bonus without a chosen activation counts whatever is stored", async () => {
    const entry = { type: "attribute_dice_buff", settingtype: "dexterity", value: 2, isactive: false };
    const actor = createPcActor({ items: [discipline(2, [entry])] });

    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "dexterity"), 2);
});

test("the Discipline's box swaps Potence dice for automatic successes, and the effects list follows", async () => {
    globalThis.Item = class { constructor(data) { Object.assign(this, data); } };
    const potence = discipline(3, [
        { ...follow("attribute_dice_buff", "strength"), activation: "inactive" },
        { ...follow("attribute_auto_buff", "strength"), activation: "item" }
    ]);
    const actor = createPcActor({ items: [potence] });
    const row = type => BonusHelper.GetAllAttributeBonus(actor, [], type).map(item => [item.activation, item.system.isactive, item.system.value]);

    potence.system.isactive = false;
    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "strength"), 3);
    assert.equal(await BonusHelper.GetAttributeAutoBuff(actor, "strength"), 0);
    assert.deepEqual(row("attribute_dice_buff"), [["inactive", true, 3]]);
    assert.deepEqual(row("attribute_auto_buff"), [["", false, 3]]);

    potence.system.isactive = true;
    assert.equal(await BonusHelper.GetAttributeDiceBuff(actor, "strength"), 0);
    assert.equal(await BonusHelper.GetAttributeAutoBuff(actor, "strength"), 3);
    assert.deepEqual(row("attribute_dice_buff"), [["inactive", false, 3]]);
    assert.deepEqual(row("attribute_auto_buff"), [["", true, 3]]);
});

async function changedItems(items, documents, userId = "gm") {
    globalThis.Actor ??= class { _onUpdateDescendantDocuments() {} };
    const { WoDActor } = await import("../module/actor/data/wod-actor-base.js");
    game.user = { id: "gm", isGM: true };
    const actor = Object.assign(Object.create(WoDActor.prototype), createPcActor({ items }));
    const updates = [];
    Object.defineProperty(actor, "update", { value: async data => { updates.push(data); } });

    actor._onUpdateDescendantDocuments(actor, "items", documents, [], {}, userId);
    await new Promise(resolve => setTimeout(resolve, 20));
    return updates;
}

test("new dots in a Discipline recalculate a PC's soak", async () => {
    const fortitude = discipline(4, [follow("soak_buff", "all")]);

    const updates = await changedItems([fortitude], [fortitude]);

    // Stamina 2 soaks bashing, Vampire-like settings leave aggravated to Fortitude alone
    assert.equal(updates.length, 1);
    assert.equal(updates[0].system.soak.bashing, 6);
    assert.equal(updates[0].system.soak.aggravated, 4);
});

test("other item changes and other users' changes do not rewrite a PC", async () => {
    const fortitude = discipline(4, [follow("soak_buff", "all")]);
    const feature = { _id: "f", type: "Feature", system: { bonuslist: [] } };

    assert.equal((await changedItems([fortitude, feature], [feature])).length, 0);
    assert.equal((await changedItems([fortitude], [fortitude], "someone-else")).length, 0);
});
