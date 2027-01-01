import test from "node:test";
import assert from "node:assert/strict";
import { RULE_SETS, getRuleSet } from "../module/scripts/combat/rule-sets.js";
import { initiativeSortValue, displayInitiative, currentEntry, nextSlot, lastDoneSlot } from "../module/scripts/combat/turn-order.js";
import { buildActions, validateSplit, actionModifiers, applyToRoll } from "../module/scripts/combat/action-economy.js";

const twentieth = getRuleSet("20th");
const darkAges = getRuleSet("da20");

/** A combatant as nextSlot reads it, with a number of ordinary and extra actions. */
function combatant(id, initiative, { main = 1, extra = 0, delayed = false, defeated = false } = {}) {
    return { id, initiative, delayed, defeated, actions: buildActions({ main: Array(main).fill(null), extra }) };
}

/** Plays the turn to its end and returns who acted, in order. */
function play(...combatants) {
    const order = [];

    for (let seq = 1; seq < 30; seq++) {
        const slot = nextSlot({ combatants });
        if (!slot) return order;

        const acting = combatants.find(c => c.id === slot.combatantId);
        const action = acting.actions.find(a => a.id === slot.actionId);
        action.state = "done";
        action.seq = seq;
        acting.delayed = false;
        order.push(slot.combatantId);
    }

    throw new Error("the turn never ends");
}

/** An entry with a declaration for the current round. */
function declared({ main, extra = 0, pool = null, celerity = 0 }) {
    return currentEntry({ round: 1, pool, celerity, actions: buildActions({ main, extra, pool }) }, 1);
}

test("an unknown or empty rule set id is read as 20th Anniversary", () => {
    for (const id of [undefined, "", "v5", "toString"]) {
        assert.equal(getRuleSet(id), RULE_SETS["20th"], String(id));
    }
    assert.equal(getRuleSet("da20"), RULE_SETS.da20);
});

test("equal results are ordered by rating and shown as the same number", () => {
    const high = initiativeSortValue({ result: 14, rating: 7 });
    const low = initiativeSortValue({ result: 14, rating: 5 });

    assert.ok(high > low);
    assert.deepEqual([displayInitiative(high), displayInitiative(low)], [14, 14]);
});

test("equal ratings are ordered by Wits before Dexterity", () => {
    const wits = initiativeSortValue({ result: 10, rating: 6, wits: 3, dexterity: 3 });
    const dexterity = initiativeSortValue({ result: 10, rating: 6, wits: 2, dexterity: 4 });

    assert.ok(wits > dexterity);
});

test("a tiebreak never passes a higher rating, and a negative rating does not change the number", () => {
    assert.ok(initiativeSortValue({ result: 10, rating: 6 }) > initiativeSortValue({ result: 10, rating: 5, wits: 10, dexterity: 10 }));
    assert.equal(displayInitiative(initiativeSortValue({ result: 2, rating: -3 })), 2);
    assert.equal(initiativeSortValue({ result: 4, rating: 4, wits: 9, dexterity: 9, spirit: true }), 4.04);
    assert.equal(displayInitiative(null), null);
});

test("without a flag there is one planned ordinary action", () => {
    assert.deepEqual(currentEntry(undefined, 2).actions, [{ id: "main-1", slot: "main", dice: null, state: "planned", seq: 0 }]);
});

test("a declaration from an earlier round is empty, but the ratings remain", () => {
    const flag = { round: 1, rating: 7, wits: 3, dexterity: 4, delayed: true, pool: 6, celerity: 2,
        actions: buildActions({ main: [3, 3], pool: 6 }) };

    const entry = currentEntry(flag, 2);

    assert.deepEqual([entry.rating, entry.wits, entry.dexterity], [7, 3, 4]);
    assert.deepEqual([entry.delayed, entry.pool, entry.celerity, entry.actions.length], [false, null, 0, 1]);
});

test("extra actions are taken one each in initiative order, after all first actions", () => {
    assert.deepEqual(play(combatant("a", 12, { extra: 2 }), combatant("b", 9, { extra: 1 })), ["a", "b", "a", "b", "a"]);
});

test("divided actions after the first are also taken last", () => {
    assert.deepEqual(play(combatant("a", 12, { main: 2 }), combatant("b", 9)), ["a", "b", "a"]);
});

test("the extra phase follows this turn's initiative", () => {
    const a = combatant("a", 14.03, { extra: 1 });
    const b = combatant("b", 9.08, { extra: 1 });

    assert.deepEqual(play(b, a), ["a", "b", "a", "b"]);
});

