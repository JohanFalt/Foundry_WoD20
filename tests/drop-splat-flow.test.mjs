import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

// TEST-010 regression: Splat drops through the production entry point DropHelper.OnDropItem,
// starting from an empty PC. The second drop starts from the state the first one left.
installFoundryEnv();

// Plain-data fixture copy; not a claim about Foundry's own duplicate().
globalThis.foundry.utils.duplicate = value => JSON.parse(JSON.stringify(value));
globalThis.Item = { implementation: { fromDropData: async data => data } };
// System packs exist but hold no match, so components use the copy stored in the Splat;
// the world pack "world.pr001-source" is missing (TEST-010 scenario C).
game.packs = { get: id => (id.startsWith("worldofdarkness.") ? { getDocuments: async () => [] } : undefined) };
game.items = [];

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

function ability(id, name, value, itemUuid = uuid("abilitytalent", id)) {
    return { name, type: "Ability", uuid: itemUuid,
        system: { id, type: "wod.abilities.talent", label: `wod.abilities.${id}`, value, settings: {} } };
}

function advantage(id, name) {
    return { name, type: "Advantage", uuid: uuid("advantages", id),
        system: { id, group: "", permanent: 1, temporary: 1, max: 10, roll: 1,
            settings: { usepermanent: true, usetemporary: true, useroll: true, order: 0 } } };
}

function shapeform(id, name, order) {
    return { name, type: "Trait", uuid: uuid("features", id),
        system: { type: "wod.types.shapeform", label: `wod.shapes.${id}`, order } };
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

const werewolf = (extraAbilities = []) => splat("werewolf", "Werewolf [modern]", {
    abilities: [ability("primalurge", "Primal-Urge", 0), ...extraAbilities],
    advantages: [advantage("willpower", "Willpower"), advantage("rage", "Rage"), advantage("gnosis", "Gnosis")],
    features: ["homid", "glabro", "crinos", "hispo", "lupus"].map((form, i) => shapeform(form, form, i))
});

/**
 * Empty PC as _preCreate leaves it. Embedded writes change actor.items and rebuild the
 * system.abilities/advantages maps like _prepareCharacterData does, so a later drop sees
 * the result of the earlier one.
 */
function createEmptyPC() {
    let nextId = 0;
    const actor = {
        _id: "actor-pc", name: "Test PC", type: "PC", isOwner: true, items: [],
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
            for (const entry of data) {
                actor.items.push({ ...JSON.parse(JSON.stringify(entry)), id: `item-${++nextId}` });
            }
            actor.prepare();
        },
        async deleteEmbeddedDocuments(type, ids) {
            actor.items = actor.items.filter(item => !ids.includes(item.id));
            actor.prepare();
        },
        async updateEmbeddedDocuments(type, updates) {
            for (const update of updates) {
                const item = actor.items.find(i => i.id === update._id);
                if (item && update["system.settings.isremovable"] !== undefined) {
                    item.system.settings = { ...item.system.settings, isremovable: update["system.settings.isremovable"] };
                }
            }
        },
        async update(data) {
            actor.system = JSON.parse(JSON.stringify(data.system));
            actor.prepare();
        }
    };
    return actor;
}

const snapshot = actor => JSON.parse(JSON.stringify({ system: actor.system, items: actor.items }));
const splats = actor => actor.items.filter(item => item.type === "Splat");
const drop = (actor, item) => DropHelper.OnDropItem({}, item, actor);

async function quietly(fn) {
    const warn = console.warn;
    const log = console.log;
    console.warn = () => {};
    console.log = () => {};
    try { return await fn(); }
    finally { console.warn = warn; console.log = log; }
}

async function installVampire() {
    const actor = createEmptyPC();
    confirmCalls = 0;
    await quietly(() => drop(actor, vampire()));
    actor.items.push({ id: "gear-1", type: "Item", name: "Knife", system: {} });
    return actor;
}

