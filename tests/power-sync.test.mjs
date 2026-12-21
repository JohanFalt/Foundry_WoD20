import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { SYNC_GROUPS, buildPowerChanges, diffPower, getPowerSourceUuid }
    from "../module/scripts/power-sync-helpers.js";

// drop-helpers.js reads Foundry globals when it is imported, so install them first.
installFoundryEnv();
const { default: DropHelper } = await import("../module/scripts/drop-helpers.js");
const { canSyncPowers, syncPowerFromCompendium } = await import("../module/ui/power-sync.js");

const rawDescription = '<p><strong>Corrected</strong> @UUID[Item.reference] [[1d10]]</p><section class="secret"><p>Hidden</p></section>';
const sourceUuid = "Compendium.world.powers.Item.original";
const sourceData = {type: "wod.types.gift", description: rawDescription, details: "Printed rule", difficulty: 7,
    dice1: "wits", dice2: "glory", bonus: 1, isrollable: true};
// Fields that must never be synced differ between the two sides on purpose.
const neverSynced = {parentid: "", category: "Theurge", level: "2", value: 1, max: 5, order: 3, secondaryabilityid: "",
    settings: {itemuuid: "", isvisible: true}, isactive: true};
const localData = {...sourceData, description: "<p>Original</p>", details: "House rule", difficulty: 6, ...neverSynced};

function setup({system = localData, source = sourceData} = {}) {
    const user = {isGM: true, role: 4};
    const actor = {uuid: "Actor.wolf", documentName: "Actor", type: "PC", items: new Map(), system: {}};
    const target = {uuid: actor.uuid + ".Item.copy", name: "Local name", _stats: {compendiumSource: sourceUuid, modifiedTime: 50},
        documentName: "Item", type: "Power", system: structuredClone(system), canUserModify: () => true};
    const sourceDoc = {uuid: sourceUuid, pack: "world.powers", name: "Printed name", _stats: {modifiedTime: 100},
        documentName: "Item", type: "Power", system: structuredClone(source), testUserPermission: () => true};
    const f = {target, source: sourceDoc, actor, user, selected: [], updates: [], queries: [], warnings: [], notices: [],
        enriched: []};
    const pack = {documentName: "Item", testUserPermission: () => true, async getDocuments(query) {
        f.queries.push(query);
        return f.source && query._id === "original" ? [f.source] : [];
    }};
    f.pack = pack;
    actor.items.set("copy", target);
    for (const doc of [target, sourceDoc]) doc.toObject = raw => {
        assert.equal(raw, true);
        return {system: structuredClone(doc.system)};
    };
    target.update = async change => {
        f.updates.push(change);
        for (const [path, value] of Object.entries(change)) target.system[path.slice("system.".length)] = value;
    };
    globalThis.game = {user, packs: new Map([[sourceDoc.pack, pack]]), i18n: {localize: key => key}};
    globalThis.ui = {notifications: {info: s => f.notices.push(s), warn: s => f.warnings.push(s)}};
    globalThis.Handlebars = {helpers: {
        getAttributes: value => "attr:" + value,
        getAbility: value => "ability:" + value,
        getSecondaryAbility: (_value, _actor, id) => "secondary:" + id,
        powerTraitLabel: (item, _actor, slot, fallback) => {
            assert.deepEqual(Object.keys(item.system).sort(), ["dice1", "dice2", "type"]);
            assert.ok(["dice1", "dice2"].includes(slot));
            return fallback;
        }
    }};
    globalThis.foundry = {
        utils: {
            fromUuidSync: uuid => uuid === actor.uuid ? actor : null,
            parseUuid: uuid => ({type: "Item", id: uuid.split(".").at(-1), embedded: [], uuid, collection: pack})
        },
        applications: {
            ux: {TextEditor: {implementation: {async enrichHTML(value, options) {
                f.enriched.push({value, options});
                return "<enriched>" + value;
            }}}},
            handlebars: {async renderTemplate(path, data) { f.templatePath = path; f.preview = data; return "preview"; }},
            api: {DialogV2: {async wait(options) {
                f.dialog = options;
                f.duringPreview?.();
                if (f.cancel !== undefined) return f.cancel;
                const form = {querySelectorAll(selector) {
                    assert.equal(selector, 'input[name="group"]:checked');
                    return f.selected.map(value => ({value}));
                }};
                return options.buttons.find(b => b.action === "apply").callback(null, {form});
            }}}
        }
    };
    f.run = () => syncPowerFromCompendium(actor.uuid, "copy");
    f.rows = () => f.preview.differences.map(row => row.key);
    return f;
}

