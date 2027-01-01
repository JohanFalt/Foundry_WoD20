/**
 * The only place that reads and writes the World of Darkness state of an encounter.
 * A turn in the books is a Foundry round.
 *
 * combat.flags.worldofdarkness.combat     { rules, initiativeMode, phase, slot }, written by the GM
 * combatant.flags.worldofdarkness.combat  see currentEntry(), written by the owner or the GM
 */

import { currentEntry, initiativeSortValue, lastDoneSlot, nextSlot } from "./turn-order.js";
import { buildActions } from "./action-economy.js";
import { getRuleSet } from "./rule-sets.js";

const SCOPE = "worldofdarkness";
const PATH = "flags.worldofdarkness.combat";
export const INITIATIVE_MODES = Object.freeze(["turn", "scene", "static"]);

let queue = Promise.resolve();

export default class CombatFlow {
	static flag(combat) {
		return combat?.getFlag(SCOPE, "combat") ?? {};
	}

	/** The world's settings, locked into the encounter when it starts. */
	static ruleSet(combat) {
		return getRuleSet(combat?.started ? this.flag(combat).rules : CONFIG.worldofdarkness.combatRules);
	}

	static initiativeMode(combat) {
		const mode = combat?.started ? this.flag(combat).initiativeMode : CONFIG.worldofdarkness.combatInitiative;
		return INITIATIVE_MODES.includes(mode) ? mode : "turn";
	}

	static phase(combat) {
		return this.flag(combat).phase ?? "act";
	}

	static entry(combatant, round = combatant.parent.round) {
		return currentEntry(combatant.getFlag(SCOPE, "combat"), round);
	}

	static state(combat, round = combat.round) {
		return {
			combatants: combat.turns.map(combatant => ({
				...this.entry(combatant, round),
				id: combatant.id,
				initiative: combatant.initiative,
				defeated: combatant.isDefeated
			}))
		};
	}

