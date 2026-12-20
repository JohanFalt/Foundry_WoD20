import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

installFoundryEnv({ config: { attributeSettings: "20th" } });

const helpers = new Map();
globalThis.Handlebars = { registerHelper: (name, fn) => helpers.set(name, fn) };
const { registerHandlebarsHelpers } = await import("../module/handlebars.js");
registerHandlebarsHelpers();

const advantage = (id, label, name = id) => ({ type: "Advantage", name, system: { id, label, settings: { useroll: true } } });

function actor(type, items = []) {
	return { type, items, system: { attributes: { wits: { value: 3 } }, abilities: {}, advantages: {} } };
}

/** The text a row shows for one slot, with the same fallback helpers as the templates. */
function label(owner, slot, id, type = "wod.types.gift") {
	const item = { system: { type, [slot]: id } };
	const fallback = slot === "dice1" ? helpers.get("getAttributes")(id) : helpers.get("getAbility")(id, owner);
	return helpers.get("powerTraitLabel")(item, owner, slot, fallback, { hash: {}, data: {} });
}

test("a PC row names custom Advantages and Renown as on the actor, in both slots", () => {
	const pc = actor("PC", [advantage("chi", "My own Chi"), advantage("glory", "wod.advantages.glory"), advantage("nolabel", "", "Item name")]);
	for (const slot of ["dice1", "dice2"]) {
		for (const type of ["wod.types.gift", "wod.types.disciplinepower", "wod.types.treasure"]) {
			assert.equal(label(pc, slot, "chi", type), "My own Chi");
			assert.equal(label(pc, slot, "glory", type), "wod.advantages.glory");
			assert.equal(label(pc, slot, "nolabel", type), "Item name");
		}
	}
});

test("Attributes and Abilities keep their names, also when an Advantage has the same id", () => {
	const pc = actor("PC", [advantage("wits", "Wrong"), advantage("occult", "Wrong"),
		{ type: "Ability", system: { id: "occult", label: "wod.abilities.occult" } }]);
	assert.equal(label(pc, "dice1", "wits"), "wod.attributes.wits");
	assert.equal(label(pc, "dice2", "occult"), "wod.abilities.occult");
});

test("empty slots, missing Advantages and legacy actors are shown as before", () => {
	const pc = actor("PC");
	assert.equal(label(pc, "dice2", ""), "");
	assert.equal(label(pc, "dice2", "chi"), "chi");
	const legacy = actor("Werewolf", [advantage("chi", "My own Chi")]);
	assert.equal(label(legacy, "dice2", "chi"), "chi");
	assert.equal(label(legacy, "dice1", "gnosis"), "wod.advantages.gnosis");
});
