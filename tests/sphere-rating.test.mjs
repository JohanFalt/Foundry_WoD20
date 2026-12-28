import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";
import { visibleSpheres, effectiveSphereRating } from "../module/scripts/sphere-rating.js";

const sphere = (id, value, order) => ({
    _id: id, type: "Sphere", system: {id, value, max: 5, settings: {isvisible: true, order}}
});
const api = (arete = 5, wp = 5) => ({
    getAdvantage: id => ({system: {permanent: {arete, willpower: wp}[id], temporary: 1, roll: 1}})
});
const bonus = (settingtype, value, isactive = true) => ({type: "sphere_buff", settingtype, value, isactive});

test("a relic changes the effective rating of its selected Sphere without editing the character", () => {
    const prime = sphere("prime", 2, 1);
    const forces = sphere("forces", 0, 0);
    const relic = {type: "Item", system: {bonuslist: [bonus("prime", 1), bonus("forces", 2, false)]}};
    const actor = {type: "PC", api: api(), system: {settings: {splat: "mage"}}, items: [prime, forces, relic]};
    const before = structuredClone(actor.items);
    assert.deepEqual(visibleSpheres(actor).map(s => [s._id, s.rating]), [["forces", 0], ["prime", 3]]);
    assert.deepEqual(actor.items, before);
    relic.system.bonuslist[0].isactive = false;
    assert.equal(effectiveSphereRating(actor, prime), 2);
});

test("standalone and item bonuses stack within the Sphere track and only apply to PC Mages", () => {
    const prime = sphere("prime", 0, 0);
    const standalone = {type: "Bonus", system: bonus("prime", 2)};
    const relic = {type: "Item", system: {bonuslist: [bonus("prime", 1)]}};
    const actor = {type: "PC", api: api(), system: {settings: {splat: "mage"}}, items: [prime, standalone, relic]};
    assert.equal(effectiveSphereRating(actor, prime), 3);
    for (const [value, expected] of [[6, 5], [-2, 0]]) {
        standalone.system.value = value;
        assert.equal(effectiveSphereRating(actor, prime), expected);
    }
    standalone.system.value = 2;
    assert.equal(effectiveSphereRating({...actor, type: "Mage"}, prime), 0);
    actor.system.settings.splat = "mortal";
    assert.equal(effectiveSphereRating(actor, prime), 0);
});

test("an embedded Sphere bonus uses the same activation as the effects list", () => {
    const prime = sphere("prime", 2, 0);
    const entry = {...bonus("prime", 1, false), activation: "inactive"};
    const relic = {type: "Item", system: {isactive: false, bonuslist: [entry]}};
    const actor = {type: "PC", api: api(), system: {settings: {splat: "mage"}}, items: [prime, relic]};

    assert.equal(effectiveSphereRating(actor, prime), 3);
    relic.system.isactive = true;
    assert.equal(effectiveSphereRating(actor, prime), 2);
    entry.activation = "always";
    assert.equal(effectiveSphereRating(actor, prime), 3);
});

test("permanent Arete and Willpower each cap the effective Sphere, including zero", () => {
    const prime = sphere("prime", 2, 0);
    const actor = {type: "PC", system: {settings: {splat: "mage"}}, items: [
        prime, {type: "Item", system: {bonuslist: [bonus("prime", 1)]}}
    ]};
    for (const [arete, wp, expected] of [[2, 5, 2], [4, 2, 2], [3, 5, 3], [0, 5, 0], [4, 0, 0]]) {
        actor.api = api(arete, wp);
        assert.equal(effectiveSphereRating(actor, prime), expected);
        assert.equal(prime.system.value, 2);
    }
    actor.api = api(5, 5);
    prime.system.max = 2;
    assert.equal(effectiveSphereRating(actor, prime), 2);
    actor.api.getAdvantage = () => false;
    assert.equal(effectiveSphereRating(actor, prime), 0);
});

test("removing the relic blocks an open improvised spell before dice, chat or Willpower", async () => {
    const prime = sphere("prime", 2, 0);
    prime.system.label = "Prime";
    const arete = createAdvantage({id: "arete", permanent: 3});
    arete.system.roll = 3;
    const wp = createAdvantage({id: "willpower", permanent: 5, temporary: 3});
    const relic = {type: "Item", system: {bonuslist: [bonus("prime", 1)]}};
    const actor = actorDocument(createPcActor({system: {settings: {splat: "mage"}},
        items: [prime, sphere("forces", 1, 1), arete, wp, relic]}));
    actor.api = {getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id)};
    const env = installFoundryEnv({actors: [actor], config: {allSpheres: {prime: "Prime", forces: "Forces"}}});
    const {DialogAreteCasting, Rote} = await import("../module/dialogs/dialog-aretecasting.js");
    const spell = Object.assign(new Rote(), {selectedSpheres: {prime: 3, forces: 1}, useWillpower: true});
    const dialog = new DialogAreteCasting(actor, spell);
    assert.equal(dialog.getData().spheres.find(s => s._id === "prime").rating, 3);

    const dice = installScriptedRoll([7, 8, 9]);
    actor.items.find(item => item.type === "Item").system.bonuslist[0].isactive = false;
    await dialog._castSpell();
    assert.equal(env.warnings.length, 1);
    assert.match(env.warnings[0], /Prime \(3 > 2\)/);
    assert.equal(dice.rolls.length, 0);
    assert.equal(env.chatMessages.length, 0);
    assert.equal(actor.api.getAdvantage("willpower").system.temporary, 3);
    assert.equal(spell.close, false);
    assert.equal(spell.canCast, false);
    assert.deepEqual(Object.keys(spell.selectedSpheres), []);
    assert.equal(dialog.getData().spheres.find(s => s._id === "prime").rating, 2);

    dialog.close = () => {};
    spell.useWillpower = false;
    spell.selectedSpheres.prime = 2;
    await dialog._castSpell();
    assert.equal(dice.rolls.length, 3);
    assert.equal(env.chatMessages.length, 1);
    assert.match(JSON.stringify(env.renderedTemplates.at(-1).data), /Prime \(2\)/);
});
