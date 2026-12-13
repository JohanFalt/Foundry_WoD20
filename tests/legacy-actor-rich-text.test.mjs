import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

installFoundryEnv();
game.user = { isGM: false, flags: { wod: {} } };

foundry.appv1 = { sheets: { ActorSheet: class {
	constructor(actor, options) {
		this.actor = actor;
		this.object = actor;
		this.options = options;
		this.editors = {};
		this.locked = true;
		this.isGM = false;
		this.isCharacter = true;
		this.variantOpen = true;
	}
	get isEditable() { return this.actor.isOwner && this.options.editable; }
	getData() {
		// V14: data is a detached toObject() copy; actor is the live Document.
		return {
			actor: this.actor,
			data: structuredClone(this.actor),
			items: this.actor.items ?? [],
			owner: this.actor.isOwner,
			editable: this.isEditable
		};
	}
	_updateObject(_event, update) { return update; }
} } };

const { default: ItemHelper } = await import("../module/scripts/item-helpers.js");
const { default: SelectHelper } = await import("../module/scripts/select-helpers.js");
const { default: ActionHelper } = await import("../module/scripts/action-helpers.js");
ItemHelper.sortActorItems = async actor => {
	actor.system.listdata ??= {};
};
SelectHelper.SetupItem = () => ({});
ActionHelper._getUserPermissions = () => ({});
ActionHelper._getGraphicSettings = () => ({});

const { default: MortalActorSheet } = await import("../module/actor/template/mortal-actor-sheet.js");

const link = "@UUID[Item.abcdefghijklmnop]{Reference}";
const inlineRoll = "[[1d10]]";
const secret = '<section class="secret"><p>Hidden</p></section>';
const revealed = '<section class="secret revealed"><p>Revealed</p></section>';
const publicText = '<p><strong>Bold</strong> <em>italics</em> ' + link + '</p>';
const raw = label => `${label}${publicText}${secret}${revealed}`;

const COMMON_FIELDS = [
	"system.appearance",
	"system.background",
	"system.gear",
	"system.roleplaytip"
];
const MAGE_FIELDS = [
	"system.focus.paradigm",
	"system.focus.practice",
	"system.focus.instruments"
];

function getPath(object, path) {
	return path.split(".").reduce((current, key) => current?.[key], object);
}

function fixture(type, { owner = true, editable = true, locked = false } = {}) {
	const system = {
		appearance: raw("appearance"),
		background: raw("background"),
		gear: raw("gear"),
		roleplaytip: raw("roleplaytip"),
		settings: { variant: "general" },
		listdata: {},
		health: {
			damage: {
				bashing: 0,
				lethal: 0,
				aggravated: 0,
				chimerical: { bashing: 0, lethal: 0, aggravated: 0 }
			},
			bruised: { value: 0 },
			hurt: { value: 0 },
			injured: { value: 0 },
			wounded: { value: 0 },
			mauled: { value: 0 },
			crippled: { value: 0 },
			incapacitated: { value: 0 }
		},
		attributes: {},
		abilities: {},
		advantages: {},
		focus: {
			paradigm: raw("paradigm"),
			practice: raw("practice"),
			instruments: raw("instruments")
		},
		threshold: raw("threshold"),
		legacyseelie: raw("legacyseelie"),
		legacyunseelie: raw("legacyunseelie"),
		rebirth: raw("rebirth"),
		intimacy: raw("intimacy"),
		animapowers: raw("animapowers")
	};
	const actor = {
		_id: "actor-1",
		id: "actor-1",
		name: "Original",
		type,
		isOwner: owner,
		limited: false,
		items: [],
		system
	};
	const calls = [];
	foundry.applications.ux = { TextEditor: { implementation: { enrichHTML: async (value, options) => {
		calls.push({ value, options });
		return (options.secrets ? value : value.replace(secret, ""))
			.replace(link, '<a class="content-link">Reference</a>')
			.replace(inlineRoll, '<a class="inline-roll inline-result">6</a>');
	} } } };
	const sheet = new MortalActorSheet(actor, { editable });
	sheet.locked = locked;
	return { actor, sheet, calls };
}

