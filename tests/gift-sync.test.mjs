import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { syncGiftFromCompendium } from "../module/ui/gift-sync.js";

const rawDescription = '<p><strong>Corrected</strong> @UUID[Item.reference] [[1d10]]</p><section class="secret"><p>Hidden</p></section>';
const sourceUuid = "Compendium.world.gifts.Item.original";
const sourceData = {type: "wod.types.gift", description: rawDescription, details: "Printed rule", difficulty: 7};
const localData = {...sourceData, description: "<p>Original</p>", details: "House rule", difficulty: 6,
    category: "Theurge", level: "2", bonus: 3, isactive: true};

function setup() {
    const user = {role: 4};
    const actor = {uuid: "Actor.wolf", documentName: "Actor", type: "PC", items: new Map()};
    const target = {uuid: actor.uuid + ".Item.copy", name: "Local name", _stats: {compendiumSource: sourceUuid, modifiedTime: 50},
        documentName: "Item", type: "Power", system: structuredClone(localData), canUserModify: () => true};
    const source = {uuid: sourceUuid, pack: "world.gifts", name: "Printed name", _stats: {modifiedTime: 100},
        documentName: "Item", type: "Power", system: structuredClone(sourceData), testUserPermission: () => true};
    const f = {target, source, actor, user, selected: [], updates: [], queries: [], warnings: [], notices: []};
    const pack = {documentName: "Item", testUserPermission: () => true, async getDocuments(query) {
        f.queries.push(query);
        return f.source && query._id === "original" ? [f.source] : [];
    }};
    f.pack = pack;
    actor.items.set("copy", target);
    for (const doc of [target, source]) doc.toObject = raw => {
        assert.equal(raw, true);
        return {system: structuredClone(doc.system)};
    };
    target.update = async change => {
        f.updates.push(change);
        for (const [path, value] of Object.entries(change)) target.system[path.slice("system.".length)] = value;
    };
    globalThis.CONST = {USER_ROLES: {GAMEMASTER: 4}};
    globalThis.game = {user, packs: new Map([[source.pack, pack]]), i18n: {localize: key => key}};
    globalThis.ui = {notifications: {info: s => f.notices.push(s), warn: s => f.warnings.push(s)}};
    globalThis.foundry = {
        utils: {
            fromUuidSync: uuid => uuid === actor.uuid ? actor : null,
            parseUuid: uuid => ({type: "Item", id: uuid.split(".").at(-1), embedded: [], uuid, collection: pack})
        },
        applications: {
            handlebars: {async renderTemplate(_path, data) { f.preview = data; return "preview"; }},
            api: {DialogV2: {async wait(options) {
                f.dialog = options;
                f.duringPreview?.();
                if (f.cancel !== undefined) return f.cancel;
                const form = {querySelectorAll(selector) {
                    assert.equal(selector, 'input[name="field"]:checked');
                    return f.selected.map(value => ({value}));
                }};
                return options.buttons.find(b => b.action === "apply").callback(null, {form});
            }}}
        }
    };
    f.run = () => syncGiftFromCompendium(actor.uuid, "copy");
    return f;
}

test("one embedded Gift is patched with only checked, differing source fields", async () => {
    const f = setup();
    f.selected = ["difficulty", "description", "name", "category", "bonus", "_id"];
    await f.run();
    assert.deepEqual(f.queries, [{_id: "original"}, {_id: "original"}]);
    assert.deepEqual(f.preview.differences.map(({key, local, remote}) => [key, local, remote]), [
        ["description", localData.description, rawDescription], ["details", "House rule", "Printed rule"], ["difficulty", 6, 7]
    ]);
    assert.deepEqual(f.updates, [{"system.description": rawDescription, "system.difficulty": 7}]);
    assert.deepEqual(f.target.system, {...localData, description: rawDescription, difficulty: 7});
    assert.equal(f.target.name, "Local name");
    assert.equal(f.target.uuid, "Actor.wolf.Item.copy");
    assert.deepEqual(f.source.system, sourceData);
});

