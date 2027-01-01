import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { InitiativeRoll } = await import("../module/scripts/roll-dice.js");

/** Two unlinked copies of one actor, as tokens on the scene, plus an empty token. */
function scene({ inCombat = ["a", "b"], controlled = [], actorLink = false } = {}) {
    const writes = {};
    const combatants = [];
    const addCombatant = tokenId => combatants.push({
        tokenId,
        actorId: "fomor",
        update: async data => { writes[tokenId] = data.initiative; }
    });

    const actorFor = tokenDocument => ({
        _id: "fomor",
        id: "fomor",
        name: "Fomor",
        type: "Creature",
        token: tokenDocument,
        system: {
            settings: { dicesetting: "", variantsheet: "" },
            initiative: { total: 5 },
            attributes: {
                dexterity: { total: 3, label: "dexterity" },
                wits: { total: 2, label: "wits" }
            }
        }
    });

    const tokens = {};
    for (const id of ["a", "b"]) {
        const document = {
            id,
            actorLink,
            get combatant() { return combatants.find(c => c.tokenId === id) ?? null; },
            toggleCombatant: async () => addCombatant(id)
        };
        document.actor = actorFor(actorLink ? null : document);
        tokens[id] = { document, actor: document.actor };
    }
    inCombat.forEach(addCombatant);

    installFoundryEnv({ combat: { combatants } });
    canvas.tokens = {
        placeables: [{ document: { actor: null }, actor: null }, tokens.a, tokens.b],
        controlled: controlled.map(id => tokens[id])
    };
    installScriptedRoll([4]);

    return { writes, tokens, actorFor };
}

const roll = actor => InitiativeRoll({ actor, origin: "initiative" });

test("an unlinked copy writes initiative on its own combatant", async () => {
    const { writes, tokens } = scene();

    await roll(tokens.b.actor);

    assert.deepEqual(writes, { b: 9 });
});

test("without an own token the controlled token of the actor is used", async () => {
    const { writes, actorFor } = scene({ controlled: ["b"] });

    await roll(actorFor(null));

    assert.deepEqual(writes, { b: 9 });
});

test("without an own or controlled token the first token of the actor is used", async () => {
    const { writes, actorFor } = scene();

    await roll(actorFor(null));

    assert.deepEqual(writes, { a: 9 });
});

test("an unlinked copy outside the combat is added instead of taking another copy's combatant", async () => {
    const { writes, tokens } = scene({ inCombat: ["a"] });

    await roll(tokens.b.actor);

    assert.deepEqual(writes, { b: 9 });
});

test("a linked token reuses the actor's combatant", async () => {
    const { writes, actorFor } = scene({ actorLink: true, inCombat: ["a"], controlled: ["b"] });

    await roll(actorFor(null));

    assert.deepEqual(writes, { a: 9 });
});
