import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";
import { createPcActor, actorDocument } from "./helpers/fake-actor.mjs";

installFoundryEnv();

// DialogSoakRoll sets this.options in its constructor, so the base class must provide it.
// The binding is captured when dialog-soak.js is imported, so later installFoundryEnv calls do not undo it.
globalThis.FormApplication = class {
    constructor(object) {
        this.object = object;
        this.options = {};
    }
};

const { default: CombatHelper } = await import("../module/scripts/combat-helpers.js");
const { DialogSoakRoll } = await import("../module/dialogs/dialog-soak.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

// Settings as installed from the Splat compendium (packs/splats) on be42c1d.
const PC_VAMPIRE = { splat: "vampire", game: "vampire", variant: "general", variantsheet: "vampire" };
const PC_KINDRED_EAST = { splat: "vampire", game: "vampire", variant: "kindredeast", variantsheet: "vampire" };
const PC_GHOUL = { splat: "mortal", game: "vampire", variant: "ghoul", variantsheet: "mortal" };
const PC_MORTAL = { splat: "mortal", game: "vampire", variant: "general", variantsheet: "mortal" };

function pc(settings) {
    return createPcActor({ system: { settings } });
}

/** Legacy (non-PC) actor of the given type. */
function legacy(type, settings = {}) {
    return createPcActor({ type, system: { settings: { splat: "", game: "", variant: "", variantsheet: "", ...settings } } });
}

/**
 * Rolls the soak dialog with scripted dice and returns the chat card text and the health track.
 * Six or more on a die is a soak success (difficulty 6).
 */
async function soak({ actor, damageKey = "bashing", incoming, faces, soaktype = "normal", damage }) {
    if (damage) {
        Object.assign(actor.system.health.damage, damage);
    }
    actor.system.health.damage.chimerical ??= { bashing: 0, lethal: 0, aggravated: 0 };

    actorDocument(actor);
    const env = installFoundryEnv({ actors: [actor] });
    installScriptedRoll(faces);

    if (actor.type === "PC") {
        Object.defineProperty(actor, "api", { value: new PCActorAPI(actor), enumerable: false });
    }

    const dialog = new DialogSoakRoll(actor, {
        close: false,
        damageKey,
        soaktype,
        attributeValue: faces.length,
        attributeBonus: 0,
        bonus: 0,
        difficulty: 6,
        useWillpower: false,
        incomingDamage: incoming
    });
    dialog.close = () => {};

    await dialog._soakRoll({ preventDefault() {} });

    const card = JSON.stringify(env.renderedTemplates.at(-1)?.data);
    const match = card.match(/wod\.dice\.markedhealth \{\\"amount\\":(\d+),/);
    const track = soaktype === "chimerical" ? actor.system.health.damage.chimerical : actor.system.health.damage;

    return {
        chat: match ? Number(match[1]) : null,
        info: env.renderedTemplates.at(-1)?.data.data?.info ?? [],
        bashing: track.bashing,
        lethal: track.lethal,
        aggravated: track.aggravated
    };
}

// Two soak successes: 7 and 8 succeed, 3 fails.
const TWO_SUCCESSES = [7, 8, 3];

test("damage after soak: subtract successes, then halve rounding down, then limit to the track", () => {
    assert.equal(CombatHelper.GetDamageAfterSoak(5, 2, 14, false), 3);
    assert.equal(CombatHelper.GetDamageAfterSoak(5, 2, 14, true), 1);
    assert.equal(CombatHelper.GetDamageAfterSoak(3, 2, 14, true), 0);
    assert.equal(CombatHelper.GetDamageAfterSoak(2, 5, 14, true), 0);
    // Halving happens before the limit: 6 - 2 = 4, halved 2, track takes 2.
    assert.equal(CombatHelper.GetDamageAfterSoak(6, 2, 2, true), 2);
    assert.equal(CombatHelper.GetDamageAfterSoak(9, 2, 3, false), 3);
    assert.equal(CombatHelper.GetDamageAfterSoak(5, 2, null, false), 3);
});

test("bashing is halved for vampires only, never for lethal, aggravated or chimerical damage", () => {
    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_VAMPIRE), "bashing"), true);
    assert.equal(CombatHelper.HalvesBashingAfterSoak(legacy("Vampire", { variant: "general" }), "bashing"), true);

    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_VAMPIRE), "lethal"), false);
    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_VAMPIRE), "aggravated"), false);
    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_VAMPIRE), "bashing", "chimerical"), false);

    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_MORTAL), "bashing"), false);
    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_GHOUL), "bashing"), false);
    // Older ghoul creation path: Mortal sheet with the vampire layout.
    assert.equal(CombatHelper.HalvesBashingAfterSoak(legacy("Mortal", { variant: "ghoul", variantsheet: "Vampire" }), "bashing"), false);
    // Kindred of the East halve bashing too (Kindred of the East Companion p. 118).
    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_KINDRED_EAST), "bashing"), true);
    assert.equal(CombatHelper.HalvesBashingAfterSoak(legacy("Vampire", { variant: "kindredeast" }), "bashing"), true);
    assert.equal(CombatHelper.HalvesBashingAfterSoak(pc(PC_KINDRED_EAST), "bashing", "chimerical"), false);
});

