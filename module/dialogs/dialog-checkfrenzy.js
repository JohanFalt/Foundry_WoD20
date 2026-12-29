import { advantageDiceBonus } from "../scripts/advantage-dice-bonus.js";
import { effectiveTemporary } from "../scripts/advantage-capacity.js";
import BonusHelper from "../scripts/bonus-helpers.js";
import { DiceRoller } from "../scripts/roll-dice.js";
import { DiceRollContainer } from "../scripts/roll-dice.js";

export class WerewolfFrenzy {
    constructor(actor, data) {
        this.canRoll = false;
        this.close = false;
        this.selectedMoon = undefined;
        this.rageBonus = 0;
        this.totalDifficulty = 0;
        this.type = data.type.toLowerCase();
        this.numSuccesses = 0;
        this.hasRolled = false;
        this.sheettype = "werewolfDialog";

        this.rank = 0;

        if (actor.type == "PC") {
            this.rank = actor.system.advantages.rank?.system?.permanent ?? 1;

            this.isCrinos = !!actor?.items?.find(item => 
                item.type === "Trait" && 
                item.system?.type === "wod.types.shapeform" && 
                item.name === "Crinos" && 
                item.system?.isactive
            );
            this.hasAuspice = actor.system.bio.splatfields.auspice.value;
        }
        else {
            this.rank = actor.system.renown.rank;

            this.isCrinos = actor.system.shapes.crinos.isactive;
            this.hasAuspice = actor.system.auspice;
        }

        if (this.rank == 6) {
            this.successesRequired = 6;
        }
        else if (this.rank == 5) {
            this.successesRequired = 5;
        }
        else {
            this.successesRequired = 4;     
        }
    }
}

export class VampireFrenzy {
    constructor(data) {
        this.canRoll = false;
        this.close = false;
        this.rageBonus = 0;
        this.totalDifficulty = 6;   
        this.type = data.type.toLowerCase();
        this.successesRequired = 5;
        this.numSuccesses = 0;
        this.turnsResisted = 0;
        this.hasRolled = false;
        this.sheettype = "vampireDialog";
    }
}


export class DialogCheckFrenzy extends FormApplication {
    constructor(actor, frenzy) {
        super(frenzy, {submitOnChange: true, closeOnSubmit: false});
        this.actor = actor;
        this.isDialog = true;
        
        this.options.title = `${this.actor.name} - ${game.i18n.localize("wod.dialog.checkfrenzy.headline")}`;
    }

