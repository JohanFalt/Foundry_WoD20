import test from "node:test";
import assert from "node:assert/strict";
import {installFoundryEnv} from "./helpers/foundry-env.mjs";
import {actorDocument, createPcActor, createAdvantage} from "./helpers/fake-actor.mjs";
import {installScriptedRoll} from "./helpers/scripted-roll.mjs";
import {isShroudedMoon, useShroudedMoon} from "../module/scripts/shrouded-moon.js";

installFoundryEnv();
const {default: CreateHelper} = await import("../module/scripts/create-helpers.js");

function fixture(temporary = 2) {
    const env = installFoundryEnv();
    const actor = actorDocument(createPcActor({system: {settings: {variant: "kindredeast"}}}));
    const yin = createAdvantage({id: "yinchi", temporary});
    const yang = createAdvantage({id: "yangchi", temporary: 4});
    const power = {_id: "moon", name: "Shrouded Moon", type: "Power", system: {type: "wod.types.disciplinepower"}};
    actor.items.push(yin, yang, power);
    actor.api = {getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id)};

    const writes = [];
    for (const track of [yin, yang]) {
        track.update = async changes => {
            writes.push([track.system.id, changes]);
            track.system.temporary = changes["system.temporary"];
            return track;
        };
    }

    const prompts = [];
    let respond;
    foundry.applications.api.DialogV2 = {confirm: prompt => {
        prompts.push(prompt);
        return new Promise(resolve => { respond = resolve; });
    }};
    const dice = installScriptedRoll([8]);
    return {env, actor, power, yin, yang, writes, prompts, dice, respond: value => respond(value)};
}

test("Shrouded Moon shows the cost before spending Yin once without a roll", async () => {
    const {env, actor, power, yin, yang, writes, prompts, dice, respond} = fixture();
    const activation = useShroudedMoon(actor, power._id);
    await useShroudedMoon(actor, power._id);
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].content, 'wod.shroudedMoon.cost {"cost":1,"balance":2}');
    assert.deepEqual([yin.system.temporary, yang.system.temporary], [2, 4]);
    assert.deepEqual(writes, []);
    respond(true);
    await activation;
    assert.deepEqual(writes, [["yinchi", {"system.temporary": 1}]]);
    assert.deepEqual([yin.system.temporary, yang.system.temporary], [1, 4]);
    assert.equal(dice.rolls.length, 0);
    assert.deepEqual(env.warnings, []);
});

test("empty Yin warns before a dialog, even if Yang is available", async () => {
    const {env, actor, power, yin, yang, writes, prompts, dice} = fixture(0);
    await useShroudedMoon(actor, power._id);
    assert.deepEqual(env.warnings, ["wod.shroudedMoon.empty"]);
    assert.deepEqual([yin.system.temporary, yang.system.temporary], [0, 4]);
    assert.equal(prompts.length, 0);
    assert.deepEqual(writes, []);
    assert.equal(dice.rolls.length, 0);
});

test("cancelling the dialog leaves both Chi pools untouched", async () => {
    const {actor, power, writes, respond} = fixture();
    const activation = useShroudedMoon(actor, power._id);
    respond(null);
    await activation;
    assert.deepEqual(writes, []);
});

test("a stale balance or loss of ownership stops the payment", async () => {
    const {env, actor, power, yin, writes, respond} = fixture();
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
