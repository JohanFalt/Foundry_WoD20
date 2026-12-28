import test from "node:test";
import assert from "node:assert/strict";
import {installFoundryEnv} from "./helpers/foundry-env.mjs";
import {installScriptedRoll} from "./helpers/scripted-roll.mjs";
import {actorDocument, createPcActor, createAdvantage} from "./helpers/fake-actor.mjs";
installFoundryEnv();
const {rollShadowCall, writeAngstBalance} = await import("../module/scripts/shadow-call.js");
const {OnDotCounterChange} = await import("../module/scripts/action-helpers.js");

function fixture({permanent = 3, temporary = 2, highertemporary = false} = {}) {
    const actor = actorDocument(createPcActor({system: {settings: {variant: "shadow"}}}));
    const pool = createAdvantage({id: "angst", permanent, temporary});
    Object.assign(pool.system.settings, {usepermanent: true, usetemporary: true, highertemporary});
    const env = installFoundryEnv({actors: [actor]});
    let receipt;
    Object.assign(pool, {id: pool._id, parent: actor, uuid: "Actor.shadow.Item.angst", _source: {system: pool.system}, getFlag: () => receipt});
    pool.update = async ({system}) => Object.assign(pool.system, system);
    actor.items.push(pool);
    const writes = [], markers = new Set(), prompts = [];
    let seq = 0;
    foundry.utils.randomID = () => "receipt" + String(++seq).padStart(9, "0");
    foundry.applications.api.DialogV2 = {confirm: async prompt => { prompts.push(prompt); return true; }};
    foundry.documents = {modifyBatch: async ops => {
        writes.push(ops);
        const create = ops.at(-1), change = ops.at(-2).updates[0];
        assert.equal(create.keepId, true);
        for (const doc of create.data) assert.match(doc._id, /^[A-Za-z0-9]{16}$/);
        if (ops[0].ids?.some(id => !markers.has(id)) || create.data.some(d => markers.has(d._id))) return ops.map(() => []);
        const deleted = ops[0].ids ?? [];
        for (const id of deleted) markers.delete(id);
        for (const doc of create.data) markers.add(doc._id);
        pool.system.temporary = change["system.temporary"];
        if ("system.permanent" in change) pool.system.permanent = change["system.permanent"];
        receipt = change["flags.worldofdarkness.angstReceipt"];
        const marker = id => ({id, parent: pool, documentName: "ActiveEffect", getFlag: () => receipt});
        const results = [[pool], create.data.map(d => marker(d._id))];
        if (deleted.length) results.unshift(deleted.map(marker));
        return results;
    }};
    return {actor, pool, env, writes, markers, prompts, dice: installScriptedRoll([8, 3, 7, 5, 4])};
}

function mockAngstDots(t, actor, pool, name) {
    const original = globalThis.$;
    const steps = {removeClass() {}, each() {}};
    const parent = {0: {dataset: {name, itemid: pool.id}}, length: 1, find: () => steps};
    globalThis.$ = () => ({closest: () => parent});
    t.after(() => { if (original === undefined) delete globalThis.$; else globalThis.$ = original; });
    t.mock.method(foundry.utils, "duplicate", i => ({system: structuredClone(i.system)}));
    actor.getEmbeddedDocument = (_, id) => actor.items.get(id);
}

function deferNextBatch() {
    const commit = foundry.documents.modifyBatch;
    let resume;
    const paused = new Promise(resolve => { resume = resolve; });
    const prepared = new Promise(resolve => {
        foundry.documents.modifyBatch = async ops => {
            foundry.documents.modifyBatch = commit;
            resolve(ops);
            await paused;
            return commit(ops);
        };
    });
    return {prepared, resume};
}

test("the Shadow pays one temporary Angst for one roll of permanent Angst", async () => {
    const {actor, pool, env, writes, prompts, markers, dice} = fixture();
    await Promise.all([rollShadowCall(actor), rollShadowCall(actor)]);
    assert.equal(prompts.length, 1);
    assert.equal(writes.length, 1);
    assert.deepEqual([...markers], ["AngstInitialLock", pool.getFlag()]);
    assert.equal(pool.system.temporary, 1);
    assert.equal(pool.system.permanent, 3);
    assert.equal(dice.rolls.length, 3);
    assert.equal(env.chatMessages.length, 1);
    assert.ok(env.renderedTemplates.at(-1).data.data.info.includes("wod.labels.difficulty: 7"));
});

