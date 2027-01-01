import { test } from "node:test";
import assert from "node:assert/strict";

import { installFoundryEnv } from "./helpers/foundry-env.mjs";

installFoundryEnv();

const { Combat, systemSettings } = await import("../module/settings.js");

/** A settings registry with the parts of game.settings the combat dialog uses. */
function installSettings() {
	const registered = new Map();
	const values = new Map();
	const reloads = [];

	game.user = { can: () => true };
	game.system.title = "World of Darkness";
	game.settings = {
		settings: registered,
		register: (scope, key, data) => registered.set(`${scope}.${key}`, { ...data, key, namespace: scope }),
		registerMenu() {},
		get: (scope, key) => values.has(key) ? values.get(key) : registered.get(`${scope}.${key}`)?.default,
		set: async (scope, key, value) => values.set(key, value)
	};
	// Foundry's duplicate goes through JSON, so the setting's type function is dropped.
	foundry.utils.duplicate = value => JSON.parse(JSON.stringify(value));
	foundry.utils.flattenObject = data => data;
	foundry.applications.settings = {
		SettingsConfig: { reloadConfirm: async options => reloads.push(options) }
	};

	systemSettings();

	return { registered, values, reloads };
}

test("the combat dialog lists ammunition and the three combat settings", () => {
	installSettings();

	const settings = new Combat().getData().data.system.settings;

	assert.deepEqual(settings.map(setting => setting.key), ["autoAmmo", "combatMode", "combatRules", "combatInitiative"]);
	assert.deepEqual(settings.map(setting => setting.value), [false, "wod", "20th", "turn"]);
	assert.deepEqual(settings.map(setting => setting.isSelect), [false, true, true, true]);
	assert.deepEqual(Object.keys(settings[2].choices), ["20th", "da20"]);
});

test("changing the combat mode asks for a reload of the world", async () => {
	const { values, reloads } = installSettings();
	values.set("combatMode", "core");

	await new Combat()._updateObject(null, {
		"worldofdarkness.combatMode": "wod",
		"worldofdarkness.combatRules": "da20"
	});

	assert.equal(values.get("combatMode"), "wod");
	assert.equal(values.get("combatRules"), "da20");
	assert.deepEqual(reloads, [{ world: true }]);
});

test("changing other combat settings does not ask for a reload", async () => {
	const { values, reloads } = installSettings();

	await new Combat()._updateObject(null, {
		"worldofdarkness.autoAmmo": true,
		"worldofdarkness.combatMode": "wod",
		"worldofdarkness.combatInitiative": "scene"
	});

	assert.equal(values.get("autoAmmo"), true);
	assert.equal(values.get("combatInitiative"), "scene");
	assert.deepEqual(reloads, []);
});
