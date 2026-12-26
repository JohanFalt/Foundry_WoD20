import test from "node:test";
import assert from "node:assert/strict";
import {installEnvWithRegister} from "./helpers/advantage-register.mjs";
import {actorDocument, createPcActor, createAdvantage, createBonus} from "./helpers/fake-actor.mjs";
import {installScriptedRoll} from "./helpers/scripted-roll.mjs";
import {advantageDiceBonus, advantageTargetOptions, ADVANTAGE_DICE_BUFF} from "../module/scripts/advantage-dice-bonus.js";

installEnvWithRegister();
const {default: API} = await import("../module/actor/api-handler.js");
const {default: Action} = await import("../module/scripts/action-helpers.js");
const {Power, DialogPower} = await import("../module/dialogs/dialog-power.js");
const {GeneralRoll, DialogGeneralRoll} = await import("../module/dialogs/dialog-generalroll.js");
const {Rote, DialogAreteCasting} = await import("../module/dialogs/dialog-aretecasting.js");
const {VampireFrenzy, WerewolfFrenzy, DialogCheckFrenzy} = await import("../module/dialogs/dialog-checkfrenzy.js");

function track(id, roll, group = "") {
    const item = createAdvantage({id, permanent: roll});
    Object.assign(item.system, {group, label: id, roll});
    item.system.settings.useroll = true;
    return item;
}

function buff(item, value = 2, source) {
    const key = [item.system.group, item.system.id];
    if (source) key.push(source);
    return createBonus({type: ADVANTAGE_DICE_BUFF, settingtype: JSON.stringify(key), value});
}

function pc(...items) {
    const actor = actorDocument(createPcActor({items, system: {advantages: {virtues: {}}, abilities: {}, listdata: {powerAbilities: []}}}));
    actor.api = new API(actor);
    actor.system.attributes.wits.total = actor.system.attributes.wits.value = 3;
    return actor;
}

async function checkDice(actor, count, perform, edition = "20th") {
    const env = installEnvWithRegister({actors: [actor], config: {attributeSettings: edition, specialityLevel: 4}});
    game.user = {id: "qa", isGM: true};
    installScriptedRoll(Array(30).fill(8));
    await perform();
    await new Promise(setImmediate);
    assert.equal(env.chatMessages.length, 1);
    const dice = env.chatMessages[0].rolls;
    assert.equal(dice.length, count);
    assert.ok(dice.every(die => die.formula === "1d10" && die.terms[0].results.length === 1));
}

function checkPower(actor, first, second, count, edition) {
    return checkDice(actor, count, async () => {
        const power = new Power({name: "Power", system: {type: "wod.types.power", dice1: first, dice2: second, bonus: 0, difficulty: 6}});
        const dialog = new DialogPower(actor, power);
        await dialog.getData();
        await dialog.getData();
        await dialog._rollPower();
    }, edition);
}

function checkWillpowerSheet(actor, edition) {
    return checkDice(actor, 7, async () => {
        const dialog = Object.assign(Object.create(DialogGeneralRoll.prototype), {
            actor, object: new GeneralRoll("willpower", "noability", actor), options: {classes: []},
            isDialog: true, isFreeRole: false, render() {}, close() {}
        });
        await dialog.getData();
        await dialog.getData();
        dialog._generalRoll();
    }, edition);
}

test("Willpower from sheet/API and each power slot; duplicate slots count independent entries once", async () => {
    const wp = track("willpower", 5);
    const actor = pc(wp, buff(wp));
    await checkWillpowerSheet(actor);
    await checkDice(actor, 7, () => actor.api.rollAdvantage("willpower"));
    await checkPower(actor, "willpower", "wits", 10);
    await checkPower(actor, "wits", "willpower", 10);
    await checkPower(actor, "willpower", "willpower", 12);
    actor.items.push({type: "Item", system: {bonuslist: [buff(wp, 1).system]}});
    await checkPower(actor, "willpower", "willpower", 13);
    assert.equal(wp.system.roll, 5);
});

test("qualified target must resolve to the rolled document, including a rollable zero", async () => {
    const virtue = track("conviction", 0, "virtue");
    const resource = track("conviction", 2);
    resource.system.settings.useroll = false;
    const bonus = buff(virtue);
    const actor = pc(virtue, resource, bonus, buff(resource));
    assert.deepEqual((await advantageTargetOptions(actor)).map(o => o.value), [bonus.system.settingtype]);
    assert.equal(advantageDiceBonus(actor, resource), 0);
    assert.equal(advantageDiceBonus(actor, {type: "Ability", system: virtue.system}), 0);
    await checkPower(actor, "wits", "conviction", 5);
    bonus.system.isactive = false;
    await checkPower(actor, "wits", "conviction", 3);
    const missing = pc(bonus);
    bonus.system.isactive = true;
    await checkPower(missing, "wits", "conviction", 3);
    assert.equal(advantageDiceBonus({...actor, type: "Hunter"}, virtue), 0);
});

