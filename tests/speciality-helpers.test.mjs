import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

installFoundryEnv({ config: { specialityLevel: 4 } });

const helpers = new Map();
globalThis.Handlebars = { registerHelper: (name, fn) => helpers.set(name, fn) };
const { registerHandlebarsHelpers } = await import("../module/handlebars.js");
registerHandlebarsHelpers();

const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

// Handlebars always passes an options object as the last argument.
const options = () => ({ hash: {}, data: {} });

/** Calls hasSpeciality the way a template does, and checks that the answer is a real boolean. */
function hasSpeciality(...args) {
	const result = helpers.get("hasSpeciality")(...args, options());
	assert.equal(typeof result, "boolean");
	return result;
}

function getSpecialityIcon(ability) {
	return helpers.get("getSpecialityIcon")(ability, options());
}

function pcAbility(value, { alwaysspeciality = false, speciality = "" } = {}) {
	return { _id: "abc", type: "Ability", system: { value, speciality, settings: { alwaysspeciality } } };
}

function withLevel(level, callback) {
	const previous = CONFIG.worldofdarkness.specialityLevel;
	CONFIG.worldofdarkness.specialityLevel = level;
	try {
		callback();
	}
	finally {
		CONFIG.worldofdarkness.specialityLevel = previous;
	}
}

/** Runs the callback and returns what was sent to console.warn. */
function captureWarnings(callback) {
	const original = console.warn;
	const warnings = [];
	console.warn = (...args) => warnings.push(args);
	try {
		callback();
	}
	finally {
		console.warn = original;
	}
	return warnings;
}

test("PC: an ability has a speciality from the speciality level", () => {
	assert.equal(hasSpeciality(pcAbility(0)), false);
	assert.equal(hasSpeciality(pcAbility(3)), false);
	assert.equal(hasSpeciality(pcAbility(4)), true);
	assert.equal(hasSpeciality(pcAbility(5)), true);
});

test("PC: alwaysspeciality needs at least one dot", () => {
	assert.equal(hasSpeciality(pcAbility(0, { alwaysspeciality: true })), false);
	assert.equal(hasSpeciality(pcAbility(1, { alwaysspeciality: true })), true);
});

test("PC: the speciality level comes from CONFIG, as a number or a string", () => {
	for (const level of [2, "2"]) {
		withLevel(level, () => {
			assert.equal(hasSpeciality(pcAbility(1)), false);
			assert.equal(hasSpeciality(pcAbility(2)), true);
		});
	}
});

test("an invalid speciality level counts as 4", () => {
	for (const level of [0, -1, 6, "x", undefined, null]) {
		withLevel(level, () => {
			assert.equal(hasSpeciality(pcAbility(0)), false, `level ${level}, value 0`);
			assert.equal(hasSpeciality(pcAbility(3)), false, `level ${level}, value 3`);
			assert.equal(hasSpeciality(pcAbility(4)), true, `level ${level}, value 4`);
			assert.equal(getSpecialityIcon(pcAbility(0)), "", `level ${level}, icon at value 0`);
			assert.equal(getSpecialityIcon(pcAbility(4)), "item-warning", `level ${level}, icon at value 4`);
		});
	}
});

test("missing data gives false without an error", () => {
	const warnings = captureWarnings(() => {
		for (const ability of [undefined, null, {}, { type: "Ability" }, { type: "Ability", system: {} }]) {
			assert.equal(hasSpeciality(ability), false);
		}
		// Dots but no settings.
		assert.equal(hasSpeciality({ type: "Ability", system: { value: 2 } }), false);
	});
	assert.deepEqual(warnings, []);
});

test("an unexpected error is logged and gives false", () => {
	const broken = { type: "Ability", get system() { throw new Error("broken"); } };
	const warnings = captureWarnings(() => {
		assert.equal(hasSpeciality(broken), false);
		assert.equal(getSpecialityIcon(broken), "");
	});
	assert.equal(warnings.length, 2);
	for (const [message] of warnings) assert.match(message, /^WoD \|/);
});

test("legacy: called without an actor type it uses the vampire list", () => {
	assert.equal(hasSpeciality({ _id: "law", value: 1 }), true);
	assert.equal(hasSpeciality({ _id: "law", value: 0 }), false);
	assert.equal(hasSpeciality({ _id: "athletics", value: 1 }), false);
	assert.equal(hasSpeciality({ _id: "athletics", value: 4 }), true);
});

