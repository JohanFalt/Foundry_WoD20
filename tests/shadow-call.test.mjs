import test from "node:test";
import assert from "node:assert/strict";
import {installFoundryEnv} from "./helpers/foundry-env.mjs";
import {installScriptedRoll} from "./helpers/scripted-roll.mjs";
import {actorDocument, createPcActor, createAdvantage} from "./helpers/fake-actor.mjs";
installFoundryEnv();
const {rollShadowCall} = await import("../module/scripts/shadow-call.js");
const {OnDotCounterChange} = await import("../module/scripts/action-helpers.js");

function fixture() {
    const actor = actorDocument(createPcActor({system: {settings: {variant: "shadow"}}}));
    const pool = createAdvantage({id: "angst", permanent: 3, temporary: 2});
    const env = installFoundryEnv({actors: [actor]});
    let receipt;
    Object.assign(pool, {id: pool._id, parent: actor, uuid: "Actor.shadow.Item.angst", _source: {system: pool.system}, getFlag: () => receipt});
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
        receipt = change["flags.worldofdarkness.angstReceipt"];
        const marker = id => ({id, parent: pool, documentName: "ActiveEffect", getFlag: () => receipt});
        const results = [[pool], create.data.map(d => marker(d._id))];
        if (deleted.length) results.unshift(deleted.map(marker));
        return results;
    }};
    return {actor, pool, env, writes, markers, prompts, dice: installScriptedRoll([8, 3, 7])};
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
    const commit = foundry.documents.modifyBatch;
    let resume;
    foundry.documents.modifyBatch = async ops => {
        foundry.documents.modifyBatch = commit;
        await new Promise(resolve => { resume = resolve; });
        return commit(ops);
    };
    const pending = rollShadowCall(actor);
    await Promise.resolve();
    const original = globalThis.$;
    const parent = {0: {dataset: {name: "system.temporary", itemid: pool.id}}, length: 1, find: () => []};
    globalThis.$ = () => ({closest: () => parent});
    t.after(() => { if (original === undefined) delete globalThis.$; else globalThis.$ = original; });
    t.mock.method(foundry.utils, "duplicate", i => ({system: structuredClone(i.system)}));
    actor.getEmbeddedDocument = (_, id) => actor.items.get(id);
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