test("ambiguous Faith is inert; both source fields can distinguish tracks until a source is shared", async () => {
    const left = track("faith", 3);
    const right = track("faith", 1);
    left.system.settings.itemuuid = "Compendium.a.b.Item.first";
    right._stats = {compendiumSource: "Compendium.a.b.Item.second"};
    const actor = pc(left, right, buff(left));
    assert.equal(advantageDiceBonus(actor, left), 0);
    const options = await advantageTargetOptions(actor);
    assert.deepEqual(new Set(options.map(o => JSON.parse(o.value)[2])), new Set([left.system.settings.itemuuid, right._stats.compendiumSource]));
    actor.items.push(buff(right, 2, right._stats.compendiumSource));
    assert.equal(advantageDiceBonus(actor, right), 2);
    assert.equal(advantageDiceBonus(actor, left), 0);
    left._stats = {...right._stats};
    assert.equal(advantageDiceBonus(actor, right), 0);
});

test("Paradox keeps the sheet and API wound rules", async () => {
    const paradox = track("paradox", 3);
    const actor = pc(paradox);
    actor.system.advantages.paradox = structuredClone(paradox);
    const sheet = () => Action.RollParadox({preventDefault() {}}, actor);
    const api = () => actor.api.rollAdvantage("paradox");
    await checkDice(actor, 3, sheet);
    await checkDice(actor, 3, api);
    actor.items.push(buff(paradox));
    await checkDice(actor, 5, sheet);
    await checkDice(actor, 5, api);
    actor.system.health.damage.woundpenalty = -2;
    await checkDice(actor, 5, sheet);
    await checkDice(actor, 3, api);
});

test("Arete receives dice without changing Prime or spell difficulty", async () => {
    const arete = track("arete", 3);
    const prime = {id: "prime", value: 2, label: "Prime", settings: {isvisible: true}};
    const actor = pc(arete, buff(arete), {type: "Sphere", system: prime});
    actor.system.spheres = {prime};
    await checkDice(actor, 5, async () => {
        const spell = Object.assign(new Rote(), {spelltype: "coincidental", selectedSpheres: {prime: 2}});
        const dialog = new DialogAreteCasting(actor, spell);
        dialog.close = () => {};
        assert.equal(dialog.getData().spheres[0].system.value, 2);
        await dialog._castSpell();
        assert.equal(spell.totalDifficulty, 5);
    });
});

test("frenzy applies the Self-Control bonus before the blood cap", async () => {
    const control = track("selfcontrol", 4, "virtue");
    const blood = track("bloodpool", 10);
    const actor = pc(control, blood, buff(control));
    for (const [current, dice] of [[10, 6], [3, 3]]) {
        blood.system.temporary = current;
        await checkDice(actor, dice, async () => {
            const object = new VampireFrenzy({type: "Vampire"});
            const dialog = Object.assign(Object.create(DialogCheckFrenzy.prototype), {actor, object, render() {}, close() {}});
            await dialog._checkFrenzy({preventDefault() {}});
        });
    }
});

test("5th edition Willpower: sheet, API and both saved power slots", async () => {
    const wp = track("willpower", 5);
    wp.system.label = "wod.advantages.willpower";
    const actor = pc(wp, buff(wp));
    for (const [id, value] of [["resolve", 3], ["composure", 2]]) {
        actor.system.attributes[id] = {value, total: value, speciality: ""};
    }
    await checkWillpowerSheet(actor, "5th");
    await checkDice(actor, 7, () => actor.api.rollAdvantage("willpower"), "5th");
    await checkPower(actor, "willpower", "willpower", 12, "5th");
});

test("Path in both slots adds its bonus once", async () => {
    const path = track("path", 7);
    const actor = pc(path, buff(path));
    actor.system.advantages.path = structuredClone(path);
    await checkPower(actor, "path", "path", 16);
    await checkPower(actor, "path", "wits", 12);
    await checkPower(actor, "wits", "path", 12);
});

test("a Werewolf frenzy check rolls Rage 5 plus two dice", async () => {
    const rage = track("rage", 5);
    const actor = pc(rage, buff(rage));
    actor.system.bio = {splatfields: {auspice: {value: ""}}};
    await checkDice(actor, 7, async () => {
        const object = new WerewolfFrenzy(actor, {type: "Werewolf"});
        object.selectedMoon = "full";
        const dialog = Object.assign(Object.create(DialogCheckFrenzy.prototype), {actor, object, render() {}, close() {}});
        await dialog._checkFrenzy({preventDefault() {}});
    });
});

