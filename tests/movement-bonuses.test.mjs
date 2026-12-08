import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { createPcActor, createBonus } from "./helpers/fake-actor.mjs";

const env = installFoundryEnv();
const { default: CombatHelper } = await import("../module/scripts/combat-helpers.js");
const { default: BonusHelper } = await import("../module/scripts/bonus-helpers.js");
const { Bonus, DialogBonus } = await import("../module/dialogs/dialog-bonus.js");

function movementBonus(gait, value, mode, isactive = true) {
    const item = createBonus({ type: "movement_buff", settingtype: gait, value, isactive });
    if (mode !== undefined) item.system.movementmode = mode;
    return item;
}

function powerWith(...bonuses) {
    return { _id: "power", type: "Power", system: { type: "wod.types.disciplinepower", bonuslist: bonuses.map(b => b.system) } };
}

function actorWith(type, ...items) {
    const actor = createPcActor({ type, items });
    actor.system.movement = Object.fromEntries(["walk", "jog", "run", "hjump", "vjump", "fly"].map(key => [key, { value: 0 }]));
    return actor;
}

async function rates(actor) {
    if (actor.type === "PC") {
        const movement = await CombatHelper.CalculateMovementv2(actor);
        return [movement.walk.value, movement.jog.value, movement.run.value];
    }
    const movement = await CombatHelper.CalculateMovement(actor);
    return [movement.walk, movement.jog, movement.run];
}

for (const type of ["PC", "Vampire"]) {
    test(`${type}: a flat two increases a walk of seven to nine`, async () => {
        const actor = actorWith(type, movementBonus("walk", 2, "add"));
        assert.deepEqual(await rates(actor), [9, 14, 26]);
        assert.deepEqual(await rates(actor), [9, 14, 26]);
    });

    test(`${type}: flat bonuses apply before legacy multipliers regardless of item order`, async () => {
        const multiplier = movementBonus("walk", 2);
        const flat = powerWith(movementBonus("walk", 2, "add"));
        for (const items of [[multiplier, flat], [flat, multiplier]]) {
            assert.deepEqual(await rates(actorWith(type, ...items)), [18, 14, 26]);
        }
    });

    test(`${type}: multiple multipliers retain their historical sum and flat bonuses stack per gait`, async () => {
        const actor = actorWith(type, movementBonus("walk", 2), movementBonus("jog", 0),
            movementBonus("run", 1.5, "add"), powerWith(
                movementBonus("walk", 1.5, "multiply"), movementBonus("walk", 2, "add"),
                movementBonus("walk", 3, "add"), movementBonus("jog", 2, "add"),
                movementBonus("run", 100, "add", false)));
        assert.deepEqual(await rates(actor), [42, 0, 27.5]);
    });
}

// Johan's decision on the merged movement bonuses: add first, then multiply.
// A walk of seven with +2 and x3 is (7 + 2) x 3 = 27, whichever item comes first.
for (const type of ["PC", "Vampire"]) {
    for (const [label, bonuses, walk] of [
        ["+2 and x3", [["add", 2], ["multiply", 3]], 27],
        ["+2 and an explicit x0", [["add", 2], ["multiply", 0]], 0],
        ["-2 and x3", [["add", -2], ["multiply", 3]], 15],
        ["+2 alone", [["add", 2]], 9],
        ["x3 alone", [["multiply", 3]], 21]
    ]) test(`${type}: a walk of seven with ${label} is ${walk} in either item order`, async () => {
        const items = bonuses.map(([mode, value]) => movementBonus("walk", value, mode));
        for (const order of [items, [...items].reverse()]) {
            assert.deepEqual(await rates(actorWith(type, ...order)), [walk, 14, 26]);
        }
    });
}

