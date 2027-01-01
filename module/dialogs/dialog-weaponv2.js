const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
import { spiritAttackAdvantages } from "../scripts/select-helpers.js";
import CombatHelper from "../scripts/combat-helpers.js";
import BonusHelper from "../scripts/bonus-helpers.js";
import { DiceRoller } from "../scripts/roll-dice.js";
import { DiceRollContainer } from "../scripts/roll-dice.js";
import { applyActionToRoll, combatActionRow } from "../scripts/combat/roll-action.js";

/**
 * Strict parse of the attack roll bonus field: only plain ASCII digits within 0..max are accepted.
 * Anything else (empty, fraction, sign, typographic minus, "½", "2²", out of range) returns null.
 * @param {unknown} raw
 * @param {number} max
 * @returns {number|null}
 */
export function parseAttackBonus(raw, max) {
    const text = String(raw ?? "").trim();
    if (!/^[0-9]+$/.test(text)) return null;
    const value = Number(text);
    return value <= max ? value : null;
}

/**
 * Build view model from item and state. Defensive reads for item.system.attack, item.system.damage, item.system.mode.
 * When state is "damage" and attackResult is provided, extraSuccesses/numberoftargets/modename come from that
 * temporary object (no data written to item).
 * @param {Item} item - Weapon item (Melee Weapon or Ranged Weapon)
 * @param {"attack"|"damage"} state
 * @param {{ extraSuccesses: number, numberoftargets: number, modename: string }|null} [attackResult] - optional temp data from attack roll
 * @returns {Object} View model for template
 */
function buildViewModel(item, state, attackResult = null) {
    //console.log("WoD DEBUG | buildViewModel called with state:", state, "and attackResult:", attackResult);

    const attack = item.system?.attack ?? {};
    const damage = item.system?.damage ?? {};
    const mode = item.system?.mode ?? {};
    const isRanged = item.type === "Ranged Weapon";

    if (state === "damage") {
        const damageType = damage.type ?? "";
        const numberoftargets = attackResult != null ? (attackResult.numberoftargets ?? 1) : 1;
        const modename = attackResult != null ? (attackResult.modename ?? "single") : "single";
        let extraSuccesses = attackResult != null ? (attackResult.extraSuccesses ?? 0) : 0;
        // V20 p. 278 (Strafing): with one target, only half the attack successes apply, and the
        // successes assigned to a target add to its damage pool. Odd totals round down (house choice,
        // the book gives no direction). The attack result is not changed.
        if (modename === "spray" && numberoftargets <= 1 && extraSuccesses > 0) {
            const successes = (parseInt(extraSuccesses, 10) || 0) + 1;
            extraSuccesses = Math.floor(successes / 2);
        }
        // Only single-target attacks may lower the attack roll bonus; spray keeps the 7.4.0 rules.
        const maxExtraSuccesses = modename !== "spray" ? Math.max(0, parseInt(extraSuccesses, 10) || 0) : 0;

        return {
            attributeValue: 0,
            attributeName: "",
            abilityValue: 0,
            abilityName: "",
            hasSpeciality: false,
            specialityText: "",
            name: item.name,
            weaponType: "Damage",
            _id: item._id,
            dice1: damage.attribute ?? "",
            dice2: "",
            bonus: parseInt(damage.bonus) || 0,
            dodgebonus: 0,
            accuracy: parseInt(damage.bonus) || 0,
            difficulty: 6,
            damageType,
            damageCode: damageType ? game.i18n.localize(CONFIG.worldofdarkness.damageTypes[damageType]) : "",
            hasburst: false,
            hasfullauto: false,
            hasspray: false,
            modename,
            numberoftargets,
            modebonus: 0,
            modedifficulty: 0,
            basedifficulty: 6,
            maxExtraSuccesses,
            extraSuccesses,
            system: item.system?.description ?? "",
            canRoll: true,
            close: false,
            sheettype: "",
            useSpeciality: false,
            useWillpower: false
        };
    }

    // Attack state
    const difficulty = parseInt(item.system?.difficulty) ?? 6;
    const obj = {
        attributeValue: 0,
        attributeName: "",
        abilityValue: 0,
        abilityName: "",
        hasSpeciality: false,
        specialityText: "",
        _id: item._id,
        name: item.name,
        weaponType: isRanged ? "Ranged Weapon" : "Melee Weapon",
        dice1: attack.attribute ?? "",
        dice2: attack.ability ?? "",
        bonus: parseInt(attack.accuracy) || 0,
        dodgebonus: 0,
        difficulty,
        accuracy: parseInt(attack.accuracy) || 0,
        hasburst: isRanged ? !!mode.hasburst : false,
        hasfullauto: isRanged ? !!mode.hasfullauto : false,
        hasspray: isRanged ? !!mode.hasspray : false,
        modename: "single",
        modebonus: 0,
        numberoftargets: 1,
        modedifficulty: 0,
        basedifficulty: difficulty,
        rollattack: !!attack.isrollable,
        rolldamage: !!damage.isrollable,
        system: item.system?.description ?? "",
        secondaryabilityid:
            attack.ability === "custom" && attack.secondaryabilityid ? attack.secondaryabilityid : "",
        canRoll: difficulty > -1,
        close: false,
        sheettype: "",
        useSpeciality: false,
        useWillpower: false,
        // The weapon's own attack bonuses as they were when the dialog opened; a tick applies to this attack only.
        localBonuses: BonusHelper.getWeaponLocalBonuses(item)
    };

    return obj;
}

