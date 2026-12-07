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

// V20 p. 278 (Strafing): with only one target in the area, only half the attack successes apply,
// and the successes assigned to a target add to its damage pool. The book gives no rounding
// direction; odd totals round down here.
function sprayDialog(damageBonus = 4) {
    const actor = createPcActor({ system: { settings: { splat: "mortal", variantsheet: "mortal", game: "mortal" } } });
    const item = { _id: "smg", name: "SMG", type: "Ranged Weapon", system: {
        difficulty: 6, mode: { hasspray: true },
        attack: { isrollable: true, accuracy: 0 }, damage: { isrollable: true, bonus: damageBonus, type: "lethal" }
    } };
    actor.getEmbeddedDocument = () => item;
    return new DialogWeaponV2(actor, item, "attack");
}

const actions = DialogWeaponV2.DEFAULT_OPTIONS.actions;

function sizes(env) {
    return env.renderedTemplates.at(-1).data.data.multipleresult.map(target => target.dices.length);
}

// Spray adds 10 dice and +2 difficulty (8). Faces of 9 succeed, faces of 2 fail.
async function sprayAtOneTarget(successes, damageBonus = 4) {
    const env = installFoundryEnv({ config: { successesToDamageRolls: true } });
    installScriptedRoll([...Array(successes).fill(9), ...Array(10 - successes).fill(2), ...Array(20).fill(7)]);
    const dialog = sprayDialog(damageBonus);
    actions.setMode.call(dialog, null, { value: "spray" });
    actions.setNumberTargets.call(dialog, null, { value: "1" });
    assert.equal(dialog.object.bonus, 10);
    assert.equal(dialog.object.difficulty, 8);
    await actions.roll.call(dialog);
    assert.equal(dialog.weaponState, "damage");
    const shown = dialog.object.extraSuccesses;
    await actions.roll.call(dialog);
    return { shown, pool: sizes(env), attackResult: dialog.attackResult };
}

test("spray at one target: 6 successes put 3 on the target, so an assault rifle (7) rolls 10 dice", async () => {
    const { shown, pool, attackResult } = await sprayAtOneTarget(6, 7);
    assert.equal(shown, 3);
    assert.deepEqual(pool, [10]);
    assert.equal(attackResult.extraSuccesses, 5);
});

test("spray at one target adds half the successes, odd totals rounded down (5 -> 2, 7 -> 3)", async () => {
    for (const [successes, expected] of [[2, 5], [3, 5], [4, 6], [5, 6], [6, 7], [7, 7], [10, 9]]) {
        const { pool } = await sprayAtOneTarget(successes);
        assert.deepEqual(pool, [expected], `${successes} successes`);
    }
});

test("spray at one target keeps the bonus read-only", async () => {
    const { attackResult } = await sprayAtOneTarget(7);
    const { actor, item } = sprayDialog();
    const dialog = new DialogWeaponV2(actor, item, "damage", attackResult);
    assert.equal(dialog.object.maxExtraSuccesses, 0);
    assert.equal(dialog.object.extraSuccesses, 3);
});

test("spray at one target offers no field, even if a bonus field were submitted", async () => {
    const env = installFoundryEnv();
    installScriptedRoll(Array(10).fill(7));
    const { actor, item } = sprayDialog();
    const dialog = new DialogWeaponV2(actor, item, "damage", { extraSuccesses: 3, numberoftargets: 1, modename: "spray" });
    const fields = { '[name="extraSuccesses"]': { value: "0" }, '[name="bonus"]': { value: "4" } };
    dialog.element = { querySelector: selector => fields[selector] };
    await actions.roll.call(dialog);
    assert.deepEqual(sizes(env), [6]);
});

test("other modes and spray at several targets keep their successes", async () => {
    for (const [modename, targets] of [["single", 1], ["burst", 1], ["fullauto", 1], ["spray", 2]]) {
        const { actor, item } = sprayDialog();
        const dialog = new DialogWeaponV2(actor, item, "damage", { extraSuccesses: 6, numberoftargets: targets, modename });
        assert.equal(dialog.object.extraSuccesses, 6, `${modename}, ${targets} targets`);
    }
});

// Assault rifle (damage 7), "Successes add to damage" on.
test("spray at one target with 1 success: the target gets 0, only the attack roll is posted, no damage dialog", async () => {
    const env = installFoundryEnv({ config: { successesToDamageRolls: true } });
    installScriptedRoll([9, ...Array(9).fill(2), ...Array(20).fill(7)]);
    const dialog = sprayDialog(7);
    let closed = 0;
    dialog.close = () => { closed++; };
    actions.setMode.call(dialog, null, { value: "spray" });
    actions.setNumberTargets.call(dialog, null, { value: "1" });
    await actions.roll.call(dialog);
    assert.equal(env.renderedTemplates.length, 1);
    assert.equal(sizes(env).length, 1);
    assert.equal(dialog.weaponState, "attack");
    assert.equal(dialog.attackResult, null);
    assert.equal(closed, 1);
});

test("spray at one target with 2 successes: the target gets 1, the dialog shows +1 and damage rolls 8 dice", async () => {
    const { shown, pool } = await sprayAtOneTarget(2, 7);
    assert.equal(shown, 1);
    assert.deepEqual(pool, [8]);
});

test("a single success still hits in single mode and with spray at several targets", async () => {
    for (const [mode, targets] of [["burst", 1], ["fullauto", 1], ["spray", 2]]) {
        installFoundryEnv({ config: { successesToDamageRolls: true } });
        installScriptedRoll([9, ...Array(13).fill(2)]);
        const dialog = sprayDialog(7);
        actions.setMode.call(dialog, null, { value: mode });
        actions.setNumberTargets.call(dialog, null, { value: String(targets) });
        await actions.roll.call(dialog);
        assert.equal(dialog.weaponState, "damage", `${mode}, ${targets} targets`);
    }
});
