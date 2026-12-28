import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activateSoulfireLantern, isSoulfireLantern, validLanternBalance } from "../module/ui/soulfire-lantern.js";

const example = JSON.parse(readFileSync(new URL("../examples/wraith/soulfire-lantern.json", import.meta.url)));

function setup(stored) {
    const item = structuredClone(example);
    item.system.container.value = stored;
    const writes = [], warnings = [], prompts = [];
    const pool = {type: "Advantage", system: {id: "pathos", temporary: 4}};
    const actor = {isOwner: true, items: new Map([["lantern", item], ["pathos", pool]])};
    const markers = new Set();
    function clientItem(item, actor) {
        Object.assign(item, {id: "lantern", uuid: "Actor.wraith.Item.lantern", parent: actor, _source: {system: item.system},
            getFlag: (scope, key) => item.flags[scope][key]});
        actor.items.set(item.id, item);
        return item;
    }
    clientItem(item, actor);
    let nonce = 0;
    function apply(ops) {
        const update = ops.at(-2).updates[0];
        const target = ops.at(-2).parent.items.get(update._id);
        const create = ops.at(-1);
        assert.equal(create.keepId, true);
        assert.equal(create.parent, target);
        const deleted = ops.length === 3 ? ops[0].ids : [];
        const conflict = deleted.some(id => !markers.has(id)) || create.data.some(m => markers.has(m._id));
        if (conflict) return ops.map(() => []);
        const receipt = update["flags.worldofdarkness.lanternReceipt"];
        const marker = id => ({documentName: "ActiveEffect", parent: target, id, getFlag: () => receipt});
        for (const id of deleted) markers.delete(id);
        for (const {_id} of create.data) markers.add(_id);
        for (const doc of new Set([target, item])) {
            doc.system.container.value = update["system.container.value"];
            doc.flags.worldofdarkness.lanternReceipt = receipt;
        }
        const results = [[target], create.data.map(m => marker(m._id))];
        if (deleted.length) results.unshift(deleted.map(marker));
        return results;
    }
    let answer;
    globalThis.foundry = {utils: {randomID: () => "receipt" + ++nonce}, documents: {modifyBatch: ops => {
        writes.push(ops);
        return apply(ops);
    }}, applications: {api: {DialogV2: {confirm: prompt => {
        prompts.push(prompt);
        return new Promise(resolve => { answer = resolve; });
    }}}}};
    globalThis.game = {i18n: {localize: key => key, format: (key, {value, max}) => [key, value, max].join(" ")}};
    globalThis.ui = {notifications: {warn: key => warnings.push(key)}};
    return {item, actor, pool, writes, warnings, prompts, markers, apply, clientItem, answer: value => answer(value)};
}

test("a confirmed Gear activation spends exactly one point from the selected lantern", async () => {
    const {item, actor, pool, prompts, writes, answer} = setup(2);
    item.name = "My lantern";
    assert.equal(item.system.type, "wod.types.artifact");
    assert.equal(item.system.level, "2");
    const first = activateSoulfireLantern(actor, "lantern");
    await activateSoulfireLantern(actor, "lantern");
    assert.deepEqual(prompts.map(p => p.content), ["wod.soulfireLantern.confirm 2 10"]);
    assert.deepEqual(writes, []);
    answer(true);
    await first;
    assert.equal(writes.length, 1);
    const [update, create] = writes[0];
    assert.equal(update.updates[0]["system.container.value"], 1);
    assert.deepEqual(create.data.map(m => m._id), ["LanternFirstLock", item.getFlag("worldofdarkness", "lanternReceipt")]);
    assert.deepEqual(item.system.container, {value: 1, max: 10});
    assert.equal(pool.system.temporary, 4);
});