export class DialogWeaponV2 extends HandlebarsApplicationMixin(ApplicationV2) {
    constructor(actor, item, state, attackResult = null) {
        super();
        this.actor = actor;
        this.item = item;
        this.weaponState = state;
        /** @type {{ extraSuccesses: number, numberoftargets: number, modename: string }|null} temporary data from attack roll, never saved to item */
        this.attackResult = attackResult;

        if (this.weaponState === "attack" && !item.system?.attack?.isrollable) {
            this.weaponState = "damage";
        }

        this.object = buildViewModel(this.item, this.weaponState, this.attackResult);
        this.options.window.title = this.actor.name;
    }

    static DEFAULT_OPTIONS = {
        id: "wod-weapon-dialog-v2",
        tag: "form",
        window: {
            title: "",
            resizable: true
        },
        classes: ["wod20", "wod-dialog", "weapon-dialog", "weapon-dialog-v2", "compact-roll-dialog"],
        position: {
            width: 400,
            height: "auto"
        },
        actions: {
            setDifficulty: function (event, target) {
                const index = parseInt(target.value);
                if (Number.isNaN(index) || index < 0) return;
                if (this.weaponState === "damage" && !this._readAttackBonus()) return;
                this.object.difficulty = index + this.object.modedifficulty;
                this.object.canRoll = this.object.difficulty > -1;
                this._updateActiveButton(target, ".dialog-difficulty-button");
                this.render();
            },
            setNumberTargets: function (event, target) {
                const index = parseInt(target.value);
                if (Number.isNaN(index) || index < 0) return;
                this.object.numberoftargets = index;
                this._updateActiveButton(target, ".dialog-numbertargets-button");
                this.render();
            },
            setSecondaryAbility: async function (event, target) {
                const key = target.value;
                if (!key) return;
                const abilityItem = await this.actor.getEmbeddedDocument("Item", key);
                if (!abilityItem) return;
                this.object.abilityValue = parseInt(abilityItem.system.value);
                this.object.abilityName = abilityItem.system.label;
                this.object.secondaryabilityid = abilityItem._id;
                this._updateActiveButton(target, ".dialog-secondaryability-button");
                this.render();
            },
            setMode: function (event, target) {
                const key = target.value;
                this.object.modebonus = 0;
                this.object.modedifficulty = 0;

                if (!key) {
                    this._clearActive(".dialog-mode-button");
                    this.render();
                    return;
                }
                if (key === "single") {
                    this.object.modebonus = 0;
                    this.object.modedifficulty = 0;
                    this.object.numberoftargets = 1;
                } 
                else if (key === "burst") {
                    this.object.modebonus = 3;
                    this.object.modedifficulty = 1;
                    this.object.numberoftargets = 1;
                } 
                else if (key === "fullauto") {
                    this.object.modebonus = 10;
                    this.object.modedifficulty = 2;
                    this.object.numberoftargets = 1;
                } 
                else if (key === "spray") {
                    this.object.modebonus = 10;
                    this.object.modedifficulty = 2;
                    this.object.numberoftargets = 1;
                }

                this.object.modename = key;
                this.object.difficulty = this.object.basedifficulty + this.object.modedifficulty;
                this.object.bonus = this.object.accuracy + this.object.modebonus;
                this._updateActiveButton(target, ".dialog-mode-button");
                this.render();
            },
            roll: async function (event, target) {
                if (!this._readFormValues()) return;

                if (this.object.close) {
                    this.close();
                    return;
                }

                this.object.canRoll = this._targetDifficulty() > -1;

                if (!this.object.canRoll) {
                    ui.notifications.warn(game.i18n.localize("wod.dialog.missingdifficulty"));
                    return;
                }
                if (this.weaponState === "attack") {
                    await this._rollAttack();
                } 
                else {
                    await this._rollDamage();
                }
            },
            close: function (event, target) {
                this.close();
            }
        }
    };