	static async start(combat) {
		const rules = this.ruleSet(combat).id;
		const initiativeMode = this.initiativeMode(combat);
		const updateData = {
			round: 1,
			turn: null,
			[`${PATH}.rules`]: rules,
			[`${PATH}.initiativeMode`]: initiativeMode,
			[`${PATH}.phase`]: "initiative",
			[`${PATH}.slot`]: null
		};
		// Nobody is up while initiative is rolled. The turn events follow with the first action.
		const options = { turnEvents: false };

		if (initiativeMode === "static") {
			await this.rollInitiative(combat, combat.turns.map(combatant => combatant.id), { mode: "static", options: { wodNewTurn: true } });
			Object.assign(updateData, this.#slotData(combat, nextSlot(this.state(combat, 1))), { [`${PATH}.phase`]: "act" });
			delete options.turnEvents;
		}

		Hooks.callAll("combatStart", combat, updateData);
		await combat.update(updateData, options);
	}

	/**
	 * Takes over an encounter that was started with Foundry's own tracker. Everyone above
	 * the turn marker has already acted this turn.
	 */
	static async adopt(combat) {
		if (!combat.started || this.flag(combat).rules) return;

		const current = combat.combatant;
		const acted = current ? combat.turns.slice(0, combat.turn) : [];
		const updates = acted.map((combatant, index) => ({
			_id: combatant.id,
			[`${PATH}.round`]: combat.round,
			[`${PATH}.actions`]: this.entry(combatant).actions.map(action => ({ ...action, state: "done", seq: index + 1 }))
		}));

		// The combatant hooks would move the turn marker before it has been written.
		if (updates.length) await combat.updateEmbeddedDocuments("Combatant", updates, { turnEvents: false, wodNewTurn: true });

		await combat.update({
			[`${PATH}.rules`]: getRuleSet(CONFIG.worldofdarkness.combatRules).id,
			[`${PATH}.initiativeMode`]: CONFIG.worldofdarkness.combatInitiative ?? "turn",
			[`${PATH}.phase`]: "act",
			[`${PATH}.slot`]: current ? { combatantId: current.id, actionId: "main-1" } : null
		}, { turnEvents: false });

		await this.advance(combat);
	}

	/** Leaves the initiative phase. */
	static async beginActing(combat) {
		if (!game.user.isGM) return;

		if (combat.turns.some(combatant => !combatant.isDefeated && !Number.isFinite(combatant.initiative))) {
			ui.notifications.warn(game.i18n.localize("wod.combat.tracker.missinginitiative"));
		}

		const slot = nextSlot(this.state(combat));
		await combat.update({ ...this.#slotData(combat, slot), [`${PATH}.phase`]: slot?.phase ?? "act" });
	}

	/** Starts the next turn. It never happens by itself. */
	static async newTurn(combat) {
		if (!game.user.isGM) return;

		const mode = this.initiativeMode(combat);
		const round = combat.round + 1;
		const updateData = { round, turn: null, [`${PATH}.phase`]: "initiative", [`${PATH}.slot`]: null };
		const options = { direction: 1, worldTime: { delta: combat.getTimeDelta(combat.round, combat.turn, round, null) } };

		if (mode === "turn") {
			const reset = combat.turns.map(combatant => ({ _id: combatant.id, initiative: null }));
			await combat.updateEmbeddedDocuments("Combatant", reset, { turnEvents: false, wodNewTurn: true });
			options.turnEvents = false;
		}
		else {
			if (mode === "static") {
				await this.rollInitiative(combat, combat.turns.map(combatant => combatant.id), { mode, options: { wodNewTurn: true } });
			}

			const slot = nextSlot(this.state(combat, round));
			Object.assign(updateData, this.#slotData(combat, slot), { [`${PATH}.phase`]: slot?.phase ?? "act" });
		}

		Hooks.callAll("combatRound", combat, updateData, options);
		await combat.update(updateData, options);
	}

	/**
	 * Makes the turn marker follow the declared actions. Safe to call after any change:
	 * whoever is up stays up until that action is done, delayed, defeated or gone.
	 *
	 * @param {Combat} combat
	 * @param {object} [options]
	 * @param {string} [options.interrupting] - A combatant that stops delaying and acts now
	 */
	static advance(combat, options = {}) {
		queue = queue.then(() => this.#advance(combat, options)).catch(error => console.error(error));
		return queue;
	}

	static async #advance(combat, { interrupting } = {}) {
		if (!combat?.started || this.phase(combat) === "initiative") return;

		const state = this.state(combat);
		const flag = this.flag(combat);
		const open = slot => {
			const combatant = state.combatants.find(entry => entry.id === slot?.combatantId);
			const action = combatant?.actions.find(entry => entry.id === slot.actionId);
			return Boolean(action && action.state !== "done" && !combatant.defeated);
		};

		let slot = null;
		const interrupter = state.combatants.find(entry => entry.id === interrupting);
		const first = interrupter?.actions.find(action => action.slot === "main");

		if (first && first.state !== "done" && !interrupter.defeated) {
			slot = { phase: "act", combatantId: interrupter.id, actionId: first.id };
		}
		else if (open(flag.slot) && !state.combatants.find(entry => entry.id === flag.slot.combatantId).delayed) {
			slot = { ...flag.slot, phase: this.phase(combat) };
		}
		else {
			slot = nextSlot(state);
		}

		const data = this.#slotData(combat, slot);
		const phase = slot?.phase ?? this.phase(combat);

		const unchanged = data.turn === combat.turn
			&& phase === flag.phase
			&& data[`${PATH}.slot`]?.combatantId === flag.slot?.combatantId
			&& data[`${PATH}.slot`]?.actionId === flag.slot?.actionId;
		if (unchanged) return;

		await combat.update({ ...data, [`${PATH}.phase`]: phase }, { direction: (data.turn ?? 0) < (combat.turn ?? 0) ? -1 : 1 });
	}

	static #slotData(combat, slot) {
		const index = slot ? combat.turns.findIndex(combatant => combatant.id === slot.combatantId) : -1;

		return {
			turn: index < 0 ? null : index,
			[`${PATH}.slot`]: index < 0 ? null : { combatantId: slot.combatantId, actionId: slot.actionId }
		};
	}

	/**
	 * The actor's place in the running World of Darkness combat, or null.
	 *
	 * @param {Actor} actor
	 */
	static currentAction(actor) {
		if (CONFIG.worldofdarkness.combatMode !== "wod" || !actor) return null;

		const combat = game.combat;
		if (!combat?.started) return null;

		// A copy of an unlinked token is told apart by its token, everyone else by the actor.
		const matches = combat.turns.filter(combatant => actor.token
			? combatant.tokenId === actor.token.id
			: combatant.actorId === actor.id);
		const combatant = matches.find(entry => entry.id === combat.combatant?.id) ?? matches[0];
		if (!combatant?.isOwner) return null;

		const slot = this.flag(combat).slot;
		const isUp = combat.combatant?.id === combatant.id;

		return {
			combat,
			combatant,
			entry: this.entry(combatant),
			ruleSet: this.ruleSet(combat),
			isUp,
			slotActionId: isUp ? slot?.actionId ?? null : null
		};
	}

	/** Marks an action as used when its dice have been rolled. Never takes a mark back. */
	static async finishAction(combatant, actionId, label) {
		const action = this.entry(combatant).actions.find(entry => entry.id === actionId);
		if (action && action.state !== "done") await this.toggleAction(combatant, actionId, label);
	}

	/** The values an initiative roll is made from. */
	static initiativeValues(actor) {
		const system = actor?.system;

		return {
			rating: Number(system?.initiative?.total) || 0,
			wits: Number(system?.attributes?.wits?.total) || 0,
			dexterity: Number(system?.attributes?.dexterity?.total) || 0,
			spirit: system?.settings?.variant === "spirit" || actor?.type === "Spirit"
		};
	}

	/** The update of one combatant for a die result, 0 without dice. */
	static initiativeUpdate(combatant, die) {
		const values = this.initiativeValues(combatant.actor);

		return {
			_id: combatant.id,
			initiative: initiativeSortValue({ ...values, result: die + values.rating }),
			[`${PATH}.rating`]: values.rating,
			[`${PATH}.wits`]: values.wits,
			[`${PATH}.dexterity`]: values.dexterity
		};
	}

	static async rollInitiative(combat, ids, { mode = this.initiativeMode(combat), options = {} } = {}) {
		const updates = [];
		const messages = [];
		const flavorKey = "COMBAT.RollsInitiative";

		for (const id of typeof ids === "string" ? [ids] : ids) {
			const combatant = combat.combatants.get(id);
			if (!combatant?.isOwner) continue;

			if (mode === "static") {
				updates.push(this.initiativeUpdate(combatant, 0));
				continue;
			}

			const roll = new Roll(`1d10 + ${this.initiativeValues(combatant.actor).rating}`);
			await roll.evaluate();
			updates.push(this.initiativeUpdate(combatant, roll.dice[0].total));

			const chatData = await roll.toMessage({
				speaker: ChatMessage.getSpeaker({ actor: combatant.actor, token: combatant.token, alias: combatant.name }),
				flavor: game.i18n.format(flavorKey, { name: foundry.utils.escapeHTML(combatant.name) }),
				flags: { "core.initiativeRoll": true }
			}, { messageMode: combatant.hidden ? "gm" : undefined, create: false });
			if (messages.length) chatData.sound = null;
			messages.push(chatData);
		}

		if (updates.length) await combat.updateEmbeddedDocuments("Combatant", updates, { turnEvents: false, ...options });
		if (messages.length) await ChatMessage.create(messages);
	}

	/**
	 * Writes part of a combatant's entry. The first write of a turn stores the whole entry,
	 * so nothing from an earlier turn is left.
	 */
	static async #write(combatant, changes, options = {}) {
		const round = combatant.parent.round;
		const stored = combatant.getFlag(SCOPE, "combat");
		let data = changes;

		if (stored?.round !== round) {
			const { delayed, pool, celerity, actions } = currentEntry(stored, round);
			data = { round, delayed, pool, celerity, actions, ...changes };
		}

		await combatant.update(Object.fromEntries(Object.entries(data).map(([key, value]) => [`${PATH}.${key}`, value])), options);
	}

	static #nextSeq(combat) {
		const used = this.state(combat).combatants.flatMap(combatant => combatant.actions.map(action => action.seq));
		return Math.max(0, ...used) + 1;
	}

	/** Marks an action as used, or takes the mark back. The label says what it was used for. */
	static async toggleAction(combatant, actionId, label) {
		const actions = this.entry(combatant).actions;
		const action = actions.find(entry => entry.id === actionId);
		if (!action) return;

		const done = action.state !== "done";
		action.state = done ? "done" : "planned";
		action.seq = done ? this.#nextSeq(combatant.parent) : 0;

		if (done && label) action.label = label;
		else delete action.label;

		await this.#write(combatant, { actions, ...(done ? { delayed: false } : {}) });
	}

	/** Finishes the action the combatant is up with, otherwise the first one left. */
	static async endSlot(combatant) {
		const slot = this.flag(combatant.parent).slot;
		const actions = this.entry(combatant).actions;
		const action = actions.find(entry => entry.state !== "done" && slot?.combatantId === combatant.id && entry.id === slot.actionId)
			?? actions.find(entry => entry.state !== "done");

		if (action) await this.toggleAction(combatant, action.id);
	}

	static async declare(combatant, { main, extra, pool, celerity }) {
		const actions = buildActions({ main, extra, pool, existing: this.entry(combatant).actions });
		await this.#write(combatant, { actions, pool, celerity });
	}

	static async setDelayed(combatant, delayed) {
		// Someone who stops delaying acts at once, before whoever is up.
		const options = !delayed && this.entry(combatant).delayed ? { wodActNow: true } : {};
		await this.#write(combatant, { delayed }, options);
	}

	/** Takes back the action that was finished last in the turn. */
	static async stepBack(combat) {
		if (!game.user.isGM) return;

		const slot = lastDoneSlot(this.state(combat));
		const combatant = combat.combatants.get(slot?.combatantId);
		if (!combatant) return;

		await combat.update({ [`${PATH}.phase`]: slot.phase, [`${PATH}.slot`]: { combatantId: slot.combatantId, actionId: slot.actionId } });
		await this.toggleAction(combatant, slot.actionId);
		await this.advance(combat);
	}
}