test("a delayed combatant who steps in is followed by the one interrupted", () => {
    const a = combatant("a", 12, { delayed: true });
    const b = combatant("b", 9);
    assert.equal(nextSlot({ combatants: [a, b] }).combatantId, "b");

    a.delayed = false;
    assert.equal(nextSlot({ combatants: [a, b] }).combatantId, "a");

    a.actions[0].state = "done";
    assert.equal(nextSlot({ combatants: [a, b] }).combatantId, "b");
});

test("when only delayed combatants are left they act before the extra actions", () => {
    const order = play(combatant("a", 12, { delayed: true }), combatant("b", 9, { extra: 1 }));

    assert.deepEqual(order, ["b", "a", "b"]);
});

test("an action ticked off on someone else's turn, or a defeated combatant, is skipped", () => {
    const a = combatant("a", 12);
    a.actions[0].state = "done";

    assert.equal(nextSlot({ combatants: [a, combatant("b", 9, { defeated: true }), combatant("c", 3)] }).combatantId, "c");
});

test("going back starts with the action finished last", () => {
    const a = combatant("a", 12, { extra: 1 });
    const b = combatant("b", 9);
    assert.equal(lastDoneSlot({ combatants: [a, b] }), null);

    play(a, b);

    assert.deepEqual(lastDoneSlot({ combatants: [a, b] }), { phase: "extra", combatantId: "a", actionId: "extra-1" });
    a.actions[1].state = "planned";
    assert.deepEqual(lastDoneSlot({ combatants: [a, b] }), { phase: "act", combatantId: "b", actionId: "main-1" });
});

test("declaring again keeps what has been done", () => {
    const existing = buildActions({});
    existing[0] = { ...existing[0], state: "done", seq: 3 };

    const actions = buildActions({ main: [null, null], extra: 1, existing });

    assert.deepEqual(actions.map(a => [a.id, a.state, a.seq]),
        [["main-1", "done", 3], ["main-2", "planned", 0], ["extra-1", "planned", 0]]);
});

test("a divided pool warns when overspent or when an action has no dice", () => {
    assert.deepEqual(validateSplit({ pool: 5, dice: [3, 2] }), { valid: true, remaining: 0, warnings: [] });
    assert.deepEqual(validateSplit({ pool: 5, dice: [3, 3] }), { valid: false, remaining: -1, warnings: ["overspent"] });
    assert.deepEqual(validateSplit({ pool: 5, dice: [5, 0] }).warnings, ["nodice"]);
});

test("divided dice replace the pool and are not reduced by the wound penalty again", () => {
    const entry = declared({ main: [3, 4], pool: 7 });
    const roll = { numDices: 7, difficulty: 6, woundpenalty: -1 };

    applyToRoll(roll, actionModifiers(twentieth, entry, "main-1"));

    assert.deepEqual(roll, { numDices: 3, difficulty: 6, woundpenalty: 0 });
});

test("a single action, an extra action and a roll without an action are unchanged", () => {
    const entry = declared({ main: [null], extra: 1 });

    for (const ruleSet of [twentieth, darkAges]) {
        assert.equal(actionModifiers(ruleSet, entry, "main-1"), null);
        assert.equal(actionModifiers(ruleSet, entry, "extra-1"), null);
        assert.equal(actionModifiers(ruleSet, entry, "none"), null);
    }

    const damage = { numDices: 8, difficulty: 6, woundpenalty: -1 };
    assert.deepEqual(applyToRoll(damage, null), []);
    assert.deepEqual(damage, { numDices: 8, difficulty: 6, woundpenalty: -1 });
});

/** Difficulty, dice and warnings for every ordinary action of a Dark Ages declaration. */
function penalties(count, celerity = 0) {
    const entry = declared({ main: Array(count).fill(null), celerity });

    return entry.actions.map(action => {
        const roll = { numDices: 8, difficulty: "6", woundpenalty: -1 };
        const warnings = applyToRoll(roll, actionModifiers(darkAges, entry, action.id));
        assert.equal(roll.woundpenalty, -1);
        return [roll.numDices, roll.difficulty, warnings.length];
    });
}

test("Dark Ages adds a growing penalty from the first action and warns at difficulty 10", () => {
    assert.deepEqual(penalties(4), [[7, 7, 0], [6, 8, 0], [5, 9, 0], [4, 10, 1]]);
});

test("Celerity cancels the difficulty increase but not the lost dice", () => {
    assert.deepEqual(penalties(4, 3), [[7, 6, 0], [6, 6, 0], [5, 6, 0], [4, 7, 0]]);
});