    static PARTS = {
        body: {
            template: "systems/worldofdarkness/templates/dialogs/dialog-weaponv2.hbs",
            scrollable: [".dialog-roll-body"]
        }
    };

    _updateActiveButton(activeElement, selector) {
        const parent = this.element;

        if (!parent) return;

        const buttons = parent.querySelectorAll(selector);
        buttons.forEach((btn) => btn.classList.remove("active"));
        activeElement.classList.add("active");
    }

    _clearActive(selector) {
        if (!this.element) return;

        const buttons = this.element.querySelectorAll(selector);
        buttons.forEach((btn) => btn.classList.remove("active"));
    }

    _onRender() {
        super._onRender?.();

        if (this.element?.tagName === "FORM") {
            this.element.addEventListener("submit", (e) => e.preventDefault());
        }

        // Keep ticks and typed values in the view model and refresh the dice/difficulty preview.
        if (this.weaponState === "attack") {
            this.element?.querySelectorAll?.('[data-localbonus], [name="bonus"], [name="specialty"], [name="useWillpower"], [name="combataction"]')
                .forEach((field) => field.addEventListener("change", () => this._onAttackFieldChange()));
        }
    }

    /**
     * A field change only updates the preview line in place. A full render here would replace the
     * buttons while a click that caused the field to lose focus is still in progress (mousedown on
     * the old button, mouseup on the new one), and the click would be lost.
     */
    async _onAttackFieldChange() {
        if (!this._readFormValues()) return;
        const element = this.element;
        if (!element?.querySelector) return;
        const preview = await this._attackPreview();
        const set = (selector, apply) => {
            const node = element.querySelector(selector);
            if (node) apply(node);
        };
        set("[data-preview-dice]", node => { node.textContent = String(preview.dice); });
        set("[data-preview-difficulty]", node => { node.textContent = String(preview.difficulty); });
        set("[data-preview-willpowerdice]", node => { node.hidden = !(preview.willpowerDice > 0); });
        set("[data-preview-willpowersuccess]", node => { node.hidden = !preview.willpowerSuccess; });
        // The wound penalty is read again from the actor, so a change by the GM shows at the next field change.
        set("[data-preview-wounds]", node => { node.hidden = preview.woundPenalty === 0; });
        set("[data-preview-woundpenalty]", node => { node.textContent = String(preview.woundPenalty); });
        // Dice pool headline: the Bonus field, shown only when above 0 as before.
        const bonus = parseInt(this.object.bonus) || 0;
        set("[data-pool-bonus]", node => { node.hidden = !(bonus > 0); });
        set("[data-pool-bonus-value]", node => { node.textContent = String(bonus); });
    }

    /**
     * Reads the editable attack roll bonus (single-target damage only).
     * The typed text is never rewritten: an invalid entry blocks the action and is reported on the field.
     * @returns {boolean} false when the field holds an invalid entry
     */
    _readAttackBonus() {
        if (!(this.object.maxExtraSuccesses > 0)) return true;
        const input = this.element?.querySelector?.('[name="extraSuccesses"]');
        if (!input) return true;
        const value = parseAttackBonus(input.value, this.object.maxExtraSuccesses);
        input.setCustomValidity?.(value === null
            ? `0-${this.object.maxExtraSuccesses}`
            : "");
        if (value === null) {
            input.reportValidity?.();
            return false;
        }
        this.object.extraSuccesses = value;
        return true;
    }

