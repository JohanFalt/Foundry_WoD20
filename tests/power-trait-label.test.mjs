import test from "node:test";
import assert from "node:assert/strict";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";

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

test("a PC row marks a Renown, Virtue or Hunter Virtue the PC lacks as not set, in both slots", () => {
	const hidden = advantage("honor", "wod.advantages.honor");
	hidden.system.settings.isvisible = false;
	const pc = actor("PC", [advantage("ferocity", "wod.advantages.ferocity"), hidden]);
	for (const slot of ["dice1", "dice2"]) {
		for (const [type, id, name] of [["gift", "glory", "wod.advantages.glory"], ["gift", "honor", "wod.advantages.honor"],
			["lorepower", "conviction", "wod.advantages.virtue.conviction"], ["edgepower", "zeal", "wod.advantages.virtue.zeal"],
			["disciplinepower", "conscience", "wod.advantages.virtue.conscience"]]) {
			assert.equal(label(pc, slot, id, "wod.types." + type), `${name} (wod.dialog.power.notset)`);
		}
		assert.equal(label(pc, slot, "ferocity"), "wod.advantages.ferocity");
		// Not in the register, so it is shown as before.
		assert.ok(!label(pc, slot, "instinct", "wod.types.disciplinepower").includes("notset"));
	}
	assert.equal(label(actor("Werewolf"), "dice2", "glory"), "glory");
});

test("the PC tooltip names the Advantage targeted by the bonus", () => {
    const pc = actor("PC", [advantage("willpower", "Willpower")]);
    Handlebars.escapeExpression = String;
    const html = helpers.get("getToolTip_v2")("", "", [{
        type: "advantage_dice_buff", settingtype: '["","willpower"]', value: 2
    }], pc);
    assert.match(html, />Willpower<\/div>/);
    assert.doesNotMatch(html, /\["","willpower"\]/);
});
