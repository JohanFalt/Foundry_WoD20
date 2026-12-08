import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createBonus } from "./helpers/fake-actor.mjs";

installFoundryEnv({ config: { attributeSettings: "20th" } });
const { calculateTotals } = await import("../module/scripts/totals.js");
const { default: BonusHelper } = await import("../module/scripts/bonus-helpers.js");
const { DialogGeneralRoll, GeneralRoll } = await import("../module/dialogs/dialog-generalroll.js");
const { DialogBonus, Bonus } = await import("../module/dialogs/dialog-bonus.js");

// The Bonus item sheet is an appv1 ItemSheet; the base class only has to accept the submitted form data.
foundry.appv1 = { sheets: { ItemSheet: class {
    get item() { return this.object; }
    async _updateObject(event, formData) { this.submitted = formData; }
} } };
const { default: WoDItemSheet } = await import("../module/items/template/item-sheet.js");

const ALL_ATTRIBUTES = [
    "strength", "dexterity", "stamina",
    "charisma", "manipulation", "appearance", "composure",
    "perception", "intelligence", "wits", "resolve"
];

/** A PC with distinct base values, so a bonus on the wrong Attribute is visible. */
function actorWith(items, attributeSettings = "20th") {
    const base = { strength: 3, dexterity: 2, stamina: 4, charisma: 3, manipulation: 2, appearance: 1, composure: 2,
        perception: 3, intelligence: 2, wits: 4, resolve: 1 };
    const actor = createPcActor({ items });
    actor.system.attributes = Object.fromEntries(ALL_ATTRIBUTES.map(key => [key, {
        label: `wod.attributes.${key}`, value: base[key], bonus: 0, total: base[key], max: 5
    }]));
    installFoundryEnv({ config: { attributeSettings }, actors: [actor] });
    return actor;
}

async function totalsOf(actor) {
    const result = await calculateTotals(structuredClone(actor));
    return Object.fromEntries(ALL_ATTRIBUTES.map(key => [key, result.system.attributes[key].total]));
}

function diff(before, after) {
    return Object.fromEntries(ALL_ATTRIBUTES.map(key => [key, after[key] - before[key]]).filter(([, d]) => d !== 0));
}

test("All Physical +1 raises Strength, Dexterity and Stamina by exactly 1 and nothing else", async () => {
    const before = await totalsOf(actorWith([]));
    const after = await totalsOf(actorWith([createBonus({ type: "attribute_buff", value: 1, settingtype: "all_physical" })]));

    assert.deepEqual(diff(before, after), { strength: 1, dexterity: 1, stamina: 1 });
    assert.equal(after.charisma, before.charisma);
});

test("switching the bonus off restores the previous totals", async () => {
    const bonus = createBonus({ type: "attribute_buff", value: 1, settingtype: "all_physical" });
    const actor = actorWith([bonus]);
    const on = await totalsOf(actor);

    bonus.system.isactive = false;
    const off = await totalsOf(actor);
    const none = await totalsOf(actorWith([]));

    assert.equal(on.dexterity, off.dexterity + 1);
    assert.deepEqual(off, none);
});

for (const attributeSettings of ["20th", "5th"]) {
    test(`All Social and All Mental cover their category in a ${attributeSettings} world`, async () => {
        const before = await totalsOf(actorWith([], attributeSettings));
        const social = await totalsOf(actorWith([createBonus({ type: "attribute_buff", value: 2, settingtype: "all_social" })], attributeSettings));
        const mental = await totalsOf(actorWith([createBonus({ type: "attribute_buff", value: 1, settingtype: "all_mental" })], attributeSettings));

        // 20th shows Appearance and Perception, 5th shows Composure and Resolve; the category covers both sets.
        assert.deepEqual(diff(before, social), { charisma: 2, manipulation: 2, appearance: 2, composure: 2 });
        assert.deepEqual(diff(before, mental), { perception: 1, intelligence: 1, wits: 1, resolve: 1 });
    });
}

test("a category bonus inside an item's bonus list counts like a Bonus item", async () => {
    const power = {
        _id: "power-1", type: "Power", name: "Power",
        system: { bonuslist: [
            { type: "attribute_buff", value: 1, isactive: true, settingtype: "all_physical" },
            { type: "attribute_buff", value: 5, isactive: false, settingtype: "all_mental" }
        ] }
    };
    const before = await totalsOf(actorWith([]));
    const after = await totalsOf(actorWith([power]));

    assert.deepEqual(diff(before, after), { strength: 1, dexterity: 1, stamina: 1 });
});

