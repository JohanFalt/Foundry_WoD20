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
