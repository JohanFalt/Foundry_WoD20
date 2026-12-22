import assert from "node:assert/strict";
import test from "node:test";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

const env = installFoundryEnv({config: {attributeSettings: "20th", rollSettings: true}});
const virtues = ["mercy", "vision", "zeal"];
globalThis.Actor = class {};
foundry.abstract = {DataModel: class {}, TypeDataModel: class { prepareDerivedData() {} }};
globalThis.FormApplication = class extends FormApplication {
    constructor(...args) { super(...args); this.options.classes = []; }
    close() {}
};

const {default: Advantage} = await import("../module/items/datamodel/advantage-item-datamodel.js");
const {WoDActor} = await import("../module/actor/data/wod-actor-base.js");
const {WoDItem} = await import("../module/items/data/wod-item-base.js");
const {DialogPower, EdgePower} = await import("../module/dialogs/dialog-power.js");
const {DialogRoll, OtherTrait} = await import("../module/dialogs/dialog-trait.js");
const {getPowerDice1List, getPowerDice2List} = await import("../module/scripts/select/power-roll.js");

function hunter(type = "PC", permission = 3) {
    const actor = Object.assign(new WoDActor(), {
        id: type, _id: type, name: type, type, permission, items: [],
        updateEmbeddedDocuments() { assert.fail("Preparing the test actor requested a database write"); },
        system: {
            settings: {splat: "hunter", attributes: {defaultmaxvalue: 5}, abilities: {defaultmaxvalue: 5},
                powers: {defaultmaxvalue: 5}},
            bio: {splatfields: {}}, health: {damage: {woundpenalty: 0, woundlevel: ""}}, conditions: {},
            abilities: {}, advantages: {}, listdata: {powerAbilities: []},
            attributes: {wits: {label: "Wits", value: 3, total: 3, max: 5, speciality: ""}}
        }
    });
    actor.items.get = id => actor.items.find(item => item._id === id);
    env.actors.set(type, actor);
    return actor;
}

function advantage(actor, id = "zeal", overrides = {}) {
    const raw = {_id: id, name: id, type: "Advantage", system: {
        id, label: id, group: "huntervirtue", settings: {useroll: false, isvisible: true},
        permanent: 4, temporary: 2, max: 10, roll: 1, ...overrides
    }};
    const item = {...raw, parent: actor, _source: raw, toObject() { return structuredClone(this._source); },
        update() { assert.fail("Preparing the test Item requested a database write"); }};
    item.system = Object.assign(new Advantage(), structuredClone(raw.system), {parent: item, _source: raw.system});
    actor?.items.push(item);
    return item;
}

async function prepare(actor) {
    for (const item of actor.items) item.system.prepareDerivedData();
    await actor._prepareCharacterData(actor);
}

async function roll(actor, kind, dice1, dice2 = "") {
    const item = {_id: "power", name: "QA", system: {type: "wod.types.edgepower", dice1, dice2,
        value: 0, bonus: 0, difficulty: 6, description: "", details: ""}};
    const dialog = kind === "edge" ? new DialogPower(actor, new EdgePower(item)) :
        new DialogRoll(actor, new OtherTrait(item));
    const dice = installScriptedRoll(Array(12).fill(7));
    const count = env.chatMessages.length;
    await dialog.getData();
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(env.chatMessages.length, count + 1);
    assert.ok(dice.rolls.every(d => d.formula === "1d10" && d.terms[0].results.length === 1));
    assert.equal(env.chatMessages.at(-1).rolls.length, dice.rolls.length);
    return {count: dice.rolls.length, first: dialog.object.attributeValue};
}

for (const id of virtues) {
    test(id + " uses its permanent rating in both Edge slots and Other Trait", async () => {
        const pc = hunter();
        const item = advantage(pc, id);
        await prepare(pc);
        assert.equal(item.system.roll, 4);
        assert.equal(item._source.system.roll, 1);
        assert.equal(item.toObject().system.roll, 1);
        assert.equal(pc.system.advantages[id].system.roll, 4);
        assert.equal((await roll(pc, "edge", "wits", id)).count, 7);
        assert.equal((await roll(pc, "edge", id)).count, 4);
        assert.deepEqual(await roll(pc, "trait", id), {count: 4, first: 4});
        assert.equal(await pc.api.rollAdvantage(id), false);
    });
}

test("owner and observer independently prepare zero and repeat ratings without writes", async () => {
    for (const permission of [3, 2]) {
        const pc = hunter("PC", permission);
        const item = advantage(pc, "zeal", {roll: 8});
        for (const permanent of [4, 0, 0, 4]) {
            item.system.permanent = permanent;
            await prepare(pc);
            assert.equal(item.system.roll, permanent);
            assert.equal(pc.system.advantages.zeal.system.roll, permanent);
            assert.equal(item._source.system.roll, 8);
            assert.equal(item.toObject().system.roll, 8);
            assert.equal((await roll(pc, "edge", "wits", "zeal")).count, 3 + permanent);
        }
    }
});

test("other advantages keep their own roll and the map still copies source data", async () => {
    for (const [actor, id, fields] of [[hunter("Hunter"), "zeal", {}], [null, "zeal", {}],
        [hunter(), "zeal", {group: "virtue", max: 5}], [hunter(), "custom", {group: "custom"}],
        [hunter(), "zeal", {settings: {useroll: true, isvisible: true}}]]) {
        const item = advantage(actor, id, fields);
        item.system.roll = 6;
        item.system.prepareDerivedData();
        assert.equal(item.system.roll, 6);
        if (actor?.type === "PC") {
            await prepare(actor);
            assert.equal(actor.system.advantages[id].system.roll, 1);
        }
    }
    const pc = hunter();
    for (const id of ["conscience", "selfcontrol", "courage"]) {
        const item = advantage(pc, id, {group: "virtue", settings: {useroll: true, usepermanent: true}});
        const calculated = await WoDItem.prototype._handleAdvantagesCalculations.call({actor: pc}, item.toObject());
        assert.equal(calculated.system.roll, 4);
    }
});

test("a Hunter Virtue of its own is offered and uses its permanent rating", async () => {
    const pc = hunter();
    advantage(pc, "faithful");
    await prepare(pc);
    const item = {type: "Power", actor: pc, system: {type: "wod.types.edgepower", game: "hunter"}};
    assert.ok(getPowerDice2List(item).some(row => row.value === "faithful"));
    assert.equal((await roll(pc, "edge", "wits", "faithful")).count, 7);
});

test("legacy Hunter keeps its permanent pool and PC editors offer the Virtues", async () => {
    const legacy = hunter("Hunter");
    legacy.system.primaryvirtue = "zeal";
    legacy.system.advantages.virtues = Object.fromEntries(virtues.map(id =>
        [id, {label: id, permanent: 4, spent: 0, roll: 1}]));
    await legacy._handleHunterCalculations(legacy);
    assert.equal((await roll(legacy, "edge", "wits", "zeal")).count, 7);
    const pc = hunter();
    for (const id of virtues) advantage(pc, id);
    await prepare(pc);
    for (const actor of [pc, legacy, null]) {
        for (const type of ["edgepower", "othertraits"]) {
            const item = {type: type === "edgepower" ? "Power" : "Trait", actor, system: {type: "wod.types." + type}};
            for (const id of virtues) {
                assert.equal(getPowerDice1List(item).some(row => row.value === id), actor === pc);
                assert.equal(getPowerDice2List(item).some(row => row.value === id), type === "edgepower");
            }
        }
    }
});
