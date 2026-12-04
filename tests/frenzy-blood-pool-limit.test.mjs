import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createAdvantage, createBonus } from "./helpers/fake-actor.mjs";

const env = installFoundryEnv();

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

    const dialog = {
        actor,
        object: frenzy,
        close() {},
        render() {},
        _calculateDifficulty() { return true; }
    };
    Object.setPrototypeOf(dialog, DialogCheckFrenzy.prototype);

    await DialogCheckFrenzy.prototype._checkFrenzy.call(dialog, { preventDefault() {} });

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
