import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";

installFoundryEnv();
const { DialogPower, ArcanoiPower } = await import("../module/dialogs/dialog-power.js");
const { OnDotCounterChange } = await import("../module/scripts/action-helpers.js");
const wings = JSON.parse(readFileSync(new URL("../examples/wraith/phantom-wings.json", import.meta.url)));

function setup(current, flagged = true) {
    const pool = createAdvantage({id: "pathos", temporary: current});
    const argos = {_id: "argos", type: "Power", name: "Argos", system: {value: 2}};
    const actor = actorDocument(createPcActor({system: {settings: {splat: "wraith"}, attributes: {wits: {value: 3, total: 3}}}}));
    actor.items.push(pool, argos);
    actor.getEmbeddedDocument = (_, id) => actor.items.get(id);
    const writes = [];
    const env = installFoundryEnv({actors: [actor]});
    let token;
    Object.assign(pool, {id: pool._id, uuid: actor.uuid + ".Item." + pool._id, parent: actor,
        _source: {system: pool.system}, getFlag: () => token});
    let sequence = 0;
    foundry.utils.randomID = () => "Payment" + String(++sequence).padStart(9, "0");
    foundry.documents = {modifyBatch: async operations => {
        writes.push(operations);
        if (token && operations[0].ids?.[0] !== token) return operations.map(() => []);
        if (!token && operations[0].action === "delete") return operations.map(() => []);
        const change = operations.at(-2).updates[0];
        pool.system.temporary = change["system.temporary"];
        token = change["flags.worldofdarkness.pathosReceipt"];
        const marker = id => ({id, parent: pool, documentName: "ActiveEffect", getFlag: () => token});
        return operations.map(op => op.action === "update" ? [pool] :
            (op.ids ?? op.data.map(doc => doc._id)).map(marker));
    }};
    const art = {...wings, _id: "phantom-wings", flags: flagged ? structuredClone(wings.flags) : {},
        system: {...wings.system, parentid: argos._id}};
    actor.items.push(art);
    const dialog = new DialogPower(actor, new ArcanoiPower(art));
    dialog.close = () => {};
    return {env, dialog, pool, writes, art, setReceipt: value => { token = value; }};
}

test("Phantom Wings spends only on confirmation and rolls Wits + Argos once", async () => {
    const {env, dialog, pool, writes} = setup(4);
    await dialog.getData();
    assert.equal(dialog.object.cost.amount, 1);
    assert.deepEqual(writes, []);
    const dice = installScriptedRoll([8, 4, 2, 9, 3]);
    await Promise.all([dialog._rollPower(), dialog._rollPower()]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes.length, 1);
    const [update, create] = writes[0];
    assert.equal(update.updates[0]["system.temporary"], 3);
    assert.deepEqual(create.data.map(doc => doc._id), ["PathosFirstSpend", pool.getFlag()]);
    assert.equal(create.keepId, true);
    assert.equal(pool.system.temporary, 3);
    assert.equal(dice.rolls.length, 5);
    assert.equal(env.chatMessages.length, 1);
    assert.match(env.renderedTemplates.at(-1).data.data.title, /wits \(3\) \+ Argos \(2\)/i);
});

test("Pathos is rechecked at confirmation and an unpriced Arcanos still rolls at zero", async () => {
    for (const priced of [true, false]) {
        const {env, dialog, pool, writes} = setup(1, priced);
        await dialog.getData();
        pool.system.temporary = 0;
        const warnings = [];
        ui.notifications.warn = message => warnings.push(message);
        const dice = installScriptedRoll(Array(5).fill(7));
        await dialog._rollPower();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(warnings, priced ? ["wod.dialog.power.insufficientPathos"] : []);
        assert.deepEqual(writes, []);
        assert.equal(dice.rolls.length, priced ? 0 : 5);
        assert.equal(env.chatMessages.length, priced ? 0 : 1);
    }
});

test("an Arcanos with a newly configured Pathos cost requires another confirmation", async () => {
    const {env, dialog, pool, writes, art} = setup(4, false);
    await dialog.getData();
    const dice = installScriptedRoll(Array(5).fill(7));
    art.flags = wings.flags;

    await dialog._rollPower();
    assert.equal(dialog.object.cost.amount, 1);
    assert.deepEqual(env.warnings, ["wod.powerCost.changed"]);
    assert.equal(writes.length, 0);
    assert.equal(dice.rolls.length, 0);

    await dialog._rollPower();
    assert.equal(pool.system.temporary, 3);
    assert.equal(writes.length, 1);
    assert.equal(dice.rolls.length, 5);
});

