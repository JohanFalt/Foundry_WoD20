/**
 * Rules for several actions in one turn, one set per combat. Code outside this file
 * must ask for what a set does (multipleActions), never which set it is.
 *
 * split: the smallest dice pool is divided between the actions.
 *        V20 p. 248, W20 p. 233, M20 p. 388, C20 p. 244, Wr20 p. 100
 * penalty: action n gets -n dice and +n difficulty. V20DA p. 322, p. 346
 */
export const RULE_SETS = Object.freeze({
	"20th": Object.freeze({
		id: "20th",
		label: "wod.combat.tracker.rules.20th",
		multipleActions: "split"
	}),
	"da20": Object.freeze({
		id: "da20",
		label: "wod.combat.tracker.rules.da20",
		multipleActions: "penalty"
	})
});

/**
 * @param {string} [id]
 * @returns {object} The rule set, 20th Anniversary for an unknown or empty id
 */
export function getRuleSet(id) {
	return Object.hasOwn(RULE_SETS, id) ? RULE_SETS[id] : RULE_SETS["20th"];
}