test("cancel, empty Angst and lack of ownership cannot spend or roll", async () => {
    const {actor, pool, writes, env, dice} = fixture();
    foundry.applications.api.DialogV2.confirm = async () => false;
    await rollShadowCall(actor);
    pool.system.temporary = 0;
    await rollShadowCall(actor);
    pool.system.temporary = 2;
    actor.isOwner = false;
    await rollShadowCall(actor);
    assert.deepEqual(env.warnings, ["wod.shadowCall.empty"]);
    assert.equal(writes.length, 0);
    assert.equal(dice.rolls.length, 0);
    assert.equal(env.chatMessages.length, 0);
});

test("a manual Angst edit from the Shadow sheet invalidates an older prepared call", async t => {
    const {actor, pool, writes, env, dice} = fixture();
    const {prepared, resume} = deferNextBatch();
    const pending = rollShadowCall(actor);
    await prepared;
    mockAngstDots(t, actor, pool, "system.temporary");
    for (let i = 0; i < 2; i++) {
        await OnDotCounterChange.call({actor, locked: true}, {preventDefault() {}}, {dataset: {state: "x", index: 0}});
    }
    const winner = pool.getFlag();
    resume();
    await pending;
    assert.equal(writes.length, 3);
    assert.equal(pool.system.temporary, 0);
    assert.equal(pool.getFlag(), winner);
    assert.deepEqual(env.warnings, ["wod.shadowCall.unconfirmed"]);
    assert.equal(dice.rolls.length, 0);
    assert.equal(env.chatMessages.length, 0);
});

for (const hasReceipt of [false, true]) {
    test(`lowering permanent Angst rejects an older Shadow Call (${hasReceipt ? "existing receipt" : "first write"})`, async t => {
        const {actor, pool, writes, markers, env, dice} = fixture({permanent: 5, temporary: 5});
        if (hasReceipt) assert.equal(await writeAngstBalance(pool, pool.system), true);
        const previous = pool.getFlag();
        const {prepared, resume} = deferNextBatch();
        const pending = rollShadowCall(actor);
        const payment = await prepared;
        let winner;
        try {
            assert.equal(payment.at(-2).updates[0]["system.temporary"], 4);
            assert.equal(dice.rolls.length, 0);
            assert.equal(env.chatMessages.length, 0);
            mockAngstDots(t, actor, pool, "system.permanent");
            await OnDotCounterChange.call({actor, locked: false}, {preventDefault() {}}, {dataset: {index: 0}});
            winner = pool.getFlag();
        } finally {
            resume();
            await pending;
        }

        assert.deepEqual([pool.system.temporary, pool.system.permanent], [1, 1]);
        assert.ok(winner);
        assert.notEqual(winner, previous);
        assert.equal(pool.getFlag(), winner);
        assert.deepEqual([...markers], ["AngstInitialLock", winner]);
        assert.equal(writes.length, hasReceipt ? 3 : 2);
        assert.deepEqual(writes.at(-2).at(-2).updates, [{
            _id: pool.id, "system.temporary": 1, "system.permanent": 1, "flags.worldofdarkness.angstReceipt": winner
        }]);
        assert.deepEqual(env.warnings, ["wod.shadowCall.unconfirmed"]);
        assert.equal(dice.rolls.length, 0);
        assert.equal(env.chatMessages.length, 0);
    });
}

for (const [start, highertemporary, expected] of [
    [5, false, [4, 4]],
    [3, false, [2, 2]],
    [1, false, [0, 0]],
    [5, true, [5, 4]]
]) {
    test(`clicking the last permanent Angst dot changes ${start}/${start} to ${expected.join("/")}`, async t => {
        const {actor, pool, writes} = fixture({permanent: start, temporary: start, highertemporary});
        mockAngstDots(t, actor, pool, "system.permanent");
        await OnDotCounterChange.call({actor, locked: false}, {preventDefault() {}}, {dataset: {index: start - 1}});
        assert.deepEqual([pool.system.temporary, pool.system.permanent], expected);
        assert.equal(writes.length, 1);
    });
}
