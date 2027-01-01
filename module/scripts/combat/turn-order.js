/**
 * Initiative values and the order of actions in a turn (a Foundry round).
 *
 * A "state" is { combatants: [{ id, initiative, defeated, delayed, actions }] },
 * with delayed and actions as returned by currentEntry().
 */

/**
 * The stored initiative. Ties are decided by rating, then Wits, then Dexterity (M20 p. 400).
 *
 * @param {object} values
 * @param {number} values.result - Die plus rating, or the rating alone without dice
 * @param {number} values.rating
 * @param {number} [values.wits]
 * @param {number} [values.dexterity]
 * @param {boolean} [values.spirit] - Spirits roll with Willpower and have no tiebreak
 * @returns {number}
 */
export function initiativeSortValue({ result, rating, wits = 0, dexterity = 0, spirit = false }) {
	const tiebreak = spirit ? 0 : Number(wits) + Number(dexterity) / 100;
	const value = Number(result) + Math.max(Number(rating), 0) / 100 + tiebreak / 10000;

	return Math.round(value * 1000000) / 1000000;
}

/**
 * @param {number|null|undefined} value - A stored initiative
 * @returns {number|null} The number shown to the players
 */
export function displayInitiative(value) {
	return Number.isFinite(value) ? Math.floor(value) : null;
}

/** A combatant that has declared nothing has one ordinary action. */
function defaultAction() {
	return { id: "main-1", slot: "main", dice: null, state: "planned", seq: 0 };
}

/**
 * What a combatant's flag means in a round. A declaration from another round counts as
 * empty, but the ratings belong to the initiative roll and are kept.
 *
 * @param {object|null|undefined} flag - flags.worldofdarkness.combat of the combatant
 * @param {number} round
 * @returns {object}
 */
export function currentEntry(flag, round) {
	const current = flag?.round === round ? flag : null;
	const actions = current?.actions?.length ? current.actions.map(action => ({ ...action })) : [defaultAction()];

	return {
		round,
		rating: flag?.rating ?? null,
		wits: flag?.wits ?? null,
		dexterity: flag?.dexterity ?? null,
		delayed: current?.delayed ?? false,
		pool: current?.pool ?? null,
		celerity: current?.celerity ?? 0,
		actions
	};
}

/** The first ordinary action is played in the act phase, everything else in the extra phase. */
function firstAction(combatant) {
	return combatant.actions.find(action => action.slot === "main");
}

/** Highest initiative first, equal values in the order Foundry uses. */
function byInitiative(a, b) {
	const ia = Number.isFinite(a.initiative) ? a.initiative : -Infinity;
	const ib = Number.isFinite(b.initiative) ? b.initiative : -Infinity;

	if (ia !== ib) {
		return ib > ia ? 1 : -1;
	}

	return a.id > b.id ? 1 : -1;
}

/**
 * Who acts now. Extra and divided actions come last in the turn (V20DA p. 343), one
 * each in initiative order until none are left (W20 p. 266).
 *
 * @param {object} state
 * @returns {{phase: "act"|"extra", combatantId: string, actionId: string}|null} null when the turn is over
 */
export function nextSlot(state) {
	const active = state.combatants.filter(combatant => !combatant.defeated);

	const waiting = active.filter(combatant => {
		const action = firstAction(combatant);
		return action && action.state !== "done";
	});

	if (waiting.length) {
		// Delayed combatants act when only they are left.
		const ready = waiting.filter(combatant => !combatant.delayed);
		const [next] = (ready.length ? ready : waiting).sort(byInitiative);

		return { phase: "act", combatantId: next.id, actionId: firstAction(next).id };
	}

	const extra = active.map(combatant => {
		const others = combatant.actions.filter(action => action !== firstAction(combatant));

		return {
			combatant,
			action: others.find(action => action.state !== "done"),
			done: others.filter(action => action.state === "done").length
		};
	}).filter(entry => entry.action);

	if (!extra.length) {
		return null;
	}

	const [next] = extra.sort((a, b) => (a.done - b.done) || byInitiative(a.combatant, b.combatant));

	return { phase: "extra", combatantId: next.combatant.id, actionId: next.action.id };
}

/**
 * The action finished last in the turn, for going back one step.
 *
 * @param {object} state
 * @returns {{phase: "act"|"extra", combatantId: string, actionId: string}|null}
 */
export function lastDoneSlot(state) {
	let last = null;

	for (const combatant of state.combatants) {
		for (const action of combatant.actions) {
			if (action.state === "done" && (!last || action.seq > last.seq)) {
				last = {
					seq: action.seq,
					phase: action === firstAction(combatant) ? "act" : "extra",
					combatantId: combatant.id,
					actionId: action.id
				};
			}
		}
	}

	if (!last) {
		return null;
	}

	const { seq, ...slot } = last;
	return slot;
}