// --- getPowerSourceUuid -------------------------------------------------------------------

test("getPowerSourceUuid prefers compendiumSource and falls back to the splat itemuuid", () => {
    assert.equal(getPowerSourceUuid({_stats: {compendiumSource: sourceUuid}, system: {settings: {itemuuid: "Compendium.a.b.Item.c"}}}), sourceUuid);
    assert.equal(getPowerSourceUuid({_stats: {compendiumSource: null}, system: {settings: {itemuuid: "Compendium.a.b.Item.c"}}}), "Compendium.a.b.Item.c");
    assert.equal(getPowerSourceUuid({_stats: {compendiumSource: "Item.world"}, system: {settings: {itemuuid: "Compendium.a.b.Item.c"}}}), "Compendium.a.b.Item.c");
});

test("getPowerSourceUuid gives null for a world uuid or an empty value", () => {
    assert.equal(getPowerSourceUuid({_stats: {compendiumSource: "Item.world"}, system: {settings: {itemuuid: "Item.other"}}}), null);
    assert.equal(getPowerSourceUuid({_stats: {compendiumSource: ""}, system: {settings: {itemuuid: ""}}}), null);
    assert.equal(getPowerSourceUuid({}), null);
    assert.equal(getPowerSourceUuid(undefined), null);
});

// --- OnDropItem ------------------------------------------------------------------------------

async function dropPower(dropped) {
    const created = [];
    globalThis.foundry = {utils: {
        duplicate: value => JSON.parse(JSON.stringify(value)),
        setProperty(object, path, value) {
            const keys = path.split(".");
            const last = keys.pop();
            let node = object;
            for (const key of keys) node = node[key] ??= {};
            node[last] = value;
        }
    }};
    globalThis.Item = {implementation: {fromDropData: async () => dropped}};
    const actor = {type: "PC", isOwner: true, items: [], async createEmbeddedDocuments(_type, data) { created.push(...data); }};
    await DropHelper.OnDropItem({}, {uuid: dropped.uuid}, actor);
    return created;
}

test("a Power dropped from a compendium records its compendium source", async () => {
    const [created] = await dropPower({uuid: sourceUuid, pack: "world.powers", type: "Power", name: "Gift",
        _stats: {compendiumSource: null}, system: {type: "wod.types.gift", parentid: ""}});
    assert.equal(created._stats.compendiumSource, sourceUuid);
});

test("an Item dropped from the world keeps its own compendium source", async () => {
    const [created] = await dropPower({uuid: "Item.world", pack: null, type: "Power", name: "Gift",
        _stats: {compendiumSource: null}, system: {type: "wod.types.gift", parentid: ""}});
    assert.equal(created._stats.compendiumSource, null);
});

// --- Helpers ---------------------------------------------------------------------------------

test("SYNC_GROUPS lists description, system, difficulty and the pool", () => {
    assert.deepEqual(SYNC_GROUPS.map(group => group.key), ["description", "details", "difficulty", "pool"]);
    assert.deepEqual(SYNC_GROUPS.find(group => group.key === "pool").paths, ["dice1", "dice2", "bonus", "isrollable"]);
});

