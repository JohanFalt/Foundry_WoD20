import CombatFlow from "../scripts/combat/combat-flow.js";
import { actionName } from "../scripts/combat/roll-action.js";
import { actionModifiers, validateSplit } from "../scripts/combat/action-economy.js";
import { displayInitiative } from "../scripts/combat/turn-order.js";
import { clearDraft, draftKey, getDraft, hasChanges, setPool, stepDraft, toDeclaration } from "./declaration-draft.js";

const TEMPLATES = "systems/worldofdarkness/templates/combat";
const MAX_POOL = 30;

// One row is open at a time, in the sidebar and in the popout alike.
let expandedId = null;

/** The Combat Tracker tab when the world runs World of Darkness combat. */
export default class WoDCombatTracker extends foundry.applications.sidebar.tabs.CombatTracker {
	static DEFAULT_OPTIONS = {
		classes: ["wod-combat"],
		actions: {
			wodNoop: () => {},
			wodToggleRow: WoDCombatTracker.#onToggleRow,
			wodDraftStep: WoDCombatTracker.#onDraftStep,
			wodDeclare: WoDCombatTracker.#onDeclare,
			wodToggleAction: WoDCombatTracker.#onToggleAction,
			wodDelay: WoDCombatTracker.#onDelay,
			wodActNow: WoDCombatTracker.#onActNow,
			wodEndSlot: WoDCombatTracker.#onEndSlot
		}
	};

	static PARTS = {
		header: { template: `${TEMPLATES}/tracker-header.hbs` },
		tracker: { template: `${TEMPLATES}/tracker-list.hbs`, scrollable: [""] },
		footer: { template: `${TEMPLATES}/tracker-footer.hbs` }
	};

	/** @override */
	async _prepareCombatContext(context, options) {
		await super._prepareCombatContext(context, options);

		const combat = this.viewed;
		if (!combat) return;

		const phase = combat.started ? CombatFlow.phase(combat) : null;
		const current = combat.started && phase !== "initiative" ? combat.combatant : null;

		context.wod = {
			started: combat.started,
			phases: ["initiative", "act", "extra"].map(id => ({
				label: `wod.combat.tracker.phase.${id}`,
				active: id === phase
			})),
			turnOver: combat.started && phase !== "initiative" && !current,
			initiativePhase: phase === "initiative",
			canEnd: Boolean(current?.isOwner),
			canDelay: Boolean(current?.isOwner) && phase === "act" && !CombatFlow.entry(current).delayed
		};
	}

	/** @override */
	async _prepareTurnContext(combat, combatant, index) {
		const turn = await super._prepareTurnContext(combat, combatant, index);

		// The stored value carries the tie-break as decimals.
		turn.initiative = displayInitiative(turn.initiative);
		turn.hasDecimals = false;

		if (!combat.started) return turn;

		const entry = CombatFlow.entry(combatant);
		const flag = CombatFlow.flag(combat);
		let main = 0;
		let extra = 0;

		turn.wod = {
			delayed: entry.delayed,
			canControl: combatant.isOwner,
			expanded: combatant.isOwner && expandedId === combatant.id,
			dots: entry.actions.map(action => {
				const number = action.slot === "main" ? ++main : ++extra;
				const name = actionName(combatant, action, number);
				const done = action.state === "done";

				return {
					id: action.id,
					extra: action.slot === "extra",
					done,
					current: flag.slot?.combatantId === combatant.id && flag.slot?.actionId === action.id,
					label: `${name}: ${game.i18n.localize(`wod.combat.tracker.state.${done ? "done" : "left"}`)}`
				};
			})
		};

		if (turn.wod.expanded) turn.wod.panel = this.#preparePanel(combat, combatant, entry);

		return turn;
	}

	#preparePanel(combat, combatant, entry) {
		const rules = CombatFlow.ruleSet(combat);
		const split = rules.multipleActions === "split";
		const draft = getDraft(draftKey(combat, combatant), entry);
		const several = draft.main.length > 1;
		const ordinaryName = index => {
			const action = entry.actions.find(other => other.id === `main-${index + 1}`) ?? { slot: "main" };
			return actionName(combatant, action, index + 1);
		};
		const panel = {
			split,
			penalty: !split,
			count: draft.main.length,
			extra: draft.extra,
			celerity: draft.celerity,
			changed: hasChanges(draft, entry, split)
		};

