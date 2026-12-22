import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

import { getPowerDice1List, getPowerDice2List } from "../module/scripts/select/power-roll.js";

const env = installFoundryEnv({config: {rollSettings: true, specialityLevel: 4, attributeSettings: "20th"}});
game.i18n.localize = key => key === "wod.advantages.honor" ? "Honor" : key;
globalThis.Actor = class {};
let dialog;
globalThis.FormApplication = class extends FormApplication {
    constructor(...args) { super(...args); this.options.classes = []; }
    render() { dialog = this; }
    close() {}
};
const { WoDActor } = await import("../module/actor/data/wod-actor-base.js");
const { WoDItem } = await import("../module/items/data/wod-item-base.js");
const { default: Action } = await import("../module/scripts/action-helpers.js");
const { DialogRoll } = await import("../module/dialogs/dialog-trait.js");

function advantageData(id = "honor", {group = "renown", roll = 0, useroll = false} = {}) {
    return {_id: "advantage", type: "Advantage", system: {
        id, group, label: "wod.advantages." + id, permanent: 4, temporary: 9, roll,
        settings: {useroll, usepermanent: true, usetemporary: true, usebothrolls: useroll, highertemporary: true, isvisible: true}
    }};
}

function fixture(id = "honor", {splat = "werewolf", ...options} = {}) {
    const advantage = advantageData(id, options);
    const trait = {_id: "trait", type: "Trait", name: "Saved Other Trait", system: {
        type: "wod.types.othertraits", isrollable: true, dice1: id, dice2: "",
        bonus: 0, value: 0, difficulty: 6, description: "", details: ""
    }};
    const actor = Object.assign(new WoDActor(), {type: "PC", id: "pc", _id: "pc", name: "PC",
        items: [advantage, trait], system: {settings: {splat, powers: {}}, attributes: {},
            abilities: {}, advantages: {}, conditions: {}, listdata: {powerAbilities: []},
            health: {damage: {woundpenalty: 0, woundlevel: ""}}}
    });
    actor.items.get = key => actor.items.find(i => i._id === key);
    actor.getEmbeddedDocument = (_, key) => actor.items.find(i => i._id === key);
    env.actors.set(actor.id, actor);

    const writes = [];
    for (const doc of actor.items) {
        const source = structuredClone(doc);
        Object.defineProperty(doc, "_source", {value: source});
        Object.defineProperty(doc.system, "_source", {value: source.system});
        Object.defineProperty(doc, "toObject", {value: () => structuredClone(source)});
        for (const method of ["update", "updateEmbeddedDocuments", "setFlag"]) {
            Object.defineProperty(doc, method, {value: () => writes.push([doc._id, method])});
        }
    }
    for (const method of ["update", "updateEmbeddedDocuments", "setFlag"]) {
        actor[method] = () => writes.push(["actor", method]);
    }
    return {actor, advantage, trait, writes};
}

async function rollTrait({actor, advantage, trait, writes}, label = game.i18n.localize(advantage.system.label)) {
    // Apply the saved rating as an input to each roll, outside the measured operation.
    Object.assign(advantage.system, structuredClone(advantage._source.system));
    actor.system.advantages[advantage.system.id] = advantage.toObject();
    const before = structuredClone([advantage.system, actor.system.advantages, ...actor.items.map(i => i._source)]);
    dialog = null;
    await Action.RollDialog({rollitem: "true", itemid: trait._id, object: trait.system.type}, actor);
    assert.ok(dialog instanceof DialogRoll);
    await dialog.getData();
    const count = env.chatMessages.length;
    const spy = installScriptedRoll(Array(20).fill(7));
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(env.chatMessages.length, count + 1);
    const dice = env.chatMessages.at(-1).rolls;
    assert.equal(dice.length, spy.rolls.length);
    assert.ok(dice.every(r => r.formula === "1d10" && r.terms[0].results.length === 1));
    assert.equal(dialog.object.attributeValue, dice.length);
    assert.equal(dialog.object.attributeName, label);
    assert.ok(env.renderedTemplates.at(-1).data.data.title.includes(label + " (" + dice.length + ")"));
    assert.deepEqual(writes, []);
    assert.deepEqual([advantage.system, actor.system.advantages, ...actor.items.map(i => i._source)], before);
    return dice.length;
}

