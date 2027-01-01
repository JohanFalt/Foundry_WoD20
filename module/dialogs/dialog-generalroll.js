import { advantageDiceBonus } from "../scripts/advantage-dice-bonus.js";
import { DiceRoller } from "../scripts/roll-dice.js";
import { DiceRollContainer } from "../scripts/roll-dice.js";
import CombatHelper from "../scripts/combat-helpers.js";
import { combatActionRow } from "../scripts/combat/roll-action.js";
import BonusHelper from "../scripts/bonus-helpers.js";
import Functions from "../functions.js";
import { countNightmareDice, getNightmare, getNightmarePreview } from "../scripts/nightmare-helpers.js";

export class GeneralRoll {
    constructor(key, type, actor) {
        this.canRoll = false;
        this.close = false;

        this.difficulty = 6;
        this.bonus = 0;
        this.key = key;
        this.type = type;
        this.name = "";

        this.attributeKey = "";
        this.attributeName = "";
        this.attributeValue = 0;

        this.abilityKey = "";
        this.abilityName = "";
        this.abilityValue = 0;

        this.usedReducedDiff = false;
        this.useSpeciality = false;
        this.useWillpower = false;
        this.ignoreOnesPenalty = false;
        this.hasSpeciality = false;
        this.isFavored = false;

        if (actor != undefined) {
            this.ignorepain = CombatHelper.ignoresPain(actor);
        }
        else {
            this.ignorepain = false;
        }
        
        this.usepain = true;        

        this.specialityText = "";

        this.sheettype = "";

        

        if (type == "attribute") {
            this.attributeKey = key;
            this.abilityTab = "talents";

            if (CONFIG.worldofdarkness.attributeSettings == "20th") {                
                this.attributeName = game.i18n.localize(CONFIG.worldofdarkness.attributes20[key]);
            }
            else if (CONFIG.worldofdarkness.attributeSettings == "5th") {
                this.attributeName = game.i18n.localize(CONFIG.worldofdarkness.attributes[key]);
            }

            this.name = this.attributeName;
        }
        else if (type == "ability") {
            this.abilityKey = key;
        }
        else if (type == "noability") {
            this.attributeKey = key;            
        }
        else if (type == "dice") {
            this.key = "dice";
            this.attributeValue = 3;
        }
    }
}

export class DialogGeneralRoll extends FormApplication {
    constructor(actor, roll) {
        super(roll, {submitOnChange: true, closeOnSubmit: false});
        this.actor = actor;     
        this.isDialog = true;  
        this.isFreeRole = actor == undefined;

        if (!this.isFreeRole) {
            this.options.title = `${this.actor.name}`;        
        }

        if ((roll?.type === "attribute") || (roll?.type === "ability") || (roll?.type === "noability")) {
            this.options.classes.push("compact-roll-dialog");
        }
    }

