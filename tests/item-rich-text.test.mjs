import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

installFoundryEnv();
game.user = { isGM: false };
foundry.appv1 = { sheets: { ItemSheet: class {
    constructor(item, options) { this.item = item; this.options = options; this.editors = {}; }
    get isEditable() { return this.item.isOwner && this.options.editable; }
    getData() {
        // V14 aliases item to the live Document, but data is a detached copy.
        return { item: this.item, data: structuredClone(this.item), owner: this.item.isOwner, editable: this.isEditable };
    }
    _updateObject(_event, update) { return update; }
} } };
const { default: WoDItemSheet } = await import("../module/items/template/item-sheet.js");
const { default: SelectHelper } = await import("../module/scripts/select-helpers.js");
const { default: ActionHelper } = await import("../module/scripts/action-helpers.js");
for (const [object, key] of [[SelectHelper, "SetupItem"], [ActionHelper, "_getGraphicSettings"], [ActionHelper, "_getUserPermissions"]]) {
    object[key] = () => ({});
}

const link = "@UUID[Item.abcdefghijklmnop]{Reference}";
const inlineRoll = "[[1d10]]";
const secret = '<section class="secret"><p>Hidden</p></section>';
const revealed = '<section class="secret revealed"><p>Revealed</p></section>';
const publicText = '<p><strong>Bold</strong> <em>italics</em> ' + link + '</p>';
const fields = ["description", "details"];
const raw = field => field + publicText + secret + revealed;

function fixture(type, {owner = true, editable = true, created = true, actorType} = {}) {
    const actor = actorType ? { type: actorType, system: { settings: {} } } : null;
    const item = { name: "Original", type, actor, sheetType: "mage", isOwner: owner, permission: owner ? 3 : 2,
        system: { description: raw("description"), details: raw("details"), iscreated: created } };
    const calls = [];
    foundry.applications.ux = { TextEditor: { implementation: { enrichHTML: async (value, options) => {
        calls.push(options);
        return (options.secrets ? value : value.replace(secret, ""))
            .replace(link, '<a class="content-link">Reference</a>')
            .replace(inlineRoll, '<a class="inline-roll inline-result">6</a>');
    } } } };
    return { item, sheet: new WoDItemSheet(item, {editable}), calls };
}

for (const [label, type, actorType] of [["PC Rote", "Rote", "PC"], ["Legacy Rote", "Rote", "Mage"], ["Gift", "Power", "PC"], ["Item", "Item", null]]) {
    test(label + ": rename omits both unchanged editors and leaves their raw input intact", async () => {
        const { item, sheet } = fixture(type, {actorType});
        const view = await sheet.getData();
        assert.equal(view.locked, false);
        const formData = { name: "Renamed" };
        for (const field of fields) {
            assert.equal(item.system[field], raw(field));
            assert.equal(view.data.system[field], raw(field));
            sheet.editors["system." + field] = { instance: { isDirty: () => false } };
            // FormDataExtended always serializes mounted editors, even when only the name changed.
            formData["system." + field] = raw(field).replace("<strong>", '<strong class="normalized">');
        }
        assert.deepEqual(await sheet._updateObject(null, formData), { name: "Renamed" });
    });
}