test("a field missing in the source is not a difference", () => {
    const {details, ...source} = sourceData;
    assert.ok(details);
    assert.deepEqual(diffPower(localData, source).map(diff => diff.key), ["description", "difficulty"]);
});

test("buildPowerChanges writes only the selected groups", () => {
    const diffs = diffPower(localData, {...sourceData, dice1: "dexterity"});
    assert.deepEqual(buildPowerChanges(diffs, ["details", "pool"], localData), {
        "system.details": "Printed rule",
        "system.dice1": "dexterity", "system.dice2": "glory", "system.bonus": 1, "system.isrollable": true
    });
});

// --- Scope -----------------------------------------------------------------------------------

test("a Gift is updated with only the checked groups; fields that are never synced stay", async () => {
    const f = setup();
    f.selected = ["difficulty", "description", "name", "category", "_id"];
    await f.run();
    assert.deepEqual(f.queries, [{_id: "original"}, {_id: "original"}]);
    assert.deepEqual(f.rows(), ["description", "details", "difficulty"]);
    assert.deepEqual(f.updates, [{"system.description": rawDescription, "system.difficulty": 7}]);
    assert.deepEqual(f.target.system, {...localData, description: rawDescription, difficulty: 7});
    assert.equal(f.target.name, "Local name");
    assert.deepEqual(f.source.system, sourceData);
});

test("a discipline power keeps its parentid and other never-synced fields", async () => {
    const source = {...sourceData, type: "wod.types.disciplinepower", parentid: "sourceParent", category: "", level: 1,
        value: 0, max: 0, order: 9, settings: {itemuuid: sourceUuid}, secondaryabilityid: "other"};
    const local = {...localData, type: "wod.types.disciplinepower", parentid: "localParent"};
    const f = setup({system: local, source});
    f.selected = SYNC_GROUPS.map(group => group.key);
    await f.run();
    assert.equal(f.updates.length, 1);
    for (const key of Object.keys(f.updates[0])) {
        assert.ok(["system.description", "system.details", "system.difficulty"].includes(key), key);
    }
    for (const key of ["parentid", "category", "level", "value", "max", "order", "settings", "secondaryabilityid", "isactive"]) {
        assert.deepEqual(f.target.system[key], local[key], key);
    }
});

test("a splat-installed Power is found through settings.itemuuid", async () => {
    const f = setup();
    f.target._stats.compendiumSource = null;
    f.target.system.settings.itemuuid = sourceUuid;
    f.selected = ["details"];
    await f.run();
    assert.deepEqual(f.updates, [{"system.details": "Printed rule"}]);
});

test("a source with a different power type answers noSource", async () => {
    const f = setup();
    f.source.system.type = "wod.types.rite";
    await f.run();
    assert.equal(f.preview, undefined);
    assert.deepEqual(f.warnings, ["wod.powerSync.noSource"]);
    assert.deepEqual(f.updates, []);
});

// --- Pool ------------------------------------------------------------------------------------

test("a difference in dice1 offers the pool, and selecting it writes all four fields", async () => {
    const f = setup({system: {...localData, ...sourceData, dice1: "dexterity", bonus: 0, isrollable: false}});
    f.selected = ["pool"];
    await f.run();
    assert.deepEqual(f.rows(), ["pool"]);
    const row = f.preview.differences[0];
    assert.deepEqual(row.local, {pool: "attr:dexterity + ability:glory", rollable: "wod.powerSync.notRollable"});
    assert.deepEqual(row.source, {pool: "attr:wits + ability:glory + 1", rollable: "wod.labels.power.rollable"});
    assert.deepEqual(f.updates, [{"system.dice1": "wits", "system.dice2": "glory", "system.bonus": 1, "system.isrollable": true}]);
});

test("a source that uses a secondary ability does not offer the pool", async () => {
    const f = setup({source: {...sourceData, dice2: "custom"}});
    await f.run();
    assert.ok(!f.rows().includes("pool"));
});

