import { test } from "node:test";
import assert from "node:assert/strict";

import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { fakeCombat } from "./helpers/fake-combat.mjs";

const env = installFoundryEnv({ config: { combatRules: "20th", combatInitiative: "turn" } });
game.user = { isGM: true };
game.users = { activeGM: { isSelf: true } };

const { default: CombatFlow } = await import("../module/scripts/combat/combat-flow.js");
const { registerCombatHooks } = await import("../module/combat/combat-hooks.js");

/** Waits for the turn marker to follow the last change. */
const settle = combat => CombatFlow.advance(combat);
const up = combat => combat.combatant?.id ?? null;

/** A started encounter in the act phase with fixed initiative. */
async function acting(members, flags) {
	CONFIG.worldofdarkness.combatInitiative = flags?.initiativeMode ?? "turn";
	const combat = fakeCombat(members);
	registerCombatHooks();
	await CombatFlow.start(combat);
	await CombatFlow.beginActing(combat);
	return combat;
}

const trio = () => [{ id: "a", initiative: 15 }, { id: "b", initiative: 12 }, { id: "c", initiative: 9 }];

async function done(combat) {
	await CombatFlow.endSlot(combat.combatant);
	await settle(combat);
}

test("a new encounter takes its rules from the settings and waits for initiative", async () => {
	const combat = fakeCombat(trio());

	await CombatFlow.start(combat);

	assert.equal(combat.round, 1);
	assert.equal(combat.turn, null);
	assert.equal(CombatFlow.flag(combat).rules, "20th");
	assert.equal(CombatFlow.flag(combat).phase, "initiative");
});

test("the rules are locked when the combat starts", async () => {
	const combat = fakeCombat(trio());

	CONFIG.worldofdarkness.combatRules = "da20";
	await CombatFlow.start(combat);
	CONFIG.worldofdarkness.combatRules = "20th";

	assert.equal(CombatFlow.ruleSet(combat).id, "da20");
});
test("a fight started with Foundry's tracker goes on from the turn marker", async () => {
	const combat = fakeCombat(trio());
	registerCombatHooks();
	combat.round = 3;
	combat.turn = 1;

	await CombatFlow.adopt(combat);

	assert.equal(CombatFlow.flag(combat).rules, "20th");
	assert.equal(up(combat), "b");

	await done(combat);
	assert.equal(up(combat), "c");
	await done(combat);
	assert.equal(up(combat), null);
	assert.equal(combat.round, 3);
});

test("a fight that already has its state is left alone", async () => {
	const combat = await acting(trio());
	await done(combat);

	await CombatFlow.adopt(combat);

	assert.equal(up(combat), "b");
});

test("extra actions come last and take turns", async () => {
	const combat = await acting(trio());
	await CombatFlow.declare(combat.combatants.get("a"), { main: [null], extra: 2, pool: null, celerity: 0 });
	await CombatFlow.declare(combat.combatants.get("b"), { main: [null], extra: 1, pool: null, celerity: 0 });

	const order = [];
	while (combat.combatant) {
		order.push(up(combat));
		await done(combat);
	}

	assert.deepEqual(order, ["a", "b", "c", "a", "b", "a"]);
	assert.equal(combat.round, 1);
});

test("the next turn does not start by itself and a late action can still be played", async () => {
	const combat = await acting(trio());
	for (let i = 0; i < 3; i++) await done(combat);

	assert.equal(up(combat), null);
	assert.equal(combat.round, 1);

	await CombatFlow.declare(combat.combatants.get("b"), { main: [null], extra: 1, pool: null, celerity: 0 });
	await settle(combat);

	assert.equal(up(combat), "b");
	assert.equal(CombatFlow.phase(combat), "extra");
});

test("the next turn asks for initiative again and forgets the declarations", async () => {
	const combat = await acting(trio());
	await CombatFlow.declare(combat.combatants.get("a"), { main: [null], extra: 2, pool: null, celerity: 0 });

	await CombatFlow.newTurn(combat);
	await settle(combat);

	assert.equal(combat.round, 2);
	assert.equal(combat.turn, null);
	assert.equal(CombatFlow.phase(combat), "initiative");
	assert.equal(combat.combatants.get("a").initiative, null);
	assert.equal(CombatFlow.entry(combat.combatants.get("a")).actions.length, 1);
});

test("with initiative once per combat the order is kept in the next turn", async () => {
	const combat = await acting(trio(), { initiativeMode: "scene" });
	await done(combat);

	await CombatFlow.newTurn(combat);
	await settle(combat);

	assert.equal(combat.round, 2);
	assert.equal(up(combat), "a");
	assert.equal(combat.combatants.get("b").initiative, 12);
});

test("without dice the combat starts in rating order", async () => {
	CONFIG.worldofdarkness.combatInitiative = "static";
	const combat = fakeCombat([{ id: "a", rating: 4 }, { id: "b", rating: 7 }]);
	registerCombatHooks();

	await CombatFlow.start(combat);
	await settle(combat);

	assert.equal(up(combat), "b");
	assert.equal(Math.floor(combat.combatants.get("b").initiative), 7);
	assert.equal(env.chatMessages.length, 0);
});

test("a delayed combatant interrupts and the interrupted one is up again afterwards", async () => {
	const combat = await acting(trio());

	await CombatFlow.setDelayed(combat.combatants.get("a"), true);
	await settle(combat);
	assert.equal(up(combat), "b");

	await CombatFlow.setDelayed(combat.combatants.get("a"), false);
	await settle(combat);
	assert.equal(up(combat), "a");

	await done(combat);
	assert.equal(up(combat), "b");
});

test("a delayed combatant with lower initiative can also act at once", async () => {
	const combat = await acting(trio());
	await CombatFlow.setDelayed(combat.combatants.get("c"), true);
	await settle(combat);

	await CombatFlow.setDelayed(combat.combatants.get("c"), false);
	await settle(combat);

	assert.equal(up(combat), "c");
});

test("an action used on another's turn is skipped, and can be taken back", async () => {
	const combat = await acting(trio());
	const b = combat.combatants.get("b");

	await CombatFlow.toggleAction(b, "main-1");
	await settle(combat);
	assert.equal(up(combat), "a");

	await done(combat);
	assert.equal(up(combat), "c");

	await CombatFlow.toggleAction(b, "main-1");
	await settle(combat);
	assert.equal(up(combat), "c");
});

test("going back one step reopens the last finished action", async () => {
	const combat = await acting(trio());
	await done(combat);
	await done(combat);

	await CombatFlow.stepBack(combat);
	await settle(combat);

	assert.equal(up(combat), "b");
	assert.equal(CombatFlow.entry(combat.combatants.get("b")).actions[0].state, "planned");
});

test("the turn marker follows its combatant when initiative is changed", async () => {
	const combat = await acting(trio());

	await combat.combatants.get("c").update({ initiative: 20 });
	await settle(combat);

	assert.equal(up(combat), "a");
});

test("declaring again in the middle of a turn keeps what is ticked off", async () => {
	const combat = await acting(trio());
	const a = combat.combatants.get("a");
	await CombatFlow.declare(a, { main: [3, 2], extra: 0, pool: 5, celerity: 0 });
	await done(combat);

	await CombatFlow.declare(a, { main: [3, 1], extra: 1, pool: 5, celerity: 0 });

	assert.deepEqual(CombatFlow.entry(a).actions.map(action => [action.id, action.state, action.dice]),
		[["main-1", "done", 3], ["main-2", "planned", 1], ["extra-1", "planned", null]]);
});