const categories = ["glory", "honor", "wisdom", "ferocity", "cunning", "infamy", "obligation",
    "chie", "toku", "kagayaki", "humor", "succor", "valor", "harmony", "innovation", "obedience"];

for (const id of ["glory", "honor", "wisdom"]) {
    test("Werewolf Other Trait rolls four permanent " + id + " dice", async () => {
        assert.equal(await rollTrait(fixture(id)), 4);
    });
}

for (const [index, id] of categories.entries()) {
    test("Changing Breed Other Trait reads the selected " + id + " rating", async () => {
        const f = fixture(id, {splat: "changingbreed"});
        // Distinct synthetic ratings on one actor expose reads of a neighbouring category.
        for (const [otherIndex, key] of categories.entries()) {
            const item = key === id ? f.advantage : advantageData(key);
            item._id = "adv-" + key;
            item.system.permanent = otherIndex + 1;
            if (key === id) {
                item._source._id = item._id;
                item._source.system.permanent = item.system.permanent;
            }
            else {
                Object.defineProperty(item, "_source", {value: structuredClone(item)});
                f.actor.items.push(item);
            }
            f.actor.system.advantages[key] = structuredClone(item);
        }
        assert.equal(await rollTrait(f), index + 1);
    });
}

test("the same saved Honor trait follows 4 -> 0 -> 4 independently of temporary and stale roll", async () => {
    const f = fixture("honor", {roll: 6});
    const observed = [];
    for (const [permanent, temporary] of [[4, 9], [0, 9], [4, 9], [4, 0], [4, 1]]) {
        Object.assign(f.advantage._source.system, {permanent, temporary});
        observed.push(await rollTrait(f));
    }
    assert.deepEqual(observed, [4, 0, 4, 4, 4]);
});

for (const [id, group] of [["rank", "renown"], ["honor", "custom"]]) {
    test(group + "/" + id + " retains its configured component", async () => {
        assert.equal(await rollTrait(fixture(id, {group, roll: 5})), 5);
    });
}

test("a Renown of its own rolls the permanent rating", async () => {
    assert.equal(await rollTrait(fixture("localrenown", {roll: 5})), 4);
});

test("an Other Trait with a Renown the PC lacks adds no dice", async () => {
    const f = fixture("glory");
    f.trait.system.dice1 = "honor";
    game.worldofdarkness = {advantageTraits: {werewolf: {renown: [{id: "honor", label: "wod.advantages.honor"}]}}};
    try {
        assert.equal(await rollTrait(f, "Honor (wod.dialog.power.notset)"), 0);
    } finally { delete game.worldofdarkness; }
});

test("Honor explicitly configured to use both ratings still rolls their calculated sum", async () => {
    const f = fixture("honor", {useroll: true});
    await WoDItem.prototype._handleAdvantagesCalculations.call({actor: f.actor}, f.advantage._source);
    assert.equal(f.advantage._source.system.roll, 13);
    assert.equal(await rollTrait(f), 13);
});

test("the world Advantage roll setting does not change standard Honor", async () => {
    const f = fixture();
    for (const setting of [false, true]) {
        const original = CONFIG.worldofdarkness.rollSettings;
        try {
            CONFIG.worldofdarkness.rollSettings = setting;
            assert.equal(await rollTrait(f), 4);
        } finally { CONFIG.worldofdarkness.rollSettings = original; }
    }
});

test("preparing and rolling an Other Trait leaves its source and actor map intact", async () => {
    await rollTrait(fixture());
});

