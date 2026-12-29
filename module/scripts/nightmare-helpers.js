/**
 * Changeling Nightmare dice (C20 p. 194, 274-275).
 */
import { GetDiceColors } from "./roll-dice.js";
import { effectiveTemporary } from "./advantage-capacity.js";

/** Extra Nightmare dice a player takes to lower the difficulty of a cantrip. */
export const SHIFTED_NIGHTMARE_DICE = 3;

/**
 * The temporary Nightmare of an actor. A PC keeps it as an Advantage item, a legacy actor on its system data.
 * @param {Actor} [actor]
 * @returns {number} 0 when there is no actor or no Nightmare
 */
export function getNightmare(actor) {
	const trait = actor?.type === "PC" ? actor.api?.getAdvantage("nightmare")?.system : actor?.system?.advantages?.nightmare;

	return Math.max(0, effectiveTemporary(actor, trait));
}

/**
 * How many dice in a pool are Nightmare dice. They replace ordinary dice, so never more than the pool.
 * @param {object} options
 * @param {number} options.nightmare - Temporary Nightmare
 * @param {number} options.pool - Dice in the pool, wound penalty included
 * @param {boolean} [options.isShifted] - Three more were taken to lower a cantrip's difficulty
 * @returns {number}
 */
export function countNightmareDice({ nightmare, pool, isShifted = false }) {
	const wanted = nightmare + (isShifted ? SHIFTED_NIGHTMARE_DICE : 0);

	return Math.max(0, Math.min(wanted, pool));
}

/**
 * What a roll dialog shows about the Nightmare dice of its pool.
 * @param {Actor} actor
 * @param {number} pool - Dice in the pool, wound penalty included
 * @param {number} count - How many of them are Nightmare dice
 * @returns {object|undefined} undefined when there are no Nightmare dice
 */
export function getNightmarePreview(actor, pool, count) {
	if (count <= 0) {
		return undefined;
	}

	const colors = GetDiceColors(actor);

	return {
		count,
		total: pool,
		text: game.i18n.format("wod.dialog.power.nightmarepool", { count, total: pool }),
		dices: Array.from({ length: pool }, (_, index) => ({ value: "", color: index < count ? colors.special : colors.base })),
		actorType: actor.type,
		variantsheet: actor.system.settings?.variantsheet ?? ""
	};
}
