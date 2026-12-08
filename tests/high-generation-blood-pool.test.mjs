import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";

// V20 Flaws 14th, 15th and 16th Generation: the pool holds 10 blood points, of which at most
// 8 / 6 / 4 may be spent on healing, Disciplines and raising Attributes.
// Node fixture with Foundry stand-ins, not a Foundry run.
const env = installFoundryEnv();
globalThis.Actor ??= class {};

const { WoDActor } = await import("../module/actor/data/wod-actor-base.js");
const { DialogCheckFrenzy, VampireFrenzy } = await import("../module/dialogs/dialog-checkfrenzy.js");

const base = WoDActor.prototype;

/** PC with Self-Control and a Blood Pool whose stored max/perturn come from the old 7.x table. */
function pcVampire({ generation, mod = 0, selfcontrol = 5, blood, storedMax }) {
    const selfcontrolItem = createAdvantage({ id: "selfcontrol", permanent: selfcontrol });
    selfcontrolItem.system.roll = selfcontrol;
    const bloodItem = createAdvantage({ id: "bloodpool", temporary: blood });
    bloodItem.system.max = storedMax;
    bloodItem.system.perturn = 1;

    const actor = actorDocument(createPcActor({ items: [selfcontrolItem, bloodItem] }));
    actor.system.bio = { splatfields: { generation: { value: generation, mod } } };
    actor.system.advantages = { bloodpool: bloodItem };
    actor.api = {
        getAdvantage: id => actor.items.find(item => item.type === "Advantage" && item.system.id === id) ?? false
    };
    Object.setPrototypeOf(actor, base);
    return actor;
}

/** Runs the PC data preparation step for the Blood Pool; returns the Item updates it queues. */
function preparePcBloodPool(actor) {
    const itemList = [];
    const bloodItem = actor.system.advantages.bloodpool;
    base._applyGenerationToBloodPool.call(actor, actor, "bloodpool", bloodItem, itemList);
    return itemList;
}

/** Legacy Vampire sheet data as stored by 7.4.0 for a high generation. */
function legacyVampire({ generation, mod = 0, selfcontrol = 5, blood, storedMax }) {
    const actor = actorDocument({
        _id: "legacy-vampire",
        name: "Legacy Vampire",
        type: "Vampire",
        items: [],
        system: {
            generation,
            generationmod: mod,
            conditions: { isfrenzy: false },
            attributes: {},
            abilities: {},
            advantages: {
                rage: { bonus: 0 },
                path: { permanent: 5, roll: 5 },
                virtues: {
                    conscience: { permanent: 3 },
                    selfcontrol: { permanent: selfcontrol, roll: selfcontrol },
                    courage: { permanent: 3 }
                },
                bloodpool: { temporary: blood, max: storedMax, perturn: 1 }
            },
            settings: { variantsheet: "", abilities: {}, powers: {} }
        }
    });
    Object.setPrototypeOf(actor, base);
    return actor;
}

async function rollFrenzy(actor) {
    const frenzy = new VampireFrenzy({ type: "Vampire" });
    frenzy.rageBonus = 0;
    const scripted = installScriptedRoll(Array(20).fill(2));
    const dialog = {
        actor,
        object: frenzy,
        close() {},
        render() {},
        _calculateDifficulty() { return true; }
    };
    Object.setPrototypeOf(dialog, DialogCheckFrenzy.prototype);
    await DialogCheckFrenzy.prototype._checkFrenzy.call(dialog, { preventDefault() {} });
    return scripted.rolls.length;
}

test("14th, 15th and 16th generation hold 10 blood points", () => {
    for (const generation of [13, 14, 15, 16]) {
        assert.equal(base._calculteMaxBlood(generation), 10, `generation ${generation}`);
    }
    assert.equal(base._calculteMaxBlood(12), 11, "12th generation unchanged");
});

test("blood use limit at full pool is 8 / 6 / 4, none for 13th and lower", () => {
    assert.equal(base._calculteBloodUseLimit(14), 8);
    assert.equal(base._calculteBloodUseLimit(15), 6);
    assert.equal(base._calculteBloodUseLimit(16), 4);
    assert.equal(base._calculteBloodUseLimit(13), 0);
    assert.equal(base._calculteBloodUseLimit(7), 0);
});