test("a category bonus adds to a bonus on a single Attribute", async () => {
    const before = await totalsOf(actorWith([]));
    const after = await totalsOf(actorWith([
        createBonus({ type: "attribute_buff", value: 1, settingtype: "all_physical" }),
        createBonus({ type: "attribute_buff", value: 2, settingtype: "dexterity" })
    ]));

    assert.deepEqual(diff(before, after), { strength: 1, dexterity: 3, stamina: 1 });
});

test("only the plain attribute bonus understands categories", async () => {
    const actor = actorWith(["attribute_diff", "attribute_dice_buff", "attribute_auto_buff", "attribute_fixed_value"]
        .map(type => createBonus({ type, value: 3, settingtype: "all_physical" })));

    assert.equal(await BonusHelper.CheckAttributeBonus(actor, "dexterity"), false);
    assert.equal(await BonusHelper.CheckAttributeDiceBuff(actor, "dexterity"), false);
    assert.equal(await BonusHelper.CheckAttributeAutoBuff(actor, "dexterity"), false);
    assert.equal(await BonusHelper.CheckAttributeFixedValue(actor, "dexterity"), false);
    assert.equal(await BonusHelper.CheckAttributeBuff(actor, "dexterity"), false);
});

test("a Dexterity roll gets the All Physical bonus exactly once", async () => {
    const actor = actorWith([createBonus({ type: "attribute_buff", value: 1, settingtype: "all_physical" })]);
    const totals = await calculateTotals(structuredClone(actor));
    actor.system.attributes = totals.system.attributes;
    const doc = actorDocument(actor);
    const env = installFoundryEnv({ config: { attributeSettings: "20th" }, actors: [doc] });

    // The test FormApplication has no default classes, so the dialog is assembled the way its constructor does.
    const dialog = Object.assign(Object.create(DialogGeneralRoll.prototype), {
        object: new GeneralRoll("dexterity", "attribute", doc), actor: doc, isDialog: true, isFreeRole: false,
        options: { classes: [] }, render() {}, close() {}
    });
    const data = await dialog.getData();
    assert.equal(data.object.attributeValue, 3); // Dexterity 2 + 1

    const roll = installScriptedRoll(Array(10).fill(8));
    dialog._generalRoll();
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(roll.rolls.length, 3);
    assert.ok(env.renderedTemplates.length > 0);
});

test("every language names the three categories", () => {
    for (const lang of ["en", "de", "es", "fr", "it", "pt-BR", "uk"]) {
        const bonus = JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url))).wod.labels.bonus;
        for (const key of ["allphysical", "allsocial", "allmental"]) {
            assert.equal(typeof bonus[key], "string", `${lang} ${key}`);
            assert.notEqual(bonus[key], "", `${lang} ${key}`);
        }
    }
});

/** A Feature whose bonus list holds one entry, with update() storing the saved list. */
function powerWith(entry) {
    const power = { _id: "feature-1", type: "Feature", name: "Feature", system: { type: "wod.types.merit", bonuslist: [entry] } };
    Object.defineProperty(power, "update", { value: async update => { power.system.bonuslist = update["system.bonuslist"]; } });
    return power;
}

