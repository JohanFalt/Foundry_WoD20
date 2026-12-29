import { ADVANTAGE_DICE_BUFF, advantageTargetOptions } from "../scripts/advantage-dice-bonus.js";
import { sphereTargetOptions } from "../scripts/sphere-rating.js";
import { ADVANTAGE_MAX_BUFF, capacityTargetOptions } from "../scripts/advantage-capacity.js";
import SelectHelper from "../scripts/select-helpers.js"
import { needsSingleAttribute } from "../scripts/attribute-category.js";
import { normalizeMovementInput, parseMovementInput } from "../scripts/movement-input.js";
import { bonusActivation, canFollowRating, isMainPower, FOLLOW_RATING_BONUS_TYPES } from "../scripts/bonus-rating.js";

export class Bonus {
    constructor(actor, item, id) {
        this.actor = actor;
        this.item = item;
        this.bonusId = id;
        this.bonus = foundry.utils.duplicate(item.system.bonuslist[id]);

        if ((this.bonus.type == "soak_buff") && ((this.bonus.settingtype == "") || (this.bonus.settingtype == undefined))) {
            this.bonus.settingtype = "all";
        }

        this.cansave = false;
    }
}

export class DialogBonus extends FormApplication {
    
    static get defaultOptions() {
		return foundry.utils.mergeObject(super.defaultOptions, {
			classes: ["wod20 wod-dialog item-dialog"],
            closeOnSubmit: false,
            submitOnChange: true,
            resizable: true
		});
	}

    constructor(actor, bonus) {
        super(bonus, {submitOnChange: true, closeOnSubmit: false});
        this.actor = actor;
        this.isDialog = true;
        
        this.options.title = game.i18n.localize("wod.labels.edit.bonus");
    }

    /** @override */
	get template() {
        return "systems/worldofdarkness/templates/dialogs/dialog-bonus.hbs";
	}    

    async getData() {
        const data = super.getData();

        data.config = CONFIG.worldofdarkness;
        data.object.sheettype = "mortalDialog";

        if (this.actor?.system?.settings?.variantsheet != "") {
            data.object.sheettype = this.actor?.system?.settings?.variantsheet.toLowerCase() + "Dialog";
        }
        else if ((this.actor?.type != undefined) && ((this.actor?.type != CONFIG.worldofdarkness.sheettype.changingbreed) && (this.actor?.type != CONFIG.worldofdarkness.splat.changingbreed))) {
            data.object.sheettype = this.actor.type.toLowerCase() + "Dialog";
        }
        else if ((this.actor?.type == CONFIG.worldofdarkness.sheettype.changingbreed) || (this.actor?.type == CONFIG.worldofdarkness.splat.changingbreed)) {
            data.object.sheettype = "werewolfDialog";
        }

        data.listData = SelectHelper.SetupItem(this.object.item);
        if (this.object.bonus.type === ADVANTAGE_DICE_BUFF) {
            data.advantageTargets = await advantageTargetOptions(this.actor ?? this.object.item.actor, this.object.bonus.settingtype);
        }

        if (this.object.bonus.type === ADVANTAGE_MAX_BUFF) {
            data.capacityTargets = capacityTargetOptions(this.actor ?? this.object.item.actor, this.object.bonus.settingtype);
        }

        if (this.object.bonus.type === "sphere_buff") {
            data.sphereTargets = sphereTargetOptions(this.actor ?? this.object.item.actor, this.object.bonus.settingtype);
        }

        // A weapon's own entries offer only attack bonuses (see BonusHelper.EditBonus).
        // Older entries keep the full list, as in 7.4.0.
        const weaponLocal = this.object.weaponLocal;
        if (weaponLocal && Array.isArray(data.listData.BonusLista)
            && (this.object.bonus.settingtype === weaponLocal.setting)) {
            data.listData.BonusLista = data.listData.BonusLista.filter(option =>
                (option.value === "") || weaponLocal.types.includes(option.value));
        }
        // Older entries with a weapon category keep their category buttons and keep counting for the whole category.
        data.object.isWeaponLocal = !!weaponLocal && (this.object.bonus.settingtype === weaponLocal.setting);
        data.object.needsSingleAttribute = needsSingleAttribute(this.object.bonus.type, this.object.bonus.settingtype);

        data.object.canFollowRating = canFollowRating(this.object.item) && FOLLOW_RATING_BONUS_TYPES.includes(this.object.bonus.type);
        data.object.followsRating = data.object.canFollowRating && !!this.object.bonus.followrating;

        // A weapon's own bonus is ticked in the attack dialog instead.
        data.object.canChooseActivation = !!this.object.bonus.type && !data.object.isWeaponLocal;
        data.object.activation = bonusActivation(this.object.bonus, this.object.item);
        // A main power defaults to "always", so following its box is a choice that has to be stored.
        data.object.followItemValue = isMainPower(this.object.item) ? "item" : "";

        return data;
    }

