import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";
import { visibleSpheres, effectiveSphereRating, magickCap, areteDice, sphereBreakdown, sphereTargetLabel, sphereTargetOptions }
    from "../module/scripts/sphere-rating.js";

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

test("standalone and item bonuses stack within the Sphere track and only apply to PCs", () => {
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
    assert.equal(effectiveSphereRating(actor, prime), 3);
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
    prime.system.max = 5;
    actor.api.getAdvantage = () => false;
    assert.equal(effectiveSphereRating(actor, prime), 3);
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
    assert.equal(spell.isRote, false);
    assert.equal(dialog.getData().spheres.find(s => s._id === "prime").rating, 2);

    dialog.close = () => {};
    spell.useWillpower = false;
    spell.selectedSpheres.prime = 2;
    await dialog._castSpell();
    assert.equal(dice.rolls.length, 3);
    assert.equal(env.chatMessages.length, 1);
    assert.match(JSON.stringify(env.renderedTemplates.at(-1).data), /Prime \(2\)/);
});

test("Arete and permanent Willpower limit magick, and the Arete roll", () => {
    const actor = {api: api(4, 3)};
    assert.equal(magickCap(actor), 3);
    assert.equal(magickCap({api: api(2, 5)}), 2);
    assert.equal(magickCap({api: {getAdvantage: () => false}}), Infinity);
    const rolling = {api: {getAdvantage: id => ({system: id === "arete" ? {permanent: 4, roll: 4} : {permanent: 3}})}};
    assert.equal(areteDice(rolling), 3);
});

test("Sphere targets use the actor's own names, or the standard Spheres without an actor", () => {
    installFoundryEnv({config: {allSpheres: {prime: "wod.spheres.prime", forces: "wod.spheres.forces"}}});
    const own = sphere("prime", 1, 0);
    own.system.label = "wod.spheres.primalutility";
    const actor = {type: "PC", items: [own]};

    assert.equal(sphereTargetLabel(actor, "prime"), "wod.spheres.primalutility");
    assert.equal(sphereTargetLabel(actor, "forces"), "wod.spheres.forces");
    assert.equal(sphereTargetLabel(actor, "unknown"), "unknown");
    assert.deepEqual(sphereTargetOptions(actor).map(o => o.value), ["prime"]);
    assert.deepEqual(sphereTargetOptions(actor, "forces").map(o => o.value), ["forces", "prime"]);
    assert.deepEqual(sphereTargetOptions(null).map(o => o.value), ["forces", "prime"]);
    assert.deepEqual(sphereTargetOptions({type: "Mage", items: []}), []);
});

for (const [name, hidden] of [["a rote above the limit is stopped and keeps its Spheres", false], ["a rote can use a hidden Sphere", true]]) {
    test(name, async () => {
        const prime = sphere("prime", 2, 0);
        prime.system.label = "Prime";
        prime.system.settings.isvisible = !hidden;
        const arete = createAdvantage({id: "arete", permanent: 4});
        arete.system.roll = 4;
        const wp = createAdvantage({id: "willpower", permanent: hidden ? 5 : 1, temporary: 1});
        const actor = actorDocument(createPcActor({system: {settings: {splat: "mage"}}, items: [prime, arete, wp]}));
        actor.api = {getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id)};
        const env = installFoundryEnv({actors: [actor], config: {allSpheres: {prime: "Prime"}}});
        const {DialogAreteCasting, Rote} = await import("../module/dialogs/dialog-aretecasting.js");
        const rote = Object.assign(new Rote(), {name: "Rote", isRote: true, spelltype: "coincidental", selectedSpheres: {prime: 2}});
        const dialog = new DialogAreteCasting(actor, rote);
        dialog.close = () => {};
        const dice = installScriptedRoll([7, 8, 9, 6]);

        await dialog._castSpell();

        assert.deepEqual(rote.selectedSpheres, {prime: 2});
        assert.equal(dice.rolls.length, hidden ? 4 : 0);
        assert.equal(env.warnings.length, hidden ? 0 : 1);
        if (!hidden) assert.match(env.warnings[0], /roteSpheres/);
    });
}

test("the breakdown names the bonus sources and the limit, and the sheet marks the change", () => {
    const entropy = sphere("entropy", 4, 0);
    const forces = sphere("forces", 2, 1);
    const data = sphere("data", 2, 2);
    const relic = {name: "Relic", type: "Feature", system: {bonuslist: [bonus("forces", 2)]}};
    const actor = {type: "PC", api: api(3, 5), system: {settings: {}}, items: [entropy, forces, data, relic]};

    assert.deepEqual(sphereBreakdown(actor, forces),
        {rating: 3, base: 2, bonuses: [{name: "Relic", value: 2}], limit: {value: 3, magick: true}});
    assert.deepEqual(visibleSpheres(actor).map(s => s.change), ["lowered", "raised", ""]);

    actor.api = api(10, 10);
    entropy.system.max = 3;
    assert.deepEqual(sphereBreakdown(actor, entropy).limit, {value: 3, magick: false});
});
