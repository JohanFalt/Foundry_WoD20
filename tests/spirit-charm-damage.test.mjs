import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
foundry.appv1 = {sheets: {ActorSheet: class {}}};
Item.prototype._preUpdate = async () => {};
const { Charm, DialogPower, Gift } = await import("../module/dialogs/dialog-power.js");
const { default: CreatureActorSheet } = await import("../module/actor/template/creature-actor-sheet.js");
const { WoDItem } = await import("../module/items/data/wod-item-base.js");
const { writePowerBalance } = await import("../module/scripts/power-costs.js");

function spirit() {
    return {
        _id: "spirit-1", id: "spirit-1", uuid: "Actor.spirit-1", name: "Spirit", type: "Creature", isOwner: true, items: [],
        system: {
            settings: { splat: "spirit", powers: { hasarts: false } },
            listdata: { powerAbilities: [] },
            advantages: { rage: { roll: 6, label: "wod.advantages.rage" }, essence: {temporary: 0} },
            health: { damage: { woundpenalty: 0, woundlevel: "" } },
            conditions: {}
        }
    };
}

async function preparePower(rollResult, {
    woundPenalty = 0, settings = {}, powerClass = Charm, name = "Blast", cost, essence = 0
} = {}) {
    const actor = spirit();
    actor.system.health.damage.woundpenalty = woundPenalty;
    actor.system.advantages.essence.temporary = essence;
    actor._source = {system: actor.system};
    const env = installFoundryEnv({ actors: [actor], settings });
    const dice = installScriptedRoll([6, 7, 8, 2, 4, 9]);
    const system = {
        type: powerClass === Charm ? "wod.types.charm" : "wod.types.gift", dice1: "rage", dice2: "",
        bonus: 0, difficulty: 6, description: "", details: ""
    };
    if (rollResult !== undefined) system.rollresult = rollResult;
    if (cost !== undefined) system.essenceCost = cost;
    const item = {_id: "test-power", type: "Power", name, system};
    actor.items.push(item);
    actor.items.get = id => actor.items.find(document => document._id === id);
    const dialog = new DialogPower(actor, new powerClass(item));
    dialog.close = () => {};

    const batches = [], markers = new Set();
    let receipt, seq = 0;
    actor.getFlag = () => receipt;
    foundry.utils.randomID = () => "EssReceipt" + String(++seq).padStart(6, "0");
    foundry.documents = {modifyBatch: async operations => {
        batches.push(operations);
        const update = operations.find(op => op.action === "update");
        const [change] = update.updates;
        const onToken = update.documentName === "Token";
        const prefix = onToken ? "delta." : "";
        const create = operations.find(op => op.action === "create"), deleted = operations[0].ids ?? [];
        assert.equal(create.keepId, true);
        assert.equal(create.parent, actor);
        for (const effect of create.data) assert.match(effect._id, /^[A-Za-z0-9]{16}$/);
        if (deleted.some(id => !markers.has(id)) || create.data.some(effect => markers.has(effect._id))) {
            return operations.map(() => []);
        }
        for (const id of deleted) markers.delete(id);
        for (const effect of create.data) markers.add(effect._id);
        assert.equal(change._id, onToken ? actor.parent.id : actor.id);
        actor.system.advantages.essence.temporary = change[prefix + "system.advantages.essence.temporary"];
        receipt = change[prefix + "flags.worldofdarkness.essenceReceipt"];
        const asEffect = id => ({id, parent: actor, documentName: "ActiveEffect", getFlag: () => receipt});
        return operations.map(op => op === update ? [onToken ? actor.parent : actor] :
            (op.ids ?? op.data.map(effect => effect._id)).map(asEffect));
    }};
    await dialog.getData();
    return {env, dice, dialog, actor, item, batches, markers};
}

async function rollPower(rollResult, options) {
    const { env, dice, dialog } = await preparePower(rollResult, options);
    await dialog._rollPower();
    return { env, dice };
}

test("Blast uses its Rage pool for exactly one aggravated damage card", async () => {
    const { env, dice } = await rollPower("aggravated");
    assert.equal(env.chatMessages.length, 1);
    assert.equal(dice.rolls.length, 6);
    assert.equal(dice.remaining(), 0);
    const card = env.renderedTemplates.at(-1).data.data;
    assert.equal(card.type, "damage");
    assert.equal(card.action, "Blast");
    assert.match(card.title, /wod\.health\.aggravated/);
});

