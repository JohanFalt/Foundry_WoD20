import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";
import { ghostSoulPool, setGhostSoul, writeChiChange } from "../module/ui/ghost-soul.js";

installFoundryEnv();
foundry.applications.sheets = {ItemSheetV2: class {}};
const { OnDotCounterChange } = await import("../module/scripts/action-helpers.js");
const { default: WoDItemSheetV2 } = await import("../module/items/template/item-sheet-v2.js");
const initialLock = "GhostSoulChiLock";
const receiptPath = "flags.worldofdarkness.chiReceipt";

function fixture(permanent = 0) {
    const {warnings} = installFoundryEnv();
    const actor = actorDocument(createPcActor({system: {settings: {splat: "vampire", variant: "relentlessage"}}}));
    const pool = createAdvantage({id: "chi", temporary: 4, permanent});
    const markers = new Map(), batches = [];
    const flags = {};
    Object.assign(pool.system.settings, {usepermanent: permanent > 0, usetemporary: true, highertemporary: false});
    pool.system.max = 10;
    Object.assign(pool, {id: pool._id, parent: actor, uuid: actor.uuid + ".Item." + pool._id,
        _source: {system: pool.system}, getFlag: (_, key) => flags[key]});
    actor.items.push(pool);
    actor.getEmbeddedDocument = (_, id) => actor.items.get(id);
    const dialog = {confirm: async () => true};
    foundry.applications.api.DialogV2 = dialog;
    let sequence = 0;
    foundry.utils.randomID = () => "ChiReceipt" + String(++sequence).padStart(6, "0");
    foundry.documents = {modifyBatch: async operations => {
        batches.push(operations);
        const [change] = operations.at(-2).updates;
        const create = operations.at(-1), deleted = operations[0].ids ?? [];
        assert.equal(create.keepId, true);
        for (const effect of create.data) assert.match(effect._id, /^[A-Za-z0-9]{16}$/);
        if (deleted.some(id => !markers.has(id)) || create.data.some(effect => markers.has(effect._id))) {
            return operations.map(() => []);
        }

        const asEffect = (id, flags) => ({
            documentName: "ActiveEffect", parent: pool, id,
            getFlag: (scope, key) => flags[scope]?.[key]
        });
        const removed = deleted.map(id => asEffect(id, markers.get(id)));
        for (const id of deleted) markers.delete(id);
        for (const effect of create.data) markers.set(effect._id, effect.flags);
        for (const key of ["temporary", "permanent"]) {
            if (`system.${key}` in change) pool.system[key] = change[`system.${key}`];
        }
        if ("flags.worldofdarkness.ghostSoul" in change) flags.ghostSoul = change["flags.worldofdarkness.ghostSoul"];
        flags.chiReceipt = change[receiptPath];
        const results = [[pool], create.data.map(effect => asEffect(effect._id, effect.flags))];
        if (deleted.length) results.unshift(removed);
        return results;
    }};
    return {actor, pool, batches, warnings, dialog, markers};
}

