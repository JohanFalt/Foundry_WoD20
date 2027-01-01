/**
 * What is being declared but not yet sent. The tracker is redrawn whenever someone else
 * acts, so this cannot live in the DOM. Shared by the sidebar tab and the popout.
 */

const drafts = new Map();
const MAX_ACTIONS = 10;

export const draftKey = (combat, combatant) => `${combat.id}.${combatant.id}.${combat.round}`;

/** @param {object} entry - From currentEntry() */
export function createDraft(entry) {
	const main = entry.actions.filter(action => action.slot === "main");

	return {
		main: main.map(action => action.dice ?? 1),
		extra: entry.actions.length - main.length,
		pool: entry.pool,
		celerity: entry.celerity
	};
}

export function getDraft(key, entry) {
	const held = drafts.get(key);

	// An untouched draft follows the entry, which someone else may have changed.
	if (held && JSON.stringify(held.draft) !== held.base) return held.draft;

	const draft = createDraft(entry);
	drafts.set(key, { draft, base: JSON.stringify(draft) });
	return draft;
}

/** Whether declaring the draft would change anything. */
export function hasChanges(draft, entry, split) {
	return JSON.stringify(toDeclaration(draft, split)) !== JSON.stringify(toDeclaration(createDraft(entry), split));
}

export function clearDraft(key) {
	drafts.delete(key);
}

/** A starting point: the pool as evenly divided as it goes, the first actions get the rest. */
function divide(draft) {
	if (draft.pool === null) return;

	const share = Math.floor(draft.pool / draft.main.length);
	const rest = draft.pool % draft.main.length;
	draft.main = draft.main.map((dice, index) => share + (index < rest ? 1 : 0));
}

export function setPool(draft, pool) {
	draft.pool = pool > 0 ? pool : null;
	divide(draft);
}

/**
 * One click on [-] or [+].
 *
 * @param {object} draft - Changed in place
 * @param {"main"|"extra"|"celerity"|"dice"} field
 * @param {number} delta
 * @param {number} [index] - Which action's dice
 */
export function stepDraft(draft, field, delta, index = 0) {
	if (field === "main") {
		const count = Math.min(MAX_ACTIONS, Math.max(1, draft.main.length + delta));
		draft.main = Array.from({ length: count }, (value, position) => draft.main[position] ?? 1);
		divide(draft);
	}
	else if (field === "dice") {
		draft.main[index] = Math.max(0, draft.main[index] + delta);
	}
	else {
		draft[field] = Math.min(MAX_ACTIONS, Math.max(0, draft[field] + delta));
	}
}

/**
 * @param {object} draft
 * @param {boolean} split - The rule set divides a pool
 * @returns {{main: (number|null)[], extra: number, pool: number|null, celerity: number}}
 */
export function toDeclaration(draft, split) {
	const divided = split && draft.main.length > 1 && draft.pool !== null;

	return {
		main: draft.main.map(dice => divided ? dice : null),
		extra: draft.extra,
		pool: divided ? draft.pool : null,
		celerity: split ? 0 : draft.celerity
	};
}
