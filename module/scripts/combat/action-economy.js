/**
 * Declared actions and what they do to a roll. The tracker keeps count and warns,
 * it never stops anyone.
 */

/** From this difficulty an action cannot be part of several actions (V20DA p. 322). */
const IMPOSSIBLE_DIFFICULTY = 10;

/**
 * The action list of a declaration. Actions already rolled or done stay that way.
 *
 * @param {object} declaration
 * @param {(number|null)[]} [declaration.main] - One item per ordinary action, with its dice from a divided pool
 * @param {number} [declaration.extra] - Number of extra actions
 * @param {number|null} [declaration.pool] - The pool that is divided, null when no pool is divided
 * @param {object[]} [declaration.existing] - The combatant's current actions
 * @returns {object[]}
 */
export function buildActions({ main = [null], extra = 0, pool = null, existing = [] }) {
	const ordinary = main.length ? main : [null];
	const divided = pool !== null && ordinary.length > 1;

	const build = (slot, index, dice) => {
		const id = `${slot}-${index + 1}`;
		const previous = existing.find(action => action.id === id);

		const label = previous?.label ? { label: previous.label } : {};

		return { id, slot, dice, state: previous?.state ?? "planned", seq: previous?.seq ?? 0, ...label };
	};

	return [
		...ordinary.map((dice, index) => build("main", index, divided ? dice : null)),
		...Array.from({ length: Math.max(0, extra) }, (value, index) => build("extra", index, null))
	];
}

/**
 * A divided pool may not be overspent, and each action needs a die (W20 p. 233).
 *
 * @param {object} split
 * @param {number} split.pool - The smallest of the dice pools
 * @param {number[]} split.dice - Dice given to each action
 * @returns {{valid: boolean, remaining: number, warnings: ("overspent"|"nodice")[]}}
 */
export function validateSplit({ pool, dice }) {
	const remaining = pool - dice.reduce((sum, value) => sum + value, 0);
	const warnings = [];

	if (remaining < 0) {
		warnings.push("overspent");
	}

	if (dice.some(value => value < 1)) {
		warnings.push("nodice");
	}

	return { valid: !warnings.length, remaining, warnings };
}

/**
 * What one declared action changes. Extra actions and a single action change nothing.
 *
 * With a penalty rule set, active Celerity cancels that much of the difficulty
 * increase but none of the dice (V20DA p. 202).
 *
 * @param {object} ruleSet - From getRuleSet()
 * @param {object} entry - From currentEntry()
 * @param {string} actionId
 * @returns {{number: number, total: number, setDice: number|null, diceModifier: number, difficultyModifier: number}|null}
 */
export function actionModifiers(ruleSet, entry, actionId) {
	const ordinary = entry.actions.filter(action => action.slot === "main");
	const index = ordinary.findIndex(action => action.id === actionId);

	if (index < 0 || ordinary.length < 2) {
		return null;
	}

	const number = index + 1;
	const modifiers = { number, total: ordinary.length, setDice: null, diceModifier: 0, difficultyModifier: 0 };

	if (ruleSet.multipleActions === "penalty") {
		modifiers.diceModifier = -number;
		modifiers.difficultyModifier = Math.max(0, number - (entry.celerity ?? 0));
		return modifiers;
	}

	if (ordinary[index].dice === null) {
		return null;
	}

	modifiers.setDice = ordinary[index].dice;
	return modifiers;
}

/**
 * Changes a roll according to actionModifiers(). Dice from a divided pool are final,
 * so the wound penalty is not taken from them again.
 *
 * @param {{numDices: number, difficulty: number|string, woundpenalty: number}} roll - Changed in place
 * @param {object|null} modifiers
 * @returns {"difficulty"[]} Warnings
 */
export function applyToRoll(roll, modifiers) {
	if (!modifiers) {
		return [];
	}

	if (modifiers.setDice !== null) {
		roll.numDices = modifiers.setDice;
		roll.woundpenalty = 0;
		return [];
	}

	roll.numDices = Math.max(0, parseInt(roll.numDices) + modifiers.diceModifier);
	roll.difficulty = parseInt(roll.difficulty) + modifiers.difficultyModifier;

	return roll.difficulty >= IMPOSSIBLE_DIFFICULTY ? ["difficulty"] : [];
}