test("first Splat drop on an empty PC leaves exactly one embedded Vampire Splat", async () => {
    const actor = await installVampire();

    assert.equal(confirmCalls, 0, "no confirmation on a PC without a Splat");
    assert.equal(actor.system.settings.splat, "vampire");
    assert.deepEqual(splats(actor).map(item => item.name), ["Vampire [modern]"]);
});

test("replacing the installed Vampire: No keeps the actor, its Items and their ids", async () => {
    const actor = await installVampire();
    const before = snapshot(actor);

    confirmAnswer = false;
    confirmCalls = 0;
    await quietly(() => drop(actor, werewolf()));

    assert.equal(confirmCalls, 1, "the replacement asks before changing the actor");
    assert.deepEqual(snapshot(actor), before);
});

test("replacing the installed Vampire: Yes leaves one Werewolf Splat, keeps gear, adds Rage, Gnosis and five forms", async () => {
    const actor = await installVampire();

    confirmAnswer = true;
    confirmCalls = 0;
    await quietly(() => drop(actor, werewolf()));

    assert.equal(confirmCalls, 1);
    assert.deepEqual(splats(actor).map(item => item.name), ["Werewolf [modern]"]);
    assert.ok(actor.items.some(item => item.id === "gear-1"), "the ordinary item stays");
    assert.equal(actor.system.settings.splat, "werewolf");
    assert.equal(actor.system.settings.variantsheet, "werewolf");
    assert.ok(actor.system.advantages.rage, "Rage installed");
    assert.ok(actor.system.advantages.gnosis, "Gnosis installed");
    assert.equal(actor.items.filter(item => item.type === "Trait" && item.system.type === "wod.types.shapeform").length, 5);
});

test("replacing with a source compendium missing recovers exactly one Test Talent from the Splat copy", async () => {
    const actor = await installVampire();
    const testTalent = ability("testtalent", "Test Talent", 1, "Compendium.world.pr001-source.Item.AbCdEfGh12345678");

    confirmAnswer = true;
    await quietly(() => drop(actor, werewolf([testTalent])));

    assert.equal(actor.items.filter(item => item.type === "Ability" && item.system.id === "testtalent").length, 1);
    assert.deepEqual(splats(actor).map(item => item.name), ["Werewolf [modern]"]);
    assert.ok(actor.items.some(item => item.id === "gear-1"));
    assert.equal(actor.system.settings.splat, "werewolf");
});

test("control: a hand-embedded Vampire Splat is replaced by exactly one Werewolf Splat", async () => {
    const actor = createEmptyPC();
    actor.items.push({ id: "splat-hand", type: "Splat", name: "Vampire [modern]", system: {} });
    actor.system.settings.splat = "vampire";

    confirmAnswer = true;
    confirmCalls = 0;
    await quietly(() => drop(actor, werewolf()));

    assert.equal(confirmCalls, 1);
    assert.deepEqual(splats(actor).map(item => item.name), ["Werewolf [modern]"]);
});

test("a PC installed before the fix (settings.splat set, no Splat Item) asks before replacement and No keeps it", async () => {
    // State equal to what 2ebef8e leaves after the first install: everything but the Splat Item.
    const actor = await installVampire();
    actor.items = actor.items.filter(item => item.type !== "Splat");
    const before = snapshot(actor);

    confirmAnswer = false;
    confirmCalls = 0;
    await quietly(() => drop(actor, werewolf()));

    assert.equal(confirmCalls, 1, "an installed splat without a Splat Item still needs confirmation");
    assert.deepEqual(snapshot(actor), before);
});

test("a PC installed before the fix: Yes installs Werewolf with exactly one Splat Item", async () => {
    const actor = await installVampire();
    actor.items = actor.items.filter(item => item.type !== "Splat");

    confirmAnswer = true;
    await quietly(() => drop(actor, werewolf()));

    assert.deepEqual(splats(actor).map(item => item.name), ["Werewolf [modern]"]);
    assert.ok(actor.items.some(item => item.id === "gear-1"));
    assert.equal(actor.system.settings.splat, "werewolf");
});
