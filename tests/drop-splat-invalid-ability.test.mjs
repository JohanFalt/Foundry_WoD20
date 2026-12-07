import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

// A Splat whose ability list holds an entry without `system` (no stored copy of the Ability).
// The drop must either rebuild the entry from its source or stop before it changes the actor.
installFoundryEnv();

globalThis.foundry.utils.duplicate = value => JSON.parse(JSON.stringify(value));
globalThis.Item = { implementation: { fromDropData: async data => data } };

// Source Abilities that the packs can return; a test adds to it when the source exists.
const packItems = [];
game.packs = { get: id => (id.startsWith("worldofdarkness.") ? { getDocuments: async () => packItems } : undefined) };
game.items = [];

const errors = [];
ui.notifications.error = message => errors.push(message);

let confirmAnswer = true;
let confirmCalls = 0;
globalThis.Dialog = {
    confirm: options => {
        confirmCalls++;
        return confirmAnswer ? options.yes() : options.no();
    }
};

const { default: DropHelper } = await import("../module/scripts/drop-helpers.js");

const DAMAGE_TYPES = ["bashing", "lethal", "aggravated"];
const soak = isrollable => ({
    ...Object.fromEntries(DAMAGE_TYPES.map(type => [type, { bonus: 0, isrollable }])),
    chimerical: Object.fromEntries(DAMAGE_TYPES.map(type => [type, { bonus: 0, isrollable: false }]))
});

const uuid = (pack, id) => `Compendium.worldofdarkness.${pack}.Item.${id}`;
const PRIMAL_URGE_UUID = uuid("abilitytalent", "pRiMaLuRgE000001");

function ability(id, name, value, itemUuid = uuid("abilitytalent", id)) {
    return { name, type: "Ability", uuid: itemUuid,
        system: { id, type: "wod.abilities.talent", label: `wod.abilities.${id}`, value, speciality: "", description: "",
            settings: {} } };
}

// The defective entry: name, type and uuid survived, `system` did not (assumed shape).
const brokenPrimalUrge = () => ({ name: "Primal-Urge", type: "Ability", uuid: PRIMAL_URGE_UUID });

// What the pack holds for that uuid when the source exists.
const primalUrgeSource = () => ({ ...ability("primalurge", "Primal-Urge", 0, PRIMAL_URGE_UUID),
    system: { id: "primalurge", type: "wod.abilities.talent", label: "wod.abilities.primalurge", value: 0,
        speciality: "", description: "", settings: { alwaysspeciality: false } } });

function advantage(id, name) {
    return { name, type: "Advantage", uuid: uuid("advantages", id),
        system: { id, group: "", permanent: 1, temporary: 1, max: 10, roll: 1,
            settings: { usepermanent: true, usetemporary: true, useroll: true, order: 0 } } };
}

function splat(id, name, components) {
    return {
        uuid: `Compendium.worldofdarkness.splats.Item.${id}`,
        type: "Splat",
        name,
        system: {
            settings: { id, game: id, era: "modern", variant: "general", variantsheet: id, usechimerical: false,
                attributes: { defaultmaxvalue: 5 }, abilities: { defaultmaxvalue: 5 }, powers: { defaultmaxvalue: 5 },
                soak: soak(true) },
            abilities: [], advantages: [], features: [], powers: [], health: {},
            bio: [{ key: "concept", label: `wod.bio.${id}.concept`, value: "", type: "input", listdata: "" }],
            ...components
        }
    };
}

const vampire = () => splat("vampire", "Vampire [modern]", {
    abilities: [ability("alertness", "Alertness", 0)],
    advantages: [advantage("willpower", "Willpower"), advantage("bloodpool", "Bloodpool")]
});

const werewolf = primalUrge => splat("werewolf", "Werewolf [modern]", {
    abilities: [ability("alertness", "Alertness", 0), primalUrge],
    advantages: [advantage("willpower", "Willpower"), advantage("rage", "Rage"), advantage("gnosis", "Gnosis")]
});

