import test from "node:test";
import assert from "node:assert/strict";
import {installFoundryEnv} from "./helpers/foundry-env.mjs";
import {actorDocument, createPcActor, createAdvantage} from "./helpers/fake-actor.mjs";
import {installScriptedRoll} from "./helpers/scripted-roll.mjs";
import {isShroudedMoon, useShroudedMoon, writeYinChiBalance} from "../module/scripts/shrouded-moon.js";

installFoundryEnv();
foundry.applications.sheets = {ItemSheetV2: class {}};
Item.prototype._preUpdate = async () => {};
const {default: CreateHelper} = await import("../module/scripts/create-helpers.js");
const {default: WoDItemSheetV2} = await import("../module/items/template/item-sheet-v2.js");
const {WoDItem} = await import("../module/items/data/wod-item-base.js");
const {OnDotCounterChange} = await import("../module/scripts/action-helpers.js");

const firstLock = "YinChiFirstWrite";
const receiptFlag = "flags.worldofdarkness.yinChiReceipt";

function fixture(temporary = 2, permanent = 0) {
    const env = installFoundryEnv();
    const writes = [];
    const makeClient = () => {
        const actor = actorDocument(createPcActor({system: {settings: {variant: "kindredeast"}}}));
        const yin = createAdvantage({id: "yinchi", temporary, permanent});
        const yang = createAdvantage({id: "yangchi", temporary: 4});
        const power = {_id: "moon", name: "Shrouded Moon", type: "Power", system: {type: "wod.types.disciplinepower"}};
        Object.assign(yin.system.settings, {usepermanent: permanent > 0, usetemporary: true, highertemporary: false});
        Object.assign(yin, {id: yin._id, uuid: actor.uuid + ".Item." + yin._id, parent: actor, _source: {system: yin.system},
            flags: {}, getFlag: (scope, key) => yin.flags[scope]?.[key]});
        actor.items.push(yin, yang, power);
        actor.api = {getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id)};
        actor.getEmbeddedDocument = (_, id) => actor.items.get(id);
        for (const track of [yin, yang]) {
            track.update = async changes => {
                writes.push([track.system.id, changes]);
                Object.assign(track.system, changes.system ?? {temporary: changes["system.temporary"]});
                return track;
            };
        }
        return {actor, yin, yang, power};
    };
    const A = makeClient(), B = makeClient();

    const batches = [], markers = new Map();
    let sequence = 0;
    foundry.utils.randomID = () => "YinReceipt" + String(++sequence).padStart(6, "0");
    foundry.documents = {modifyBatch: async operations => {
        batches.push(operations);
        const create = operations.at(-1), [change] = operations.at(-2).updates;
        const pool = create.parent;
        const deleted = operations[0].ids ?? [];
        assert.equal(create.keepId, true);
        for (const doc of create.data) assert.match(doc._id, /^[A-Za-z0-9]{16}$/);
        if (deleted.some(id => !markers.has(id)) || create.data.some(doc => markers.has(doc._id))) {
            return operations.map(() => []);
        }

        const effect = (id, flags) => ({
            documentName: "ActiveEffect", parent: pool, id, getFlag: (scope, key) => flags[scope]?.[key]
        });
        const removed = deleted.map(id => effect(id, markers.get(id)));
        for (const id of deleted) markers.delete(id);
        for (const doc of create.data) markers.set(doc._id, doc.flags);
        for (const {yin} of [A, B]) {
            yin.system.temporary = change["system.temporary"];
            yin.system.permanent = change["system.permanent"];
            yin.flags.worldofdarkness = {yinChiReceipt: change[receiptFlag]};
        }
        const results = [[pool], create.data.map(doc => effect(doc._id, doc.flags))];
        if (deleted.length) results.unshift(removed);
        return results;
    }};

    const prompts = [];
    let respond;
    foundry.applications.api.DialogV2 = {confirm: prompt => {
        prompts.push(prompt);
        return new Promise(resolve => { respond = resolve; });
    }};
    const dice = installScriptedRoll([8]);
    return {...A, B, env, writes, batches, markers, prompts, dice, respond: value => respond(value)};
}