for (const editor of ["standalone", "embedded"]) {
    test(editor + " editor saves only a qualified target on the owner", async () => {
        const env = installEnvWithRegister();
        const wp = track("willpower", 5);
        const actor = pc(wp);
        const item = buff(wp);
        item.actor = actor;
        const saved = [];
        const valid = item.system.settingtype;
        let submit;
        if (editor === "standalone") {
            foundry.appv1 = {sheets: {ItemSheet: class {
                async _updateObject(event, form) { saved.push(form["system.settingtype"]); }
            }}};
            const {default: Sheet} = await import("../module/items/template/item-sheet.js");
            const sheet = Object.assign(Object.create(Sheet.prototype), {item});
            submit = value => sheet._updateObject({}, {"system.settingtype": value});
        } else {
            const {DialogBonus, Bonus} = await import("../module/dialogs/dialog-bonus.js");
            const carrier = {system: {bonuslist: [item.system]}, update: data => saved.push(data["system.bonuslist"][0].settingtype)};
            const object = new Bonus(actor, carrier, 0);
            const dialog = Object.assign(Object.create(DialogBonus.prototype), {actor, object, render() {}});
            submit = value => {
                object.bonus.settingtype = value;
                return dialog._saveForm({preventDefault() {}, currentTarget: {form: {
                    querySelector: key => key.includes("bonus_name") ? {value: "Bonus"} : null
                }}});
            };
        }
        await submit(valid);
        await submit("");
        await submit('["","absent"]');
        // The item sheet still saves the rest of the form when the target is invalid.
        assert.deepEqual(saved, editor === "standalone" ? [valid, undefined, undefined] : [valid]);
        assert.equal(env.warnings.length, 2);
    });
}

test("chat and dialog values name the Advantage bonus separately", async () => {
    const wp = track("willpower", 5);
    const actor = pc(wp, buff(wp));
    installEnvWithRegister({actors: [actor], config: {attributeSettings: "20th", specialityLevel: 4}});
    game.user = {id: "qa", isGM: true};
    const object = new GeneralRoll("willpower", "noability", actor);
    const dialog = Object.assign(Object.create(DialogGeneralRoll.prototype), {
        actor, object, options: {classes: []}, isDialog: true, isFreeRole: false
    });
    const data = await dialog.getData();
    assert.equal(data.object.attributeValue, 5);
    assert.equal(data.object.advantageBonus, 2);
});

const {Magicitem, DialogItem} = await import("../module/dialogs/dialog-item.js");
const {OtherTrait, DialogRoll} = await import("../module/dialogs/dialog-trait.js");

const rollable = {name: "Thing", type: "Item", system: {dice1: "willpower", dice2: "", bonus: 0, difficulty: 6, type: "wod.types.othertraits"}};

for (const [name, Model, Dialog] of [["item", Magicitem, DialogItem], ["trait", OtherTrait, DialogRoll]]) {
    test(name + " rolls with an Advantage in the pool add the bonus once", async () => {
        const wp = track("willpower", 5);
        const actor = pc(wp, buff(wp));
        await checkDice(actor, 7, async () => {
            const dialog = Object.assign(Object.create(Dialog.prototype), {actor, object: new Model(rollable), close() {}});
            Object.getPrototypeOf(Dialog.prototype).getData ??= function () { return {object: this.object}; };
            await dialog.getData();
            await dialog.getData();
            await dialog._rollPower();
        });
    });
}

function fetish(actor) {
    actor.getEmbeddedDocument = async () => ({name: "Fetish", type: "Fetish", system: {difficulty: 6, details: ""}});
    return Action.RollDialog({rollitem: "true", itemid: "f", object: "Fetish"}, actor);
}

for (const [id, hasgnosis] of [["willpower", false], ["gnosis", true]]) {
    test("Fetish activation rolls " + id + " with its bonus on a PC", async () => {
        const item = track(id, 5);
        const actor = pc(item, buff(item));
        actor.system.settings.hasgnosis = hasgnosis;
        actor.system.advantages[id] = structuredClone(item);
        await checkDice(actor, 7, () => fetish(actor));
    });
}

test("remain active adds the Rage bonus on a PC only", async () => {
    const rage = track("rage", 5);
    const actor = pc(rage, buff(rage));
    actor.system.advantages.rage = structuredClone(rage);
    await checkDice(actor, 7, () => Action.RollDialog({macroimage: "true", rollremainactive: "true"}, actor));

    const legacy = pc(rage, buff(rage));
    legacy.type = "Werewolf";
    legacy.system.advantages.rage = {permanent: 5};
    await checkDice(legacy, 5, () => Action.RollDialog({macroimage: "true", rollremainactive: "true"}, legacy));
});