test("System can be intentionally replaced with an empty string; identical fields are not offered", async () => {
    const f = setup();
    Object.assign(f.source.system, {details: "", difficulty: localData.difficulty});
    f.selected = ["details", "difficulty"];
    await f.run();
    assert.deepEqual(f.preview.differences.map(row => row.key), ["description", "details"]);
    assert.deepEqual(f.updates, [{"system.details": ""}]);
});

for (const [reason, configure] of [
    ["Cancel", f => { f.cancel = "cancel"; }],
    ["close", f => { f.cancel = null; }],
    ["confirm without a selection", () => {}]
]) {
    test(reason + " leaves the Gift untouched", async () => {
        const f = setup();
        configure(f);
        await f.run();
        assert.equal(f.dialog.buttons.find(b => b.default).action, "cancel");
        assert.deepEqual(f.updates, []);
        assert.deepEqual(f.target.system, localData);
    });
}

for (const [reason, configure] of [
    ["Player Owner", f => { f.user.role = 1; }],
    ["Assistant", f => { f.user.role = 3; }],
    ["read-only destination", f => { f.target.canUserModify = () => false; }],
    ["legacy actor", f => { f.actor.type = "Werewolf"; }],
    ["actor in a pack", f => { f.actor.pack = "world.actors"; }],
    ["a Rote on the PC", f => { f.target.type = "Rote"; }],
    ["a different Power on the PC", f => { f.target.system.type = "wod.types.rite"; }],
    ["missing provenance despite an identical name", f => { f.target.name = f.source.name; delete f.target._stats.compendiumSource; }],
    ["a world Item UUID", f => { f.target._stats.compendiumSource = "Item.original"; }],
    ["unresolvable UUID", () => { foundry.utils.parseUuid = () => null; }],
    ["deleted source", f => { f.source = null; }],
    ["unreadable pack", f => { f.pack.testUserPermission = () => false; }],
    ["source read error", f => { f.pack.getDocuments = async () => {throw Error("Read error");}; }],
    ["source is another Item type", f => { f.source.type = "Trait"; }],
    ["source is another Power type", f => { f.source.system.type = "wod.types.charm"; }],
    ["identically named Gift with a different UUID", f => { f.source.uuid += "other"; }],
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

for (const [reason, change] of [
    ["local selected field changed", f => { f.target.system.difficulty = 8; }],
    ["source unselected field changed", f => { f.source.system.details += "!"; }],
    ["source revision changed", f => { f.source._stats.modifiedTime++; }],
    ["target revision changed", f => { f.target._stats.modifiedTime++; }],
    ["source reference changed", f => { f.target._stats.compendiumSource = null; }],
    ["target removed", f => { f.actor.items.clear(); }],
    ["source removed", f => { f.source = null; }],
    ["target no longer a Gift", f => { f.target.system.type = "wod.types.rite"; }],
    ["source no longer a Gift", f => { f.source.system.type = "wod.types.rite"; }],
    ["GM role lost", f => { f.user.role = 1; }],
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

test("matching data needs no dialog or write", async () => {
    const f = setup();
    Object.assign(f.target.system, f.source.system);
    await f.run();
    assert.equal(f.preview, undefined);
    assert.deepEqual(f.notices, ["wod.giftSync.noChanges"]);
    assert.deepEqual(f.updates, []);
});

test("the comparison template escapes both raw values and starts with unchecked fields", () => {
    const template = readFileSync(new URL("../templates/dialogs/gift-sync.hbs", import.meta.url), "utf8");
    for (const value of ["local", "remote"]) assert.ok(template.includes("<pre>{{" + value + "}}</pre>"));
    assert.doesNotMatch(template, /\{\{\{|\bchecked\b/);
    assert.match(template, /type="checkbox" name="field" value="{{key}}"/);
});

test("equivalent string and numeric difficulties do not offer a misleading change", async () => {
    const f = setup();
    Object.assign(f.target.system, sourceData, {difficulty: "7"});
    f.selected = ["difficulty"];
    await f.run();
    assert.equal(f.preview, undefined);
    assert.deepEqual(f.updates, []);
});

test("permissions lost while the source query is in flight prevent disclosure and writing", async () => {
    const f = setup();
    f.pack.getDocuments = async () => {
        f.user.role = 1;
        return [f.source];
    };
    await f.run();
    assert.equal(f.preview, undefined);
    assert.deepEqual(f.updates, []);
});
