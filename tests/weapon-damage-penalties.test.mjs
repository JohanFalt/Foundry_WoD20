import assert from "node:assert/strict";
import test from "node:test";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { createPcActor, actorDocument } from "./helpers/fake-actor.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
foundry.applications.api.ApplicationV2 = class {
    constructor() { this.options = { window: {} }; }
    async _prepareContext() { return {}; }
    close() {}
    render() {}
};
globalThis.FormApplication = class {
    constructor(object, options) { Object.assign(this, { object, options }); }
    getData() { return { object: this.object }; }
};
const { DialogWeaponV2 } = await import("../module/dialogs/dialog-weaponv2.js");
const { DialogWeapon, Damage } = await import("../module/dialogs/dialog-weapon.js");

function weapon(kind) {
    const ranged = kind === "ranged";
    return { _id: kind, name: kind, type: ranged ? "Ranged Weapon" : "Melee Weapon", system: {
        isnatural: kind === "natural", difficulty: 6,
        attack: { attribute: "dexterity", ability: "", accuracy: 4, isrollable: true },
        damage: { attribute: ranged ? "" : "strength", bonus: ranged ? 6 : 4, type: "lethal", isrollable: true }
    } };
}

function fixture(melee, ranged, overrides = {}) {
    const actor = actorDocument(createPcActor(overrides));
    actor.system.health.damage.woundlevel = "wod.health.wounded";
    actor.system.health.damage.woundpenalty = -2;
    const env = installFoundryEnv({ actors: [actor], settings: {
        usePenaltyDamageMelee: melee, usePenaltyDamageRanged: ranged
    } });
    installScriptedRoll(Array(100).fill(6));
    return { actor, cards: env.renderedTemplates };
}

function pools(cards) {
    return cards.at(-1).data.data.multipleresult.map(result => result.dices.length);
}

async function damage(actor, item, attackResult) {
    const dialog = new DialogWeaponV2(actor, item, "damage", attackResult);
    await dialog._prepareContext();
    await DialogWeaponV2.DEFAULT_OPTIONS.actions.roll.call(dialog);
}

for (const [melee, ranged, expected] of [
    [false, false, [6, 6, 6]], [true, false, [4, 4, 6]],
    [false, true, [6, 6, 4]], [true, true, [4, 4, 4]]
]) {
    test(`damage dice for melee, natural and ranged weapons with melee=${melee}, ranged=${ranged}`, async () => {
        const { actor, cards } = fixture(melee, ranged);
        const actual = [];
        for (const kind of ["melee", "natural", "ranged"]) {
            await damage(actor, weapon(kind));
            actual.push(...pools(cards));
        }
        assert.deepEqual(actual, expected);
    });
}

test("the legacy damage dialog retains the original weapon type", async () => {
    const { actor, cards } = fixture(false, true, { type: "Werewolf" });
    for (const [kind, expected] of [["melee", 6], ["natural", 6], ["ranged", 4]]) {
        const dialog = new DialogWeapon(actor, new Damage(weapon(kind)));
        await dialog.getData();
        // Legacy rolls post chat asynchronously after the form action has returned.
        const posted = new Promise(resolve => { ChatMessage.create = resolve; });
        await dialog._rollAttack();
        await posted;
        assert.deepEqual(pools(cards), [expected]);
    }
});

test("each spray target uses the ranged rule exactly once", async () => {
    for (const [ranged, expected] of [[false, [7, 6]], [true, [5, 4]]]) {
        const { actor, cards } = fixture(!ranged, ranged);
        await damage(actor, weapon("ranged"), { modename: "spray", numberoftargets: 2, extraSuccesses: 2 });
        assert.deepEqual(pools(cards), expected);
    }
});

test("frenzy and ignoring pain each suppress both damage penalties", async () => {
    for (const condition of ["isfrenzy", "isignoringpain"]) {
        const { actor, cards } = fixture(true, true, { system: { conditions: { [condition]: true } } });
        for (const kind of ["natural", "ranged"]) {
            await damage(actor, weapon(kind));
            assert.deepEqual(pools(cards), [6]);
        }
    }
});

test("an attack still takes the wound penalty when damage for that weapon is exempt", async () => {
    const { actor, cards } = fixture(true, false);
    const item = weapon("ranged");
    actor.getEmbeddedDocument = (type, id) => id === item._id ? item : undefined;
    const dialog = new DialogWeaponV2(actor, item, "attack");
    const roll = DialogWeaponV2.DEFAULT_OPTIONS.actions.roll;
    await dialog._prepareContext();
    await roll.call(dialog);
    assert.deepEqual(pools(cards), [4]);
    assert.equal(dialog.weaponState, "damage");
    await dialog._prepareContext();
    await roll.call(dialog);
    assert.deepEqual(pools(cards), [6]);
});

test("a Spirit uses the same weapon categories, including when it has no wound track", async () => {
    const { actor, cards } = fixture(true, false, { type: "Creature", system: { settings: { variant: "spirit" } } });
    await damage(actor, weapon("natural"));
    assert.deepEqual(pools(cards), [4]);
    await damage(actor, weapon("ranged"));
    assert.deepEqual(pools(cards), [6]);
    delete actor.system.health;
    await damage(actor, weapon("natural"));
    assert.deepEqual(pools(cards), [6]);
});
