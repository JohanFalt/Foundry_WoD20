import { test } from "node:test";
import assert from "node:assert/strict";

import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { fakeCombat } from "./helpers/fake-combat.mjs";

installFoundryEnv({ config: { combatMode: "wod", combatRules: "20th", combatInitiative: "turn" } });
game.user = { isGM: true };
game.users = { activeGM: { isSelf: true } };

const { default: CombatFlow } = await import("../module/scripts/combat/combat-flow.js");
const { registerCombatHooks } = await import("../module/combat/combat-hooks.js");
const { actionName, combatActionRow, useCombatAction } = await import("../module/scripts/combat/roll-action.js");

/** A started encounter where "a" is up and has divided a pool of 5 between two actions. */
async function fight({ rules = "20th", split = [3, 2], extra = 0 } = {}) {
	CONFIG.worldofdarkness.combatRules = rules;
	const combat = fakeCombat([{ id: "a", initiative: 15 }, { id: "b", initiative: 12 }]);
	const actors = {};

	for (const combatant of combat.combatants.values()) {
		combatant.actorId = combatant.id;
		actors[combatant.id] = { ...combatant.actor, id: combatant.id };
	}

	game.combat = combat;
	registerCombatHooks();
	await CombatFlow.start(combat);
	await CombatFlow.declare(combat.combatants.get("a"), { main: split, extra, pool: split[0] === null ? null : 5, celerity: 0 });
	await CombatFlow.beginActing(combat);

	return { combat, actor: actors.a, other: actors.b };
}

const roll = (actor, combatAction, more = {}) => ({
	actor, combatAction, origin: "attack", numDices: 7, difficulty: 6, woundpenalty: -1, extraInfo: [], ...more
});

const states = combat => CombatFlow.entry(combat.combatants.get("a")).actions.map(action => action.state);

test("the dialog of the actor who is up starts on the next action left", async () => {
	const { actor, other } = await fight();

	assert.equal(combatActionRow(actor, undefined).selected, "main-1");
	assert.equal(combatActionRow(other, undefined).selected, "");
	assert.equal(combatActionRow(actor, undefined, { preselect: false }).selected, "");
	assert.equal(combatActionRow(actor, "").selected, "", "a choice of none stays");
});

test("there is no row without a World of Darkness combat", async () => {
	const { actor } = await fight();

	CONFIG.worldofdarkness.combatMode = "core";
	assert.equal(combatActionRow(actor, undefined), null);
	CONFIG.worldofdarkness.combatMode = "wod";

	game.combat = null;
	assert.equal(combatActionRow(actor, undefined), null);
});

test("a divided action rolls its own dice, without the wound penalty taken twice", async () => {
	const { combat, actor } = await fight();
	const attack = roll(actor, "main-1");

	const finish = useCombatAction(attack);

	assert.equal(attack.numDices, 3);
	assert.equal(attack.woundpenalty, 0);
	assert.equal(attack.difficulty, 6);
	assert.equal(attack.extraInfo.length, 1);
	assert.deepEqual(states(combat), ["planned", "planned"], "nothing is used before the dice are rolled");

	await finish();
	await CombatFlow.advance(combat);

	assert.deepEqual(states(combat), ["done", "planned"]);
	assert.equal(combat.combatant.id, "b", "the turn moves on");
	assert.deepEqual(Object.keys(combatActionRow(actor, "main-1").choices), ["", "main-2"]);
});

test("a casting takes the dice of its action", async () => {
	const { combat, actor } = await fight();
	const casting = roll(actor, "main-2", { origin: "magic", woundpenalty: 0 });

	await useCombatAction(casting)();

	assert.equal(casting.numDices, 2);
	assert.deepEqual(states(combat), ["planned", "done"]);
});

test("Dark Ages takes dice and raises the difficulty instead", async () => {
	const { actor } = await fight({ rules: "da20", split: [null, null] });
	const attack = roll(actor, "main-2");

	useCombatAction(attack);

	assert.ok(attack.numDices < 7);
	assert.ok(attack.difficulty > 6);
	assert.equal(attack.woundpenalty, -1);
});

test("an extra action keeps the full pool and is used up", async () => {
	const { combat, actor } = await fight({ split: [null], extra: 1 });
	const attack = roll(actor, "extra-1");

	await useCombatAction(attack)();

	assert.equal(attack.numDices, 7);
	assert.equal(attack.woundpenalty, -1);
	assert.deepEqual(states(combat), ["planned", "done"]);
});

test("damage, soak and initiative never use an action", async () => {
	const { combat, actor } = await fight();

	for (const origin of ["damage", "soak", "initiative"]) {
		const other = roll(actor, "main-1", { origin });

		assert.equal(useCombatAction(other), null);
		assert.equal(other.numDices, 7);
	}

	assert.deepEqual(states(combat), ["planned", "planned"]);
});

test("a used action is named after the roll until the mark is taken back", async () => {
	const { combat, actor } = await fight();
	const combatant = combat.combatants.get("a");

	await useCombatAction(roll(actor, "main-1", { action: "Find Life" }))();
	assert.equal(CombatFlow.entry(combatant).actions[0].label, "Find Life");

	await CombatFlow.declare(combatant, { main: [3, 1], extra: 0, pool: 5, celerity: 0 });
	assert.equal(CombatFlow.entry(combatant).actions[0].label, "Find Life");

	await CombatFlow.toggleAction(combatant, "main-1");
	assert.equal("label" in CombatFlow.entry(combatant).actions[0], false);
});

test("only those who may observe a combatant see what an action was used for", () => {
	const action = { slot: "main", label: "Find Life" };
	const combatant = observes => ({ actor: { testUserPermission: (user, level) => observes && level === "OBSERVER" } });

	game.user = { isGM: false };
	assert.equal(actionName(combatant(true), action, 1), "Find Life");
	assert.match(actionName(combatant(false), action, 1), /tracker\.action\.main/);
	game.user = { isGM: true };
	assert.equal(actionName(combatant(false), action, 1), "Find Life");
});
