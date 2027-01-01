import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { createBonus, createPcActor } from "./helpers/fake-actor.mjs";

installFoundryEnv();
globalThis.Actor ??= class {};

const { WoDActor } = await import("../module/actor/data/wod-actor-base.js");
const { default: CombatHelper } = await import("../module/scripts/combat-helpers.js");
CombatHelper.CalculateMovementv2 = async () => ({});

/**
 * A wounded PC the way Foundry loads it: the stored initiative total has no wound
 * penalty, and the stored wound penalty is 0 until prepareDerivedData derives it.
 */
async function prepared({ conditions = {}, items = [], variant = "" } = {}) {
    const data = createPcActor({
        items,
        system: {
            settings: { variant },
            initiative: { base: 5, bonus: 1, total: 6 },
            health: { damage: { lethal: 3, woundpenalty: 0 } },
            traits: { health: { totalhealthlevels: { max: 7, value: 7 } } },
            conditions
        }
    });
    for (const level in CONFIG.worldofdarkness.woundLevels) {
        data.system.health[level].total = 1;
        data.system.health[level].penalty = level === "injured" ? -1 : 0;
    }
    installFoundryEnv({ actors: [data] });
    game.actors.invalidDocumentIds = new Set();

    const actor = Object.assign(Object.create(WoDActor.prototype), data);
    Object.defineProperty(actor, "permission", { value: 3 });
    await actor.prepareDerivedData();
    return actor;
}

test("a wounded PC has the wound penalty on initiative", async () => {
    const actor = await prepared();

    assert.equal(actor.system.health.damage.woundpenalty, -1);
    assert.equal(actor.system.initiative.total, 5);
});

test("frenzy and ignoring pain remove the derived wound penalty", async () => {
    for (const condition of ["isfrenzy", "isignoringpain"]) {
        const actor = await prepared({ conditions: { [condition]: true } });

        assert.equal(actor.system.initiative.total, 6, condition);
    }
});

test("initiative buffs are counted once", async () => {
    const actor = await prepared({ items: [createBonus({ type: "initiative_buff", value: 2 })] });

    await actor.prepareDerivedData();

    assert.equal(actor.system.initiative.total, 7);
});

test("a spirit keeps its stored initiative", async () => {
    const actor = await prepared({ variant: "spirit" });

    assert.equal(actor.system.initiative.total, 6);
});