test("Item rename preserves formatted source, unrevealed secrets, UUIDs and inline rolls in both rich fields", async () => {
    const {item, sheet, calls} = fixture("Item");
    const before = {};
    for (const field of fields) {
        before[field] = `<p><strong>${field}</strong> <em>roll</em>: ${inlineRoll} — ${link}</p>\n${secret}`;
        item.system[field] = before[field];
    }

    const edit = await sheet.getData();
    // In v14 the template helper receives data.system, then ProseMirror initializes from the live Item.
    const formData = {name: "Renamed"};
    for (const field of fields) {
        const path = "system." + field;
        sheet.editors[path] = { instance: { isDirty: () => false } };
        formData[path] = item.system[field];
    }
    const update = await sheet._updateObject(null, formData);
    // Apply the submitted fields to a separate copy of the stored source, as a document update would.
    const after = {...before};
    for (const field of fields) {
        if (Object.hasOwn(update, "system." + field)) after[field] = update["system." + field];
    }
    assert.deepEqual(after, before);
    assert.deepEqual(update, {name: "Renamed"});
    assert.equal(calls.length, 0, "editing must not enrich the source or evaluate inline rolls");
    for (const field of fields) {
        assert.equal(edit.data.system[field], before[field]);
        assert.equal(item.system[field], before[field]);
    }

    sheet.locked = true;
    item.isOwner = false;
    const preview = await sheet.getData();
    for (const [field, html] of [["description", preview.enrichedDescription], ["details", preview.enrichedDetails]]) {
        assert.ok(html.includes(`<strong>${field}</strong> <em>roll</em>`));
        assert.ok(html.includes('class="content-link"'));
        assert.ok(html.includes('class="inline-roll inline-result"'));
        assert.ok(!html.includes(secret));
        assert.equal(item.system[field], before[field], "preview must leave the stored formula and UUID intact");
    }
});

for (const [role, owner, editable] of [["GM", true, true], ["Owner", true, true], ["Observer", false, false], ["read-only Owner", true, false]]) {
    test(role + ": locked preview enriches links with Document ownership and never changes the source", async () => {
        game.user.isGM = role === "GM";
        const {sheet, calls, item} = fixture("Rote", {owner, editable, created: editable});
        sheet.locked = editable; // Even if the sheet lock is off, a read-only viewer must get a preview.
        const view = await sheet.getData();
        assert.equal(view.locked, true);
        assert.equal(calls.length, 2);
        for (const call of calls) {
            assert.equal(call.secrets, owner);
            assert.equal(call.relativeTo, item);
        }
        for (const [field, preview] of [["description", view.enrichedDescription], ["details", view.enrichedDetails]]) {
            assert.equal(item.system[field], raw(field));
            assert.equal(view.data.system[field], raw(field));
            assert.ok(preview.includes('<a class="content-link">'));
            assert.equal(preview.includes(secret), owner);
            assert.ok(preview.includes(revealed));
        }
    });
}

test("actual changes to either rich field are saved, including clearing it", async () => {
    const {sheet} = fixture("Item");
    for (const field of fields) {
        const other = fields.find(f => f !== field);
        sheet.editors["system." + field] = { instance: { isDirty: () => true } };
        sheet.editors["system." + other] = { instance: { isDirty: () => false } };
        for (const value of ["", raw(field) + "<p>More</p>"]) {
            const update = await sheet._updateObject(null, {["system."+field]: value, ["system."+other]: "stale"});
            assert.deepEqual(update, {["system."+field]: value});
        }
    }
});

test("plain input submissions remain editable without a ProseMirror instance", async () => {
    const {sheet} = fixture("Experience");
    assert.deepEqual(await sheet._updateObject(null, {"system.description": "New"}), {"system.description": "New"});
});

test("every shared rich-text template binds raw input to the editor and enriched HTML to the preview", () => {
    const templates = {
        "parts/power_description": fields, "feature-sheet": fields, "fetish-sheet": fields, "item-sheet": fields,
        "armor-sheet": ["description"], "meleeweapon-sheet": ["description"], "rangedweapon-sheet": ["description"],
        "trait-sheet": ["description"], "experience-sheet": ["description"]
    };
    const load = name => readFileSync(new URL("../templates/sheets/" + name + ".html", import.meta.url), "utf8");
    for (const [name, keys] of Object.entries(templates)) {
        const text = load(name);
        for (const key of keys) {
            const preview = key === "description" ? "enrichedDescription" : "enrichedDetails";
            assert.ok(text.includes("{{{" + preview + "}}}"), name);
            assert.ok(!text.includes("{{{data.system." + key + "}}}"), name);
            const binding = name === "experience-sheet" ? 'value="{{data.system.description}}"'
                : '{{editor data.system.' + key + ' target="system.' + key + '"';
            assert.ok(text.includes(binding), name);
        }
    }
    for (const name of ["rote-sheet","power-sheet","trait-sheet"]) assert.ok(load(name).includes("parts/power_description.html"));
});