test("a flat bonus is added after the Lupus form on the PC and legacy Werewolf sheets", async () => {
    const legacy = actorWith("Werewolf", movementBonus("walk", 2, "add"));
    legacy.system.shapes = { glabro: {}, crinos: {}, hispo: {}, lupus: { isactive: true } };
    const pc = actorWith("PC", movementBonus("walk", 2, "add"), {
        type: "Trait", system: { type: "wod.types.shapeform", label: "wod.shapes.lupus", isvisible: true, isactive: true }
    });
    pc.system.settings.splat = "werewolf";
    assert.deepEqual(await rates(legacy), [16, 28, 52]);
    assert.deepEqual(await rates(pc), [16, 28, 52]);
});

test("the Lupus form sets the base speed before a flat bonus and a multiplier on the PC and legacy Werewolf sheets", async () => {
    const bonuses = () => [movementBonus("walk", 2, "add"), movementBonus("walk", 3)];
    const legacy = actorWith("Werewolf", ...bonuses());
    legacy.system.shapes = { glabro: {}, crinos: {}, hispo: {}, lupus: { isactive: true } };
    const pc = actorWith("PC", ...bonuses(), {
        type: "Trait", system: { type: "wod.types.shapeform", label: "wod.shapes.lupus", isvisible: true, isactive: true }
    });
    pc.system.settings.splat = "werewolf";
    // (7 x 2 for Lupus + 2) x 3
    assert.deepEqual(await rates(legacy), [48, 28, 52]);
    assert.deepEqual(await rates(pc), [48, 28, 52]);
});

test("the same flat run bonus works across PC Splats without affecting walking or jogging", async () => {
    for (const splat of ["mortal", "vampire", "werewolf", "mage", "wraith", "changeling"]) {
        const pc = actorWith("PC", movementBonus("run", 3, "add"));
        pc.system.settings.splat = splat;
        assert.deepEqual(await rates(pc), [7, 14, 29], splat);
    }
});

test("dropping a flat Bonus onto a Discipline preserves its mode and fractional value in the effects list", async () => {
    globalThis.Item = class { constructor(data) { Object.assign(this, data); } };
    const power = powerWith();
    power.id = power._id;
    Object.defineProperty(power, "update", { value: async update => { power.system = update.system; } });
    const bonus = movementBonus("run", 2.5, "add");
    bonus.id = bonus._id;
    const result = await BonusHelper.applyDroppedBonus(power, bonus);
    assert.equal(result.success, true);
    assert.equal(power.system.bonuslist[0].movementmode, "add");
    const actor = actorWith("PC", power);
    assert.deepEqual(await rates(actor), [7, 14, 28.5]);
    const [effect] = BonusHelper.GetAllAttributeBonus(actor, [], "movement_buff");
    assert.equal(effect.system.movementmode, "add");
    assert.equal(effect.system.value, 2.5);
});

test("an embedded bonus changes mode only on Save and reopens with the saved mode", async () => {
    const power = powerWith(movementBonus("walk", 2));
    const updates = [];
    const actor = { update: async update => updates.push(update) };
    power.update = async update => { power.system.bonuslist = update["system.bonuslist"]; };
    const dialog = Object.assign(Object.create(DialogBonus.prototype), { object: new Bonus(actor, power, 0), render() {} });
    await dialog._onsheetChange({ preventDefault() {}, currentTarget: { dataset: { source: "movementmode" }, value: "add" } });
    assert.equal(dialog.object.bonus.movementmode, "add");
    assert.equal(power.system.bonuslist[0].movementmode, undefined);

    const form = { querySelector: selector => ({ value: selector.includes("bonus_name") ? "Celerity" : "2" }) };
    await dialog._saveForm({ preventDefault() {}, currentTarget: { form } });
    assert.equal(new Bonus(actor, power, 0).bonus.movementmode, "add");
    assert.deepEqual(updates, [{ "system.settings.isupdated": false }]);
    assert.deepEqual(await rates(actorWith("PC", power)), [9, 14, 26]);
});

test("the original multiplier helpers distinguish an explicit zero, a flat-only bonus and no bonus", async () => {
    const actor = actorWith("PC", movementBonus("walk", 0), movementBonus("run", 2, "add"));
    for (const [gait, active, multiplier] of [["walk", true, 0], ["run", true, 1], ["jog", false, 0]]) {
        assert.equal(await BonusHelper.CheckMovementBuff(actor, gait), active);
        assert.equal(await BonusHelper.GetMovementBuff(actor, gait), multiplier);
    }
});