    /**
        * Extend and override the default options used by the WoD Actor Sheet
        * @returns {Object}
    */
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["wod20 wod-dialog general-dialog"],
            template: "systems/worldofdarkness/templates/dialogs/dialog-generalroll.hbs",
            closeOnSubmit: false,
            submitOnChange: true,
            resizable: true
        });
    }

    async getData() {
        const data = super.getData();
        const attributeKey = data.object.attributeKey;
        const abilityKey = data.object.abilityKey;

        let attributeSpeciality = "";
        let abilitySpeciality = "";
        let specialityText = "";

        if (!this.isFreeRole) {
            data.actorData = this.actor.system;   
            data.actorData.type = this.actor.type;            

            // Same priority as PC sheet getSplat(): variantsheet -> splat -> game
            let actortype = this.actor.type.toLowerCase();
            if (this.actor.type === "PC") {
                if (this.actor?.system?.settings?.variantsheet && this.actor.system.settings.variantsheet !== "") {
                    actortype = this.actor.system.settings.variantsheet.toLowerCase();
                }
                else if (this.actor?.system?.settings?.splat && this.actor.system.settings.splat !== "") {
                    actortype = this.actor.system.settings.splat.toLowerCase();
                }
                else if (this.actor?.system?.settings?.game && this.actor.system.settings.game !== "") {
                    actortype = this.actor.system.settings.game.toLowerCase();
                }
                else {
                    actortype = "mortal";
                }
            }

            if (actortype === "pc") {
                actortype = "mortal";
            }

            if ((actortype != CONFIG.worldofdarkness.sheettype.changingbreed.toLowerCase()) && (actortype != CONFIG.worldofdarkness.splat.changingbreed)) {
                data.object.sheettype = actortype + "Dialog";
            }
            else {
                data.object.sheettype = "werewolfDialog";
            }
        }
        else {
            data.object.ignorepain = true;    
            data.object.usepain = false;    
            
            data.object.sheettype = "mortalDialog";
        }

        data.config = CONFIG.worldofdarkness;

        if (data.object.type == "attribute") {
            const abilities = this._getAbilities();
            if (abilities.talents.length || abilities.skills.length || abilities.knowledges.length) {
                data.abilities = abilities;

                // Keep tab on a category that actually has abilities
                if (!data.object.abilityTab || !abilities[data.object.abilityTab]?.length) {
                    if (abilities.talents.length) {
                        data.object.abilityTab = "talents";
                    }
                    else if (abilities.skills.length) {
                        data.object.abilityTab = "skills";
                    }
                    else {
                        data.object.abilityTab = "knowledges";
                    }
                }
            }
        }

        data.object.hasSpeciality = false;
        data.object.specialityText = "";      
        let specialityLevel = 4;

        if ((CONFIG.worldofdarkness.specialityLevel != undefined) && (Functions.isNumber(CONFIG.worldofdarkness.specialityLevel))) {
            specialityLevel = parseInt(CONFIG.worldofdarkness.specialityLevel);
        }

        if ((this.object.type == "attribute") && (data.object.difficulty == 6)) {
            if (await BonusHelper.CheckAttributeBonus(this.actor, this.object.attributeKey)) {
                let bonus = await BonusHelper.GetAttributeBonus(this.actor, this.object.attributeKey);
                this.object.difficulty += parseInt(bonus);
            }            
        }                

        if (data.object.type == "dice") {
            data.object.hasSpeciality = this.object.useSpeciality;
        }
        else {
            if (attributeKey != "") {
                if (data.object.type == "noability") {
                    if ((this.actor.type !== "PC") && ((attributeKey == "conscience") || (attributeKey == "selfcontrol") || (attributeKey == "courage"))) {
                        data.object.attributeName = game.i18n.localize(data.actorData.advantages.virtues[attributeKey].label);
                        data.object.attributeValue = parseInt(data.actorData.advantages.virtues[attributeKey].roll);
                        data.object.name = data.object.attributeName; 
                    }
                    // To handle specifications on Resolve and Composure
                    else if ((attributeKey == "willpower") && (CONFIG.worldofdarkness.attributeSettings == "5th")) {
                        const willpowerAdv = data.actorData.advantages?.[attributeKey];
                        const advantageItem = (this.actor.type === "PC")
                            ? this.actor.api?.getAdvantage("willpower")
                            : null;

                        // Prefer live Advantage item (PC); fall back to prepared system.advantages map
                        const advantage = advantageItem?.system
                            ?? (willpowerAdv?.system !== undefined ? willpowerAdv.system : willpowerAdv);

                        if (advantage) {
                            if (advantage.label === "custom") {
                                data.object.attributeName = advantage.custom;
                            }
                            else {
                                data.object.attributeName = game.i18n.localize(advantage.label);
                            }

                            data.object.attributeValue = parseInt(advantage.roll);
                            data.object.advantageBonus = advantageDiceBonus(this.actor, advantageItem);
                            data.object.name = data.object.attributeName;
                        }
                        else {
                            console.error("DialogGeneralRoll.getData(): Could not resolve Willpower advantage for 5th-edition attributes.", {
                                actorId: this.actor?.id,
                                actorName: this.actor?.name,
                                actorType: this.actor?.type,
                                attributeKey,
                                hasSystemAdvantagesMap: !!data.actorData.advantages,
                                systemAdvantageKeys: Object.keys(data.actorData.advantages ?? {}),
                                willpowerFromSystem: willpowerAdv,
                                hasApi: !!this.actor?.api,
                                willpowerItem: this.actor?.items?.find(i => i.type === "Advantage" && i.system?.id === "willpower"),
                                attributeSettings: CONFIG.worldofdarkness.attributeSettings,
                                fifthEditionWillpowerSetting: CONFIG.worldofdarkness.fifthEditionWillpowerSetting,
                                systemVersion: game.system.version
                            });
                        }

                        if (parseInt(data.actorData.attributes?.composure.value) >= specialityLevel) {
                            data.object.hasSpeciality = true;
                            attributeSpeciality = data.actorData.attributes.composure.speciality;
                        }
        
                        if ((parseInt(data.actorData.attributes?.resolve.value) >= specialityLevel) && (data.actorData.attributes?.resolve.speciality != "")) {
                            data.object.hasSpeciality = true;

                            if (attributeSpeciality != "") {
                                attributeSpeciality += ", ";
                            }

                            attributeSpeciality += data.actorData.attributes.resolve.speciality;
                        }  
                    } 
                    else {
                        const mappedAdv = data.actorData.advantages?.[attributeKey];
                        const advantageItem = (this.actor.type === "PC" && this.actor.api)
                            ? this.actor.api.getAdvantage(attributeKey)
                            : null;
                        const advantage = advantageItem?.system
                            ?? (mappedAdv?.system !== undefined ? mappedAdv.system : mappedAdv);

                        if (advantage) {
                            if (advantage.label === "custom") {
                                data.object.attributeName = advantage.custom;
                            }
                            else {
                                data.object.attributeName = game.i18n.localize(advantage.label);
                            }
                            
                            data.object.attributeValue = parseInt(advantage.roll);
                            data.object.advantageBonus = advantageDiceBonus(this.actor, advantageItem);
                            data.object.name = data.object.attributeName;
                        }
                        else {
                            console.error("DialogGeneralRoll.getData(): Could not resolve noability advantage.", {
                                actorId: this.actor?.id,
                                actorName: this.actor?.name,
                                actorType: this.actor?.type,
                                attributeKey,
                                systemAdvantageKeys: Object.keys(data.actorData.advantages ?? {}),
                                mappedAdv,
                                hasApi: !!this.actor?.api,
                                systemVersion: game.system.version
                            });
                        }
                    }         
                }            
                else {
                    data.object.attributeValue = parseInt(data.actorData.attributes[attributeKey].total);

                    if (parseInt(data.actorData.attributes[attributeKey].value) >= specialityLevel) {
                        data.object.hasSpeciality = true;
                        attributeSpeciality = data.actorData.attributes[attributeKey].speciality;
                    }

                    if (await BonusHelper.CheckAttributeDiceBuff(this.actor, attributeKey)) {
                        let bonus = await BonusHelper.GetAttributeDiceBuff(this.actor, attributeKey);
                        data.object.attributeValue += parseInt(bonus);
                    }
                }
            }

            if (abilityKey != "") {
                let ability = undefined;
    
                if (this.actor.type === "PC" && abilityKey && abilityKey !== "" && this.actor.api) {
                    // Använd API för PC actors
                    const abilityItem = this.actor.api.getAbility(abilityKey);
                    if (abilityItem) {
                        ability = {
                            issecondary: false,
                            isvisible: abilityItem.system.settings?.isvisible ?? true,
                            label: abilityItem.system.label,
                            max: abilityItem.system.max,
                            name: abilityItem.name,
                            speciality: abilityItem.system.speciality,
                            value: abilityItem.system.value,
                            _id: abilityItem.system.id
                        };
                    }
                } 
                else if ((data.actorData.abilities[abilityKey] != undefined) && (data.actorData.abilities[abilityKey].isvisible)) {
                    // Legacy actors
                    ability = data.actorData.abilities[abilityKey];
                    ability.issecondary = false;
                } 
                else {
                    // Fallback för Legacy
                    const item = await this.actor.getEmbeddedDocument("Item", abilityKey);
                    ability = {
                        issecondary: item.type === "Ability" ? false : true,
                        isvisible: true,
                        label: game.i18n.localize(item.system.label),
                        max: item.system.max,
                        name: item.name,
                        speciality: item.system.speciality,
                        value: item.system.value,
                        _id: item.type === "Ability" ? item.system.id : abilityKey
                    }
                }

                if (await BonusHelper.CheckAbilityDiff(this.actor, ability._id)) {
                    let bonus = await BonusHelper.GetAbilityDiff(this.actor, ability._id); 
                    this.object.difficulty += parseInt(bonus);
                }              
                
                data.object.abilityValue = parseInt(ability.value);

                if (await BonusHelper.CheckAbilityBuff(this.actor, ability._id)) {
                    let bonus = await BonusHelper.GetAbilityBuff(this.actor, ability._id);
                    data.object.abilityValue += parseInt(bonus);
                }

                if ((!ability.issecondary) && (data.actorData.abilities[abilityKey]?.altlabel !== "" && data.actorData.abilities[abilityKey]?.altlabel !== undefined)) {
                    ability.label =  data.actorData.abilities[abilityKey].altlabel;
                }                
                
                data.object.abilityName = (!ability.issecondary) ? game.i18n.localize(ability.label) : ability.label;
                data.object.name = data.object.abilityName;

                let actortype = this.actor.type.toLowerCase();

                if (this.actor?.system?.settings?.splat !== undefined) {
                    actortype = this.actor.system.settings.splat;
                }

                if (CONFIG.worldofdarkness.alwaysspeciality[actortype] == undefined) {
                    actortype = CONFIG.worldofdarkness.sheettype.vampire.toLowerCase();
                }
                
                if ((parseInt(ability.value) >= specialityLevel) || (CONFIG.worldofdarkness.alwaysspeciality[actortype].includes(ability._id))) {
                    data.object.hasSpeciality = true;
                    abilitySpeciality = ability.speciality;
                }
            }
        }        

        if (data.object.hasSpeciality) {
            if ((attributeSpeciality != "") && (abilitySpeciality != "")) {
                specialityText = attributeSpeciality + ", " + abilitySpeciality;
            }
            else if (attributeSpeciality != "") {
                specialityText = attributeSpeciality;
            }
            else if (abilitySpeciality != "") {
                specialityText = abilitySpeciality;
            }
        }

        data.object.specialityText = specialityText;

        // noability rolls must resolve a named pool; empty name = empty Dice Pool UI
        if (data.object.type === "noability") {
            const missingName = !data.object.attributeName;
            const badValue = !Number.isFinite(data.object.attributeValue);
            
            if (missingName || badValue) {
                console.error("DialogGeneralRoll.getData(): noability dice pool failed to populate.", {
                    actorId: this.actor?.id,
                    actorName: this.actor?.name,
                    actorType: this.actor?.type,
                    attributeKey: data.object.attributeKey,
                    attributeName: data.object.attributeName,
                    attributeValue: data.object.attributeValue,
                    attributeSettings: CONFIG.worldofdarkness.attributeSettings,
                    fifthEditionWillpowerSetting: CONFIG.worldofdarkness.fifthEditionWillpowerSetting,
                    systemAdvantageKeys: Object.keys(this.actor?.system?.advantages ?? {}),
                    willpowerFromSystem: this.actor?.system?.advantages?.willpower,
                    willpowerItem: this.actor?.items?.find(i => i.type === "Advantage" && i.system?.id === "willpower")?.toObject?.()
                        ?? this.actor?.items?.find(i => i.type === "Advantage" && i.system?.id === "willpower"),
                    systemVersion: game.system.version
                });
            }
        }

        // Show how many dice of a Glamour roll are Nightmare dice, as the roll will mark them
        data.nightmarePreview = undefined;

        if ((data.object.type == "noability") && (attributeKey == "glamour")) {
            const pool = Math.max(0, (data.object.attributeValue || 0) + (data.object.abilityValue || 0) + (parseInt(data.object.bonus) || 0) + (data.object.advantageBonus || 0));
            const count = countNightmareDice({ nightmare: getNightmare(this.actor), pool });

            data.nightmarePreview = getNightmarePreview(this.actor, pool, count);
        }

        if (!this.isFreeRole) {
            // Willpower, virtue and free dice rolls are seldom the declared action, so it is chosen by hand.
            const preselect = (data.object.type === "attribute") || (data.object.type === "ability");
            data.combatAction = combatActionRow(this.actor, this.object.combatAction, { preselect });
            if (data.combatAction) this.object.combatAction = data.combatAction.selected;
        }

        return data;
    }

    activateListeners(html) {
        super.activateListeners(html);

        html
            .find('.dialog-numdices-button')
            .click(this._setNumDices.bind(this));

        html
            .find('.dialog-difficulty-button')
            .click(this._setDifficulty.bind(this));   
            
        html
            .find('.dialog-attribute-button')
            .click(this._setAttribute.bind(this));

        html
            .find('.dialog-ability-button')
            .click(this._setAbility.bind(this));

        html
            .find('.dialog-ability-tab-button')
            .click(this._setAbilityTab.bind(this));

        html
            .find('.actionbutton')
            .click(this._generalRoll.bind(this));

        html
            .find('.closebutton')
            .click(this._closeForm.bind(this));
    }

    async _updateObject(event, formData) {
        if (this.object.close) {
            this.close();
            return;
        }

        event.preventDefault();       
        
        this.object.useSpeciality = formData["specialty"];
        this.object.useWillpower = formData["useWillpower"];
        this.object.combatAction = formData["combataction"] ?? this.object.combatAction;
        this.object.ignoreOnesPenalty = formData.ignoreOnesPenalty === true;

        if (this.object.useSpeciality && CONFIG.worldofdarkness.usespecialityReduceDiff && !this.object.usedReducedDiff) {
            this.object.difficulty -= CONFIG.worldofdarkness.specialityReduceDiff;
            this.object.usedReducedDiff = true;
        }
        else if (!this.object.useSpeciality && CONFIG.worldofdarkness.usespecialityReduceDiff && this.object.usedReducedDiff){
            this.object.difficulty += parseInt(CONFIG.worldofdarkness.specialityReduceDiff);
            this.object.usedReducedDiff = false;
        }
        
        this.object.usepain = formData["usepain"];

        try {
            if (formData["manualDiceValue"] != undefined) {
                this.object.attributeValue = parseInt(formData["manualDiceValue"]);
            }            
        }
        catch {
            this.object.attributeValue = 3;
        }

        try {
            this.object.bonus = parseInt(formData["bonus"]);
        }
        catch {
            this.object.bonus = 0;
        }

        this.object.canRoll = this.object.difficulty > -1 ? true : false;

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
        const index = parseInt(element.value);   

        this.object.difficulty = index;   
        this.object.canRoll = this.object.difficulty > -1 ? true : false;     

        if (index < 0) {
            return;
        }

        steps.removeClass("active");

        steps.each(function (i) {
            if (this.value == index) {
                $(this).addClass("active");
            }
        });
    }

    _setNumDices(event) {
        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-numdices-button");
        const index = parseInt(element.value);   

        this.object.attributeValue = index;   
        this.object.canRoll = this.object.difficulty > -1 ? true : false;     

        if (index < 0) {
            return;
        }

        steps.removeClass("active");

        steps.each(function (i) {
            if (this.value == index) {
                $(this).addClass("active");
            }
        });

        //this.getData();
        this.render();
    }

    async _setAttribute(event) {
        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-attribute-button");
        const key = element.value;

        if (key == "") {
            steps.removeClass("active");
            return;
        }

        this.object.attributeKey = element.value;
        this.object.difficulty = 6;

        if (await BonusHelper.CheckAttributeBonus(this.actor, this.object.attributeKey)) {            
            let bonus = await BonusHelper.GetAttributeBonus(this.actor, this.object.attributeKey);
            this.object.difficulty += parseInt(bonus);
        }

        if (CONFIG.worldofdarkness.attributeSettings == "20th") {                
            this.object.attributeName = game.i18n.localize(CONFIG.worldofdarkness.attributes20[key]);
        }
        else if (CONFIG.worldofdarkness.attributeSettings == "5th") {
            this.object.attributeName = game.i18n.localize(CONFIG.worldofdarkness.attributes[key]);
        }

        this.object.attributeValue = this.actor.system.attributes[key].total;

        steps.removeClass("active");

        steps.each(function (i) {
            if (this.value == key) {
                $(this).addClass("active");
            }
        });

        this.render();
    }

	/* selected ability after starting from an attribute roll */
	async _setAbility(event) {
		this.object.abilityKey = event.currentTarget.value;
		this.object.difficulty = 6;
		this.object.usedReducedDiff = false;

		// Apply attribute difficulty bonus here (same as _setAttribute), before
		// form submit / specialty reduction can change difficulty away from 6.
		if (await BonusHelper.CheckAttributeBonus(this.actor, this.object.attributeKey)) {
			let bonus = await BonusHelper.GetAttributeBonus(this.actor, this.object.attributeKey);
			this.object.difficulty += parseInt(bonus);
		}

		this.render();
	}

	_setAbilityTab(event) {
		event.preventDefault();
		this.object.abilityTab = event.currentTarget.value;
		this.render();
	}

    /* the abilities the actor's sheet lists, grouped like the sheet columns */
    _getAbilities() {
        const groups = { talents: [], skills: [], knowledges: [] };
        const sortByLabel = (list) => list.sort((a, b) => a.label.localeCompare(b.label));

        if (this.actor.type === "PC") {
            for (const item of this.actor.items) {
                if ((item.type !== "Ability") || !item.system.settings?.isvisible) {
                    continue;
                }

                const entry = { key: item._id, label: game.i18n.localize(item.system.label) };

                if (item.system.type === "wod.abilities.talent") {
                    groups.talents.push(entry);
                }
                else if (item.system.type === "wod.abilities.skill") {
                    groups.skills.push(entry);
                }
                else if (item.system.type === "wod.abilities.knowledge") {
                    groups.knowledges.push(entry);
                }
            }
        }
        else {
            for (const [key, ability] of Object.entries(this.actor.system.abilities)) {
                if (!ability.isvisible) {
                    continue;
                }

                const entry = { key, label: ability.altlabel || game.i18n.localize(ability.label) };

                if (ability.type === "talent") {
                    groups.talents.push(entry);
                }
                else if (ability.type === "skill") {
                    groups.skills.push(entry);
                }
                else if (ability.type === "knowledge") {
                    groups.knowledges.push(entry);
                }
            }

            for (const item of this.actor.items) {
                if ((item.type !== "Trait") || !item.system.isvisible) {
                    continue;
                }

                const entry = { key: item._id, label: item.system.label };

                if (item.system.type === "wod.types.talentsecondability") {
                    groups.talents.push(entry);
                }
                else if (item.system.type === "wod.types.skillsecondability") {
                    groups.skills.push(entry);
                }
                else if (item.system.type === "wod.types.knowledgesecondability") {
                    groups.knowledges.push(entry);
                }
            }
        }

        sortByLabel(groups.talents);
        sortByLabel(groups.skills);
        sortByLabel(groups.knowledges);

        return groups;
    }

    /* clicked to roll */
    _generalRoll(event) {
        if (this.object.close) {
            this.close();
            return;
        }

        this.object.canRoll = this.object.difficulty > -1 ? true : false;     
        let woundPenaltyVal = 0;
        let template = [];
        let specialityText = "";
        let rollName = this.object.name;

        if (rollName == "") {
            rollName = game.i18n.localize("wod.dice.rollingdice");
        }

        const bonus = parseInt(this.object.bonus) + (this.object.advantageBonus || 0);
        const numDices = parseInt(this.object.attributeValue) + parseInt(this.object.abilityValue) + bonus;

        if (!this.object.canRoll) {
            ui.notifications.warn(game.i18n.localize("wod.dialog.missingdifficulty"));
            return;
        }

        if (this.object.type == "dice") {
            woundPenaltyVal = 0;
        }
        else {            
            template.push(`${this.object.attributeName} (${this.object.attributeValue})`);

            if (this.object.abilityName != "") {
                template.push(`${this.object.abilityName} (${this.object.abilityValue})`);
            }

            this.object.close = true;

            if (!this.object.hasSpeciality) {
                this.object.useSpeciality = false;
            }

            if (this.object.useSpeciality) {
                specialityText = this.object.specialityText;
            }

            if (this.object.ignorepain) {
                woundPenaltyVal = 0;	
            }				
            else if ((this.object.type == "dice") || (this.object.type == "noability")) {
                woundPenaltyVal = 0;
            }
            else if (!this.object.usepain) {
                woundPenaltyVal = 0;
            }
            else {
                woundPenaltyVal = parseInt(this.actor.system.health.damage.woundpenalty);
            }
        }

        const generalRoll = new DiceRollContainer(this.actor);
        generalRoll.action = rollName;
        generalRoll.attribute = this.object.attributeKey;
        generalRoll.ability = this.object.abilityKey;
        generalRoll.dicetext = template;
        generalRoll.bonus = bonus;
        generalRoll.origin = "general";
        generalRoll.combatAction = this.object.combatAction;
        generalRoll.numDices = numDices;
        generalRoll.woundpenalty = parseInt(woundPenaltyVal);
        // Nightmare dice replace dice when Glamour is rolled (C20 p. 274)
        if ((this.object.type == "noability") && (this.object.attributeKey == "glamour")) {
            generalRoll.numSpecialDices = getNightmare(this.actor);
        }
        generalRoll.difficulty = parseInt(this.object.difficulty);          
        generalRoll.speciality = this.object.useSpeciality;
        generalRoll.usewillpower = this.object.useWillpower;
        generalRoll.ignoreOnesPenalty = event?.currentTarget?.form?.elements.ignoreOnesPenalty?.checked
            ?? this.object.ignoreOnesPenalty;
        generalRoll.specialityText = specialityText;
        
        DiceRoller(generalRoll);

        this.object.close = true;
    }

    /* clicked to close form */
    _closeForm(event) {
        this.object.close = true;
    }    

}