/** Empty PC; embedded writes rebuild system.abilities/advantages like _prepareCharacterData. */
function createEmptyPC() {
    let nextId = 0;
    const actor = {
        _id: "actor-pc", name: "Test PC", type: "PC", isOwner: true, items: [], writes: 0,
        system: {
            attributes: {}, health: {}, abilities: {}, advantages: {},
            traits: { health: { totalhealthlevels: { value: 7, max: 7 } } },
            bio: { splatfields: {} },
            settings: { iscreated: true, era: "wod.era.modern", splat: "", game: "", variant: "", variantsheet: "",
                usechimerical: false, attributes: { defaultmaxvalue: 5 }, abilities: { defaultmaxvalue: 5 },
                powers: { defaultmaxvalue: 5 }, soak: soak(false) }
        },
        prepare() {
            actor.system.abilities = Object.fromEntries(actor.items.filter(i => i.type === "Ability").map(i => [i.system.id, i]));
            actor.system.advantages = Object.fromEntries(actor.items.filter(i => i.type === "Advantage").map(i => [i.system.id, i]));
        },
        async createEmbeddedDocuments(type, data) {
            actor.writes++;
            for (const entry of data) {
                actor.items.push({ ...JSON.parse(JSON.stringify(entry)), id: `item-${++nextId}` });
            }
            actor.prepare();
        },
        async deleteEmbeddedDocuments(type, ids) {
            actor.writes++;
            actor.items = actor.items.filter(item => !ids.includes(item.id));
            actor.prepare();
        },
        async updateEmbeddedDocuments(type, updates) {
            actor.writes++;
            for (const update of updates) {
                const item = actor.items.find(i => i.id === update._id);
                if (item && update["system.settings.isremovable"] !== undefined) {
                    item.system.settings = { ...item.system.settings, isremovable: update["system.settings.isremovable"] };
                }
            }
        },
        async update(data) {
            actor.writes++;
            actor.system = JSON.parse(JSON.stringify(data.system));
            actor.prepare();
        }
    };
    return actor;
}

const snapshot = actor => JSON.parse(JSON.stringify({ system: actor.system, items: actor.items }));
const ofType = (actor, type) => actor.items.filter(item => item.type === type);
const countById = (actor, type) => ofType(actor, type).reduce((counts, item) => {
    counts[item.system.id] = (counts[item.system.id] ?? 0) + 1;
    return counts;
}, {});

/** Drops through the production entry point; an exception is recorded, not rethrown, so the state after it can be read. */
const thrown = [];
async function drop(actor, item) {
    try {
        return await DropHelper.OnDropItem({}, item, actor);
    }
    catch (err) {
        thrown.push(err);
        return undefined;
    }
}

async function quietly(fn) {
    const warn = console.warn;
    const log = console.log;
    const error = console.error;
    console.warn = () => {};
    console.log = () => {};
    console.error = () => {};
    try { return await fn(); }
    finally { console.warn = warn; console.log = log; console.error = error; }
}

/** Codex scenario: Vampire installed, Alertness 0 with a note and a specialty, an advantage locked by the Splat. */
async function codexActor() {
    const actor = createEmptyPC();
    confirmAnswer = true;
    await quietly(() => drop(actor, vampire()));

    const alertness = ofType(actor, "Ability").find(item => item.system.id === "alertness");
    alertness.system.description = "Codex note";
    alertness.system.speciality = "Ambushes";
    actor.items.push({ id: "gear-1", type: "Item", name: "Knife", system: {} });
    actor.prepare();
    return actor;
}

test("setup: the Codex actor has Vampire, Alertness 0 with note and specialty, and a non-removable advantage", async () => {
    const actor = await codexActor();

    assert.deepEqual(ofType(actor, "Splat").map(item => item.name), ["Vampire [modern]"]);
    const alertness = actor.system.abilities.alertness;
    assert.equal(alertness.system.value, 0);
    assert.equal(alertness.system.description, "Codex note");
    assert.equal(alertness.system.speciality, "Ambushes");
    assert.equal(actor.system.advantages.willpower.system.settings.isremovable, false);
});

test("an unrecoverable ability entry stops the replacement before any write and names the entry", async () => {
    const actor = await codexActor();
    const before = snapshot(actor);
    const writesBefore = actor.writes;
    packItems.length = 0;
    errors.length = 0;
    confirmCalls = 0;

    await quietly(() => drop(actor, werewolf(brokenPrimalUrge())));

    assert.equal(actor.writes, writesBefore, "no write to the actor");
    assert.deepEqual(snapshot(actor), before, "old Splat, item ids, dots, note, specialty and flags unchanged");
    assert.equal(confirmCalls, 0, "no replacement question for an import that cannot run");
    assert.equal(errors.length, 1, "the user is told");
    assert.match(errors[0], /Primal-Urge/);
    assert.ok(errors[0].includes(PRIMAL_URGE_UUID), "the message names the entry's uuid");
});

test("an entry without system and without a usable uuid is also rejected without writes", async () => {
    for (const entry of [{ name: "Primal-Urge", type: "Ability" }, { name: "Primal-Urge", type: "Ability", uuid: "not-a-uuid" }, {}]) {
        const actor = await codexActor();
        const before = snapshot(actor);
        packItems.length = 0;
        errors.length = 0;

        await quietly(() => drop(actor, werewolf(entry)));

        assert.deepEqual(snapshot(actor), before);
        assert.equal(errors.length, 1);
    }
});