    _readFormValues() {
        const form = this.element;

        if (!form) return true;

        if (!this._readAttackBonus()) return false;

        this.object.useSpeciality = !!form.querySelector('[name="specialty"]')?.checked;

        (this.object.localBonuses ?? []).forEach((bonus, index) => {
            const box = form.querySelector(`[name="localbonus-${index}"]`);
            if (box) bonus.checked = !!box.checked;
        });
        this.object.useWillpower = !!form.querySelector('[name="useWillpower"]')?.checked;
        const combatAction = form.querySelector('[name="combataction"]');
        if (combatAction) this.object.combatAction = combatAction.value;
        
        try {
            this.object.bonus = parseInt(form.querySelector('[name="bonus"]')?.value) || 0;
        } 
        catch {
            this.object.bonus = 0;
        }

        try {
            this.object.dodgebonus = parseInt(form.querySelector('[name="dodgebonus"]')?.value) || 0;
        } 
        catch {
            this.object.dodgebonus = 0;
        }

        // object.difficulty stays the chosen base (difficulty button + fire mode);
        // the specialty is applied in _targetDifficulty, so the order of clicks does not matter.
        this.object.canRoll = this._targetDifficulty() > -1;
        return true;
    }

    /**
     * Difficulty of the roll before weapon and category bonuses: the chosen base,
     * lowered by the specialty when the world setting says so.
     */
    _targetDifficulty() {
        const o = this.object;
        const reduce = (o.useSpeciality && CONFIG.worldofdarkness.usespecialityReduceDiff)
            ? (parseInt(CONFIG.worldofdarkness.specialityReduceDiff) || 0)
            : 0;
        return o.difficulty - reduce;
    }

