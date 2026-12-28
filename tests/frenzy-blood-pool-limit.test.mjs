import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createAdvantage, createBonus } from "./helpers/fake-actor.mjs";

const env = installFoundryEnv({ config: { usehandleOnes: true } });

const { DialogCheckFrenzy, VampireFrenzy, WerewolfFrenzy } = await import("../module/dialogs/dialog-checkfrenzy.js");

/** Enough dice faces for any pool in these tests; all are failures so the count stays readable. */
const FACES = Array(20).fill(2);

/**
 * Runs the real frenzy check with a minimal dialog `this` and returns the number of dice rolled.
 */
async function rollFrenzy(actor, frenzy, { dialogBonus = 0 } = {}) {
    frenzy.rageBonus = dialogBonus;
    const scripted = installScriptedRoll(FACES);
    const before = env.renderedTemplates.length;

    const dialog = new DialogCheckFrenzy(actor, frenzy);
    dialog.close = () => {};
    dialog._calculateDifficulty = () => true;

    await dialog._checkFrenzy({ preventDefault() {} });

    return { dice: scripted.rolls.length, chat: env.renderedTemplates.slice(before) };
}

function pcVampire({ selfcontrol = 4, blood = 2, items = [] } = {}) {
    const selfcontrolItem = createAdvantage({ id: "selfcontrol", permanent: selfcontrol });
    selfcontrolItem.system.roll = selfcontrol;
    const bloodItem = createAdvantage({ id: "bloodpool", permanent: 10, temporary: blood });

    const actor = actorDocument(createPcActor({ items: [selfcontrolItem, bloodItem, ...items] }));
    actor.api = {
        getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id) ?? false
    };
    return actor;
}

function pcWithoutBloodPool({ selfcontrol = 4 } = {}) {
    const selfcontrolItem = createAdvantage({ id: "selfcontrol", permanent: selfcontrol });
    selfcontrolItem.system.roll = selfcontrol;
    const actor = actorDocument(createPcActor({ items: [selfcontrolItem] }));
    actor.api = {
        getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id) ?? false
    };
    return actor;
}

function legacyVampire({ selfcontrol = 4, blood = 2, items = [] } = {}) {
    return actorDocument({
        _id: "legacy-vampire",
        name: "Legacy Vampire",
        type: "Vampire",
        items,
        system: {
            conditions: { isfrenzy: false },
            advantages: {
                rage: { bonus: 0 },
                virtues: { selfcontrol: { roll: selfcontrol } },
                bloodpool: { permanent: 10, temporary: blood }
            },
            settings: { variantsheet: "" }
        }
    });
}

const vampireFrenzy = () => new VampireFrenzy({ type: "Vampire" });

test("PC vampire with Self-Control 4 and 2 blood rolls 2 dice (V20 p. 268)", async () => {
    const { dice } = await rollFrenzy(pcVampire({ selfcontrol: 4, blood: 2 }), vampireFrenzy());
    assert.equal(dice, 2);
});

test("legacy vampire with Self-Control 4 and 2 blood rolls 2 dice", async () => {
    const { dice } = await rollFrenzy(legacyVampire({ selfcontrol: 4, blood: 2 }), vampireFrenzy());
    assert.equal(dice, 2);
});

test("a well-fed vampire keeps the full Self-Control pool", async () => {
    const { dice } = await rollFrenzy(pcVampire({ selfcontrol: 4, blood: 10 }), vampireFrenzy());
    assert.equal(dice, 4);
});

test("the dialog bonus is limited by blood like the rating", async () => {
    const { dice } = await rollFrenzy(pcVampire({ selfcontrol: 4, blood: 2 }), vampireFrenzy(), { dialogBonus: 2 });
    assert.equal(dice, 2);
});

test("an actor frenzy bonus is limited by blood like the rating", async () => {
    const bonus = createBonus({ type: "frenzy_buff", value: 2 });
    const { dice } = await rollFrenzy(pcVampire({ selfcontrol: 4, blood: 2, items: [bonus] }), vampireFrenzy());
    assert.equal(dice, 2);
});

test("bonuses still count up to the blood left", async () => {
    const { dice } = await rollFrenzy(pcVampire({ selfcontrol: 4, blood: 5 }), vampireFrenzy(), { dialogBonus: 2 });
    assert.equal(dice, 5);
});

test("an empty pool rolls no dice and the vampire frenzies", async () => {
    const actor = pcVampire({ selfcontrol: 4, blood: 0 });
    const { dice } = await rollFrenzy(actor, vampireFrenzy());
    assert.equal(dice, 0);
    assert.equal(actor.system.conditions.isfrenzy, true);
});

test("the chat card names the Blood Pool limit only when it applies", async () => {
    const limited = await rollFrenzy(pcVampire({ selfcontrol: 4, blood: 2 }), vampireFrenzy());
    const full = await rollFrenzy(pcVampire({ selfcontrol: 4, blood: 10 }), vampireFrenzy());

    const mentions = result => JSON.stringify(result.chat).includes("wod.dialog.checkfrenzy.bloodpoollimit");
    assert.equal(mentions(limited), true);
    assert.equal(mentions(full), false);
});

