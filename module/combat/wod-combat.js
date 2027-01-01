import CombatFlow from "../scripts/combat/combat-flow.js";

/** The encounter used when the world runs World of Darkness combat. */
export default class WoDCombat extends foundry.documents.Combat {
	/** @override */
	async startCombat() {
		this._playCombatSound("startEncounter");
		await CombatFlow.start(this);
		await foundry.documents.ActiveEffect.registry.refresh("combatStart", { combat: this });
		return this;
	}

	/** @override */
	async rollInitiative(ids) {
		await CombatFlow.rollInitiative(this, ids);
		return this;
	}

	/** Ends the action of whoever is up. The next turn only starts when the GM asks for it. */
	async nextTurn() {
		if (!this.started) return this.startCombat();

		if (CombatFlow.phase(this) === "initiative") {
			await CombatFlow.beginActing(this);
		}
		else if (this.combatant) {
			if (this.combatant.isOwner) await CombatFlow.endSlot(this.combatant);
		}
		else {
			await CombatFlow.newTurn(this);
		}
		return this;
	}

	/** @override */
	async previousTurn() {
		await CombatFlow.stepBack(this);
		return this;
	}

	/** @override */
	async nextRound() {
		if (!this.started) return this.startCombat();
		await CombatFlow.newTurn(this);
		return this;
	}

	/** @override */
	async previousRound() {
		await super.previousRound();
		if (this.started) {
			await this.update({ "flags.worldofdarkness.combat.phase": "act", "flags.worldofdarkness.combat.slot": null });
			await CombatFlow.advance(this);
		}
		return this;
	}
}
