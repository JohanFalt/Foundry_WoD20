/**
 * Ties the roll dialogs to the actions declared in the combat tracker: which actions a
 * roll can be made with, and what the chosen one does to the roll.
 */

import CombatFlow from "./combat-flow.js";
import { actionModifiers, applyToRoll } from "./action-economy.js";

/** These rolls follow from an action and never are one. */
const NO_ACTION = Object.freeze(["damage", "soak", "initiative"]);

function localize(key, data) {
	return data ? game.i18n.format(`wod.combat.tracker.roll.${key}`, data) : game.i18n.localize(`wod.combat.tracker.roll.${key}`);
}

/** The number of an action among the actions of its own kind, counted from 1. */
function numberOf(entry, action) {
	return entry.actions.filter(other => other.slot === action.slot).indexOf(action) + 1;
}

function choiceLabel(current, action) {
	const number = numberOf(current.entry, action);
	if (action.slot === "extra") return game.i18n.format("wod.combat.tracker.action.extra", { number });

	const modifiers = actionModifiers(current.ruleSet, current.entry, action.id);
	if (!modifiers) return game.i18n.format("wod.combat.tracker.action.main", { number });

	if (modifiers.setDice !== null) {
		return localize("actiondice", { number, total: modifiers.total, dice: modifiers.setDice });
	}

	return localize("actionpenalty", { number, total: modifiers.total, dice: -modifiers.diceModifier, difficulty: modifiers.difficultyModifier });
}

/**
 * What the tracker calls an action: what it was used for, to those who may observe the
 * combatant, and otherwise its number.
 *
 * @param {Combatant} combatant
 * @param {object} action
 * @param {number} number - Counted among the actions of its own kind
 */
export function actionName(combatant, action, number) {
	const observes = game.user.isGM || Boolean(combatant.actor?.testUserPermission(game.user, "OBSERVER"));

	return action.label && observes
		? action.label
		: game.i18n.format(`wod.combat.tracker.action.${action.slot}`, { number });
}

/**
 * The row of a roll dialog, or null when the actor is not in a started World of Darkness combat.
 *
 * @param {Actor} actor
 * @param {string} [selected] - The choice made in the dialog, undefined before it has been made
 * @param {object} [options]
 * @param {boolean} [options.preselect] - Choose the next action when the actor is up
 * @returns {{choices: object, selected: string}|null}
 */
export function combatActionRow(actor, selected, { preselect = true } = {}) {
	const current = CombatFlow.currentAction(actor);
	if (!current) return null;

	const choices = { "": localize("none") };
	const left = current.entry.actions.filter(action => action.state !== "done");
	for (const action of left) {
		choices[action.id] = choiceLabel(current, action);
	}

	// A choice that has been used since it was made is chosen anew.
	if (selected === undefined || !(selected in choices)) {
		selected = "";

		if (preselect && current.isUp) {
			selected = (left.find(action => action.id === current.slotActionId) ?? left[0])?.id ?? "";
		}
	}

	return { choices, selected };
}

/**
 * Changes a roll according to the chosen action, without touching the encounter.
 *
 * @param {Actor} actor
 * @param {string} actionId
 * @param {{numDices: number, difficulty: number|string, woundpenalty: number}} roll - Changed in place
 * @returns {{current: object, action: object, modifiers: object|null, warnings: string[]}|null}
 */
export function applyActionToRoll(actor, actionId, roll) {
	const current = actionId ? CombatFlow.currentAction(actor) : null;
	const action = current?.entry.actions.find(entry => entry.id === actionId);
	if (!action) return null;

	const modifiers = actionModifiers(current.ruleSet, current.entry, actionId);

	return { current, action, modifiers, warnings: applyToRoll(roll, modifiers) };
}

/**
 * Applies diceRoll.combatAction once, adds the line for the chat card and returns a
 * function that marks the action as used when the roll has been made.
 *
 * @param {DiceRollContainer} diceRoll - Changed in place
 * @returns {(() => Promise<void>)|null}
 */
export function useCombatAction(diceRoll) {
	const actionId = diceRoll.combatAction;
	diceRoll.combatAction = null;

	if (!actionId || NO_ACTION.includes(diceRoll.origin)) return null;

	const applied = applyActionToRoll(diceRoll.actor, actionId, diceRoll);
	if (!applied) return null;

	const { current, action, modifiers, warnings } = applied;

	if (action.slot === "extra") {
		diceRoll.extraInfo.push(localize("lineextra", { number: numberOf(current.entry, action) }));
	}
	else if (modifiers?.setDice !== undefined && modifiers.setDice !== null) {
		diceRoll.extraInfo.push(localize("linedice", { number: modifiers.number, total: modifiers.total, dice: modifiers.setDice }));
	}
	else if (modifiers) {
		diceRoll.extraInfo.push(localize("linepenalty", {
			number: modifiers.number, total: modifiers.total,
			dice: -modifiers.diceModifier, difficulty: modifiers.difficultyModifier
		}));
	}

	if (warnings.includes("difficulty")) {
		ui.notifications.warn(localize("toodifficult"));
	}

	return () => CombatFlow.finishAction(current.combatant, actionId, diceRoll.action);
}