test("replacing a local secondary-ability pool clears secondaryabilityid in the same update", async () => {
    const f = setup({system: {...localData, ...sourceData, dice2: "custom", secondaryabilityid: "abilityItem"}});
    f.selected = ["pool"];
    await f.run();
    assert.equal(f.preview.differences[0].local.pool, "attr:wits + secondary:abilityItem + 1");
    assert.deepEqual(f.updates, [{"system.dice1": "wits", "system.dice2": "glory", "system.bonus": 1,
        "system.isrollable": true, "system.secondaryabilityid": ""}]);
});

// --- Difficulty ------------------------------------------------------------------------------

test("difficulty \"7\" and 7 are not a difference", async () => {
    const f = setup({system: {...localData, ...sourceData, difficulty: "7"}});
    await f.run();
    assert.equal(f.preview, undefined);
    assert.deepEqual(f.notices, ["wod.powerSync.noChanges"]);
    assert.deepEqual(f.updates, []);
});

// --- Permission ------------------------------------------------------------------------------

for (const [who, user] of [["Gamemaster", {isGM: true, role: 4}], ["Assistant GM", {isGM: true, role: 3}]]) {
    test(who + " can sync a Power", async () => {
        const f = setup();
        Object.assign(f.user, user);
        assert.equal(canSyncPowers(f.actor), true);
        f.selected = ["details"];
        await f.run();
        assert.deepEqual(f.updates, [{"system.details": "Printed rule"}]);
    });
}

test("canSyncPowers is false for a player and for a PC in a pack", () => {
    const f = setup();
    f.user.isGM = false;
    f.user.role = 1;
    assert.equal(canSyncPowers(f.actor), false);
    f.user.isGM = true;
    f.actor.pack = "world.actors";
    assert.equal(canSyncPowers(f.actor), false);
});

for (const [reason, configure] of [
    ["Player", f => { f.user.isGM = false; f.user.role = 1; }],
    ["actor in a pack", f => { f.actor.pack = "world.actors"; }],
    ["read-only destination", f => { f.target.canUserModify = () => false; }],
    ["legacy actor", f => { f.actor.type = "Werewolf"; }],
    ["a Rote on the PC", f => { f.target.type = "Rote"; }],
    ["missing provenance despite an identical name", f => { f.target.name = f.source.name; delete f.target._stats.compendiumSource; }],
    ["a world Item UUID", f => { f.target._stats.compendiumSource = "Item.original"; }],
    ["unresolvable UUID", () => { foundry.utils.parseUuid = () => null; }],
    ["deleted source", f => { f.source = null; }],
    ["unreadable pack", f => { f.pack.testUserPermission = () => false; }],
    ["source read error", f => { f.pack.getDocuments = async () => { throw Error("Read error"); }; }],
    ["source is another Item type", f => { f.source.type = "Trait"; }],
    ["identically named Power with a different UUID", f => { f.source.uuid += "other"; }],
    ["no source document permission", f => { f.source.testUserPermission = () => false; }]
]) {
    test(reason + " cannot open the comparison or write", async () => {
        const f = setup();
        configure(f);
        await f.run();
        assert.equal(f.preview, undefined);
        assert.equal(f.warnings.length, 1);
        assert.deepEqual(f.updates, []);
    });
}

// --- Concurrency -----------------------------------------------------------------------------

for (const [reason, change] of [
    ["target revision changed", f => { f.target._stats.modifiedTime++; }],
    ["local selected field changed", f => { f.target.system.difficulty = 8; }],
    ["source selected field changed", f => { f.source.system.difficulty = 9; }],
    ["source reference changed", f => { f.target._stats.compendiumSource = "Compendium.world.powers.Item.other"; }],
    ["target removed", f => { f.actor.items.clear(); }],
    ["source removed", f => { f.source = null; }],
    ["source changed power type", f => { f.source.system.type = "wod.types.rite"; }],
    ["GM role lost", f => { f.user.isGM = false; }],
    ["update permission lost", f => { f.target.canUserModify = () => false; }],
    ["source read permission lost", f => { f.source.testUserPermission = () => false; }]
]) {
    test(reason + " during preview aborts the whole write", async () => {
        const f = setup();
        f.selected = ["difficulty", "description"];
        f.duringPreview = () => change(f);
        await f.run();
        assert.ok(f.dialog);
        assert.equal(f.warnings.length, 1);
        assert.deepEqual(f.updates, []);
    });
}