test("a synthetic Creature sends only the cost and receipt, preserving later independent edits", async () => {
    const {actor, dialog, batches, env, markers} = await preparePower("aggravated", {cost: 3, essence: 4});
    actor.isToken = true;
    actor.effects = markers;
    actor.parent = {id: "spirit-token", actor, parent: {documentName: "Scene"}};
    actor.system.attributes = {dexterity: {bonus: 2, total: 5}};
    actor.system.initiative = {bonus: 1};
    const apply = foundry.documents.modifyBatch;
    const prepared = Promise.withResolvers(), send = Promise.withResolvers();
    foundry.documents.modifyBatch = async operations => {
        prepared.resolve();
        await send.promise;
        return apply(operations);
    };
    const activation = dialog._rollPower();
    await prepared.promise;
    actor.system.attributes.dexterity = {bonus: 3, total: 6};
    actor.system.initiative.bonus = 2;
    send.resolve();
    await activation;

    assert.deepEqual(batches[0].map(op => [op.action, op.render]), [["create", false], ["update", true]]);
    const [, update] = batches[0];
    assert.equal(update.parent, actor.parent.parent);
    assert.equal(update.documentName, "Token");
    const [patch] = update.updates;
    assert.deepEqual(Object.keys(patch), ["_id", "delta.system.advantages.essence.temporary",
        "delta.flags.worldofdarkness.essenceReceipt", "delta.effects"]);
    assert.deepEqual(patch["delta.effects"], batches[0][0].data);
    assert.deepEqual(actor.system.attributes.dexterity, {bonus: 3, total: 6});
    assert.equal(actor.system.initiative.bonus, 2);
    assert.equal(actor.system.advantages.essence.temporary, 1);
    assert.equal(env.chatMessages.length, 1);

    const previous = actor.getFlag();
    assert.equal(await writePowerBalance(actor, "essence", 0), true);
    const [discard, create, second] = batches[1];
    assert.deepEqual(discard.ids, [previous]);
    assert.deepEqual(second.updates[0]["delta.effects"], [{_id: previous, _tombstone: true}, ...create.data]);
    assert.equal(actor.system.advantages.essence.temporary, 0);
    assert.ok(!markers.has(previous) && markers.has(actor.getFlag()));
});

test("all Charm damage choices use damage cards", async () => {
    for (const type of ["bashing", "lethal", "aggravated"]) {
        const { env } = await rollPower(type);
        const card = env.renderedTemplates.at(-1).data.data;
        assert.equal(env.chatMessages.length, 1);
        assert.equal(card.type, "damage");
        assert.match(card.title, new RegExp(`wod\\.health\\.${type}`));
    }
});

test("legacy Charm without result choice remains a power test", async () => {
    const { env } = await rollPower();
    assert.equal(env.chatMessages.length, 1);
    assert.equal(env.renderedTemplates.at(-1).data.data.type, "power");
});

test("Charm editor and item default expose all four result choices", () => {
    const template = readFileSync(new URL("../templates/sheets/parts/power_rollable.html", import.meta.url), "utf8");
    const model = JSON.parse(readFileSync(new URL("../template.json", import.meta.url), "utf8"));
    assert.match(template, /name="system\.rollresult"/);
    for (const result of ["power", "bashing", "lethal", "aggravated"]) {
        assert.match(template, new RegExp(`value="${result}"`));
    }
    assert.equal(model.Item.templates.power.rollresult, "power");
});

for (const [melee, ranged] of [[false, false], [true, false], [false, true], [true, true]]) {
    test(`wounded spirit's Blast uses non-weapon damage rules with melee=${melee}, ranged=${ranged}`, async () => {
        const { env } = await rollPower("aggravated", { woundPenalty: -2, settings: {
            usePenaltyDamageMelee: melee, usePenaltyDamageRanged: ranged
        } });
        assert.equal(env.chatMessages.length, 1);
        assert.equal(env.chatMessages[0].rolls.length, 6);
        const card = env.renderedTemplates[0].data.data;
        assert.equal(card.type, "damage");
        assert.match(card.title, /wod\.health\.aggravated/);
    });
}

for (const [name, powerClass, rollResult] of [
    ["Incite Frenzy", Charm, "power"],
    ["Test Gift", Gift, "aggravated"]
]) {
    test(`${name} remains a four-die power test when wounded`, async () => {
        const { env } = await rollPower(rollResult, { woundPenalty: -2, name, powerClass });
        assert.equal(env.chatMessages.length, 1);
        assert.equal(env.chatMessages[0].rolls.length, 4);
        const card = env.renderedTemplates[0].data.data;
        assert.equal(card.type, "power");
        assert.equal(card.action, name);
        assert.doesNotMatch(card.title, /wod\.health\.aggravated/);
    });
}

