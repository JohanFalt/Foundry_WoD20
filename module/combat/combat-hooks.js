import CombatFlow from "../scripts/combat/combat-flow.js";

/** One client, the active GM, moves the turn marker after a change. */
export function registerCombatHooks() {
	const follow = (combatant, options) => {
		if (game.users.activeGM?.isSelf) CombatFlow.advance(combatant.parent, options);
	};

	Hooks.once("ready", async () => {
		if (!game.users.activeGM?.isSelf) return;

		for (const combat of game.combats) await CombatFlow.adopt(combat);
	});

	Hooks.on("updateCombatant",(combatant, changes, options) => {
		// A new turn writes the turn marker itself.
		if (options.wodNewTurn) return;

		follow(combatant, options.wodActNow ? { interrupting: combatant.id } : {});
	});
	Hooks.on("createCombatant", combatant => follow(combatant));
	Hooks.on("deleteCombatant", combatant => follow(combatant));
}
