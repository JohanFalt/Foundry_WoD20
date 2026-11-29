import assert from "node:assert/strict";
import test from "node:test";
import { createPcActor } from "./helpers/fake-actor.mjs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
foundry.applications.api.ApplicationV2 = class {
    options = { window: {} };
    close() {}
    async render() {}
};
const { DialogWeaponV2 } = await import("../module/dialogs/dialog-weaponv2.js");

function weaponDialog({ type = "Melee Weapon", natural = false, splat = "vampire", state = "damage", attackResult = null } = {}) {
    const actor = createPcActor({ system: { settings: { splat, variantsheet: splat, game: splat } } });
    const item = { _id: "weapon", name: "Test weapon", type, system: {
        isnatural: natural, difficulty: 6, attack: { isrollable: true, accuracy: 4 }, damage: { isrollable: true, bonus: 4 }
    } };
    actor.getEmbeddedDocument = () => item;
    return new DialogWeaponV2(actor, item, state, attackResult);
}

// Only the input and its browser validity result are mocked. The dialog and the dice roller are real.
function damageForm(dialog, value, valid = true) {
    const input = { valueAsNumber: Number(value), reportValidity: () => valid };
    const fields = { '[name="extraSuccesses"]': input, '[name="bonus"]': { value: "4" } };
    dialog.element = { querySelector: selector => fields[selector] };
}

async function roll(dialog) {
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
}

function sizes(env) {
    return env.renderedTemplates.at(-1).data.data.multipleresult.map(target => target.dices.length);
}

test("after four attack successes, editing the bonus changes the damage pool for this attack only", async () => {
    for (const [splat, type, natural, chosen] of [
        ["vampire", "Melee Weapon", true, 0], ["werewolf", "Melee Weapon", true, 1],
        ["mage", "Ranged Weapon", false, 2], ["wraith", "Melee Weapon", false, null],
        ["changeling", "Ranged Weapon", false, 0]
    ]) {
        const env = installFoundryEnv({ config: { successesToDamageRolls: true } });
        installScriptedRoll(Array(16).fill(7));
        const dialog = weaponDialog({ splat, type, natural, state: "attack" });
        await roll(dialog);
        assert.equal(dialog.weaponState, "damage");
        assert.equal(dialog.object.extraSuccesses, 3);
        if (chosen !== null) damageForm(dialog, chosen);
        await roll(dialog);
        assert.deepEqual(sizes(env), [4 + (chosen ?? 3)]);
        assert.equal(dialog.attackResult.extraSuccesses, 3);
        assert.equal(dialog.item.system.damage.bonus, 4);
    }
});

test("direct damage and worlds with attack carry-over disabled have no earned bonus to edit", async () => {
    for (const state of ["damage", "attack"]) {
        const env = installFoundryEnv({ config: { successesToDamageRolls: false } });
        installScriptedRoll(Array(12).fill(7));
        const dialog = weaponDialog({ state });
        if (state === "attack") await roll(dialog);
        assert.equal(dialog.object.maxExtraSuccesses, 0);
        await roll(dialog);
        assert.deepEqual(sizes(env), [4]);
    }
});

test("spray spends attack successes on hit targets before offering the remaining damage dice", async () => {
    for (const [earned, targets, available, chosen, expected] of [
        [4, 3, 2, 2, [5, 5, 4]], [4, 3, 2, 0, [4, 4, 4]],
        [4, 3, 2, 1, [5, 4, 4]], [1, 3, 0, 0, [4, 4]]
    ]) {
        const env = installFoundryEnv();
        installScriptedRoll(Array(20).fill(7));
        const attackResult = { extraSuccesses: earned, numberoftargets: targets, modename: "spray" };
        const dialog = weaponDialog({ type: "Ranged Weapon", attackResult });
        assert.equal(dialog.object.maxExtraSuccesses, available);
        if (available > 0) damageForm(dialog, chosen);
        await roll(dialog);
        assert.deepEqual(sizes(env), expected);
        assert.equal(attackResult.extraSuccesses, earned);
    }
});

test("invalid edits leave the roll available for correction", async () => {
    const env = installFoundryEnv();
    installScriptedRoll(Array(8).fill(7));
    const dialog = weaponDialog({ attackResult: { extraSuccesses: 2, numberoftargets: 1, modename: "single" } });
    damageForm(dialog, 3, false);
    await roll(dialog);
    assert.equal(env.chatMessages.length, 0);
    damageForm(dialog, 1);
    await roll(dialog);
    assert.deepEqual(sizes(env), [5]);
});
