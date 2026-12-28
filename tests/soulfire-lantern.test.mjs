import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activateSoulfireLantern, isSoulfireLantern, validLanternBalance } from "../module/ui/soulfire-lantern.js";

const example = JSON.parse(readFileSync(new URL("../examples/wraith/soulfire-lantern.json", import.meta.url)));

function setup(stored) {
    const item = structuredClone(example);
    item.system.container.value = stored;
    const writes = [], warnings = [], prompts = [];
    item.update = async change => {
        writes.push(change);
        item.system.container.value = change["system.container.value"];
    };
    const pool = {type: "Advantage", system: {id: "pathos", temporary: 4}};
    const actor = {isOwner: true, items: new Map([["lantern", item], ["pathos", pool]])};
    let answer;
    globalThis.foundry = {applications: {api: {DialogV2: {confirm: prompt => {
        prompts.push(prompt);
        return new Promise(resolve => { answer = resolve; });
    }}}}};
    globalThis.game = {i18n: {localize: key => key, format: (key, {value, max}) => [key, value, max].join(" ")}};
    globalThis.ui = {notifications: {warn: key => warnings.push(key)}};
    return {item, actor, pool, writes, warnings, prompts, answer: value => answer(value)};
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
    assert.deepEqual(writes, [{"system.container.value": 1}]);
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
