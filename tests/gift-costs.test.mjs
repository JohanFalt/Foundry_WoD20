import assert from "node:assert/strict";
import test from "node:test";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogPower, Gift } = await import("../module/dialogs/dialog-power.js");

function setup(resource, rollable, current) {
    const actor = actorDocument(createPcActor({system: {settings: {splat: "werewolf"},
        attributes: {intelligence: {value: 3, total: 3}}}}));
    const pool = createAdvantage({id: resource, temporary: current});
    const item = {_id: "gift-1", type: "Power", name: "Gift", system: {
        type: "wod.types.gift", isrollable: rollable, giftCostResource: resource, giftCostAmount: 1,
        dice1: "intelligence", dice2: "", difficulty: rollable ? 6 : -1, bonus: 0
    }};
    actor.items.push(pool, item);
    actor.getEmbeddedDocument = (_, id) => actor.items.get(id);
    const env = installFoundryEnv({actors: [actor]});
    let receipt;
    Object.assign(pool, {id: pool._id, uuid: actor.uuid + ".Item." + pool._id, parent: actor,
        _source: {system: pool.system}, getFlag: () => receipt});
    const writes = [];
    foundry.utils.randomID = () => "GiftReceipt00001";
    foundry.documents = {modifyBatch: async operations => {
        writes.push(operations);
        const [change] = operations.at(-2).updates;
        pool.system.temporary = change["system.temporary"];
        receipt = change[`flags.worldofdarkness.${resource}CostReceipt`];
        return [[pool], operations.at(-1).data.map(({_id}) => ({
            id: _id, parent: pool, documentName: "ActiveEffect", getFlag: () => receipt
        }))];
    }};
    const dialog = new DialogPower(actor, new Gift(item));
    dialog.close = () => {};
    return {env, dialog, pool, item, writes};
}

for (const [resource, rollable] of [["gnosis", true], ["rage", false], ["willpower", false]]) {
    test(`a paid Gift spends one ${resource} and ${rollable ? "rolls normally" : "activates without a roll"}`, async () => {
        const {env, dialog, pool, writes} = setup(resource, rollable, 2);
        await dialog.getData();
        const dice = installScriptedRoll([5, 6, 8]);
        if (!rollable) dialog.object.useWillpower = true;
        await dialog._rollPower();
        assert.equal(pool.system.temporary, 1);
        assert.equal(writes.length, 1);
        assert.equal(dice.rolls.length, rollable ? 3 : 0);
        assert.equal(env.chatMessages.length, rollable ? 1 : 0);
    });
}

test("a changed Gift resource at the same price requires another confirmation", async () => {
    const {env, dialog, pool, item, writes} = setup("rage", false, 2);
    item.system.giftCostResource = "willpower";
    await dialog._rollPower();
    assert.equal(dialog.object.cost.resource, "willpower");
    assert.equal(pool.system.temporary, 2);
    assert.deepEqual(env.warnings, ["wod.powerCost.changed"]);
    assert.equal(writes.length, 0);
});

test("the confirmed payment updates an Advantage roll that uses temporary points", async () => {
    const {dialog, pool, writes} = setup("rage", false, 2);
    pool.system.permanent = 4;
    pool.system.settings = {useroll: true, usepermanent: true, usetemporary: true};
    CONFIG.worldofdarkness.rollSettings = false;
    await dialog._rollPower();
    assert.equal(writes[0][0].updates[0]["system.roll"], 1);
});