function editChiDot(t, actor, pool, field) {
    const original = globalThis.$;
    const row = {0: {dataset: {name: "system." + field, itemid: pool.id}}, length: 1, find: () => []};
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

test("one confirmation pays once, ending the scene does not spend or refund Chi", async () => {
    const {actor, pool, batches, dialog, markers, warnings} = fixture();
    let confirm;
    const confirmation = new Promise(resolve => { confirm = resolve; });
    let prompts = 0;
    dialog.confirm = () => { prompts++; return confirmation; };
    const first = setGhostSoul(actor, true);
    await setGhostSoul(actor, true);
    confirm(true);
    assert.equal(await first, true);
    await setGhostSoul(actor, true);
    assert.equal(prompts, 1);
    assert.equal(batches.length, 1);
    const receipt = pool.getFlag("worldofdarkness", "chiReceipt");
    assert.deepEqual(batches[0][0].updates, [{
        _id: pool.id, "system.temporary": 3, "flags.worldofdarkness.ghostSoul": true, [receiptPath]: receipt
    }]);
    assert.equal(pool.getFlag("worldofdarkness", "ghostSoul"), true);
    assert.equal(await setGhostSoul(actor, false), true);
    assert.equal(pool.getFlag("worldofdarkness", "ghostSoul"), false);
    assert.deepEqual(batches[1][0].ids, [receipt]);
    assert.equal("system.temporary" in batches[1][1].updates[0], false);
    assert.deepEqual([...markers.keys()], [initialLock, pool.getFlag("worldofdarkness", "chiReceipt")]);
    assert.deepEqual([pool.system.temporary, pool.system.max], [3, 10]);
    assert.deepEqual(warnings, []);
});

test("cancel, empty Chi and a change of Chi or ownership during confirmation never charge", async () => {
    const {actor, pool, batches, warnings, dialog} = fixture();
    dialog.confirm = async () => false;
    await setGhostSoul(actor, true);
    dialog.confirm = async () => { pool.system.temporary = 0; return true; };
    await setGhostSoul(actor, true);
    await setGhostSoul(actor, true);
    assert.deepEqual(warnings, ["wod.ghostSoul.noChi", "wod.ghostSoul.noChi"]);
    pool.system.temporary = 4;
    dialog.confirm = async () => { actor.isOwner = false; return true; };
    await setGhostSoul(actor, true);
    await setGhostSoul(actor, true);
    assert.deepEqual(batches, []);
    assert.equal(pool.getFlag("worldofdarkness", "ghostSoul"), undefined);
});

for (const seeded of [false, true]) {
    test(`zeroing Chi rejects a prepared Ghost Soul activation (${seeded ? "existing receipt" : "first write"})`, async t => {
        const {actor, pool, batches, warnings, markers} = fixture();
        if (seeded) assert.equal(await writeChiChange(pool, {temporary: 4}), true);
        const {prepared, release} = deferNextBatch();
        const activation = setGhostSoul(actor, true);
        const operations = await prepared;
        const [change] = operations.at(-2).updates;
        const click = editChiDot(t, actor, pool, "temporary");
        try {
            assert.equal(change["system.temporary"], 3);
            assert.equal(change["flags.worldofdarkness.ghostSoul"], true);
            await click(0);
            await click(0);
        } finally {
            release();
        }
        assert.equal(await activation, false);
        assert.deepEqual([pool.system.temporary, pool.system.max], [0, 10]);
        assert.equal(pool.getFlag("worldofdarkness", "ghostSoul"), undefined);
        const winner = pool.getFlag("worldofdarkness", "chiReceipt");
        assert.deepEqual([...markers.keys()], [initialLock, winner]);
        assert.notEqual(winner, change[receiptPath]);
        assert.equal(batches.length, seeded ? 4 : 3);
        assert.deepEqual(warnings, ["wod.ghostSoul.unconfirmed"]);
    });
}

test("lowering permanent Chi through the dots or Advantage form saves the capped balance", async t => {
    const {actor, pool, batches} = fixture(4);
    await editChiDot(t, actor, pool, "permanent")(3);
    assert.deepEqual([pool.system.temporary, pool.system.permanent], [3, 3]);
    const previous = pool.getFlag("worldofdarkness", "chiReceipt");
    await WoDItemSheetV2.onSubmitItemForm.call({item: pool}, {
        target: {tagName: "INPUT", type: "text", name: "system.permanent", value: "0"}
    });
    assert.deepEqual([pool.system.temporary, pool.system.permanent], [0, 0]);
    assert.deepEqual(batches[1][0].ids, [previous]);
});

test("the Ghost Soul state and the new receipt must both be confirmed", async () => {
    const {actor, pool, warnings} = fixture();
    const commit = foundry.documents.modifyBatch;
    foundry.documents.modifyBatch = async operations => {
        const results = await commit(operations);
        const getFlag = pool.getFlag;
        results.at(-2)[0] = {...pool, getFlag: (scope, key) => key === "ghostSoul" ? false : getFlag(scope, key)};
        return results;
    };
    assert.equal(await setGhostSoul(actor, true), false);

    foundry.documents.modifyBatch = async operations => {
        const results = await commit(operations);
        results.at(-1)[0].getFlag = () => "another-receipt";
        return results;
    };
    assert.equal(await setGhostSoul(actor, false), false);
    assert.deepEqual(warnings, ["wod.ghostSoul.unconfirmed", "wod.ghostSoul.unconfirmed"]);
});

test("only the unambiguous Chi track on a Relentless Age PC can pay", () => {
    const {actor, pool} = fixture();
    actor.items.push(...["yinchi", "yangchi", "demonchi"].map(id => ({type:"Advantage",system:{id}})));
    assert.equal(ghostSoulPool(actor),pool);
    actor.system.settings.variant = "kindredeast";
    assert.equal(ghostSoulPool(actor),undefined);
    actor.system.settings.variant = "relentlessage";
    actor.type = "Vampire";
    assert.equal(ghostSoulPool(actor),undefined);
    actor.type = "PC";
    actor.items.push({...pool});
    assert.equal(ghostSoulPool(actor),undefined);
    actor.items = actor.items.filter(i => i.system.id !== "chi");
    assert.equal(ghostSoulPool(actor),undefined);
});
