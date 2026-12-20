import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

// UpdateWorld decides whether to run the world migration by comparing versions
// (the comparison itself is a private helper inside migration.js). These tests
// exercise that decision through the public functions.

installFoundryEnv();
const { UpdateWorld, updates } = await import("../module/migration.js");

/** An empty world collection that records how often it was iterated. */
function worldCollection() {
    const collection = {
        invalidDocumentIds: [],
        visits: 0,
        getInvalid: () => undefined,
        [Symbol.iterator]() {
            collection.visits++;
            return [][Symbol.iterator]();
        }
    };
    return collection;
}

async function runUpdate(installedVersion, migrationVersion) {
    const env = installFoundryEnv();
    game.actors = worldCollection();
    game.items = worldCollection();
    game.packs = [];
    game.settings.set = async () => {};

    const infos = [];
    ui.notifications.info = message => infos.push(message);

    await UpdateWorld(installedVersion, migrationVersion);

    // The data pass scans all actors; it only runs for worlds older than the last data migration (7.3.1).
    const scanned = game.actors.visits > 0;
    const announced = env.warnings.some(message => message.startsWith("Updating World"));
    return { scanned, announced, infos };
}

const cases = [
    // installed, target, scans world data, world version changes
    ["7.3.2", "7.3.2", false, false],
    ["7.3.1", "7.3.2", false, true],
    ["7.3.0", "7.3.2", true, true],
    ["7.2.9", "7.3.0", true, true],
    ["7.3.10", "7.3.2", false, false],
    ["7.3.2-alpha", "7.3.2", false, false],
    ["1", "7.3.2", true, true],
    ["", "7.3.2", true, true],
    ["7.3.2", "", false, false],
    [undefined, "7.3.2", false, false],
    ["7.3.2", undefined, false, false]
];

for (const [installed, target, shouldScan, versionChanges] of cases) {
    test(`installed ${JSON.stringify(installed)} -> ${JSON.stringify(target)} scans world data: ${shouldScan}`, async () => {
        const result = await runUpdate(installed, target);

        assert.equal(result.scanned, shouldScan);
        assert.equal(result.announced, shouldScan);
        assert.equal(result.infos.at(-1), versionChanges ? "World updated to version 7.4.0!" : "Done!");
    });
}

/** A legacy Mortal actor whose update() calls are recorded. update is not enumerable so structuredClone in duplicate() accepts the actor. */
function legacyMortal(system) {
    const writes = [];
    const actor = { _id: "mortal1", name: "Mortal", type: "Mortal", system };
    Object.defineProperty(actor, "update", { value: async data => writes.push(data) });
    return { actor, writes };
}

function mortalSystem() {
    const attributes = { composure: { isvisible: true }, resolve: { isvisible: true } };
    for (const name of Object.keys(CONFIG.worldofdarkness.attributes20)) {
        attributes[name] = { isvisible: false };
    }
    return {
        settings: { version: "6.0.6", usesplatfont: true },
        attributes,
        advantages: {},
        initiative: { base: 0, bonus: 0, total: 0 }
    };
}

// Regression: every GM login ran actor.update() on every legacy actor, even when nothing had changed.
test("updates() writes a legacy actor only when the migration changes it", async () => {
    installFoundryEnv({ settings: { attributeSettings: "20th", advantageRolls: true, theRollofOne: 1 } });

    const first = legacyMortal(mortalSystem());
    game.actors = [first.actor];
    await updates();
    assert.equal(first.writes.length, 1, "the first login migrates the actor");

    // The stored actor now has the migrated data, so the next login has nothing to change.
    const stored = legacyMortal(first.writes[0].system);
    game.actors = [stored.actor];
    await updates();
    assert.equal(stored.writes.length, 0, "an unchanged actor is not written again");
});

function compareVersions(a, b) {
    const pa = a.split(".").map(Number);
    const pb = b.split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

// Guards the gate in UpdateWorld: when a data migration is added without raising DATA_MIGRATION_VERSION,
// existing worlds would silently skip it. This test fails until the constant matches the newest migration block.
test("DATA_MIGRATION_VERSION equals the newest data migration block in migration.js", async () => {
    const source = await readFile(new URL("../module/migration.js", import.meta.url), "utf8");
    const declared = source.match(/const DATA_MIGRATION_VERSION = "([\d.]+)";/)?.[1];
    const blockVersions = [...source.matchAll(/_compareVersion\((?:actor\.system\.settings\.version|itemversion), "([\d.]+)"\)/g)]
        .map(match => match[1]);

    assert.ok(declared, "DATA_MIGRATION_VERSION is declared in migration.js");
    assert.ok(blockVersions.length > 0, "data migration blocks are found");
    const newest = blockVersions.reduce((a, b) => (compareVersions(a, b) >= 0 ? a : b));
    assert.equal(declared, newest, "raise DATA_MIGRATION_VERSION to the newest data migration block");
});