test("the Charm document accepts empty cost and rejects negative and fractional costs", async () => {
    const {env, item} = await preparePower("power");
    for (const [input, expected] of [["", 0], ["3", 3], [0, 0]]) {
        const change = {system: {essenceCost: input}};
        await WoDItem.prototype._preUpdate.call(item, change);
        assert.equal(change.system.essenceCost, expected);
    }
    for (const essenceCost of [-1, 1.5, "invalid"]) {
        assert.equal(await WoDItem.prototype._preUpdate.call(item, {system: {essenceCost}}), false);
    }
    assert.deepEqual(env.warnings, Array(3).fill("wod.charmEssence.invalid"));
});

for (const cost of [0, 1]) {
    test(`an open Charm priced at ${cost} requires confirmation after its cost becomes 3`, async () => {
        const {env, dice, dialog, actor, item, batches} = await preparePower("power", {cost, essence: 4});
        item.system.essenceCost = 3;
        await dialog._rollPower();
        assert.equal(dialog.object.cost.amount, 3);
        assert.deepEqual(env.warnings, ["wod.powerCost.changed"]);
        assert.equal(actor.system.advantages.essence.temporary, 4);
        assert.equal(batches.length, 0);
        assert.equal(dice.rolls.length, 0);
        assert.equal(env.chatMessages.length, 0);

        await dialog._rollPower();
        assert.equal(batches.length, 1);
        assert.equal(actor.system.advantages.essence.temporary, 1);
        assert.equal(dice.rolls.length, 6);
        assert.equal(env.chatMessages.length, 1);
    });
}

test("insufficient Essence or a removed Charm produces no write, roll or card", async () => {
    const {env, dice, actor, dialog, batches} = await preparePower("power", {cost: 3, essence: 2});
    await dialog._rollPower();
    actor.items.pop();
    await dialog._rollPower();
    assert.deepEqual(env.warnings, ["wod.charmEssence.insufficient", "wod.powerCost.unavailable"]);
    assert.equal(batches.length, 0);
    assert.equal(dice.rolls.length, 0);
    assert.equal(env.chatMessages.length, 0);
});

for (const seeded of [false, true]) {
    test(`late Essence payment cannot undo a sheet edit (${seeded ? "existing receipt" : "first write"})`, async t => {
        const {env, dice, dialog, actor, batches, markers} = await preparePower("aggravated", {cost: 1, essence: 4});
        if (seeded) assert.equal(await writePowerBalance(actor, "essence", 4), true);
        const commit = foundry.documents.modifyBatch;
        let release;
        const prepared = new Promise(resolve => {
            foundry.documents.modifyBatch = operations => {
                foundry.documents.modifyBatch = commit;
                return new Promise(finish => {
                    release = () => finish(commit(operations));
                    resolve(operations);
                });
            };
        });
        const attempt = dialog._rollPower();
        const held = await prepared;
        const parent = {0: {dataset: {name: "advantages.essence.temporary"}}, find: () => ({length: 10})};
        const original = globalThis.$;
        globalThis.$ = () => parent;
        t.after(() => { if (original === undefined) delete globalThis.$; else globalThis.$ = original; });
        const click = () => CreatureActorSheet.prototype._onDotCounterCreatureChange.call({actor, locked: true}, {
            preventDefault() {}, currentTarget: {dataset: {index: "0", type: CONFIG.worldofdarkness.sheettype.creature}}
        });
        try {
            assert.equal(held.at(-2).updates[0]["system.advantages.essence.temporary"], 3);
            assert.equal(dice.rolls.length, 0);
            assert.equal(env.chatMessages.length, 0);
            await click();
            await click();
        } finally {
            release();
        }
        await attempt;
        assert.equal(actor.system.advantages.essence.temporary, 0);
        assert.deepEqual([...markers], ["EssenceFirstLock", actor.getFlag()]);
        assert.equal(batches.length, seeded ? 4 : 3);
        assert.deepEqual(env.warnings, ["wod.charmEssence.unconfirmed"]);
        assert.equal(dice.rolls.length, 0);
        assert.equal(env.chatMessages.length, 0);
    });
}