function fieldsFor(type) {
	const fields = [...COMMON_FIELDS];
	if (type === CONFIG.worldofdarkness.sheettype.mage) fields.push(...MAGE_FIELDS);
	if (type === CONFIG.worldofdarkness.sheettype.changeling) {
		fields.push("system.threshold", "system.legacyseelie", "system.legacyunseelie");
	}
	if (type === CONFIG.worldofdarkness.sheettype.mummy) fields.push("system.rebirth");
	if (type === CONFIG.worldofdarkness.sheettype.exalted) fields.push("system.intimacy", "system.animapowers");
	return fields;
}

for (const [label, type] of [
	["Legacy Vampire", "Vampire"],
	["Legacy Mage", CONFIG.worldofdarkness.sheettype.mage],
	["Legacy Changeling", CONFIG.worldofdarkness.sheettype.changeling]
]) {
	test(`${label}: rename omits unchanged editors and leaves the live source intact`, async () => {
		const { actor, sheet, calls } = fixture(type, { locked: false });
		const view = await sheet.getData();
		assert.equal(view.locked, false);
		assert.equal(calls.length, 0, "editing must not enrich the live source");

		const formData = { name: "Renamed" };
		for (const field of fieldsFor(type)) {
			assert.equal(getPath(actor, field), getPath({ system: actor.system }, field) && getPath(actor, field));
			assert.ok(getPath(actor, field).includes(secret), field);
			assert.equal(getPath(view.data, field), getPath(actor, field), `${field} detached copy stays raw`);
			sheet.editors[field] = { instance: { isDirty: () => false } };
			formData[field] = getPath(actor, field).replace("<strong>", '<strong class="normalized">');
		}

		assert.deepEqual(await sheet._updateObject(null, formData), { name: "Renamed" });
		for (const field of fieldsFor(type)) {
			assert.ok(getPath(actor, field).includes(secret), `${field} still has its secret`);
		}
	});
}

test("locked preview enriches with ownership and never changes the live Actor", async () => {
	const { actor, sheet, calls } = fixture("Vampire", { owner: false, editable: false, locked: false });
	const before = Object.fromEntries(COMMON_FIELDS.map(field => [field, getPath(actor, field)]));
	const view = await sheet.getData();
	assert.equal(view.locked, true);
	assert.ok(calls.length >= 4);
	for (const call of calls) {
		assert.equal(call.options.secrets, false);
		assert.equal(call.options.relativeTo, actor);
	}
	for (const field of COMMON_FIELDS) {
		assert.equal(getPath(actor, field), before[field], field);
	}
	assert.ok(view.enrichedAppearance.includes('<a class="content-link">'));
	assert.ok(!view.enrichedAppearance.includes(secret));
	assert.ok(view.enrichedAppearance.includes(revealed));
	assert.equal(view.data.system.appearance, before["system.appearance"]);
});

test("actual changes to a rich-text field are saved, including clearing it", async () => {
	const { sheet } = fixture("Vampire", { locked: false });
	sheet.editors["system.appearance"] = { instance: { isDirty: () => true } };
	sheet.editors["system.background"] = { instance: { isDirty: () => false } };
	for (const value of ["", raw("appearance") + "<p>More</p>"]) {
		const update = await sheet._updateObject(null, {
			"system.appearance": value,
			"system.background": "stale"
		});
		assert.deepEqual(update, { "system.appearance": value });
	}
});

test("legacy rich-text templates bind enriched HTML to the locked preview", () => {
	const templates = {
		"parts/bio.html": ["enrichedAppearance", "enrichedBackground", "enrichedRoleplaytip"],
		"parts/gear.html": ["enrichedGear"],
		"parts/mage/focus.html": ["enrichedParadigm", "enrichedPractice", "enrichedInstruments"],
		"parts/changeling/bio_changeling_background.html": ["enrichedThreshold", "enrichedLegacySeelie", "enrichedLegacyUnseelie"],
		"parts/mummy/bio_mummy_background.html": ["enrichedRebirth"],
		"parts/exalted/bio_exalted_background.html": ["enrichedIntimacy", "enrichedAnimaPowers"]
	};
	for (const [name, keys] of Object.entries(templates)) {
		const text = readFileSync(new URL(`../templates/actor/${name}`, import.meta.url), "utf8");
		for (const key of keys) {
			assert.ok(text.includes(`{{{${key}}}}`), `${name} ${key}`);
		}
	}
});