function editDot(t, actor, pool, field) {
    const original = globalThis.$;
    const row = {0: {dataset: {name: "system." + field, itemid: pool.id}}, length: 1,
        find: () => ({removeClass() {}, each() {}})};
    globalThis.$ = () => ({closest: () => row});
    t.after(() => { if (original === undefined) delete globalThis.$; else globalThis.$ = original; });
    t.mock.method(foundry.utils, "duplicate", doc => ({system: structuredClone(doc.system)}));
    return index => OnDotCounterChange.call({actor, locked: field === "temporary"}, {preventDefault() {}},
        {dataset: field === "temporary" ? {index, state: "x"} : {index}});
}

function deferNextBatch() {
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
    return {prepared, release: () => release()};
}

test("Shrouded Moon shows the cost before spending Yin once without a roll", async () => {
    const {env, actor, power, yin, yang, writes, batches, markers, prompts, dice, respond} = fixture();
    const activation = useShroudedMoon(actor, power._id);
    await useShroudedMoon(actor, power._id);
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].content, 'wod.shroudedMoon.cost {"cost":1,"balance":2}');
    assert.deepEqual([yin.system.temporary, yang.system.temporary], [2, 4]);
    assert.deepEqual(writes, []);
    assert.equal(batches.length, 0);
    respond(true);
    assert.equal(await activation, true);
    assert.deepEqual(writes, []);
    assert.equal(batches.length, 1);
    assert.deepEqual([...markers.keys()], [firstLock, yin.getFlag("worldofdarkness", "yinChiReceipt")]);
    assert.deepEqual([yin.system.temporary, yang.system.temporary], [1, 4]);
    assert.equal(dice.rolls.length, 0);
    assert.deepEqual(env.warnings, []);
});

test("empty Yin warns before a dialog, even if Yang is available", async () => {
    const {env, actor, power, yin, yang, writes, batches, prompts, dice} = fixture(0);
    await useShroudedMoon(actor, power._id);
    assert.deepEqual(env.warnings, ["wod.shroudedMoon.empty"]);
    assert.deepEqual([yin.system.temporary, yang.system.temporary], [0, 4]);
    assert.equal(prompts.length, 0);
    assert.deepEqual(writes, []);
    assert.equal(batches.length, 0);
    assert.equal(dice.rolls.length, 0);
});

test("cancelling the dialog leaves both Chi pools untouched", async () => {
    const {actor, power, writes, batches, respond} = fixture();
    const activation = useShroudedMoon(actor, power._id);
    respond(null);
    await activation;
    assert.deepEqual(writes, []);
    assert.equal(batches.length, 0);
});

test("a stale balance or loss of ownership stops the payment", async () => {
    const {env, actor, power, yin, writes, batches, respond} = fixture();
    const stale = useShroudedMoon(actor, power._id);
    yin.system.temporary = 1;
    respond(true);
    await stale;
    assert.deepEqual(env.warnings, ["wod.shroudedMoon.unconfirmed"]);

    const revoked = useShroudedMoon(actor, power._id);
    actor.isOwner = false;
    respond(true);
    await revoked;
    assert.deepEqual(writes, []);
    assert.equal(batches.length, 0);
});

test("the Kindred of the East power menu creates a Power that can be renamed", async t => {
    const {actor} = fixture();
    const createItem = t.mock.method(CreateHelper, "CreateItem", async () => {});
    const menu = await CreateHelper.CreateButtonsPowerv2(actor);
    await menu.flatButtons.shroudedMoon.callback();
    const [owner, item] = createItem.mock.calls[0].arguments;
    assert.equal(owner, actor);
    item.name = "Renamed";
    assert.equal(isShroudedMoon(actor, item), true);

    actor.system.settings.variant = "";
    assert.equal(isShroudedMoon(actor, item), false);
    assert.equal((await CreateHelper.CreateButtonsPowerv2(actor)).flatButtons.shroudedMoon, undefined);
});

test("renaming a manually named Shrouded Moon marks it before the name changes", async () => {
    const {actor, power} = fixture();
    power.parent = actor;
    const changes = {name: "Moon through clouds"};
    await WoDItem.prototype._preUpdate.call(power, changes);
    Object.assign(power, {...changes, system: {...power.system, ...changes.system}});
    assert.equal(power.name, "Moon through clouds");
    assert.equal(isShroudedMoon(actor, power), true);
});