test("Creature recalculation awaiting an Item update cannot undo a confirmed Essence spend", async t => {
    const {actor, item, dialog, dice, env, markers} = await preparePower("aggravated", {cost: 3, essence: 4});
    const {createPcActor} = await import("./helpers/fake-actor.mjs");
    globalThis.Actor = class { _onUpdate() {} };
    const {WoDActor} = await import("../module/actor/data/wod-actor-base.js");
    Object.setPrototypeOf(actor, WoDActor.prototype);
    actor.permission = 3;

    const defaults = createPcActor().system;
    Object.assign(actor.system, {
        attributes: defaults.attributes, abilities: {}, initiative: defaults.initiative, soak: defaults.soak,
        traits: {health: {totalhealthlevels: {max: 0, value: 0}}},
        health: {...defaults.health, damage: {...defaults.health.damage}},
        movement: {jog: 14, run: 26}
    });
    Object.assign(actor.system.settings, {
        variant: "spirit", isupdated: true, abilities: {defaultmaxvalue: 5}, powers: {defaultmaxvalue: 5},
        soak: {bashing: {isrollable: true}, lethal: {isrollable: true}, aggravated: {isrollable: true}}
    });
    actor.system.advantages.willpower = {max: 10, permanent: 5, temporary: 5, roll: 5};
    Object.assign(item.system, {max: 4, secondaryabilityid: ""});
    const errors = [];
    ui.notifications.error = message => errors.push(message);

    const sentItem = Promise.withResolvers();
    const acknowledgeItem = Promise.withResolvers();
    actor.updateEmbeddedDocuments = async (type, changes) => {
        assert.equal(type, "Item");
        assert.deepEqual(changes.map(change => [change._id, change.system.max]), [[item._id, 5]]);
        sentItem.resolve();
        await acknowledgeItem.promise;
        item.system.max = changes[0].system.max;
    };

    const clone = foundry.utils.duplicate;
    foundry.utils.duplicate = data => data === actor ? structuredClone({
        _id: actor.id, type: actor.type, name: actor.name, system: actor.system,
        items: [...actor.items], flags: {worldofdarkness: {essenceReceipt: actor.getFlag()}}, effects: [...markers]
    }) : clone(data);
    foundry.utils.diffObject = function diff(before, after) {
        return Object.fromEntries(Object.entries(after).flatMap(([key, value]) => {
            if (isDeepStrictEqual(before[key], value)) return [];
            if (value?.constructor === Object && before[key]?.constructor === Object) {
                return [[key, diff(before[key], value)]];
            }
            return [[key, value]];
        }));
    };
    function apply(target, patch) {
        for (const [key, value] of Object.entries(patch)) {
            if (value?.constructor === Object && target[key]?.constructor === Object) apply(target[key], value);
            else target[key] = structuredClone(value);
        }
    }

    const writes = [];
    let recalculation;
    actor.update = async patch => {
        writes.push(structuredClone(patch));
        apply(actor, patch);
        if (writes.length === 1) recalculation = actor._onUpdate(patch, {}, "owner-b");
        return actor;
    };

    const sheet = Object.assign(Object.create(CreatureActorSheet.prototype), {actor});
    await sheet._onsheetChange({preventDefault() {}, currentTarget: {
        dataset: {source: "attribute", attribute: "dexterity"}, value: "2"
    }});
    assert.deepEqual(writes[0], {system: {settings: {isupdated: false}, attributes: {dexterity: {bonus: 2}}}});
    await sentItem.promise;

    await dialog._rollPower();
    const aReceipt = actor.getFlag();
    assert.ok(aReceipt);
    assert.deepEqual([...markers], ["EssenceFirstLock", aReceipt]);
    assert.equal(env.chatMessages.length, 1);
    assert.equal(dice.rolls.length, 6);
    assert.equal(actor.system.advantages.essence.temporary, 1);

    acknowledgeItem.resolve();
    await recalculation;
    assert.deepEqual(errors, []);
    assert.deepEqual(Object.keys(writes[1]), ["system"]);
    assert.equal(writes[1].system.advantages?.essence, undefined);
    assert.equal(actor.system.settings.isupdated, true);
    assert.equal(actor.system.attributes.dexterity.total, 4);
    assert.equal(actor.system.movement.jog, 16);
    assert.equal(actor.system.advantages.essence.temporary, 1);
    assert.equal(actor.getFlag(), aReceipt);
    assert.deepEqual([...markers], ["EssenceFirstLock", aReceipt]);

    const track = {0: {dataset: {name: "advantages.essence.temporary"}}, find: () => ({length: 10})};
    const original = globalThis.$;
    globalThis.$ = () => track;
    t.after(() => { if (original === undefined) delete globalThis.$; else globalThis.$ = original; });
    await sheet._onDotCounterCreatureChange({preventDefault() {}, currentTarget: {
        dataset: {type: "Creature", index: "0"}, parentNode: {}
    }});
    assert.equal(actor.system.advantages.essence.temporary, 0);
    assert.notEqual(actor.getFlag(), aReceipt);
    assert.deepEqual([...markers], ["EssenceFirstLock", actor.getFlag()]);
    assert.equal(env.chatMessages.length, 1);
});
