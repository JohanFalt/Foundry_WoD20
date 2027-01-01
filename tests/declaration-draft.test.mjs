import { test } from "node:test";
import assert from "node:assert/strict";

import { createDraft, getDraft, hasChanges, setPool, stepDraft, toDeclaration } from "../module/ui/declaration-draft.js";
import { currentEntry } from "../module/scripts/combat/turn-order.js";

const fresh = () => createDraft(currentEntry(null, 1));

test("a combatant that declared nothing starts with one action", () => {
	assert.deepEqual(fresh(), { main: [1], extra: 0, pool: null, celerity: 0 });
});

test("the pool is divided as evenly as it goes", () => {
	const draft = fresh();

	stepDraft(draft, "main", 1);
	setPool(draft, 5);

	assert.deepEqual(toDeclaration(draft, true), { main: [3, 2], extra: 0, pool: 5, celerity: 0 });
});

test("there is always one action and never a negative count", () => {
	const draft = fresh();

	stepDraft(draft, "main", -1);
	stepDraft(draft, "extra", -1);
	stepDraft(draft, "dice", -5);

	assert.deepEqual(draft, { main: [0], extra: 0, pool: null, celerity: 0 });
});

test("with a penalty rule set no pool is declared but Celerity is", () => {
	const draft = fresh();
	stepDraft(draft, "main", 1);
	stepDraft(draft, "celerity", 2);

	assert.deepEqual(toDeclaration(draft, false), { main: [null, null], extra: 0, pool: null, celerity: 2 });
});

test("there is something to declare only while the draft differs from the entry", () => {
	const entry = currentEntry(null, 1);
	const draft = createDraft(entry);

	assert.equal(hasChanges(draft, entry, true), false);

	stepDraft(draft, "extra", 1);
	assert.equal(hasChanges(draft, entry, true), true);

	stepDraft(draft, "extra", -1);
	assert.equal(hasChanges(draft, entry, true), false);
});

test("an untouched draft follows the entry and an edited one is kept", () => {
	const before = currentEntry(null, 1);
	const after = { ...before, celerity: 2 };

	getDraft("untouched", before);
	assert.equal(getDraft("untouched", after).celerity, 2);

	stepDraft(getDraft("edited", before), "extra", 1);
	assert.equal(getDraft("edited", after).extra, 1);
});
