import { test } from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";

const env = installFoundryEnv({ config: { usehandleOnes: true } });

const { DialogCheckFrenzy, VampireFrenzy } = await import("../module/dialogs/dialog-checkfrenzy.js");

const event = { preventDefault() {} };

function virtue(rating) {
    const item = createAdvantage({ id: "selfcontrol", permanent: rating });
    item.system.roll = rating;
    return item;
}

function pc(items) {
    const actor = actorDocument(createPcActor({ items }));
    actor.api = { getAdvantage: id => actor.items.find(item => item.system.id === id) ?? false };
    return actor;
}

function instinctVampire({ instinct = 4, frenzy = false } = {}) {
    const item = virtue(instinct);
    item.system.label = "wod.advantages.virtue.instinct";
    const actor = pc([item, createAdvantage({ id: "bloodpool", temporary: 10 })]);
    actor.system.conditions = { isfrenzy: frenzy };
    return actor;
}

function open(actor) {
    const dialog = new DialogCheckFrenzy(actor, new VampireFrenzy({ type: "Vampire" }));
    dialog.close = () => assert.fail("the dialog closed");
    return dialog;
}

test("with Instinct the first button press starts the frenzy without a roll", async () => {
    const actor = instinctVampire();
    const rolls = installScriptedRoll([10, 10, 10, 10]);
    await open(actor)._checkFrenzy(event);

    assert.equal(rolls.rolls.length, 0);
    assert.equal(actor.system.conditions.isfrenzy, true);
});

for (const [name, faces] of [["successes", [10, 10, 10, 10, 10]], ["botch", [1, 2, 2, 2, 2]]]) {
    test(`riding the wave with ${name} rolls Instinct and leaves the frenzy on`, async () => {
        const actor = instinctVampire({ instinct: 5, frenzy: true });
        const dialog = open(actor);
        const rolls = installScriptedRoll(faces);
        await dialog._checkFrenzy(event);

        assert.equal(rolls.rolls.length, 5);
        assert.equal(actor.system.conditions.isfrenzy, true);
        assert.equal(dialog.object.numSuccesses, 0);
        assert.equal(dialog.object.close, false);
    });
}

test("the player may choose only when the difficulty is below Instinct", async () => {
    const dialog = open(instinctVampire({ instinct: 4 }));

    for (const [difficulty, maychoose] of [[3, true], [4, false], [6, false]]) {
        dialog.object.totalDifficulty = difficulty;
        assert.equal((await dialog.getData()).instinct.maychoose, maychoose);
    }
});

test("Self-Control has no Instinct state", async () => {
    const actor = pc([virtue(4)]);
    assert.equal((await open(actor).getData()).instinct, undefined);
});