		if (split && several) {
			panel.pool = draft.pool ?? "";
			panel.poolChoices = Object.fromEntries(Array.from({ length: MAX_POOL }, (value, i) => [i + 1, String(i + 1)]));

			if (draft.pool !== null) {
				const check = validateSplit({ pool: draft.pool, dice: draft.main });
				panel.dice = draft.main.map((dice, i) => ({ index: i, name: ordinaryName(i), dice }));
				panel.remaining = check.remaining;
				panel.warnings = check.warnings.map(warning => `wod.combat.tracker.warning.${warning}`);
			}
		}
		else if (!split && several) {
			const ordinary = draft.main.map((dice, i) => ({ id: `main-${i + 1}`, slot: "main" }));

			panel.penalties = ordinary.map(action => {
				const modifiers = actionModifiers(rules, { actions: ordinary, celerity: draft.celerity }, action.id);

				return game.i18n.format("wod.combat.tracker.penalty", {
					number: entry.actions.some(other => other.id === action.id && other.label)
						? ordinaryName(modifiers.number - 1)
						: modifiers.number,
					dice: -modifiers.diceModifier,
					difficulty: modifiers.difficultyModifier
				});
			});
		}

		return panel;
	}

	/** @override */
	_onChangeInput(event) {
		const input = event.target;
		const field = input.dataset.wod;
		if (field !== "pool") return super._onChangeInput(event);

		const combatant = this.#combatantFor(input);
		if (!combatant) return;

		setPool(getDraft(draftKey(this.viewed, combatant), CombatFlow.entry(combatant)), Number(input.value));
		return this.render({ parts: ["tracker"] });

	}

	/** @override */
	_onCombatantMouseDown(event, target) {
		if (event.target.closest(".wod-panel, .wod-dots")) return;
		return super._onCombatantMouseDown(event, target);
	}

	/** The combatant of the clicked row, if the user may change it. */
	#combatantFor(target) {
		const { combatantId } = target.closest("[data-combatant-id]")?.dataset ?? {};
		const combatant = this.viewed?.combatants.get(combatantId);
		return combatant?.isOwner ? combatant : null;
	}

	static #onToggleRow(event, target) {
		const combatant = this.#combatantFor(target);
		if (!combatant) return;

		expandedId = expandedId === combatant.id ? null : combatant.id;
		return this.render({ parts: ["tracker"] });
	}

	static #onDraftStep(event, target) {
		const combatant = this.#combatantFor(target);
		if (!combatant) return;

		const draft = getDraft(draftKey(this.viewed, combatant), CombatFlow.entry(combatant));
		stepDraft(draft, target.dataset.field, Number(target.dataset.delta), Number(target.dataset.index ?? 0));
		return this.render({ parts: ["tracker"] });
	}

	static async #onDeclare(event, target) {
		const combatant = this.#combatantFor(target);
		if (!combatant) return;

		const key = draftKey(this.viewed, combatant);
		const split = CombatFlow.ruleSet(this.viewed).multipleActions === "split";
		const declaration = toDeclaration(getDraft(key, CombatFlow.entry(combatant)), split);

		expandedId = null;
		clearDraft(key);
		await CombatFlow.declare(combatant, declaration);
	}

	static async #onToggleAction(event, target) {
		const combatant = this.#combatantFor(target);
		if (!combatant) return;

		clearDraft(draftKey(this.viewed, combatant));
		await CombatFlow.toggleAction(combatant, target.dataset.actionId);
	}

	static async #onDelay() {
		const combatant = this.viewed?.combatant;
		if (combatant?.isOwner) await CombatFlow.setDelayed(combatant, true);
	}

	static async #onActNow(event, target) {
		const combatant = this.#combatantFor(target);
		if (combatant) await CombatFlow.setDelayed(combatant, false);
	}

	static async #onEndSlot() {
		const combatant = this.viewed?.combatant;
		if (combatant?.isOwner) await CombatFlow.endSlot(combatant);
	}
}