test("other Advantages and Attributes keep their existing dice and specialties", async () => {
    for (const [id, group, roll] of [["willpower", "willpower", 7], ["rage", "temper", 3],
        ["gnosis", "temper", 6], ["zeal", "huntervirtue", 1]]) {
        assert.equal(await rollTrait(fixture(id, {group, roll})), roll);
    }
    const f = fixture("willpower", {group: "willpower", roll: 7});
    f.actor.system.attributes = {
        composure: {value: 4, speciality: "Steady"}, resolve: {value: 5, speciality: "Focused"},
        wits: {label: "Wits", value: 3, total: 3}
    };
    const original = CONFIG.worldofdarkness.attributeSettings;
    try {
        CONFIG.worldofdarkness.attributeSettings = "5th";
        assert.equal(await rollTrait(f), 7);
        assert.equal(dialog.object.hasSpeciality, true);
        assert.equal(dialog.object.specialityText, "Steady, Focused");
        f.trait.system.dice1 = "wits";
        assert.equal(await rollTrait(f, "Wits"), 3);
    } finally { CONFIG.worldofdarkness.attributeSettings = original; }
});

for (const type of ["Werewolf", "Changing Breed"]) {
    test(type + " legacy Other Trait keeps the existing result", async () => {
        const f = fixture();
        f.actor.type = type;
        delete f.actor.system.settings.splat;
        f.actor.system.renown = {honor: {permanent: 4, temporary: 9}};
        assert.equal(await rollTrait(f, f.trait.name), 0);
        f.actor.system.attributes.wits = {label: "Wits", value: 3, total: 3};
        f.trait.system.dice1 = "wits";
        assert.equal(await rollTrait(f, "Wits"), 3);
    });
}

test("Other Trait selectors offer the PC's visible Renown and the legacy Rage and Gnosis", () => {
    const f = fixture();
    const hidden = advantageData("glory");
    hidden.system.settings.isvisible = false;
    f.actor.items.push(advantageData("wisdom"), hidden);
    const values = (list, actor, type) => list({actor, system: {type: "wod.types." + type}}).map(entry => entry.value);

    const offered = values(getPowerDice1List, f.actor, "othertraits");
    assert.deepEqual(categories.filter(id => offered.includes(id)), ["honor", "wisdom"]);

    for (const type of ["Werewolf", "Changing Breed"]) {
        const legacy = {type, system: {settings: {hasrage: true, hasgnosis: true}}};
        const traits = values(getPowerDice1List, legacy, "othertraits");
        assert.ok(traits.includes("rage") && traits.includes("gnosis"));
        // PC Gifts and Rites do offer Renown (#831), see power-roll-lists.test.mjs.
        for (const key of ["othertraits", "gift", "rite", "disciplinepower"]) {
            for (const list of [getPowerDice1List, getPowerDice2List]) {
                assert.ok(!values(list, legacy, key).some(id => categories.includes(id)));
            }
        }
    }
    for (const list of [getPowerDice1List, getPowerDice2List]) {
        assert.ok(!values(list, f.actor, "disciplinepower").some(id => categories.includes(id)));
    }
});

test("Renown resolver rejects unrelated documents and normalizes missing and zero ratings", async () => {
    const {resolvePCRenownTrait} = await import("../module/scripts/renown-helpers.js");
    const doc = fixture().advantage.toObject();
    for (const value of [null, {}, {...doc, type: "Trait"}, {...doc, system: {...doc.system, group: "custom"}},
        {...doc, system: {...doc.system, id: "rank"}},
        {...doc, system: {...doc.system, settings: {useroll: true}}}]) {
        assert.equal(resolvePCRenownTrait(value), null);
    }
    assert.deepEqual(resolvePCRenownTrait({...doc, system: {...doc.system, id: "reputation"}}),
        {label: doc.system.label, value: 4});
    for (const [permanent, value] of [[0, 0], [undefined, 0], ["x", 0], ["3", 3]]) {
        assert.deepEqual(resolvePCRenownTrait({...doc, system: {...doc.system, settings: {}, permanent}}),
            {label: doc.system.label, value});
    }
});
