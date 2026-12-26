import test from "node:test";
import assert from "node:assert/strict";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";

installFoundryEnv({ config: { attributeSettings: "20th" } });

const helpers = new Map();
globalThis.Handlebars = { registerHelper: (name, fn) => helpers.set(name, fn) };
const { registerHandlebarsHelpers } = await import("../module/handlebars.js");
registerHandlebarsHelpers();

test("a discipline with an empty Bonus to max rating keeps its dots", () => {
	const add = helpers.get("add");
	for (const empty of [null, "", undefined]) {
		assert.equal(add(5, empty), 5);
	}
	assert.equal(add(5, "2"), 7);
	assert.equal(add("5", 0), 5);
});