for (const seeded of [false, true]) {
    test(`zeroing Yin on the sheet rejects an older spend (${seeded ? "existing receipt" : "first write"})`, async t => {
        const {actor, power, yin, yang, B, env, writes, batches, markers, respond, dice} = fixture();
        if (seeded) assert.equal(await writeYinChiBalance(yin, {temporary: 2}), true);
        const {prepared, release} = deferNextBatch();
        const payment = useShroudedMoon(actor, power._id);
        respond(true);
        const operations = await prepared;
        const [change] = operations.at(-2).updates;
        assert.equal(change["system.temporary"], 1);

        const click = editDot(t, B.actor, B.yin, "temporary");
        await click(0);
        await click(0);
        const winner = B.yin.getFlag("worldofdarkness", "yinChiReceipt");
        release();
        assert.equal(await payment, false);

        assert.deepEqual([yin.system.temporary, B.yin.system.temporary], [0, 0]);
        assert.deepEqual([yang.system.temporary, B.yang.system.temporary], [4, 4]);
        assert.deepEqual([...markers.keys()], [firstLock, winner]);
        assert.equal(yin.getFlag("worldofdarkness", "yinChiReceipt"), winner);
        assert.notEqual(winner, change[receiptFlag]);
        assert.equal(batches.length, seeded ? 4 : 3);
        assert.deepEqual(writes, []);
        assert.deepEqual(env.warnings, ["wod.shroudedMoon.unconfirmed"]);
        assert.equal(dice.rolls.length, 0);
    });
}

test("two Owners can confirm at Yin 2 but only one payment is accepted", async () => {
    const {actor, power, yin, yang, B, env, batches, writes, respond, dice} = fixture();
    const {prepared, release} = deferNextBatch();
    const first = useShroudedMoon(actor, power._id);
    respond(true);
    await prepared;
    const second = useShroudedMoon(B.actor, B.power._id);
    respond(true);
    assert.equal(await second, true);
    release();
    assert.equal(await first, false);

    assert.deepEqual([yin.system.temporary, B.yin.system.temporary], [1, 1]);
    assert.deepEqual([yang.system.temporary, B.yang.system.temporary], [4, 4]);
    assert.equal(batches.length, 2);
    assert.deepEqual(writes, []);
    assert.deepEqual(env.warnings, ["wod.shroudedMoon.unconfirmed"]);
    assert.equal(dice.rolls.length, 0);
});

test("lowering permanent Yin from the dots or Advantage form saves the capped balance", async t => {
    const {actor, yin, batches, writes} = fixture(2, 2);
    await editDot(t, actor, yin, "permanent")(1);
    assert.deepEqual([yin.system.temporary, yin.system.permanent], [1, 1]);
    const previous = yin.getFlag("worldofdarkness", "yinChiReceipt");

    await WoDItemSheetV2.onSubmitItemForm.call({item: yin}, {
        target: {tagName: "INPUT", type: "text", name: "system.permanent", value: "0"}
    });
    assert.deepEqual([yin.system.temporary, yin.system.permanent], [0, 0]);
    assert.deepEqual(batches[1][0].ids, [previous]);
    assert.deepEqual(writes, []);
});

test("a missing delete or an unexpected receipt in the batch result cannot confirm payment", async () => {
    const {actor, power, yin, env, respond} = fixture();
    assert.equal(await writeYinChiBalance(yin, {temporary: 2}), true);
    const commit = foundry.documents.modifyBatch;
    foundry.documents.modifyBatch = async operations => {
        const results = await commit(operations);
        results[0] = [];
        return results;
    };
    const payment = useShroudedMoon(actor, power._id);
    respond(true);
    assert.equal(await payment, false);

    foundry.documents.modifyBatch = async operations => {
        const results = await commit(operations);
        results.at(-1)[0].getFlag = () => "otherReceipt";
        return results;
    };
    const next = useShroudedMoon(actor, power._id);
    respond(true);
    assert.equal(await next, false);
    assert.deepEqual(env.warnings, ["wod.shroudedMoon.unconfirmed", "wod.shroudedMoon.unconfirmed"]);
});