test("an actor without a Blood Pool is not limited", async () => {
    const { dice } = await rollFrenzy(pcWithoutBloodPool({ selfcontrol: 4 }), vampireFrenzy());
    assert.equal(dice, 4);
});

test("werewolf Rage frenzy is not limited by blood", async () => {
    const rage = createAdvantage({ id: "rage", permanent: 6 });
    rage.system.roll = 6;
    const blood = createAdvantage({ id: "bloodpool", permanent: 10, temporary: 1 });
    const actor = actorDocument(createPcActor({
        items: [rage, blood],
        system: { settings: { splat: "werewolf" }, advantages: { rank: { system: { permanent: 1 } } }, bio: { splatfields: { auspice: { value: "" } } } }
    }));
    actor.api = {
        getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id) ?? false
    };

    const { dice } = await rollFrenzy(actor, new WerewolfFrenzy(actor, { type: "Werewolf" }));
    assert.equal(dice, 6);
});

const rollEvent = { preventDefault() {} };

test("PC vampire rolls again after one success and resists at five cumulative successes", async () => {
    const actor = pcVampire({ blood: 10 });
    const frenzy = vampireFrenzy();
    const dialog = new DialogCheckFrenzy(actor, frenzy);
    let closed = 0;
    dialog.close = () => { closed += 1; };

    installScriptedRoll([10, 1, 9, 2, 8, 7, 2, 2, 6, 6, 2, 2]);
    await dialog._checkFrenzy(rollEvent);
    assert.equal(frenzy.numSuccesses, 1);
    assert.equal(closed, 0);
    assert.equal(frenzy.turnsResisted, 1);

    await dialog._checkFrenzy(rollEvent);
    assert.equal(frenzy.numSuccesses, 3);
    assert.equal(frenzy.turnsResisted, 2);
    assert.equal(closed, 0);

    await dialog._checkFrenzy(rollEvent);
    assert.equal(frenzy.numSuccesses, 5);
    assert.equal(closed, 1);
    assert.equal(actor.system.conditions.isfrenzy, false);
});

test("partial resistance clears an existing Vampire Frenzy condition and keeps the dialog open", async () => {
    const actor = pcVampire({ selfcontrol: 5, blood: 9 });
    await actor.update({ "system.conditions.isfrenzy": true });
    const frenzy = vampireFrenzy();
    const dialog = new DialogCheckFrenzy(actor, frenzy);
    dialog.close = () => assert.fail("partial resistance closed the dialog");

    installScriptedRoll([9, 8, 2, 2, 2]);
    await dialog._checkFrenzy(rollEvent);

    assert.equal(frenzy.numSuccesses, 2);
    assert.equal(frenzy.turnsResisted, 2);
    assert.equal(frenzy.close, false);
    assert.equal(actor.system.conditions.isfrenzy, false);
});

for (const [result, faces] of [["fail", [2, 2, 2, 2]], ["botch", [1, 2, 2, 2]]]) {
    test(`legacy vampire enters frenzy after a ${result} despite previous successes`, async () => {
        const actor = legacyVampire({ blood: 10 });
        const frenzy = vampireFrenzy();
        const dialog = new DialogCheckFrenzy(actor, frenzy);
        dialog.close = () => {};

        installScriptedRoll([6, 6, 2, 2, ...faces]);
        await dialog._checkFrenzy(rollEvent);
        assert.equal(frenzy.close, false);

        await dialog._checkFrenzy(rollEvent);
        assert.equal(frenzy.close, true);
        assert.equal(actor.system.conditions.isfrenzy, true);
        const chat = env.renderedTemplates.at(-1);
        assert.equal(chat.data.data.multipleresult[0].rollResult, result);
    });
}

test("the next frenzy roll uses current blood and applies the difficulty bonus once", async () => {
    const bonus = createBonus({ type: "frenzy_diff", value: 1 });
    const actor = pcVampire({ blood: 10, items: [bonus] });
    const dialog = new DialogCheckFrenzy(actor, vampireFrenzy());
    dialog.close = () => {};

    const rolls = installScriptedRoll([7, 7, 7, 2, 7, 7]);
    await dialog._checkFrenzy(rollEvent);
    assert.equal(dialog.object.numSuccesses, 3);

    actor.api.getAdvantage("bloodpool").system.temporary = 2;
    await dialog._checkFrenzy(rollEvent);
    assert.equal(dialog.object.numSuccesses, 5);
    assert.equal(rolls.rolls.length, 6);
});

test("a second click while a frenzy roll is pending does not roll again", async () => {
    const dialog = new DialogCheckFrenzy(pcVampire({ blood: 10 }), vampireFrenzy());
    const rolls = installScriptedRoll([6, 2, 2, 2]);

    await Promise.all([dialog._checkFrenzy(rollEvent), dialog._checkFrenzy(rollEvent)]);

    assert.equal(rolls.rolls.length, 4);
    assert.equal(dialog.object.numSuccesses, 1);
    assert.equal(dialog.object.close, false);
});
