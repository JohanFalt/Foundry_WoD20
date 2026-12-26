import test from "node:test";
import assert from "node:assert/strict";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogPower, ArtPower } = await import("../module/dialogs/dialog-power.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

function changeling(type) {
    const glamour = { label: "Glamour", permanent: 5, temporary: 2, roll: 5 };
    // Nightmare has no roll of its own on a PC
    const nightmare = { label: "Nightmare", permanent: 0, temporary: 3, roll: type === "PC" ? 0 : 3 };
    const art = { _id: "art", name: "Chicanery", type: "Trait", system: { value: 2 } };
    const realm = { _id: "actor", type: "Realm", system: { label: "wod.realms.actor", value: 3, settings: { isvisible: true } } };
    const actor = {
        _id: "changeling", name: "Changeling", type, items: [art],
        system: {
            attributes: {}, abilities: {}, advantages: {}, conditions: {},
            health: { damage: { woundpenalty: 0, woundlevel: "" } },
            settings: { splat: "changeling", powers: { hasarts: true } },
            listdata: { powerAbilities: [], powers: { arts: { realms: [
                { _id: "actor", label: "wod.realms.actor", value: 3 }
            ] } } }
        }
    };
    if (type === "PC") {
        for (const [id, values] of Object.entries({ glamour, nightmare })) {
            const item = { _id: id, type: "Advantage", system: { id, ...values, settings: { useroll: id === "glamour", isvisible: true } } };
            actor.items.push(item);
            actor.system.advantages[id] = structuredClone(item);
        }
        actor.items.push(realm);
        actor.api = new PCActorAPI(actor);
    }
    else {
        actor.system.advantages = { glamour, nightmare };
    }
    actor.items.get = id => actor.items.find(item => item._id === id);
    actor.getEmbeddedDocument = async (documentName, id) => actor.items.get(id);
    return actor;
}

function openCantrip(actor) {
    const env = installFoundryEnv({ actors: [actor] });
    const power = new ArtPower({ _id: "cantrip", name: "Cantrip", type: "Power", system: {
        type: "wod.types.artpower", parentid: "art", arttype: "wod.health.chimerical",
        bonus: 0, difficulty: 8, description: "", details: ""
    } });
    const dialog = new DialogPower(actor, power);
    dialog.render = () => {};
    const submit = data => dialog._updateObject({ preventDefault() {} }, data);
    const pool = async () => {
        const { object } = await dialog.getData();
        return [object.attributeValue, object.abilityValue, object.realmDice, object.bonus];
    };
    return { env, dialog, submit, pool };
}

async function roll(dialog, count) {
    const dice = installScriptedRoll(Array(count).fill(6));
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(dice.rolls.length, count);
}

for (const type of ["PC", "Changeling"]) {
    test(`${type} Unleashing rolls Glamour, Nightmare and the typed bonus`, async () => {
        const { dialog, submit, pool } = openCantrip(changeling(type));
        await pool();
        await submit({ isUnleashing: true, bonus: "2" });
        assert.deepEqual(await pool(), [5, 3, 0, 2]);
        assert.equal(dialog.object.difficulty, 7);
        await roll(dialog, 10);
    });

    test(`${type} unchecking Unleashing removes Glamour and Nightmare from the pool`, async () => {
        const { dialog, submit, pool } = openCantrip(changeling(type));
        await pool();
        await submit({ isUnleashing: true, bonus: "0" });
        await pool();
        await submit({ isUnleashing: false, bonus: "0" });
        assert.deepEqual(await pool(), [2, 0, 0, 0]);
        assert.equal(dialog.object.abilityName, "");
        assert.equal(dialog.object.difficulty, 8);
    });

    test(`${type} cantrip adds Art, lowest Realm and the typed bonus with Nightmare dice`, async () => {
        const { dialog, submit, pool } = openCantrip(changeling(type));
        await pool();
        dialog.object.selectedRealms[0].isselected = true;
        await submit({ isUnleashing: false, bonus: "1" });
        assert.deepEqual(await pool(), [2, 0, 3, 1]);
        assert.equal(dialog.object.maxnightmareDice, 3);
        assert.equal(dialog.object.nightmareReplace, 0);
        await roll(dialog, 6);
    });
}