    activateListeners(html) {
        super.activateListeners(html);

        html
            .find('.inputdata')
            .change(event => this._onsheetChange(event));

        // Add input event listener for movement_buff to clean and convert values as user types
        html
            .find('.inputdata[data-formid="bonus_value"]')
            .on('input', event => this._onMovementBuffInput(event));

        html
			.find('.selectdata')
			.change(event => this._onsheetChange(event));

        html
            .find('.actionbutton')
            .click(this._actionForm.bind(this));

        html
            .find('.savebutton')
            .click(this._saveForm.bind(this));
    }

    async _updateObject(event, formData){
        if (this.object.close) {
            this.close();
            return;
        }
    }

    close() {
        // do something for 'on close here'
        super.close()
    }

    _onMovementBuffInput(event) {
        // Only process if this is a movement_buff bonus
        if (this.object.bonus.type !== "movement_buff") {
            return;
        }

        const element = event.currentTarget;
        let value = element.value;

        element.value = normalizeMovementInput(value);
    }

    async _onsheetChange(event) {
        event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;

		const source = dataset.source;
        const dtype = dataset.dtype;
        let value = element.value;

        if (this.object.bonus.type === "movement_buff" && source === "value") {
            value = parseMovementInput(value, this.object.bonus.movementmode);
            if (value === null) {
                // Reject instead of trimming the input into a different number; the previous value stays.
                ui.notifications.warn(game.i18n.format(game.i18n.localize("wod.labels.bonus.invalidmovementvalue"), { value: element.value }));
                element.value = String(this.object.bonus.value ?? 0);
                return;
            }
        }
        else if (dtype == "Boolean") {
            value = element.checked;
        }
        else if ((dtype == "Number") && (value == "")) {
            value = 0;
        }
        else if (dtype == "Number") {
            try{
                // Use parseFloat for movement_buff to support decimal multipliers
                if (this.object.bonus.type === "movement_buff" && source === "value") {
                    value = parseFloat(value);
                } else {
                    value = parseInt(value);
                }

                if (isNaN(value)) {
                    value = 0;
                }
            }
            catch
            {
                value = 0;
            }
        }
        
        // Only an entry that already belongs to this weapon stays local; an old category entry keeps its scope.
        const wasWeaponLocal = !!this.object.weaponLocal
            && this.object.bonus.settingtype === this.object.weaponLocal.setting;

        const ownTargets = [ADVANTAGE_DICE_BUFF, ADVANTAGE_MAX_BUFF, "sphere_buff"];
        if (source === "type" && (ownTargets.includes(value) || ownTargets.includes(this.object.bonus.type))) {
            this.object.bonus.settingtype = "";
        }
        this.object.bonus[source] = value;

        if (source == "type") {
            this.object.bonus.value = 0;

            // New soak buffs default to all damage types; persist as "all" (not "").
            if (this.object.bonus.type == "soak_buff") {
                this.object.bonus.settingtype = "all";
            }
            if (wasWeaponLocal) {
                this.object.bonus.settingtype = this.object.weaponLocal.setting;
            }
        }
        if ((this.object.bonus.name == "") && (source == "type")) {
            let name = "wod.labels.new.bonus";

            this.object.bonus.name = game.i18n.localize(name);
        }

        this.object.cansave = true;

		this.render();
    }

    _actionForm(event) {
        event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;

		const source = dataset.source;
        let value = dataset.value;
        const dtype = dataset.dtype;

        if ((dtype == "Number") && (value == "")) {
            value = 0;
        }
        else if (dtype == "Number") {
            try{
                value = parseInt(value);

                if (isNaN(value)) {
                    value = 0;
                }
            }
            catch
            {
                value = 0;
            }
        }
        else if (dtype == "Boolean") {
            value = (value === "true");
        }
        
        this.object.bonus[source] = value;
        this.object.cansave = true;
        this.render();
    }