test("item bonus list: a changed type keeps asking for one Attribute until it is chosen, then Dexterity gets one die", async () => {
    const power = powerWith({ name: "Might", type: "attribute_buff", settingtype: "all_physical", value: 1, isactive: true });
    const env = installFoundryEnv({ config: { attributeSettings: "20th" } });
    const dialog = Object.assign(Object.create(DialogBonus.prototype), { object: new Bonus({ update: async () => {} }, power, 0), render() {} });
    const change = (source, value) => ({ preventDefault() {}, currentTarget: { dataset: { source }, value } });
    const click = (source, value) => ({ preventDefault() {}, currentTarget: { dataset: { source, value } } });
    const save = value => dialog._saveForm({ preventDefault() {}, currentTarget: { form: {
        querySelector: selector => ({ value: selector.includes("bonus_name") ? "Might" : value })
    } } });

    await dialog._onsheetChange(change("type", "attribute_dice_buff"));
    assert.equal((await dialog.getData()).object.needsSingleAttribute, true);
    await save("1");
    assert.deepEqual(env.warnings, ["wod.labels.bonus.chooseattribute"]);
    assert.equal(power.system.bonuslist[0].type, "attribute_buff"); // nothing was saved

    dialog._actionForm(click("settingtype", "dexterity"));
    assert.equal((await dialog.getData()).object.needsSingleAttribute, false);
    await save("1");
    assert.equal(env.warnings.length, 1);

    const reopened = new Bonus(null, power, 0).bonus;
    assert.deepEqual([reopened.type, reopened.settingtype, reopened.value], ["attribute_dice_buff", "dexterity", 1]);

    // Dexterity 2: the total stays 2 and the roll gets 2 + 1 dice.
    const actor = actorWith([power]);
    actor.system.attributes = (await calculateTotals(structuredClone(actor))).system.attributes;
    assert.equal(actor.system.attributes.dexterity.total, 2);
    assert.equal(actor.system.attributes.strength.total, 3);
    const doc = actorDocument(actor);
    installFoundryEnv({ config: { attributeSettings: "20th" }, actors: [doc] });
    const rollDialog = Object.assign(Object.create(DialogGeneralRoll.prototype), {
        object: new GeneralRoll("dexterity", "attribute", doc), actor: doc, isDialog: true, isFreeRole: false,
        options: { classes: [] }, render() {}, close() {}
    });
    assert.equal((await rollDialog.getData()).object.attributeValue, 3);
    const roll = installScriptedRoll(Array(10).fill(8));
    rollDialog._generalRoll();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(roll.rolls.length, 3);
});

test("item bonus list: All Physical itself still saves as a category", async () => {
    const power = powerWith({ name: "Might", type: "attribute_buff", settingtype: "strength", value: 1, isactive: true });
    const env = installFoundryEnv({ config: { attributeSettings: "20th" } });
    const dialog = Object.assign(Object.create(DialogBonus.prototype), { object: new Bonus({ update: async () => {} }, power, 0), render() {} });
    dialog._actionForm({ preventDefault() {}, currentTarget: { dataset: { source: "settingtype", value: "all_physical" } } });
    await dialog._saveForm({ preventDefault() {}, currentTarget: { form: { querySelector: selector => ({ value: selector.includes("bonus_name") ? "Might" : "1" }) } } });

    assert.deepEqual(env.warnings, []);
    assert.equal(power.system.bonuslist[0].settingtype, "all_physical");
});

test("Bonus item sheet: changing the type away from attribute_buff clears a category target and asks for an Attribute", async () => {
    for (const type of ["attribute_diff", "attribute_dice_buff", "attribute_auto_buff", "attribute_fixed_value"]) {
        const env = installFoundryEnv();
        const sheet = Object.assign(Object.create(WoDItemSheet.prototype), {
            object: { type: "Bonus", system: { type: "attribute_buff", settingtype: "all_physical" } }
        });
        await sheet._updateObject({}, { "system.type": type });
        assert.equal(sheet.submitted["system.settingtype"], "", type);
        assert.deepEqual(env.warnings, ["wod.labels.bonus.chooseattribute"], type);
    }

    // A specific Attribute, the plain attribute bonus and other item types are left as they are.
    const env = installFoundryEnv();
    for (const [object, formData] of [
        [{ type: "Bonus", system: { type: "attribute_buff", settingtype: "dexterity" } }, { "system.type": "attribute_dice_buff" }],
        [{ type: "Bonus", system: { type: "attribute_dice_buff", settingtype: "" } }, { "system.type": "attribute_buff", "system.settingtype": "all_social" }],
        [{ type: "Power", system: { type: "attribute_buff", settingtype: "all_physical" } }, { "system.type": "attribute_diff" }]
    ]) {
        const sheet = Object.assign(Object.create(WoDItemSheet.prototype), { object });
        await sheet._updateObject({}, { ...formData });
        assert.deepEqual(sheet.submitted, formData);
    }
    assert.deepEqual(env.warnings, []);
});

test("bonus lists show the translated category name", async () => {
    const helpers = new Map();
    globalThis.Handlebars = { registerHelper: (name, fn) => helpers.set(name, fn) };
    const { registerHandlebarsHelpers } = await import("../module/handlebars.js");
    registerHandlebarsHelpers();
    const label = helpers.get("bonusSettingLabel");

    assert.equal(label("all_physical"), "wod.labels.bonus.allphysical");
    assert.equal(label("all_social"), "wod.labels.bonus.allsocial");
    assert.equal(label("all_mental"), "wod.labels.bonus.allmental");
    assert.equal(label("dexterity"), "dexterity");
    assert.equal(label("weapon_local"), "weapon_local");
    assert.equal(label(""), "");
});