for (const failure of ["id only", "foreign receipt", "missing lock", "unconfirmed deletion"]) {
    test(`Phantom Wings refuses an incomplete payment: ${failure}`, async () => {
        const {env, dialog, pool, setReceipt} = setup(4);
        if (failure === "unconfirmed deletion") setReceipt("OlderReceipt0001");
        const apply = foundry.documents.modifyBatch;
        foundry.documents.modifyBatch = async ops => {
            const results = await apply(ops);
            if (failure === "id only") results[0] = [{id: pool.id}];
            if (failure === "foreign receipt") results.at(-1)[1].getFlag = () => "foreign";
            if (failure === "missing lock") results.at(-1).shift();
            if (failure === "unconfirmed deletion") results[0] = [];
            return results;
        };
        const warnings = [];
        ui.notifications.warn = message => warnings.push(message);
        const dice = installScriptedRoll(Array(5).fill(7));
        await dialog.getData();
        await dialog._rollPower();
        assert.deepEqual(warnings, ["wod.dialog.power.pathosUnconfirmed"]);
        assert.equal(dice.rolls.length, 0);
        assert.equal(env.chatMessages.length, 0);
    });
}

function pathosTrack(t, pool) {
    const parent = {0: {dataset: {name: "system.temporary", itemid: pool.id}}, length: 1, find: () => []};
    const original = globalThis.$;
    globalThis.$ = () => ({closest: () => parent});
    t.after(() => { if (original === undefined) delete globalThis.$; else globalThis.$ = original; });
    t.mock.method(foundry.utils, "duplicate", item => ({system: structuredClone(item.system)}));
    return index => OnDotCounterChange.call({actor: pool.parent, locked: true}, {preventDefault() {}},
        {dataset: {index, state: "x"}});
}

test("a manual Pathos change before the first payment takes the first lock", async t => {
    const {dialog, pool, writes, env} = setup(5);
    await pathosTrack(t, pool)(3);
    const first = pool.getFlag();
    assert.ok(first);
    assert.deepEqual(writes[0].at(-1).data.map(doc => doc._id), ["PathosFirstSpend", first]);
    assert.equal(pool.system.temporary, 4);

    installScriptedRoll(Array(5).fill(7));
    await dialog.getData();
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(writes[1][0].ids, [first]);
    assert.notEqual(pool.getFlag(), first);
    assert.equal(pool.system.temporary, 3);
    assert.equal(env.chatMessages.length, 1);
});

test("clearing Pathos on the sheet supersedes a pending payment before dice or chat", async t => {
    const {dialog, pool, writes, env, setReceipt} = setup(4);
    setReceipt("PreviousReceipt1");
    const click = pathosTrack(t, pool);
    const warnings = [];
    ui.notifications.warn = message => warnings.push(message);
    const dice = installScriptedRoll(Array(5).fill(7));
    const commit = foundry.documents.modifyBatch;
    let resume;
    foundry.documents.modifyBatch = async ops => {
        foundry.documents.modifyBatch = commit;
        assert.deepEqual(ops[0].ids, ["PreviousReceipt1"]);
        assert.equal(ops[1].updates[0]["system.temporary"], 3);
        await new Promise(resolve => { resume = resolve; });
        return commit(ops);
    };
    await dialog.getData();
    const pending = dialog._rollPower();
    await click(0);
    await click(0);
    assert.equal(pool.system.temporary, 0);
    const winner = pool.getFlag();
    assert.deepEqual(writes[0][0].ids, ["PreviousReceipt1"]);
    assert.deepEqual(writes[1][0].ids, [writes[0].at(-1).data[0]._id]);
    resume();
    await pending;
    assert.equal(writes.length, 3);
    assert.equal(pool.system.temporary, 0);
    assert.equal(pool.getFlag(), winner);
    assert.deepEqual(warnings, ["wod.dialog.power.pathosUnconfirmed"]);
    assert.equal(dice.rolls.length, 0);
    assert.equal(env.chatMessages.length, 0);
});
