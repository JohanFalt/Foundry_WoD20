/**
 * A small stand-in for Foundry's Combat and Combatant: flags, dotted updates, turns
 * sorted by initiative and the combatant hooks. Call after installFoundryEnv().
 */

function setPath(target, path, value) {
	const keys = path.split(".");
	const last = keys.pop();
	const parent = keys.reduce((object, key) => object[key] ??= {}, target);
	parent[last] = value === undefined ? value : structuredClone(value);
}

export function fakeCombat(members, flags = {}) {
	const listeners = new Map();
	globalThis.Hooks = {
		on: (name, callback) => listeners.set(name, [...(listeners.get(name) ?? []), callback]),
		once() {},
		call() {},
		callAll: (name, ...args) => (listeners.get(name) ?? []).forEach(callback => callback(...args))
	};

	const combat = {
		id: "combat",
		round: 0,
		turn: null,
		flags: { worldofdarkness: { combat: { ...flags } } },
		get started() { return this.round > 0; },
		get combatant() { return this.turn === null ? null : this.turns[this.turn] ?? null; },
		get turns() {
			const value = combatant => Number.isFinite(combatant.initiative) ? combatant.initiative : -Infinity;
			return [...this.combatants.values()].sort((a, b) => (value(b) - value(a)) || (a.id > b.id ? 1 : -1));
		},
		getFlag(scope, key) { return structuredClone(this.flags[scope]?.[key]); },
		getTimeDelta: () => 0,
		async update(changes) {
			for (const [path, value] of Object.entries(changes)) setPath(this, path, value);
		},
		async updateEmbeddedDocuments(type, updates, options = {}) {
			for (const { _id, ...changes } of updates) await this.combatants.get(_id).update(changes, options);
		}
	};

	combat.combatants = new Map(members.map(member => {
		const combatant = {
			id: member.id,
			name: member.id,
			parent: combat,
			initiative: member.initiative ?? null,
			isOwner: true,
			isDefeated: false,
			actor: { system: {
				initiative: { total: member.rating ?? 5 },
				attributes: { wits: { total: member.wits ?? 2 }, dexterity: { total: member.dexterity ?? 2 } },
				settings: { variant: "" }
			} },
			flags: {},
			getFlag(scope, key) { return structuredClone(this.flags[scope]?.[key]); },
			async update(changes, options = {}) {
				for (const [path, value] of Object.entries(changes)) setPath(this, path, value);
				Hooks.callAll("updateCombatant", this, changes, options);
			}
		};
		return [member.id, combatant];
	}));

	return combat;
}