    /**
        * Extend and override the default options used by the WoD Actor Sheet
        * @returns {Object}
    */
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["wod20 wod-dialog checkfrenzy-dialog"],
            template: "systems/worldofdarkness/templates/dialogs/dialog-checkfrenzy.hbs",
            closeOnSubmit: false,
            submitOnChange: true,
            resizable: true
        });
    }

    async getData() {
        const data = await super.getData();       
        
        data.config = CONFIG.worldofdarkness;
        data.actorData = this.actor.system;

        const instinct = this._getInstinct();

        if (instinct !== undefined) {
            data.instinct = {
                isfrenzy: !!this.actor.system.conditions?.isfrenzy,
                maychoose: (await this._getDifficulty()) < instinct
            };
        }

        return data;
    }

    activateListeners(html) {
        super.activateListeners(html);

        html
            .find('.dialog-difficulty-button')
            .click(this._setDifficulty.bind(this));

        html
            .find('.dialog-moon-button')
            .click(this._setMoon.bind(this));

        html
            .find('.actionbutton')
            .click(this._checkFrenzy.bind(this));

        html
            .find('.closebutton')
            .click(this._closeForm.bind(this));
    }

    async _updateObject(event, formData){
        if (this.object.close) {
            this.close();
            return;
        }

        event.preventDefault();

        this.object.rageBonus = parseInt(formData["rageMod"]);

        if (this.object.type == CONFIG.worldofdarkness.splat.werewolf) {
            this.object.canRoll = this._calculateDifficulty(false);
        }
        else if (this.object.type == CONFIG.worldofdarkness.splat.vampire) {
            this.object.rageBonus ||= 0;
            this.object.canRoll = false;
        }

        this.render();
    }

    close() {
        // do something for 'on close here'
        super.close()
    }

    _setDifficulty(event) {
        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-difficulty-button");
        const index = element.value;   

        this.object.totalDifficulty = parseInt(index);     
        steps.removeClass("active");

        steps.each(function (i) {
            if (parseInt(this.value) == index) {
                $(this).addClass("active");
            }
        });

        // Whether an Instinct character may choose depends on the difficulty.
        if (this._getInstinct() !== undefined) {
            this.render();
        }
    }

    _setMoon(event) {
        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-moon-button");
        const index = element.value;   

        this.object.selectedMoon = index;

        this.object.canRoll = this._calculateDifficulty(false); 

        steps.removeClass("active");

        steps.each(function (i) {
            if (this.value == index) {
                $(this).addClass("active");
            }
        });
    }    

    /**
     * The vampire's Instinct rating, or undefined when the actor is not a vampire with Instinct.
     * Instinct uses the Self-Control slot, under its own label.
     * @returns {number|undefined}
     */
    _getInstinct() {
        if (this.object.type != CONFIG.worldofdarkness.splat.vampire) {
            return undefined;
        }

        const virtue = this.actor.type == "PC" ?
            this.actor.api?.getAdvantage("selfcontrol")?.system :
            this.actor.system?.advantages?.virtues?.selfcontrol;

        if (virtue?.label != "wod.advantages.virtue.instinct") {
            return undefined;
        }

        return parseInt(virtue.permanent) || 0;
    }

    /** The chosen difficulty including any frenzy difficulty bonus. */
    async _getDifficulty() {
        let difficulty = this.object.totalDifficulty;

        if (await BonusHelper.CheckFrenzyDiff(this.actor)) {
            difficulty += await BonusHelper.GetFrenzyDiff(this.actor);
        }

        return difficulty;
    }

    /**
     * Blood left in the vampire's pool, or undefined when the actor has no Blood Pool,
     * in which case the frenzy roll is not limited.
     * @returns {number|undefined}
     */
    _getBloodPool() {
        let temporary;

        if (this.actor.type == "PC") {
            const bloodpool = this.actor.api?.getAdvantage("bloodpool");
            temporary = bloodpool ? effectiveTemporary(this.actor, bloodpool.system) : undefined;
        }
        else {
            temporary = this.actor.system?.advantages?.bloodpool?.temporary;
        }

        const blood = parseInt(temporary);

        return Number.isNaN(blood) ? undefined : Math.max(blood, 0);
    }

    /* clicked on check Frenzy */
    async _checkFrenzy(event) {
        event.preventDefault();

        if (this.rolling || this.object.close) {
            return;
        }

        this.rolling = true;
        try {
            await this._rollFrenzy();
        }
        finally {
            this.rolling = false;
        }
    }

    async _rollFrenzy() {
        let frenzyBonus = 0;
        let numDices = 0;
        let template = [];
        let extrainfo = [];
        let advantageBonus = 0;

        const isInstinct = this._getInstinct() !== undefined;

        // V20: with Instinct there is no roll to avoid a frenzy. Instinct is rolled during it.
        if (isInstinct && !this.actor.system.conditions?.isfrenzy) {
            await this._setFrenzyCondition(true);
            this.render();
            return;
        }

        try {
            if (this.actor.type !== "PC") {
                frenzyBonus = parseInt(this.actor.system.advantages.rage.bonus);
            }            
        }
        catch (e) {
            frenzyBonus = 0
        }

        if (this.actor.type == "PC") {
            if (this.object.type == CONFIG.worldofdarkness.splat.vampire) {
                this.object.canRoll = this.object.totalDifficulty > -1 ? true : false;
                template.push(isInstinct ?
                    game.i18n.localize("wod.dialog.checkfrenzy.ridingthewave") :
                    `${game.i18n.localize("wod.dialog.numbersuccesses")}: ${this.object.numSuccesses}`);
                const selfcontrol = this.actor.api?.getAdvantage("selfcontrol");
                advantageBonus = advantageDiceBonus(this.actor, selfcontrol);
                numDices = parseInt(selfcontrol?.system?.roll ?? 0) + advantageBonus + frenzyBonus + parseInt(this.object.rageBonus);
            }
            if (this.object.type == CONFIG.worldofdarkness.splat.werewolf) {
                this.object.canRoll = this._calculateDifficulty(true);
                template.push(`${game.i18n.localize("wod.dialog.neededsuccesses")}: ${this.object.successesRequired}`);            
                const rage = this.actor.api?.getAdvantage("rage");
                advantageBonus = advantageDiceBonus(this.actor, rage);
                numDices = parseInt(rage?.system?.roll ?? 0) + advantageBonus + frenzyBonus + parseInt(this.object.rageBonus);
                
                if(this.object.numSuccesses)  {
                    extrainfo.push(`${game.i18n.localize("wod.dialog.numbersuccesses")}: ${this.object.numSuccesses}`);
                }
            }
        }
        else {
            if (this.object.type == CONFIG.worldofdarkness.splat.werewolf) {
                this.object.canRoll = this._calculateDifficulty(true);
                template.push(`${game.i18n.localize("wod.dialog.neededsuccesses")}: ${this.object.successesRequired}`);            
                numDices = parseInt(this.actor.system.advantages.rage.roll) + frenzyBonus + parseInt(this.object.rageBonus);     
                
                if(this.object.numSuccesses)  {
                    extrainfo.push(`${game.i18n.localize("wod.dialog.numbersuccesses")}: ${this.object.numSuccesses}`);
                }
            }
            else if (this.object.type == CONFIG.worldofdarkness.splat.vampire) {
                this.object.canRoll = this.object.totalDifficulty > -1 ? true : false;
                template.push(isInstinct ?
                    game.i18n.localize("wod.dialog.checkfrenzy.ridingthewave") :
                    `${game.i18n.localize("wod.dialog.numbersuccesses")}: ${this.object.numSuccesses}`);
                numDices = parseInt(this.actor.system.advantages.virtues.selfcontrol.roll) + frenzyBonus + parseInt(this.object.rageBonus);            
            }
        }              
        
        if (advantageBonus) {
            extrainfo.push(`${game.i18n.localize("wod.labels.bonus.advantagedicebonus")}: ${advantageBonus}`);
        }

        let difficulty = this.object.totalDifficulty;
        if (await BonusHelper.CheckFrenzyDiff(this.actor)) {
            const mod = await BonusHelper.GetFrenzyDiff(this.actor);

            difficulty += mod;
            extrainfo.push(game.i18n.localize("wod.labels.bonus.frenzydiffchat") + ` ${mod}`);
        }
        if (await BonusHelper.CheckFrenzyBuff(this.actor)) {
            const mod = await BonusHelper.GetFrenzyBuff(this.actor);

            numDices += mod;
            extrainfo.push(game.i18n.localize("wod.labels.bonus.frenzybonuschat") + ` ${mod}`);
        }

        // V20 p. 268: a vampire never rolls more Self-Control dice than blood in the pool.
        // Applied after all bonuses, to the dice that are actually rolled.
        if (this.object.type == CONFIG.worldofdarkness.splat.vampire) {
            const bloodPool = this._getBloodPool();

            if ((bloodPool !== undefined) && (numDices > bloodPool)) {
                numDices = bloodPool;
                extrainfo.push(game.i18n.localize("wod.dialog.checkfrenzy.bloodpoollimit") + ` ${numDices}`);
            }
        }

        if (this.object.canRoll) {            
            const frenzyRoll = new DiceRollContainer(this.actor);
            frenzyRoll.action = game.i18n.localize("wod.dialog.checkfrenzy.headline");
            frenzyRoll.dicetext = template;
            frenzyRoll.extraInfo = extrainfo;
            frenzyRoll.bonus = frenzyBonus;
            frenzyRoll.origin = "general";
            frenzyRoll.numDices = numDices;
            frenzyRoll.woundpenalty = 0;
            frenzyRoll.usewillpower = false;
            frenzyRoll.difficulty = parseInt(difficulty);

            const rollSuccesses = await DiceRoller(frenzyRoll);

            // Riding the wave does not end the frenzy, and its successes are not added up.
            if (isInstinct) {
                this.render();
                return;
            }

            this.object.numSuccesses += rollSuccesses;
            this.object.hasRolled = true;

            if (this.object.type == CONFIG.worldofdarkness.splat.vampire) {
                // V20 p. 298: partial successes buy turns. Five in total end the check.
                const failed = rollSuccesses <= 0;
                await this._setFrenzyCondition(failed);
                if (!failed && this.object.numSuccesses < this.object.successesRequired) {
                    this.object.turnsResisted = rollSuccesses;
                    this.render();
                    return;
                }
                this.object.close = true;
                this.close();
            }
            else if (this.object.type == CONFIG.worldofdarkness.splat.werewolf) {
                // Keep accumulating across rolls; clear frenzy once required successes are met
                if (this.object.numSuccesses >= this.object.successesRequired) {
                    await this._setFrenzyCondition(false);
                    this.object.close = true;
                    this.close();
                }
                else {
                    this.render();
                }
            }
        }
    }

    /**
     * Toggle the Frenzy condition on the actor (PC and legacy share system.conditions.isfrenzy).
     */
    async _setFrenzyCondition(isFrenzy) {
        if (this.actor.system.conditions?.isfrenzy === isFrenzy) {
            return;
        }

        await this.actor.update({
            "system.conditions.isfrenzy": isFrenzy
        });
    }

    /* clicked to close form */
    async _closeForm(event) {
        event.preventDefault();

        // Closing after an incomplete werewolf frenzy check counts as entering frenzy
        if ((this.object.type == CONFIG.worldofdarkness.splat.werewolf) &&
            (this.object.hasRolled) &&
            (this.object.numSuccesses < this.object.successesRequired)) {
            await this._setFrenzyCondition(true);
        }

        this.object.close = true;
        this.close();
    }    

    _calculateDifficulty(showMessage) {
        let baseDifficulty = -1;
        let difficulty = -1;

        if (this.object.selectedMoon == "new") {
            if ((this.object.hasAuspice == "wod.bio.auspicename.ragabash") || (this.object.isCrinos)) {
                baseDifficulty = 7;
            }
            else {
                baseDifficulty = 8;
            }
        }
        else if (this.object.selectedMoon == "crescent") {
            if ((this.object.hasAuspice == "wod.bio.auspicename.theurge") || (this.object.isCrinos)) {
                baseDifficulty = 6;
            }
            else {
                baseDifficulty = 7;
            }
        }
        else if (this.object.selectedMoon == "half") {
            if ((this.object.hasAuspice == "wod.bio.auspicename.philodox") || (this.object.isCrinos)) {
                baseDifficulty = 5;
            }
            else {
                baseDifficulty = 6;
            }
        }
        else if (this.object.selectedMoon == "gibbous") {
            if ((this.object.hasAuspice == "wod.bio.auspicename.galliard") || (this.object.isCrinos)) {
                baseDifficulty = 4;
            }
            else {
                baseDifficulty = 5;
            }
        }
        else if (this.object.selectedMoon == "full") {
            if ((this.object.hasAuspice == "wod.bio.auspicename.ahroun") || (this.object.isCrinos)) {
                baseDifficulty = 3;
            }
            else {
                baseDifficulty = 4;
            }
        }
        else {
            this.object.totalDifficulty = 0;

            if (showMessage) {
                ui.notifications.warn(game.i18n.localize("wod.dialog.checkfrenzy.nomoonphase"));
            }

            return false;
        }				

        if (this.object.rank == 3) {
            difficulty = baseDifficulty + 1;
        }
        else if (this.object.rank >= 4) {
            difficulty = baseDifficulty + 2;
        }
        else {
            difficulty = baseDifficulty;
        }

        this.object.totalDifficulty = difficulty;

        return true;
    }
}