    async _saveForm(event) {
        if (this.object.close) {
            this.close();
            return;
        }

        event.preventDefault();
        
        if (this.object.item == undefined) {
             ui.notifications.warn(game.i18n.localize("wod.labels.bonus.savefail"));
             return;
        }

        const form = event.currentTarget.form;
        const nameInput = form.querySelector('[data-formid="bonus_name"]');
		let name = nameInput.value;

        if (name != this.object.bonus.name) {
            this.object.bonus.name = name;
        }

        const valueInput = form.querySelector('[data-formid="bonus_value"]');

        if (valueInput != null) {
            let value = valueInput.value;

            // Use parseFloat for movement_buff to support decimal multipliers
            if (this.object.bonus.type === "movement_buff") {
                const parsedValue = parseMovementInput(value, this.object.bonus.movementmode);
                if (parsedValue !== null && parsedValue != (parseFloat(this.object.bonus.value) || 0)) {
                    this.object.bonus.value = parsedValue;
                }
            } else {
                if (parseInt(value) != parseInt(this.object.bonus.value)) {
                    this.object.bonus.value = parseInt(value);
                }
            }
        }		

        // A category target only works with the plain attribute bonus; another attribute type needs one Attribute.
        if (needsSingleAttribute(this.object.bonus.type, this.object.bonus.settingtype)) {
            ui.notifications.warn(game.i18n.localize("wod.labels.bonus.chooseattribute"));
            return;
        }

        if (this.object.bonus.type === "sphere_buff") {
            const choices = sphereTargetOptions(this.actor ?? this.object.item.actor, this.object.bonus.settingtype);
            if (!choices.some(option => option.value === this.object.bonus.settingtype)) {
                ui.notifications.warn(game.i18n.localize("wod.labels.bonus.choosesphere"));
                return;
            }
        }

        if (this.object.bonus.type === ADVANTAGE_DICE_BUFF) {
            const choices = await advantageTargetOptions(this.actor ?? this.object.item.actor, this.object.bonus.settingtype);
            if (!choices.some(option => option.value === this.object.bonus.settingtype)) {
                ui.notifications.warn(game.i18n.localize("wod.labels.bonus.chooseadvantage"));
                return;
            }
        }

        if (this.object.bonus.type === ADVANTAGE_MAX_BUFF) {
            const choices = capacityTargetOptions(this.actor ?? this.object.item.actor, this.object.bonus.settingtype);
            if (!choices.some(option => option.value === this.object.bonus.settingtype)) {
                ui.notifications.warn(game.i18n.localize("wod.labels.bonus.choosepool"));
                return;
            }
        }

        const bonuslist = foundry.utils.duplicate(this.object.item.system.bonuslist);

        // Use parseFloat for movement_buff, parseInt for others
        const bonusValue = (this.object.bonus.type === "movement_buff")
            ? (parseFloat(this.object.bonus.value) || 0)
            : (parseInt(this.object.bonus.value) || 0);

        let settingtype = this.object.bonus.settingtype;
        if ((this.object.bonus.type == "soak_buff") && ((settingtype == "") || (settingtype == undefined))) {
            settingtype = "all";
        }

        let bonus = {
            name: this.object.bonus.name,
            settingtype: settingtype,
            type: this.object.bonus.type,
            value: bonusValue,
            isactive: this.object.bonus.isactive
        };
        if (bonus.type === "movement_buff") bonus.movementmode = this.object.bonus.movementmode ?? "multiply";
        if (this.object.bonus.followrating && canFollowRating(this.object.item) && FOLLOW_RATING_BONUS_TYPES.includes(bonus.type)) {
            bonus.followrating = true;
        }
        const activation = bonusActivation(this.object.bonus, this.object.item);
        if (activation && settingtype !== this.object.weaponLocal?.setting) {
            bonus.activation = activation;
        }

        bonuslist[this.object.bonusId] = bonus;
        await this.object.item.update({ "system.bonuslist": bonuslist });

        if (this.object.actor) {
            await this.object.actor.update({ "system.settings.isupdated": false });
        }

        ui.notifications.info(game.i18n.localize("wod.labels.bonus.savesuccess"));

        this.object.cansave = false;
        this.render();
    } 
}