test("cancel and an empty lantern leave both stores alone", async () => {
    const {actor, item, pool, prompts, warnings, writes, answer} = setup(1);
    const first = activateSoulfireLantern(actor, "lantern");
    answer(false);
    await first;
    const second = activateSoulfireLantern(actor, "lantern");
    item.system.container.value = 0;
    answer(true);
    await second;
    await activateSoulfireLantern(actor, "lantern");
    assert.equal(prompts.length, 2);
    assert.deepEqual(warnings, Array(2).fill("wod.soulfireLantern.empty"));
    assert.deepEqual(writes, []);
    assert.equal(pool.system.temporary, 4);
});

test("activation requires ownership and a marked Artifact, and respects the lantern's capacity", async () => {
    const {item, actor, prompts, writes} = setup(11);
    for (const n of [-1, 0.5, 11]) assert.equal(validLanternBalance(n), false);
    for (const n of [0, 10]) assert.equal(validLanternBalance(n), true);
    await activateSoulfireLantern(actor, "lantern");
    item.system.container.value = 2;
    actor.isOwner = false;
    await activateSoulfireLantern(actor, "lantern");
    actor.isOwner = true;
    item.flags = {};
    assert.equal(isSoulfireLantern(item), false);
    await activateSoulfireLantern(actor, "lantern");
    assert.deepEqual(prompts, []);
    assert.deepEqual(writes, []);
});

for (const fresh of [true, false]) {
    test(fresh ? "two first spends cannot both acquire the lantern lock" :
        "a late spend cannot restore Pathos after two receipt rotations", async () => {
        const {item, actor, pool, markers, apply, warnings, clientItem} = setup(2);
        if (!fresh) {
            item.flags.worldofdarkness.lanternReceipt = "previous";
            markers.add("LanternFirstLock");
            markers.add("previous");
        }
        const other = {isOwner: true, items: new Map()};
        clientItem({...structuredClone(example), system: structuredClone(item.system), flags: structuredClone(item.flags)}, other);
        foundry.applications.api.DialogV2.confirm = async () => true;
        let signalPrepared, resume;
        const prepared = new Promise(resolve => { signalPrepared = resolve; });
        const released = new Promise(resolve => { resume = resolve; });
        let requests = 0;
        foundry.documents.modifyBatch = async ops => {
            if (++requests === 1) {
                signalPrepared(ops);
                await released;
            }
            return apply(ops);
        };
        const late = activateSoulfireLantern(actor, "lantern");
        const ops = await prepared;
        assert.equal(ops.at(-2).updates[0]["system.container.value"], 1);
        if (!fresh) assert.deepEqual(ops[0].ids, ["previous"]);
        await activateSoulfireLantern(other, "lantern");
        assert.equal(item.system.container.value, 1);
        if (!fresh) await activateSoulfireLantern(other, "lantern");
        assert.deepEqual(warnings, []);
        const winner = item.flags.worldofdarkness.lanternReceipt;
        resume();
        await late;
        assert.equal(requests, fresh ? 2 : 3);
        assert.deepEqual(warnings, ["wod.soulfireLantern.unconfirmed"]);
        assert.deepEqual([...markers].sort(), ["LanternFirstLock", winner].sort());
        assert.equal(item.system.container.value, fresh ? 1 : 0);
        assert.equal(pool.system.temporary, 4);
    });
}

test("all operations must confirm this specific lantern payment", async () => {
    for (const missing of ["item", "lock", "receipt", "nonce", "deletion"]) {
        const {actor, item, markers, warnings, apply, answer} = setup(2);
        if (missing === "deletion") {
            item.flags.worldofdarkness.lanternReceipt = "previous";
            markers.add("previous");
        }
        foundry.documents.modifyBatch = ops => {
            const results = apply(ops);
            if (missing === "item") results.at(-2)[0] = {id: item.id};
            if (missing === "lock") results.at(-1).shift();
            if (missing === "receipt") results.at(-1).pop();
            if (missing === "nonce") results.at(-1).at(-1).getFlag = () => "other";
            if (missing === "deletion") results[0] = [];
            return results;
        };
        const activation = activateSoulfireLantern(actor, "lantern");
        answer(true);
        await activation;
        assert.deepEqual(warnings, ["wod.soulfireLantern.unconfirmed"], missing);
    }
});
