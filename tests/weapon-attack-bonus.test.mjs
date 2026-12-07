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
const { DialogWeaponV2, parseAttackBonus } = await import("../module/dialogs/dialog-weaponv2.js");

function weaponSetup({ type = "Melee Weapon", natural = false, splat = "vampire" } = {}) {
    const actor = createPcActor({ system: { settings: { splat, variantsheet: splat, game: splat } } });
    const item = { _id: "weapon", name: "Test weapon", type, system: {
        isnatural: natural, difficulty: 6, attack: { isrollable: true, accuracy: 4 }, damage: { isrollable: true, bonus: 4 }
    } };
    actor.getEmbeddedDocument = () => item;
    return { actor, item };
}

function weaponDialog({ state = "damage", attackResult = null, ...setup } = {}) {
    const { actor, item } = weaponSetup(setup);
    return new DialogWeaponV2(actor, item, state, attackResult);
}

// Only the form fields are stand-ins. The dialog, DiceRollContainer and DiceRoller are the production code.
function damageForm(dialog, value) {
    const input = { value: String(value), validity: "", reported: 0,
        setCustomValidity(message) { this.validity = message; },
        reportValidity() { this.reported++; return this.validity === ""; } };
    const fields = { '[name="extraSuccesses"]': input, '[name="bonus"]': { value: "4" } };
    dialog.element = { querySelector: selector => fields[selector] };
    return input;
}

async function roll(dialog) {
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
}

function sizes(env) {
    const data = env.renderedTemplates.at(-1).data.data;
    return data.multipleresult.map(target => target.dices.length);
}

test("base 4 dice and 4 attack successes: lowering the bonus from 3 to 1 rolls 5 damage dice", async () => {
    const env = installFoundryEnv({ config: { successesToDamageRolls: true } });
    installScriptedRoll(Array(16).fill(7));
    const dialog = weaponDialog({ state: "attack" });
    await roll(dialog);
    assert.equal(dialog.object.extraSuccesses, 3);
    assert.equal(dialog.object.maxExtraSuccesses, 3);
    damageForm(dialog, 1);
    await roll(dialog);
    assert.deepEqual(sizes(env), [5]);
});

test("single-target edits work across splats and weapon types and leave the attack result and item untouched", async () => {
    for (const [splat, type, natural, chosen] of [
        ["vampire", "Melee Weapon", true, 0], ["werewolf", "Melee Weapon", true, 1],
        ["mage", "Ranged Weapon", false, 2], ["wraith", "Melee Weapon", false, null],
        ["changeling", "Ranged Weapon", false, 3]
    ]) {
        const env = installFoundryEnv({ config: { successesToDamageRolls: true } });
        installScriptedRoll(Array(16).fill(7));
        const dialog = weaponDialog({ splat, type, natural, state: "attack" });
        await roll(dialog);
        assert.equal(dialog.weaponState, "damage");
        if (chosen !== null) damageForm(dialog, chosen);
        await roll(dialog);
        assert.deepEqual(sizes(env), [4 + (chosen ?? 3)]);
        assert.equal(dialog.attackResult.extraSuccesses, 3);
        assert.equal(dialog.item.system.damage.bonus, 4);
    }
});

test("an edited bonus does not leak: the next attack with the same weapon gets its own full bonus", async () => {
    const env = installFoundryEnv({ config: { successesToDamageRolls: true } });
    installScriptedRoll(Array(40).fill(7));
    const { actor, item } = weaponSetup();

    const first = new DialogWeaponV2(actor, item, "attack");
    await roll(first);
    damageForm(first, 1);
    await roll(first);
    assert.deepEqual(sizes(env), [5]);

    const second = new DialogWeaponV2(actor, item, "attack");
    await roll(second);
    assert.equal(second.object.extraSuccesses, 3);
    assert.equal(second.object.maxExtraSuccesses, 3);
    await roll(second);
    assert.deepEqual(sizes(env), [7]);
});

test("burst and full auto are single-target attacks and offer the field", () => {
    for (const modename of ["single", "burst", "fullauto"]) {
        const dialog = weaponDialog({ type: "Ranged Weapon", attackResult: { extraSuccesses: 3, numberoftargets: 1, modename } });
        assert.equal(dialog.object.maxExtraSuccesses, 3, modename);
    }
});

test("direct damage and worlds with attack carry-over disabled have no bonus to edit", async () => {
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

// Expected pools follow the 7.4.0 spray rule (one success per extra target hit, the rest spread round-robin).
// The same cases pass unchanged against the 7.4.0 dialog code.
// Spray at one target halves the successes and is covered in weapon-spray-single-target.test.mjs.
test("spray offers no field and rolls exactly as in 7.4.0, even if a bonus field were submitted", async () => {
    for (const [earned, targets, expected] of [
        [4, 3, [5, 5, 4]], [1, 3, [4, 4]], [0, 3, [4]], [6, 2, [7, 6]]
    ]) {
        const env = installFoundryEnv();
        installScriptedRoll(Array(30).fill(7));
        const attackResult = { extraSuccesses: earned, numberoftargets: targets, modename: "spray" };
        const dialog = weaponDialog({ type: "Ranged Weapon", attackResult });
        assert.equal(dialog.object.maxExtraSuccesses, 0);
        assert.equal(dialog.object.extraSuccesses, earned);
        damageForm(dialog, 0);
        await roll(dialog);
        assert.deepEqual(sizes(env), expected, `earned ${earned}, targets ${targets}`);
        assert.equal(attackResult.extraSuccesses, earned);
    }
});

test("the bonus field accepts only plain digits from 0 to the earned bonus", () => {
    for (const [raw, expected] of [["0", 0], ["1", 1], ["3", 3], [" 2 ", 2], ["03", 3]]) {
        assert.equal(parseAttackBonus(raw, 3), expected, JSON.stringify(raw));
    }
    for (const raw of ["", " ", "4", "10", "-1", "−1", "+1", "1.5", "1,5", "1.0", "½", "2²", "1e0", "0x1", "٣", "abc", null, undefined]) {
        assert.equal(parseAttackBonus(raw, 3), null, JSON.stringify(raw));
    }
});

test("an invalid entry blocks the roll and difficulty change, keeps the typed text, and can be corrected", async () => {
    for (const bad of ["−1", "4", "1.5", "½", "2²", "abc", ""]) {
        const env = installFoundryEnv();
        installScriptedRoll(Array(8).fill(7));
        const dialog = weaponDialog({ attackResult: { extraSuccesses: 3, numberoftargets: 1, modename: "single" } });
        dialog.weaponState = "damage";
        const input = damageForm(dialog, bad);
        await roll(dialog);
        assert.equal(env.chatMessages.length, 0, JSON.stringify(bad));
        assert.equal(input.value, bad);
        assert.equal(input.reported, 1);
        assert.equal(dialog.object.extraSuccesses, 3);

        const difficulty = dialog.object.difficulty;
        DialogWeaponV2.DEFAULT_OPTIONS.actions.setDifficulty.call(dialog, null, { value: "8" });
        assert.equal(dialog.object.difficulty, difficulty);

        input.value = "1";
        await roll(dialog);
        assert.equal(input.validity, "");
        assert.deepEqual(sizes(env), [5]);
    }
});