test("effect values display the movement operator and preserve other bonus values", async () => {
    const helpers = new Map();
    globalThis.Handlebars = { registerHelper: (name, fn) => helpers.set(name, fn) };
    const { registerHandlebarsHelpers } = await import("../module/handlebars.js");
    registerHandlebarsHelpers();
    const display = helpers.get("displayBonusValue");
    assert.equal(display(movementBonus("walk", 2).system), "×2");
    assert.equal(display(movementBonus("run", 2.5, "add").system), "+2.5");
    assert.equal(display({ type: "initiative_buff", value: 2 }), 2);
});

async function loadItemSheet() {
    globalThis.foundry.appv1 ??= { sheets: { ItemSheet: class {} } };
    globalThis.foundry.utils.mergeObject ??= (a, b) => ({ ...a, ...b });
    return (await import("../module/items/template/item-sheet.js")).default;
}

function typed(value) {
    return { currentTarget: { value } };
}

const ACCEPTED = [
    ["multiply", "2", 2], ["multiply", "0.5", 0.5], ["multiply", "0,5", 0.5], ["multiply", "x0.5", 0.5],
    ["multiply", "×2", 2], ["multiply", "X 1.5", 1.5], ["multiply", "*2", 2], ["multiply", "", 0],
    ["multiply", "2.", 2], ["multiply", "1,000", 1],
    ["add", "-2", -2], ["add", "−2", -2], ["add", "–2", -2], ["add", "—2", -2], ["add", "－２", -2],
    ["add", "+2", 2], ["add", "＋2", 2], ["add", " -2 ", -2], ["add", " −2", -2], ["add", "２,５", 2.5],
    // Full-width forms are on the explicit list of rewrites.
    ["multiply", "ｘ０．５", 0.5], ["multiply", "＊2", 2], ["add", "﹣2", -2]
];
const REJECTED = [
    ["multiply", "½"], ["add", "½"], ["multiply", "1⁄2"], ["add", "2-"], ["add", "--2"], ["add", "-"],
    ["multiply", "1.2.3"], ["multiply", "1,000.5"], ["multiply", "abc"], ["multiply", "2x"],
    ["add", "x0.5"], ["multiply", "+2"],
    // Superscripts, subscripts and other compatibility digits must not fold into ASCII digits.
    ["multiply", "2²"], ["add", "2²"], ["multiply", "2₂"], ["multiply", "¹2"], ["multiply", "2⁰"],
    ["multiply", "①"], ["multiply", "Ⅻ"], ["multiply", "\u{1D7D0}"], ["multiply", "٢"], ["multiply", "¼"]
];

async function movementEditors(mode) {
    const ItemSheet = await loadItemSheet();
    const bonusItem = movementBonus("walk", 3, mode);
    bonusItem.type = "Bonus";
    const sheet = Object.assign(Object.create(ItemSheet.prototype), { item: bonusItem });
    const dialog = Object.assign(Object.create(DialogBonus.prototype), {
        object: { bonus: { type: "movement_buff", movementmode: mode, value: 3 } }, render() {}
    });
    return {
        async item(input) {
            const event = typed(input);
            sheet._onMovementBuffInput(event);
            sheet._onMovementBuffChange(event);
            return { field: event.currentTarget.value, saved: bonusItem.system.value };
        },
        async power(input) {
            const field = { value: input, dataset: { source: "value", dtype: "Number" } };
            dialog._onMovementBuffInput({ currentTarget: field });
            await dialog._onsheetChange({ preventDefault() {}, currentTarget: field });
            return { field: field.value, saved: dialog.object.bonus.value };
        }
    };
}