test("PC 14th generation with 8/8 keeps its 8 blood and gets max 10", () => {
    const actor = pcVampire({ generation: 14, blood: 8, storedMax: 8 });
    const updates = preparePcBloodPool(actor);

    assert.equal(actor.system.advantages.bloodpool.system.max, 10);
    assert.equal(actor.system.advantages.bloodpool.system.temporary, 8);
    assert.deepEqual(updates, [{ _id: "adv-bloodpool", "system.max": 10, "system.perturn": 1, "system.temporary": 8 }]);
    assert.equal(actor.GetBloodUseLimit(), 8);
});

test("PC 15th generation lowered by one (15 - 1 = 14) gets max 10 and limit 8", () => {
    const actor = pcVampire({ generation: 15, mod: 1, blood: 6, storedMax: 6 });
    preparePcBloodPool(actor);

    assert.equal(actor.system.advantages.bloodpool.system.max, 10);
    assert.equal(actor.system.advantages.bloodpool.system.temporary, 6);
    assert.equal(actor.GetBloodUseLimit(), 8);
});

test("PC generation as stored text works like a number", () => {
    const actor = pcVampire({ generation: "16", mod: "0", blood: 4, storedMax: 4 });
    assert.equal(actor.GetBloodUseLimit(), 4);
});

test("PC 13th generation shows no limit, PC without generation shows no limit", () => {
    assert.equal(pcVampire({ generation: 13, blood: 10, storedMax: 10 }).GetBloodUseLimit(), 0);

    const ghoul = pcVampire({ generation: 13, blood: 2, storedMax: 10 });
    ghoul.system.bio = { splatfields: {} };
    assert.equal(ghoul.GetBloodUseLimit(), 0);
    assert.deepEqual(preparePcBloodPool(ghoul), [], "no generation, Blood Pool left alone");
});

test("legacy Vampire 14th generation with 8/8 keeps its 8 blood and gets max 10", async () => {
    const actor = legacyVampire({ generation: 14, blood: 8, storedMax: 8 });
    await base._handleVampireCalculations.call(actor, actor);

    assert.equal(actor.system.advantages.bloodpool.max, 10);
    assert.equal(actor.system.advantages.bloodpool.temporary, 8);
    assert.equal(actor.GetBloodUseLimit(), 8);
});

test("legacy Vampire 15th generation lowered by one (15 - 1 = 14) gets limit 8", async () => {
    const actor = legacyVampire({ generation: 15, mod: 1, blood: 6, storedMax: 6 });
    await base._handleVampireCalculations.call(actor, actor);

    assert.equal(actor.system.advantages.bloodpool.max, 10);
    assert.equal(actor.GetBloodUseLimit(), 8);
});

test("legacy non-vampire actor has no blood use limit", () => {
    const actor = legacyVampire({ generation: 14, blood: 2, storedMax: 10 });
    actor.type = "Mortal";
    assert.equal(actor.GetBloodUseLimit(), 0);
});

// V20 p. 120: the frenzy roll is capped by the blood currently in the pool, not by the use limit.
test("frenzy: PC 16th generation, Self-Control 5, 6 blood rolls 5 dice", async () => {
    const actor = pcVampire({ generation: 16, selfcontrol: 5, blood: 6, storedMax: 4 });
    preparePcBloodPool(actor);

    assert.equal(actor.system.advantages.bloodpool.system.temporary, 6, "6 blood survives preparation");
    assert.equal(await rollFrenzy(actor), 5);
});

test("frenzy: legacy 16th generation, Self-Control 5, 6 blood rolls 5 dice", async () => {
    const actor = legacyVampire({ generation: 16, selfcontrol: 5, blood: 6, storedMax: 4 });
    await base._handleVampireCalculations.call(actor, actor);

    assert.equal(actor.system.advantages.bloodpool.temporary, 6, "6 blood survives preparation");
    assert.equal(await rollFrenzy(actor), 5);
});

test("frenzy: 16th generation with 3 blood is still capped by the blood in the pool", async () => {
    const actor = pcVampire({ generation: 16, selfcontrol: 5, blood: 3, storedMax: 10 });
    preparePcBloodPool(actor);
    assert.equal(await rollFrenzy(actor), 3);
});