test("on a PC without a Splat the rejected import also writes nothing", async () => {
    const actor = createEmptyPC();
    actor.items.push({ id: "abl-0", type: "Ability", name: "Alertness",
        system: { id: "alertness", value: 0, description: "kept", speciality: "kept", settings: {} } });
    actor.prepare();
    const before = snapshot(actor);
    packItems.length = 0;
    errors.length = 0;

    await quietly(() => drop(actor, werewolf(brokenPrimalUrge())));

    assert.equal(actor.writes, 0);
    assert.deepEqual(snapshot(actor), before);
    assert.equal(errors.length, 1);
});

test("after the entry is fixed, a second drop replaces the Splat without duplicates", async () => {
    const actor = await codexActor();
    packItems.length = 0;
    await quietly(() => drop(actor, werewolf(brokenPrimalUrge())));
    assert.deepEqual(ofType(actor, "Splat").map(item => item.name), ["Vampire [modern]"], "the rejected drop keeps Vampire");

    confirmAnswer = true;
    errors.length = 0;
    confirmCalls = 0;
    await quietly(() => drop(actor, werewolf(ability("primalurge", "Primal-Urge", 0, PRIMAL_URGE_UUID))));

    assert.equal(errors.length, 0);
    assert.equal(confirmCalls, 1, "the old Vampire is still installed, so the second drop asks first");
    assert.deepEqual(ofType(actor, "Splat").map(item => item.name), ["Werewolf [modern]"]);
    assert.ok(Object.values(countById(actor, "Ability")).every(count => count === 1), JSON.stringify(countById(actor, "Ability")));
    assert.ok(Object.values(countById(actor, "Advantage")).every(count => count === 1), JSON.stringify(countById(actor, "Advantage")));
    assert.equal(countById(actor, "Ability").primalurge, 1);
    assert.ok(actor.items.some(item => item.id === "gear-1"));
    assert.equal(actor.system.settings.splat, "werewolf");
});

test("an entry without system but with a resolvable uuid is rebuilt from its source", async () => {
    const actor = await codexActor();
    packItems.length = 0;
    packItems.push(primalUrgeSource());
    errors.length = 0;

    await quietly(() => drop(actor, werewolf(brokenPrimalUrge())));
    packItems.length = 0;

    assert.equal(errors.length, 0);
    assert.deepEqual(ofType(actor, "Splat").map(item => item.name), ["Werewolf [modern]"]);
    const primalUrge = ofType(actor, "Ability").filter(item => item.system.id === "primalurge");
    assert.equal(primalUrge.length, 1);
    assert.equal(primalUrge[0].system.settings.itemuuid, PRIMAL_URGE_UUID);
    assert.equal(primalUrge[0].system.type, "wod.abilities.talent");
});

test("a complete copy stored in the Splat still installs when its source is missing", async () => {
    const actor = await codexActor();
    packItems.length = 0;
    errors.length = 0;

    await quietly(() => drop(actor, werewolf(ability("primalurge", "Primal-Urge", 0, PRIMAL_URGE_UUID))));

    assert.equal(errors.length, 0);
    assert.equal(countById(actor, "Ability").primalurge, 1);
});

// Second Codex result, kept as 7.5.0 behaviour on purpose (separate decision): a successful
// replacement deletes every Ability with value 0, so Alertness comes back from the new Splat
// without the old note and specialty. This test pins that behaviour; it is not a requirement.
test("current behaviour, unchanged here: a successful replacement recreates Alertness 0 without note and specialty", async () => {
    const actor = await codexActor();
    const oldAlertnessId = actor.system.abilities.alertness.id;
    packItems.length = 0;

    await quietly(() => drop(actor, werewolf(ability("primalurge", "Primal-Urge", 0, PRIMAL_URGE_UUID))));

    const alertness = ofType(actor, "Ability").filter(item => item.system.id === "alertness");
    assert.equal(alertness.length, 1);
    assert.notEqual(alertness[0].id, oldAlertnessId, "a new Item, not the old one");
    assert.equal(alertness[0].system.description, "");
    assert.equal(alertness[0].system.speciality, "");
});

test("an entry without system whose uuid points to a world Item is rebuilt from that Item", async () => {
    const actor = await codexActor();
    const worldUuid = "Item.wOrLdPrImAl0001";
    packItems.length = 0;
    errors.length = 0;
    game.items = [{ ...primalUrgeSource(), uuid: worldUuid }];

    try {
        await quietly(() => drop(actor, werewolf({ name: "Primal-Urge", type: "Ability", uuid: worldUuid })));
    }
    finally {
        game.items = [];
    }

    assert.equal(errors.length, 0);
    const primalUrge = ofType(actor, "Ability").filter(item => item.system.id === "primalurge");
    assert.equal(primalUrge.length, 1);
    assert.equal(primalUrge[0].system.settings.itemuuid, worldUuid);
});