test("both movement editors accept a whole number, including pasted signs, and nothing else changes it", async () => {
    for (const [mode, input, expected] of ACCEPTED) {
        const editors = await movementEditors(mode);
        const before = env.warnings.length;
        assert.equal(Number((await editors.item(input)).field), expected, `item ${mode} ${JSON.stringify(input)}`);
        assert.equal((await editors.power(input)).saved, expected, `power ${mode} ${JSON.stringify(input)}`);
        assert.equal(env.warnings.length, before, `no warning for ${JSON.stringify(input)}`);
    }
});

test("both movement editors reject input that is not a whole number and keep the previous value", async () => {
    for (const [mode, input] of REJECTED) {
        const editors = await movementEditors(mode);
        for (const editor of ["item", "power"]) {
            const before = env.warnings.length;
            const result = await editors[editor](input);
            assert.equal(result.field, "3", `${editor} ${mode} ${JSON.stringify(input)} field`);
            assert.equal(result.saved, 3, `${editor} ${mode} ${JSON.stringify(input)} saved`);
            assert.equal(env.warnings.length, before + 1, `${editor} ${mode} ${JSON.stringify(input)} warns`);
        }
    }
});

for (const [pasted, wrong] of [["½", 84], ["2²", 154]]) test(`a pasted ${pasted} keeps the previous multiplier instead of a walk of ${wrong}`, async () => {
    const editors = await movementEditors("multiply");
    for (const editor of ["item", "power"]) {
        const { field } = await editors[editor](pasted);
        const actor = actorWith("PC", movementBonus("walk", Number(field)));
        assert.deepEqual(await rates(actor), [21, 14, 26], editor);
    }
});

for (const typedMinus of ["-2", "\u22122"]) test(`a Bonus item saved with ${typedMinus} in Add mode reopens with -2 and slows a walk of seven to five`, async () => {
    const ItemSheet = await loadItemSheet();
    const bonusItem = movementBonus("walk", 0, "add");
    bonusItem.type = "Bonus";
    const sheet = Object.assign(Object.create(ItemSheet.prototype), { item: bonusItem });
    const event = typed(typedMinus);
    sheet._onMovementBuffInput(event);
    sheet._onMovementBuffChange(event);
    bonusItem.system.value = Number(event.currentTarget.value); // form field is data-dtype="Number"
    const reopened = BonusHelper.asBonuslist([bonusItem.system])[0] ?? bonusItem.system;
    assert.equal(parseFloat(reopened.value), -2);
    for (const type of ["PC", "Vampire"]) {
        assert.deepEqual(await rates(actorWith(type, bonusItem)), [5, 14, 26], type);
    }
});

for (const typedMinus of ["-2", "\u22122"]) test(`a power bonus saved with ${typedMinus} in Add mode reopens with -2 and slows a walk of seven to five`, async () => {
    const power = powerWith(movementBonus("walk", 2));
    power.update = async update => { power.system.bonuslist = update["system.bonuslist"]; };
    const actor = { update: async () => {} };
    const dialog = Object.assign(Object.create(DialogBonus.prototype), { object: new Bonus(actor, power, 0), render() {} });
    await dialog._onsheetChange({ preventDefault() {}, currentTarget: { dataset: { source: "movementmode" }, value: "add" } });
    const field = { value: typedMinus, dataset: { source: "value", dtype: "Number" } };
    dialog._onMovementBuffInput({ currentTarget: field });
    await dialog._onsheetChange({ preventDefault() {}, currentTarget: field });
    const form = { querySelector: selector => selector.includes("bonus_name") ? { value: "Slow" } : field };
    await dialog._saveForm({ preventDefault() {}, currentTarget: { form } });

    const reopened = new Bonus(actor, power, 0).bonus;
    assert.equal(reopened.value, -2);
    assert.equal(reopened.movementmode, "add");
    for (const type of ["PC", "Vampire"]) {
        assert.deepEqual(await rates(actorWith(type, power)), [5, 14, 26], type);
    }
});

test("negative movement bonuses stop at zero instead of producing a negative speed", async () => {
    for (const type of ["PC", "Vampire"]) {
        const slowed = actorWith(type, movementBonus("walk", -10, "add"), movementBonus("run", -2));
        assert.deepEqual(await rates(slowed), [0, 14, 0], type);
    }
});