test("a change to an unselected source group does not block the write", async () => {
    const f = setup();
    f.selected = ["difficulty"];
    f.duringPreview = () => { f.source.system.details += "!"; };
    await f.run();
    assert.deepEqual(f.warnings, []);
    assert.deepEqual(f.updates, [{"system.difficulty": 7}]);
});

test("a changed target or source gives wod.powerSync.changed", async () => {
    for (const change of [f => { f.target._stats.modifiedTime++; }, f => { f.source.system.description = "<p>New</p>"; }]) {
        const f = setup();
        f.selected = ["description"];
        f.duringPreview = () => change(f);
        await f.run();
        assert.deepEqual(f.warnings, ["wod.powerSync.changed"]);
        assert.deepEqual(f.updates, []);
    }
});

for (const [reason, configure] of [
    ["Cancel", f => { f.cancel = "cancel"; }],
    ["close", f => { f.cancel = null; }],
    ["confirm without a selection", () => {}]
]) {
    test(reason + " leaves the Power untouched", async () => {
        const f = setup();
        configure(f);
        await f.run();
        assert.equal(f.dialog.buttons.find(b => b.default).action, "cancel");
        assert.deepEqual(f.updates, []);
        assert.deepEqual(f.target.system, localData);
    });
}

// --- Dialog ----------------------------------------------------------------------------------

test("the dialog gets the description both enriched and raw", async () => {
    const f = setup();
    f.cancel = "cancel";
    await f.run();
    assert.equal(f.templatePath, "systems/worldofdarkness/templates/dialogs/power-sync.hbs");
    const row = f.preview.differences.find(r => r.key === "description");
    assert.equal(row.isDescription, true);
    assert.deepEqual(row.local, {html: "<enriched><p>Original</p>", raw: "<p>Original</p>"});
    assert.deepEqual(row.source, {html: "<enriched>" + rawDescription, raw: rawDescription});
    assert.deepEqual(f.enriched.map(e => e.options), [{async: true, secrets: true}, {async: true, secrets: true}]);
    assert.deepEqual(f.preview.differences.find(r => r.key === "details").source, {text: "Printed rule"});
});

test("the template escapes raw values, shows the warning and starts with unchecked groups", () => {
    const template = readFileSync(new URL("../templates/dialogs/power-sync.hbs", import.meta.url), "utf8");
    for (const side of ["local", "source"]) {
        assert.ok(template.includes("<pre>{{" + side + ".raw}}</pre>"));
        assert.ok(template.includes("{{{" + side + ".html}}}"));
        assert.ok(template.includes("<pre>{{" + side + ".text}}</pre>"));
    }
    // Only the enriched description is inserted unescaped.
    assert.deepEqual(template.match(/\{\{\{[^}]+\}\}\}/g), ["{{{local.html}}}", "{{{source.html}}}"]);
    assert.match(template, /wod\.powerSync\.descriptionWarning/);
    assert.match(template, /wod\.powerSync\.showSource/);
    assert.doesNotMatch(template, /\bchecked\b/);
    assert.match(template, /type="checkbox" name="group" value="{{key}}"/);
});

test("permissions lost while the source query is in flight prevent disclosure and writing", async () => {
    const f = setup();
    f.pack.getDocuments = async () => {
        f.user.isGM = false;
        return [f.source];
    };
    await f.run();
    assert.equal(f.preview, undefined);
    assert.deepEqual(f.updates, []);
});
