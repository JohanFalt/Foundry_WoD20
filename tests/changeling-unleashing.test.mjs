import test from "node:test";
import assert from "node:assert/strict";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogPower, ArtPower } = await import("../module/dialogs/dialog-power.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

const click = { preventDefault() {} };

function changeling(type, { nightmareRating = 3, glamourRating = 5, woundpenalty = 0 } = {}) {
    const glamour = { label: "Glamour", permanent: glamourRating, temporary: 2, roll: glamourRating };
    // Nightmare has no roll of its own on a PC
    const nightmare = { label: "Nightmare", permanent: 0, temporary: nightmareRating, roll: type === "PC" ? 0 : nightmareRating };
    const art = { _id: "art", name: "Chicanery", type: "Trait", system: { value: 2 } };
    const realm = { _id: "actor", type: "Realm", system: { label: "wod.realms.actor", value: 3, settings: { isvisible: true } } };
    const actor = {
        _id: "changeling", name: "Changeling", type, items: [art],
        system: {
            attributes: {}, abilities: {}, advantages: {}, conditions: {},
            health: { damage: { woundpenalty, woundlevel: "" } },
            settings: { splat: "changeling", variantsheet: "changeling", dicesetting: "", powers: { hasarts: true } },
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

async function roll(dialog, count, env) {
    const dice = installScriptedRoll(Array(count).fill(6));
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(dice.rolls.length, count);
    return env.renderedTemplates.at(-1).data.data.multipleresult[0];
}

/** Opens a cantrip with the Realm selected, so that it can be rolled. */
async function readyCantrip(options, type) {
    const opened = openCantrip(changeling(type, options));
    await opened.pool();
    opened.dialog.object.selectedRealms[0].isselected = true;
    await opened.pool();
    return opened;
}

for (const type of ["PC", "Changeling"]) {
    test(`${type} Unleashing rolls Glamour, Nightmare and the typed bonus`, async () => {
        const { dialog, submit, pool, env } = openCantrip(changeling(type));
        await pool();
        dialog._toggleUnleashing(click);
        await submit({ bonus: "2" });
        assert.deepEqual(await pool(), [5, 3, 0, 2]);
        assert.equal(dialog.object.difficulty, 7);
        const result = await roll(dialog, 10, env);
        assert.equal(result.specialDices, 3);
    });

    test(`${type} unchecking Unleashing removes Glamour and Nightmare from the pool`, async () => {
        const { dialog, submit, pool } = openCantrip(changeling(type));
        await pool();
        dialog._toggleUnleashing(click);
        await pool();
        dialog._toggleUnleashing(click);
        assert.deepEqual(await pool(), [2, 0, 0, 0]);
        assert.equal(dialog.object.abilityName, "");
        assert.equal(dialog.object.difficulty, 8);
    });

    test(`${type} cantrip adds Art, lowest Realm and the typed bonus with Nightmare dice`, async () => {
        const { dialog, submit, pool, env } = openCantrip(changeling(type));
        await pool();
        dialog.object.selectedRealms[0].isselected = true;
        await submit({ bonus: "1" });
        assert.deepEqual(await pool(), [2, 0, 3, 1]);
        assert.equal(dialog.object.canShift, true);
        assert.equal(dialog.object.isShifted, false);
        const result = await roll(dialog, 6, env);
        assert.equal(result.specialDices, 3);
    });

    test(`${type} shifting takes three more Nightmare dice and lowers the difficulty by 1`, async () => {
        const { dialog, submit, env } = await readyCantrip({ nightmareRating: 1 }, type);
        await submit({ bonus: "1" });
        await dialog.getData();
        dialog._toggleShift(click);
        const { nightmarePreview } = await dialog.getData();
        assert.equal(dialog.object.difficulty, 7);
        assert.equal(nightmarePreview.count, 4);
        assert.equal(nightmarePreview.total, 6);
        const result = await roll(dialog, 6, env);
        assert.equal(result.specialDices, 4);
    });

    test(`${type} the dialog shows the same Nightmare dice as the roll`, async () => {
        for (const unleash of [false, true]) {
            const { dialog, env } = await readyCantrip({ woundpenalty: -2 }, type);
            if (unleash) dialog._toggleUnleashing(click);
            const { nightmarePreview } = await dialog.getData();
            const result = await roll(dialog, nightmarePreview.total, env);
            assert.equal(result.specialDices, nightmarePreview.count);
            assert.equal(nightmarePreview.dices.length, nightmarePreview.total);
        }
    });

    test(`${type} no Nightmare gives no preview`, async () => {
        const { dialog } = await readyCantrip({ nightmareRating: 0 }, type);
        assert.equal((await dialog.getData()).nightmarePreview, undefined);
    });

    test(`${type} shifting is dropped when fewer than three ordinary dice are left`, async () => {
        // Art 2 and Realm 3 leave exactly three ordinary dice beside Nightmare 2
        const { dialog, pool } = await readyCantrip({ nightmareRating: 2 }, type);
        dialog._toggleShift(click);
        await pool();
        assert.equal(dialog.object.isShifted, true);

        dialog.actor.system.health.damage.woundpenalty = -1;
        await pool();
        assert.equal(dialog.object.canShift, false);
        assert.equal(dialog.object.isShifted, false);
        assert.equal(dialog.object.difficulty, 8);
    });

    test(`${type} Unleashing drops shifting`, async () => {
        const { dialog, pool } = await readyCantrip({ nightmareRating: 1 }, type);
        dialog._toggleShift(click);
        await pool();
        dialog._toggleUnleashing(click);
        await pool();
        assert.equal(dialog.object.canShift, false);
        assert.equal(dialog.object.isShifted, false);
        assert.equal(dialog.object.difficulty, 7);
    });

    test(`${type} a difficulty chosen by hand survives redraws and follows Realms`, async () => {
        const { dialog, submit, pool } = await readyCantrip({}, type);
        dialog.object.selectedRealms.push({ _id: "scene", label: "wod.realms.scene", value: 1, isselected: false });
        globalThis.$ = () => ({ find: () => ({ removeClass() {}, each() {} }) });
        dialog._setDifficulty({ preventDefault() {}, currentTarget: { value: "5" } });

        await submit({ bonus: "0", useWillpower: true });
        await pool();
        assert.equal(dialog.object.difficulty, 5);

        dialog.object.selectedRealms.at(-1).isselected = true;
        await pool();
        assert.equal(dialog.object.difficulty, 6);

        dialog._toggleUnleashing(click);
        await pool();
        assert.equal(dialog.object.difficulty, 7);
        dialog._toggleUnleashing(click);
        await pool();
        assert.equal(dialog.object.difficulty, 8);
    });

    test(`${type} shifting and Unleashing stay when the form changes`, async () => {
        const { dialog, submit, pool } = await readyCantrip({ nightmareRating: 1 }, type);
        dialog._toggleShift(click);
        await submit({ bonus: "2", useWillpower: true });
        await pool();
        assert.equal(dialog.object.isShifted, true);

        dialog._toggleUnleashing(click);
        await submit({ bonus: "1" });
        await pool();
        assert.equal(dialog.object.isUnleashing, true);
    });

    test(`${type} Unleashing with Glamour 5, Nightmare 3 and bonus 1 rolls 9 dice, 3 of them Nightmare`, async () => {
        const { dialog, submit, pool, env } = openCantrip(changeling(type));
        await pool();
        dialog._toggleUnleashing(click);
        await submit({ bonus: "1" });
        await pool();
        assert.equal(dialog.object.difficulty, 7);
        const result = await roll(dialog, 9, env);
        assert.equal(result.specialDices, 3);
    });
}

for (const type of ["PC", "Changeling"]) {
    test(`${type} the chat card says when the roll was shifted`, async () => {
        for (const shift of [false, true]) {
            const { dialog, env } = await readyCantrip({ nightmareRating: 1 }, type);
            if (shift) dialog._toggleShift(click);
            const { nightmarePreview } = await dialog.getData();
            await roll(dialog, nightmarePreview.total, env);
            const card = JSON.stringify(env.renderedTemplates.at(-1).data, (key, value) => key === "actor" ? undefined : value);
            assert.equal(card.includes("wod.dialog.power.shiftnightmaredice"), shift);
        }
    });
}