test("legacy: the actor type selects the list, with vampire as fallback", () => {
	assert.equal(hasSpeciality({ _id: "athletics", value: 1 }, "mage"), true);
	assert.equal(hasSpeciality({ _id: "athletics", value: 1 }, "Mage"), true);
	assert.equal(hasSpeciality({ _id: "athletics", value: 1 }, "Vampire"), false);
	assert.equal(hasSpeciality({ _id: "law", value: 1 }, "Wraith"), false);
	assert.equal(hasSpeciality({ _id: "law", value: 1 }, "Demon"), true);
});

test("legacy: id is used before _id", () => {
	assert.equal(hasSpeciality({ id: "law", _id: "athletics", value: 1 }, "Vampire"), true);
	assert.equal(hasSpeciality({ id: "athletics", _id: "law", value: 1 }, "Vampire"), false);
});

test("the attribute dialog always shows the speciality field", () => {
	assert.equal(hasSpeciality({ typeform: "attribute" }, "PC"), true);
	assert.equal(hasSpeciality({ typeform: "attribute", value: 0 }, "Vampire"), true);
});

test("getSpecialityIcon warns when the speciality is missing and notes when it exists", () => {
	assert.equal(getSpecialityIcon(pcAbility(4)), "item-warning");
	assert.equal(getSpecialityIcon(pcAbility(4, { speciality: "Knives" })), "item-notice");
	assert.equal(getSpecialityIcon(pcAbility(1, { alwaysspeciality: true })), "item-warning");
	assert.equal(getSpecialityIcon(pcAbility(1, { alwaysspeciality: true, speciality: "Opera" })), "item-notice");
});

test("getSpecialityIcon is empty below the speciality level", () => {
	assert.equal(getSpecialityIcon(pcAbility(0)), "");
	assert.equal(getSpecialityIcon(pcAbility(0, { alwaysspeciality: true })), "");
	assert.equal(getSpecialityIcon(pcAbility(3, { speciality: "Knives" })), "");
});

test("getSpecialityIcon is empty without an error when data is missing", () => {
	const warnings = captureWarnings(() => {
		for (const ability of [undefined, null, {}, { type: "Ability" }, { system: {} }]) {
			assert.equal(getSpecialityIcon(ability), "");
		}
	});
	assert.deepEqual(warnings, []);
});

/**
 * Counts the arguments of the subexpression that starts at `start` (its opening parenthesis).
 * A nested subexpression and a quoted string each count as one argument.
 */
function countArguments(source, start) {
	let depth = 0;
	let words = 0;
	let inWord = false;

	for (let i = start; i < source.length; i++) {
		const char = source[i];

		if (char === '"' || char === "'") {
			if (depth === 1 && !inWord) words++;
			inWord = true;
			i = source.indexOf(char, i + 1);
			if (i === -1) break;
		}
		else if (char === "(") {
			if (depth === 1 && !inWord) words++;
			depth++;
			inWord = false;
		}
		else if (char === ")") {
			depth--;
			if (depth === 0) return words - 1; // the helper name is not an argument
			inWord = false;
		}
		else if (/\s/.test(char)) {
			inWord = false;
		}
		else {
			if (depth === 1 && !inWord) words++;
			inWord = true;
		}
	}

	throw new Error("Unbalanced subexpression");
}

function findLongConditions(source) {
	return [...source.matchAll(/\(\s*(?:and|or)(?=\s)/g)]
		.filter(match => countArguments(source, match.index) > 2)
		.map(match => source.slice(0, match.index).split("\n").length);
}

test("the argument counter handles nesting, strings and line breaks", () => {
	assert.deepEqual(findLongConditions("{{#if (and a b)}}"), []);
	assert.deepEqual(findLongConditions("{{#if (and a (or b (eq c 'x y) z')))}}"), []);
	assert.deepEqual(findLongConditions('{{#if (and (eq a "") (ne b ""))}}'), []);
	assert.deepEqual(findLongConditions("\n{{#if (and a b c)}}"), [2]);
	assert.deepEqual(findLongConditions("{{#if (or (eq a 'b') (eq a 'c')\n(eq a 'd'))}}"), [1]);
	assert.deepEqual(findLongConditions("{{#if (and a\n(or b c d))}}"), [2]);
});

// Modules can replace the global and/or helpers with versions that only read two arguments.
test("no template calls and/or with more than two arguments", () => {
	const files = readdirSync(TEMPLATES, { recursive: true })
		.filter(file => /\.(hbs|html)$/.test(file))
		.map(file => join(TEMPLATES, file));
	assert.ok(files.length > 0);

	const problems = files.flatMap(file =>
		findLongConditions(readFileSync(file, "utf8")).map(line => `${relative(TEMPLATES, file)}:${line}`)
	);
	assert.deepEqual(problems, []);
});