    async _prepareContext() {
        const data = await super._prepareContext();
        data.actorData = this.actor.system;
        data.config = CONFIG.worldofdarkness;
        data.state = this.weaponState;
        data.object = this.object;

        if (this.actor.type === "PC") {
            data.actorData.type = this.actor.system.settings.game;
            data.object.sheettype = (data.actorData.type || "").toLowerCase() + "Dialog";
            const abilities = Object.values(this.actor.system.abilities ?? {});

            data.config.meleeAbilities = abilities
                .filter(
                    (a) =>
                        a.type === "Ability" &&
                        a.system?.settings?.isvisible &&
                        a.system?.settings?.ismeleeweapon,
                )
                .sort((a, b) =>
                    game.i18n
                        .localize(a.system?.label || "")
                        .localeCompare(game.i18n.localize(b.system?.label || "")),
                );

            data.config.rangedAbilities = abilities
                .filter(
                    (a) =>
                        a.type === "Ability" &&
                        a.system?.settings?.isvisible &&
                        a.system?.settings?.israngedeweapon,
                )
                .sort((a, b) =>
                    game.i18n
                        .localize(a.system?.label || "")
                        .localeCompare(game.i18n.localize(b.system?.label || "")),
                );
        } 
        else {
            data.actorData.type = this.actor.type;

            if (this.actor.system?.listdata?.meleeAbilities?.length > 0) {
                data.config.meleeAbilities = this.actor.system.listdata.meleeAbilities;
            }
                
            if (this.actor.system?.listdata?.rangedAbilities?.length > 0) { 
                data.config.rangedAbilities = this.actor.system.listdata.rangedAbilities;
            }

            data.object.sheettype =
                data.actorData.type !== CONFIG.worldofdarkness.sheettype.changingbreed &&
                data.actorData.type !== CONFIG.worldofdarkness.splat.changingbreed
                    ? (data.actorData.type || "").toLowerCase() + "Dialog"
                    : "werewolfDialog";
        }

        let actortype = (this.actor.type || "").toLowerCase();

        if (this.actor?.system?.settings?.splat) actortype = this.actor.system.settings.splat;
        if (!CONFIG.worldofdarkness.alwaysspeciality?.[actortype]) actortype = CONFIG.worldofdarkness.sheettype?.vampire?.toLowerCase() || "vampire";

        let attributeSpeciality = "";
        let abilitySpeciality = "";

        if (this.actor.system?.attributes && data.actorData.attributes?.[data.object.dice1]?.value != null) {
            data.object.attributeValue = parseInt(data.actorData.attributes[data.object.dice1].total) || 0;
            data.object.attributeName = game.i18n.localize(
                data.actorData.attributes[data.object.dice1].label || "",
            );

            if (
                parseInt(data.actorData.attributes[data.object.dice1].value) >=
                parseInt(CONFIG.worldofdarkness.specialityLevel)
            ) {
                data.object.hasSpeciality = true;
                attributeSpeciality = data.actorData.attributes[data.object.dice1].speciality || "";
            }
        } 
        else if (this.weaponState === "attack" && spiritAttackAdvantages(this.actor, this.item).includes(data.object.dice1)) {
            const advantage = data.actorData.advantages[data.object.dice1];
            data.object.attributeValue = advantage.roll;
            data.object.attributeName = game.i18n.localize(advantage.label);
        }
        else if (data.actorData[data.object.dice1]?.roll != null) {
            data.object.attributeValue = parseInt(data.actorData[data.object.dice1].roll) || 0;
            data.object.attributeName = game.i18n.localize(data.actorData[data.object.dice1].label || "");

            if (
                this.actor.system?.[data.object.dice1]?.label === "wod.advantages.willpower" &&
                CONFIG.worldofdarkness.attributeSettings === "5th"
            ) {
                if (
                    parseInt(data.actorData.attributes?.composure?.value) >=
                    parseInt(CONFIG.worldofdarkness.specialityLevel)
                ) {
                    data.object.hasSpeciality = true;
                    attributeSpeciality = data.actorData.attributes.composure.speciality || "";
                }
                if (
                    parseInt(data.actorData.attributes?.resolve?.value) >=
                        parseInt(CONFIG.worldofdarkness.specialityLevel) &&
                    data.actorData.attributes?.resolve?.speciality
                ) {
                    data.object.hasSpeciality = true;

                    if (attributeSpeciality) attributeSpeciality += ", ";
                    attributeSpeciality += data.actorData.attributes.resolve.speciality || "";
                }
            }
        }

        if (this.actor.type === "PC" && data.object.dice2 && this.actor.api) {
            const abilityItem = this.actor.api.getAbility(data.object.dice2);

            if (abilityItem) {
                data.object.abilityValue = parseInt(abilityItem.system.value) || 0;
                data.object.abilityName = game.i18n.localize(abilityItem.system.label || "");

                if (
                    parseInt(abilityItem.system.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel) ||
                    CONFIG.worldofdarkness.alwaysspeciality?.[actortype]?.includes(abilityItem.system.id)
                ) {
                    data.object.hasSpeciality = true;
                    abilitySpeciality = abilityItem.system.speciality || "";
                }
            }
            else if (data.object.dice2 === "custom" && data.object.secondaryabilityid) {
                const secItem = await this.actor.getEmbeddedDocument("Item", data.object.secondaryabilityid);

                if (secItem) {
                    data.object.abilityValue = parseInt(secItem.system.value) || 0;
                    data.object.abilityName = secItem.system.label || "";

                    if (parseInt(secItem.system.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
                        data.object.hasSpeciality = true;
                        abilitySpeciality = secItem.system.speciality || "";
                    }
                }
            }
        } 
        else if (
            this.actor.system?.abilities &&
            data.actorData.abilities?.[data.object.dice2]?.value != null
        ) {
            data.object.abilityValue = parseInt(data.actorData.abilities[data.object.dice2].value) || 0;
            data.object.abilityName =
                data.actorData.abilities[data.object.dice2].altlabel === ""
                    ? game.i18n.localize(data.actorData.abilities[data.object.dice2].label || "")
                    : data.actorData.abilities[data.object.dice2].altlabel || "";

            if (
                parseInt(data.actorData.abilities[data.object.dice2].value) >=
                    parseInt(CONFIG.worldofdarkness.specialityLevel) ||
                CONFIG.worldofdarkness.alwaysspeciality?.[actortype]?.includes(
                    data.actorData.abilities[data.object.dice2]._id,
                )
            ) {
                data.object.hasSpeciality = true;
                abilitySpeciality = data.actorData.abilities[data.object.dice2].speciality || "";
            }
        }
        else if (data.object.dice2 === "custom" && data.object.secondaryabilityid) {
            const secItem = await this.actor.getEmbeddedDocument("Item", data.object.secondaryabilityid);

            if (secItem) {
                data.object.abilityValue = parseInt(secItem.system.value) || 0;
                data.object.abilityName = secItem.system.label || "";

                if (parseInt(secItem.system.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
                    data.object.hasSpeciality = true;
                    abilitySpeciality = secItem.system.speciality || "";
                }
            }
        }

        if (data.object.hasSpeciality) {
            data.object.specialityText = [attributeSpeciality, abilitySpeciality].filter(Boolean).join(", ");
        }

        if (await BonusHelper.CheckAttributeDiceBuff(this.actor, data.object.dice1)) {
            const bonus = await BonusHelper.GetAttributeDiceBuff(this.actor, data.object.dice1);
            data.object.attributeValue += parseInt(bonus) || 0;
        }
        if (await BonusHelper.CheckAbilityBuff(this.actor, data.object.dice2)) {
            const bonus = await BonusHelper.GetAbilityBuff(this.actor, data.object.dice2);
            data.object.abilityValue += parseInt(bonus) || 0;
        }

        this.object = data.object;

        if (this.weaponState === "attack") {
            data.combatAction = combatActionRow(this.actor, this.object.combatAction);
            if (data.combatAction) this.object.combatAction = data.combatAction.selected;
            data.preview = await this._attackPreview();
        }

        return data;
    }

    /**
     * Dice pool and difficulty of the attack as the roll will use them, so the dialog can show
     * them before the roll. Uses the same calculation as _rollAttack; the wound penalty is what
     * DiceRoller adds to the pool. Willpower bonus dice depend on Willpower being spent at the
     * roll, so they are reported separately.
     */
    async _attackPreview() {
        const pool = await this._attackPool();
        const roll = { numDices: pool.numDices, difficulty: pool.difficulty, woundpenalty: pool.woundPenalty };
        applyActionToRoll(this.actor, this.object.combatAction, roll);
        return {
            dice: Math.max(0, roll.numDices + roll.woundpenalty),
            difficulty: Math.max(roll.difficulty, CONFIG.worldofdarkness.lowestDifficulty ?? 2),
            woundPenalty: roll.woundpenalty,
            willpowerDice: (this.object.useWillpower && CONFIG.worldofdarkness.willpowerBonusDice) ? 3 : 0,
            willpowerSuccess: !!this.object.useWillpower && !CONFIG.worldofdarkness.willpowerBonusDice
        };
    }

    /**
     * Attack dice and difficulty from the dialog values (attribute, ability, Bonus field, fire mode,
     * difficulty button, specialty), the actor's category bonuses and the weapon's own bonuses
     * ticked for this attack.
     */
    async _attackPool() {
        const o = this.object;
        const woundPenalty = CombatHelper.ignoresPain(this.actor)
                    ? 0
                    : parseInt(this.actor.system?.health?.damage?.woundpenalty) || 0;
        let numDices = parseInt(o.attributeValue) + parseInt(o.abilityValue) + parseInt(o.bonus);
        let difficulty = this._targetDifficulty();
        let diffMod = null;
        let diceMod = null;

        // Category bonuses from the actor plus the weapon's own bonuses ticked for this attack.
        const local = (o.localBonuses ?? []).filter(bonus => bonus.checked);
        const localDiff = local.filter(bonus => bonus.type === "attack_diff");
        const localBuff = local.filter(bonus => bonus.type === "attack_buff");

        if ((await BonusHelper.CheckAttackDiff(this.actor, o.weaponType)) || (localDiff.length > 0)) {
            diffMod = localDiff.reduce((sum, bonus) => sum + bonus.value, 0);
            if (await BonusHelper.CheckAttackDiff(this.actor, o.weaponType)) {
                diffMod += await BonusHelper.GetAttackDiff(this.actor, o.weaponType);
            }
            difficulty += diffMod;
        }
        if ((await BonusHelper.CheckAttackBuff(this.actor, o.weaponType)) || (localBuff.length > 0)) {
            diceMod = localBuff.reduce((sum, bonus) => sum + bonus.value, 0);
            if (await BonusHelper.CheckAttackBuff(this.actor, o.weaponType)) {
                diceMod += await BonusHelper.GetAttackBuff(this.actor, o.weaponType);
            }
            numDices += diceMod;
        }

        return { numDices, difficulty, woundPenalty, diffMod, diceMod };
    }

    async _rollAttack() {
        const o = this.object;
        const pool = await this._attackPool();
        const woundPenaltyVal = pool.woundPenalty;
        const weaponRoll = new DiceRollContainer(this.actor);
        weaponRoll.attribute = o.dice1;
        weaponRoll.ability = o.dice2;
        weaponRoll.origin = "attack";
        weaponRoll.combatAction = o.combatAction;
        weaponRoll.action = `${o.name} (${game.i18n.localize("wod.dialog.weapon.attack")})`;
        const template = [`${o.attributeName} (${o.attributeValue})`];

        if (o.abilityName) template.push(`${game.i18n.localize(o.abilityName)} (${o.abilityValue})`);
        if (o.modename === "burst")
            weaponRoll.extraInfo.push(game.i18n.localize("wod.dialog.weapon.usingburst"));
        if (o.modename === "fullauto")
            weaponRoll.extraInfo.push(game.i18n.localize("wod.dialog.weapon.usingauto"));
        if (o.modename === "spray")
            weaponRoll.extraInfo.push(game.i18n.localize("wod.dialog.weapon.usingspray"));

        const numDices = pool.numDices;
        const difficulty = pool.difficulty;

        // The chat shows only the summed modifiers, as before, so bonus names stay with the roller.
        if (pool.diffMod !== null) {
            weaponRoll.extraInfo.push(game.i18n.localize("wod.dialog.weapon.attackdiffchat") + ` ${pool.diffMod}`);
        }
        if (pool.diceMod !== null) {
            weaponRoll.extraInfo.push(game.i18n.localize("wod.dialog.weapon.attackbonuschat") + ` ${pool.diceMod}`);
        }

        weaponRoll.numDices = numDices;
        weaponRoll.difficulty = difficulty;
        weaponRoll.dicetext = template;
        weaponRoll.usewillpower = o.useWillpower;
        weaponRoll.woundpenalty = woundPenaltyVal;
        weaponRoll.bonus = parseInt(o.bonus);
        weaponRoll.systemText = o.system || "";
        weaponRoll.speciality = o.useSpeciality;
        weaponRoll.specialityText = o.useSpeciality ? o.specialityText || "" : "";

        const item = await this.actor.getEmbeddedDocument("Item", o._id);

        if (!item) {
            return;
        }
        if (o.dice2 === "custom" && o.secondaryabilityid) {
            const itemData = foundry.utils.duplicate(item);
            itemData.system.attack.secondaryabilityid = o.secondaryabilityid;
            await item.update(itemData);
        }

        // Cancels the roll if the weapon has insufficient ammo for the selected firing mode
        try {
            if (CONFIG.worldofdarkness.defaultAutoAmmo) {
                const item = await this.actor.getEmbeddedDocument("Item", o._id);

                if (item && item.type === "Ranged Weapon" && item.system?.clip) {
                    const cur = parseInt(item.system.clip.value) || 0;
                    const max = parseInt(item.system.clip.max) || 0;
                    let required = 1;

                    if (o.modename === "burst") required = 3;
                    else if (o.modename === "fullauto" || o.modename === "spray") required = Math.ceil(max / 2);

                    if (cur < required) {
                        ui.notifications.warn(
                            `${item.name}: ${game.i18n.localize("wod.combat.weapon.clip") || "clip"} ${cur}/${max} — Insufficient ammo for ${o.modename}`,
                        );
                        return;
                    }
                }
            }
        } 
        catch (err) {
            console.error("Error checking ammo:", err);
        }

        const numberOfSuccesses = await DiceRoller(weaponRoll);
        const damageRollable = item.system?.damage?.isrollable !== false;

        // Logic to consume ammo for ranged weapons
        try {
            if (CONFIG.worldofdarkness.defaultAutoAmmo) {
                const itemDoc = await this.actor.getEmbeddedDocument("Item", o._id);

                if (itemDoc && itemDoc.type === "Ranged Weapon" && itemDoc.system?.clip) {
                    const cur = parseInt(itemDoc.system.clip.value) || 0;
                    const max = parseInt(itemDoc.system.clip.max) || 0;

                    if (max > 0 || cur > 0) {
                        let consume = 1;

                        // Determine how much ammo to consume based on firing mode
                        if (o.modename === "burst") {
                            consume = 3;
                        }
                        else if (o.modename === "fullauto" || o.modename === "spray") {
                            consume = max;
                        }

                        consume = Math.max(0, Math.min(consume, cur));
                        const newVal = Math.max(0, cur - consume);

                        if (consume > 0) {
                            const itemData = foundry.utils.duplicate(itemDoc);
                            itemData.system.clip.value = newVal;

                            await itemDoc.update(itemData);

                            // Feedback about ammo consumption
                            ui.notifications.info(
                                `${itemDoc.name}: -${consume} ${game.i18n.localize("wod.combat.weapon.clip") || "ammo"} (${newVal}/${max})`,
                            );
                        }
                    }
                }
            }
        } 
        catch (err) {
            console.error("Error consuming ammo:", err);
        }

        // V20 p. 278 (Strafing): one target gets half the successes, rounded down, so a single success misses.
        const sprayAtOneTarget = o.modename === "spray" && o.numberoftargets <= 1;
        const hits = sprayAtOneTarget ? Math.floor(numberOfSuccesses / 2) > 0 : numberOfSuccesses > 0;

        if (hits && damageRollable) {
            this.weaponState = "damage";
            this.attackResult = {
                extraSuccesses: CONFIG.worldofdarkness.successesToDamageRolls ? numberOfSuccesses - 1 : 0,
                numberoftargets: o.numberoftargets,
                modename: o.modename
            };
            this.object = buildViewModel(this.item, this.weaponState, this.attackResult);
            await this.render();
        } 
        else {
                this.close();
        }
    }

    async _rollDamage() {
        const o = this.object;

        const weaponRoll = new DiceRollContainer(this.actor);
        weaponRoll.origin = "damage";
        weaponRoll.action = `${o.name} (${game.i18n.localize("wod.dialog.weapon.damage")})`;
        weaponRoll.attribute = o.dice1;
        weaponRoll.ability = "";
        const template = [];

        if (o.attributeName) template.push(`${o.attributeName} (${o.attributeValue})`);
        if (o.abilityValue > 0) template.push(o.abilityValue);
        if (o.extraSuccesses > 0) template.push(`${game.i18n.localize("wod.dice.attacksuccesses")} (${o.extraSuccesses})`);

        weaponRoll.dicetext = template;
        weaponRoll.damageCode = o.damageCode ? `(${o.damageCode})` : undefined;
        weaponRoll.woundpenalty = CombatHelper.weaponDamageWoundPenalty(this.actor, this.item.type);
        weaponRoll.speciality = false;
        weaponRoll.systemText = "";

        if ((o.numberoftargets > 1) && (o.modename === "spray")) {
            let numberTargets = o.numberoftargets;
            const maxnumberTargets = parseInt(o.extraSuccesses) + 1;
            if (numberTargets > maxnumberTargets) numberTargets = maxnumberTargets;
            const targetlist = [];
            const baseDice =
                parseInt(o.attributeValue) +
                parseInt(o.abilityValue) +
                parseInt(o.bonus) +
                parseInt(o.dodgebonus);
            for (let i = 0; i < numberTargets; i++) {
                targetlist.push({ numDices: baseDice });
            }
            let rolledSuccesses = maxnumberTargets - numberTargets;
            let list = 0;
            while (rolledSuccesses > 0) {
                targetlist[list].numDices += 1;
                rolledSuccesses--;
                list = list >= numberTargets - 1 ? 0 : list + 1;
            }
            let spraytext = game.i18n.localize("wod.dialog.weapon.sprayresult");
            spraytext = spraytext
                .replace("[0]", String(o.numberoftargets))
                .replace("[1]", String(numberTargets));
            weaponRoll.extraInfo.push(spraytext);
            weaponRoll.targetlist = targetlist;
            weaponRoll.difficulty = parseInt(this._targetDifficulty()) || 6;
            weaponRoll.bonus = parseInt(o.bonus) + parseInt(o.dodgebonus);
            await DiceRoller(weaponRoll);
        } 
        else {
            const numDices =
                parseInt(o.attributeValue) +
                parseInt(o.abilityValue) +
                parseInt(o.bonus) +
                parseInt(o.extraSuccesses) +
                (parseInt(o.dodgebonus) || 0);
            weaponRoll.numDices = numDices;
            weaponRoll.difficulty = parseInt(this._targetDifficulty()) || 6;
            weaponRoll.bonus = parseInt(o.bonus) + parseInt(o.dodgebonus);
            await DiceRoller(weaponRoll);
        }
        this.close();
    }
}