for (const [label, actor, incoming, expected] of [
    ["PC vampire, 5 bashing", () => pc(PC_VAMPIRE), 5, 1],
    ["PC vampire, 3 bashing", () => pc(PC_VAMPIRE), 3, 0],
    ["legacy Vampire sheet, 5 bashing", () => legacy("Vampire", { variant: "general" }), 5, 1],
    ["PC mortal, 5 bashing", () => pc(PC_MORTAL), 5, 3],
    ["PC ghoul from the compendium, 5 bashing", () => pc(PC_GHOUL), 5, 3],
    ["legacy ghoul with the vampire sheet layout, 5 bashing", () => legacy("Mortal", { variant: "ghoul", variantsheet: "Vampire" }), 5, 3],
    ["PC Kindred of the East, 5 bashing", () => pc(PC_KINDRED_EAST), 5, 1],
    ["PC Kindred of the East, 3 bashing", () => pc(PC_KINDRED_EAST), 3, 0],
    ["legacy Vampire sheet, Kindred of the East, 5 bashing", () => legacy("Vampire", { variant: "kindredeast" }), 5, 1],
    ["legacy Vampire sheet, Kindred of the East, 3 bashing", () => legacy("Vampire", { variant: "kindredeast" }), 3, 0]
]) {
    test(`soak dialog: ${label} with 2 soak successes -> chat and health track show ${expected}`, async () => {
        const result = await soak({ actor: actor(), incoming, faces: TWO_SUCCESSES });

        assert.equal(result.chat, expected);
        assert.equal(result.bashing, expected);
        assert.equal(result.lethal, 0);
    });
}

test("soak dialog: a vampire's lethal damage is not halved", async () => {
    const result = await soak({ actor: pc(PC_VAMPIRE), damageKey: "lethal", incoming: 5, faces: TWO_SUCCESSES });

    assert.equal(result.chat, 3);
    assert.equal(result.lethal, 3);
    assert.equal(result.bashing, 0);
});

test("soak dialog: a vampire's chimerical bashing damage is not halved", async () => {
    const result = await soak({ actor: pc(PC_VAMPIRE), incoming: 5, faces: TWO_SUCCESSES, soaktype: "chimerical" });

    assert.equal(result.chat, 3);
    assert.equal(result.bashing, 3);
});

test("soak dialog: a vampire with 6 lethal and 1 empty box takes 6 bashing, soaks 2 -> 7 lethal", async () => {
    // 6 - 2 = 4, halved 2: the first level fills the last box, the second upgrades it to lethal.
    // Limiting to the track (2) before halving would give 1 bashing instead.
    const result = await soak({
        actor: pc(PC_VAMPIRE),
        incoming: 6,
        faces: TWO_SUCCESSES,
        damage: { bashing: 0, lethal: 6, aggravated: 0 }
    });

    assert.equal(result.chat, 2);
    assert.equal(result.lethal, 7);
    assert.equal(result.bashing, 0);
});

/** The damage lines of a soak card, without difficulty and other roll information. */
function damageLines(info) {
    return info.filter(line => /wod\.dice\.(incomingdamage|soaked|halvedvampire|markedhealth|didnotfit) /.test(line));
}

const line = (key, data) => `wod.dice.${key} ${JSON.stringify(data)}`;

test("soak card: a vampire's bashing damage shows incoming, soaked, halved and marked damage", async () => {
    const result = await soak({ actor: pc(PC_VAMPIRE), incoming: 5, faces: TWO_SUCCESSES });
    const type = "wod.health.bashing";

    assert.deepEqual(damageLines(result.info), [
        line("incomingdamage", { amount: 5, type }),
        line("soaked", { amount: 2 }),
        line("halvedvampire", { before: 3, after: 1 }),
        line("markedhealth", { amount: 1, type })
    ]);
});

test("soak card: no halving line for a mortal or when everything was soaked", async () => {
    const mortal = await soak({ actor: pc(PC_MORTAL), incoming: 5, faces: TWO_SUCCESSES });
    assert.equal(mortal.info.some(text => text.startsWith("wod.dice.halvedvampire")), false);

    const soaked = await soak({ actor: pc(PC_VAMPIRE), incoming: 1, faces: TWO_SUCCESSES });
    assert.equal(soaked.info.some(text => text.startsWith("wod.dice.halvedvampire")), false);
    assert.equal(soaked.info.includes(line("soaked", { amount: 1 })), true);
});

test("soak card: damage that does not fit on the health track is reported", async () => {
    const result = await soak({
        actor: pc(PC_VAMPIRE),
        damageKey: "lethal",
        incoming: 5,
        faces: TWO_SUCCESSES,
        damage: { bashing: 0, lethal: 6, aggravated: 0 }
    });

    assert.equal(result.chat, 1);
    assert.equal(damageLines(result.info).at(-1), line("didnotfit", { amount: 2 }));
});

test("soak card: no damage lines when no incoming damage was given", async () => {
    const result = await soak({ actor: pc(PC_VAMPIRE), incoming: 0, faces: TWO_SUCCESSES });

    assert.deepEqual(damageLines(result.info), []);
});
