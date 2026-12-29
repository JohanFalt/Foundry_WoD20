import { ADVANTAGE_DICE_BUFF, advantageTargetOptions } from "../../scripts/advantage-dice-bonus.js";
import { sphereTargetOptions } from "../../scripts/sphere-rating.js";
import { ADVANTAGE_MAX_BUFF, capacityTargetOptions } from "../../scripts/advantage-capacity.js";
import ActionHelper from "../../scripts/action-helpers.js";
import BonusHelper from "../../scripts/bonus-helpers.js"
import AspectHelper from "../../scripts/aspect-helpers.js";
import SelectHelper from "../../scripts/select-helpers.js"
import { calculateTotals } from "../../scripts/totals.js";
import { normalizeMovementInput, parseMovementInput } from "../../scripts/movement-input.js";
import { needsSingleAttribute } from "../../scripts/attribute-category.js";

export default class WoDItemSheet extends foundry.appv1.sheets.ItemSheet {
	
	static get defaultOptions() {
		return foundry.utils.mergeObject(super.defaultOptions, {
			classes: [`wod20 wod-item`],
			dragDrop: [{
				dragSelector: null,
				dropSelector: null
			}]
		});
	}

	constructor(item, options) {
		super(item, options);

		//this.locked = item.system.iscreated;
		this.locked = item.permission < 3;
		this.isCharacter = false;	
		this.isGM = game.user.isGM;	
		this.game = game;
	}

	/** @override */
	get template() {
		let sheet = this.item.type;
		sheet = sheet.toLowerCase().replace(" ", "");

		return `systems/worldofdarkness/templates/sheets/${sheet}-sheet.html`;
	}

	/** @override */
	async getData() {
		const itemData = foundry.utils.duplicate(this.item);		

		if (this.isEditable && !itemData.system.iscreated) {
			itemData.system.version = game.system.version;
			itemData.system.iscreated = true;
			await this.item.update(itemData);
		}

		if (this.isEditable && itemData.type == "Bonus") {
			if ((itemData.name == game.i18n.localize("wod.labels.new.bonus")) && (itemData.system.type != "")) {
				itemData.name = game.i18n.localize(CONFIG.worldofdarkness.bonus[itemData.system.type]);

				await this.item.update(itemData);
			}

			// Soak buff "all damage types" must persist as "all" (not empty string).
			if ((itemData.system.type == "soak_buff") && (itemData.system.settingtype == "")) {
				itemData.system.settingtype = "all";

				await this.item.update(itemData);
			}
		}
		if (this.isEditable && itemData.type == "Fetish") {
			if ((itemData.system.type == "wod.types.fetish") && (!itemData.system.isrollable)) {
				itemData.system.isrollable = true;	

				await this.item.update(itemData);
			}
			if ((itemData.system.type == "wod.types.talen") && (itemData.system.isrollable)) {
				itemData.system.isrollable = false;	

				await this.item.update(itemData);	
			}			
		}
		if (this.isEditable && itemData.type == "Power") {
			if ((itemData.system.type == "wod.types.artpower") && (!itemData.system.isrollable)) {
				itemData.system.isrollable = true;	

				await this.item.update(itemData);
			}
		}

		const data = await super.getData();

		data.config = CONFIG.worldofdarkness;
		data.worldofdarkness = game.worldofdarkness;
		data.userpermissions = ActionHelper._getUserPermissions(game.user);
		data.graphicsettings = ActionHelper._getGraphicSettings();
		data.listData = SelectHelper.SetupItem(this.item);
        if (this.item.system.type === ADVANTAGE_DICE_BUFF) {
            data.advantageTargets = await advantageTargetOptions(this.item.actor, this.item.system.settingtype);
        }
        if (this.item.system.type === ADVANTAGE_MAX_BUFF) {
            data.capacityTargets = capacityTargetOptions(this.item.actor, this.item.system.settingtype);
        }
        if (this.item.system.type === "sphere_buff") {
            data.sphereTargets = sphereTargetOptions(this.item.actor, this.item.system.settingtype);
        }

		data.locked = this.locked || !data.editable;
		data.isCharacter = this.isCharacter;
		data.isGM = game.user.isGM;	
		data.hasChimerical = false;
		data.iswerewolf = false;
		//data.canEdit = this.item.isOwner || game.user.isGM;		

		if (this.item.actor != null) {
			data.hasActor = true;
			data.actor = this.item.actor;

			if (data.actor.type == "PC") {
				data.hasChimerical = data.actor.system.settings.usechimerical;
				data.iswerewolf = data.actor.splat == CONFIG.worldofdarkness.splat.werewolf || data.actor.splat == CONFIG.worldofdarkness.splat.changingbreed;
			}
			else if (data.actor.system?.listdata?.settings?.haschimericalhealth != undefined) {
				data.hasChimerical = data.actor.system?.listdata?.settings?.haschimericalhealth;
				data.iswerewolf = data.actor.type == CONFIG.worldofdarkness.sheettype.werewolf || data.actor.type == CONFIG.worldofdarkness.splat.changingbreed;
			}			
		}
		else {
			data.hasActor = false;
			data.hasChimerical = true;
			data.iswerewolf = true;
		}

		// set color based on item type
		if (this.item.sheetType == undefined) {
			data.sheettype = "";
		}
		else if ((this.item.sheetType != CONFIG.worldofdarkness.sheettype.changingbreed) && (this.item.sheetType != CONFIG.worldofdarkness.splat.changingbreed) ) {
            data.sheettype = this.item.sheetType.toLowerCase() + "Item";
        }
        else {
            data.sheettype = "werewolfItem";
        }

		// if that fails set color based on actor type
		if ((data.sheettype == "") && (data.hasActor)) {
			if ((data.actor.type != CONFIG.worldofdarkness.sheettype.changingbreed) && (data.actor.type != CONFIG.worldofdarkness.splat.changingbreed)) {
				data.sheettype = data.actor.type.toLowerCase() + "Item";
			}
			else {
				data.sheettype = "werewolfItem";
			}
		}

		if (((data.item.system.type == "wod.types.apocalypticform") || (data.item.system.type == "wod.types.shapeform")) && (data.hasActor)) {
			const items = [];	

			for (const i of this.actor.items) {
				if ((i.type == "Bonus") && (i.system.parentid == data.item._id)) {
					items.push(i);
				}
			}

			data.bonus = items;
		}	

		// Foundry's editor reads its initial value from the live Item. Enrich only the read-only preview.
		if (data.locked) {
			const options = {secrets: this.item.isOwner, relativeTo: this.item};
			const editor = foundry.applications.ux.TextEditor.implementation;
			const {description, details} = this.item.system;
			if (description != null) data.enrichedDescription = await editor.enrichHTML(description, options);
			if (details != null) data.enrichedDetails = await editor.enrichHTML(details, options);
		}

		if (data.item.system?.type === "wod.types.shapeform") {
			const icon = (data.item.system.icon ?? "").trim();
			const tokenimage = (data.item.system.tokenimage ?? "").trim();

			data.hasShapeIcon = icon.length > 0;
			data.hasShapeTokenImage = tokenimage.length > 0;
			data.shapeIconDisplay = data.hasShapeIcon ? icon : "icons/svg/mystery-man.svg";
			
			if (data.hasShapeTokenImage) {
				data.shapeTokenDisplay = tokenimage;
			}
			else if (data.hasActor && data.actor?.img) {
				data.shapeTokenDisplay = data.actor.img;
			}
			else {
				data.shapeTokenDisplay = "icons/svg/mystery-man.svg";
			}
		}

		if (data.item.system?.type === "wod.types.aspect") {
			data.shapeformLinkList = {
				"": game.i18n.localize("wod.labels.aspect.unlinked")
			};
			if (data.hasActor && this.actor?.items) {
				const forms = this.actor.items.filter(item => AspectHelper.isShapeform(item));
				forms.sort((a, b) => {
					const orderA = a.system?.order !== undefined ? Number(a.system.order) : 999;
					const orderB = b.system?.order !== undefined ? Number(b.system.order) : 999;
					if (orderA !== orderB) return orderA - orderB;
					return String(a.name || "").localeCompare(String(b.name || ""));
				});
				for (const form of forms) {
					const label = form.system?.label || form.name;
					data.shapeformLinkList[form.id] = game.i18n.localize(label) !== label
						? game.i18n.localize(label)
						: label;
				}
			}
		}

		console.log(`${data.item.name} - (${data.item.type})`);
		console.log(data.item);

		return data;
	}

	/** @override */
	_canDragDrop(_selector) {
		return this.isEditable;
	}

	/** @override */
	async _onDrop(event) {
		const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);

		if (data.type === "Item" || (typeof data.uuid === "string" && (data.uuid.startsWith("Item.") || data.uuid.startsWith("Compendium.")))) {
			if (data.type !== "Item") {
				data.type = "Item";
			}
			return this._onDropItem(event, data);
		}

		return super._onDrop(event);
	}

	async _onDropItem(event, data) {
		const droppedItem = await Item.implementation.fromDropData(data);

		if (droppedItem.type !== "Bonus") {
			return super._onDrop(event);
		}

		const handled = await BonusHelper.handleBonusDropOnItem(this.item, droppedItem);
		if (handled) {
			this.render();
		}
		return handled;
	}

	/** @override */
	activateListeners(html) {
		super.activateListeners(html);

		// lock button
		html
			.find(".lock-btn")
			.click(this._onToggleLocked.bind(this));

		html
			.find(".resource-value > .resource-value-step")
			.click(this._onDotCounterChange.bind(this));

		html
            .find('.item-bonusvalue-button')
            .click(this._setBonus.bind(this));

		html
            .find('.dialog-attribute-button')
            .click(this._setAttribute.bind(this));

		html
            .find('.item-property')
            .click(this._setProperty.bind(this));

		// Add input event listener for movement_buff to clean and convert values as user types
		if (this.item.type === "Bonus" && this.item.system.type === "movement_buff") {
			html
				.find('input[name="system.value"]')
				.on('input', event => this._onMovementBuffInput(event))
				.on('change', event => this._onMovementBuffChange(event));
		}

		// items
		html
			.find(".item-create")
			.click(this._onItemCreate.bind(this));

		html
			.find(".item-edit")
			.click(this._onItemEdit.bind(this));

		html
			.find(".item-delete")
			.click(this._onItemDelete.bind(this));

		html
			.find(".image-clear")
			.click(this._onImageClear.bind(this));

		if (this.item.type === "Trait" && this.item.system.type === "wod.types.shapeform") {
			html
				.find(".switch")
				.click(this._switchSetting.bind(this));
		}
	}

	async _switchSetting(event) {
		event.preventDefault();

		if (this.item.type !== "Trait" || this.item.system.type !== "wod.types.shapeform") {
			return;
		}

		if (this.locked) {
			ui.notifications.warn(game.i18n.localize("wod.system.sheetlocked"));
			return;
		}

		const dataset = event.currentTarget.dataset;
		const source = dataset.source;
		const type = dataset.switchtype;
		const itemData = foundry.utils.duplicate(this.item);

		if (source === "usesoaksettings") {
			itemData.system.usesoaksettings = !itemData.system.usesoaksettings;
		}
		else if (source === "soak") {
			itemData.system.soak ??= {
				bashing: { isrollable: true },
				lethal: { isrollable: false },
				aggravated: { isrollable: false }
			};
			itemData.system.soak[type].isrollable = !itemData.system.soak[type].isrollable;
		}
		else {
			return;
		}

		await this.item.update(itemData);

		const parentActor = this.item.actor;
		if (parentActor?.type === "PC") {
			let actorData = foundry.utils.duplicate(parentActor);
			actorData = await calculateTotals(actorData);
			actorData.system.settings.isupdated = false;
			await parentActor.update(actorData);
		}

		this.render();
	}

	async _updateObject(event, formData) {
		// V1 serializes every mounted ProseMirror editor, even on a name-only submit.
		for (const field of ["system.description", "system.details"]) {
			if (field in formData && this.editors[field]?.instance?.isDirty() === false) delete formData[field];
		}

		// A category target only works with the plain attribute bonus. After a change to another
		// attribute type the target is cleared, so a specific Attribute has to be chosen.
		if (this.item.type === "Bonus") {
			const type = formData["system.type"] ?? this.item.system.type;
			const settingtype = formData["system.settingtype"] ?? this.item.system.settingtype;

			const ownTargets = [ADVANTAGE_DICE_BUFF, ADVANTAGE_MAX_BUFF, "sphere_buff"];
			if (ownTargets.includes(type) && this.item.system.type !== type) {
                formData["system.settingtype"] = "";
            } else if (type === ADVANTAGE_DICE_BUFF && "system.settingtype" in formData) {
                const choices = await advantageTargetOptions(this.item.actor, this.item.system.settingtype);
                if (!choices.some(option => option.value === settingtype)) {
                    // Drop only the target; the rest of the form is still saved.
                    delete formData["system.settingtype"];
                    ui.notifications.warn(game.i18n.localize("wod.labels.bonus.chooseadvantage"));
                }
            } else if (type === ADVANTAGE_MAX_BUFF && "system.settingtype" in formData) {
                const choices = capacityTargetOptions(this.item.actor, this.item.system.settingtype);
                if (!choices.some(option => option.value === settingtype)) {
                    delete formData["system.settingtype"];
                    ui.notifications.warn(game.i18n.localize("wod.labels.bonus.choosepool"));
                }
            } else if (type === "sphere_buff" && "system.settingtype" in formData) {
                const choices = sphereTargetOptions(this.item.actor, this.item.system.settingtype);
                if (!choices.some(option => option.value === settingtype)) {
                    delete formData["system.settingtype"];
                    ui.notifications.warn(game.i18n.localize("wod.labels.bonus.choosesphere"));
                }
            } else if (ownTargets.includes(this.item.system.type) && type !== this.item.system.type) {
                formData["system.settingtype"] = "";
            } else if (needsSingleAttribute(type, settingtype)) {
				formData["system.settingtype"] = "";
				ui.notifications.warn(game.i18n.localize("wod.labels.bonus.chooseattribute"));
			}
		}

		const parentidChanging = AspectHelper.isAspect(this.item) && ("system.parentid" in formData);
		const result = await super._updateObject(event, formData);

		if (parentidChanging && this.actor) {
			await AspectHelper.setAspectFormLink(this.item, this.actor, this.item.system.parentid || "");
			if (this.actor.type === "PC") {
				let actorData = foundry.utils.duplicate(this.actor);
				actorData = await calculateTotals(actorData);
				actorData.system.settings.isupdated = false;
				await this.actor.update(actorData);
			}
		}

		return result;
	}

	async _onToggleLocked(event) {
		event.preventDefault();

		this.locked = !this.locked;

		this._render();
	}

	_onMovementBuffInput(event) {
		// Only process if this is a movement_buff bonus
		if (this.item.type !== "Bonus" || this.item.system.type !== "movement_buff") {
			return;
		}

		const element = event.currentTarget;
		let value = element.value;

		element.value = normalizeMovementInput(value);
	}

	_onMovementBuffChange(event) {
		// Only process if this is a movement_buff bonus
		if (this.item.type !== "Bonus" || this.item.system.type !== "movement_buff") {
			return;
		}

		const element = event.currentTarget;
		let value = element.value;

		const parsedValue = parseMovementInput(value, this.item.system.movementmode);
		if (parsedValue === null) {
			// Reject instead of trimming the input into a different number; the saved value stays.
			ui.notifications.warn(game.i18n.format(game.i18n.localize("wod.labels.bonus.invalidmovementvalue"), { value }));
			element.value = String(this.item.system.value ?? 0);
			return;
		}
		element.value = String(parsedValue);
	}

	async _setBonus(event) {
        event.preventDefault();

        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".item-bonusvalue-button");
        const bonus = element.value;   

        steps.removeClass("active");

        steps.each(function (i) {
            if (this.value == bonus) {
                $(this).addClass("active");
            }
        });

		const itemData = foundry.utils.duplicate(this.item);
		// Use parseFloat for movement_buff to support decimal multipliers
		if (this.item.system.type === "movement_buff") {
			itemData.system.value = parseFloat(bonus) || 0;
		} else {
			itemData.system.value = parseInt(bonus);
		}
		await this.item.update(itemData);
		this.render();
    }

	async _setAttribute(event) {
        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-attribute-button");
        const attribute = element.value || element.dataset?.value || "";

		steps.removeClass("active");

        steps.each(function (i) {
            if (this.value == attribute) {
                $(this).addClass("active");
            }
        });

		const itemData = foundry.utils.duplicate(this.item);
		itemData.system.settingtype = attribute;
		await this.item.update(itemData);
		this.render();
    }

	async _setProperty(event) {
		event.preventDefault();
		const element = event.currentTarget;
		const dataset = element.dataset;

		const type = dataset.type;
		const game = dataset.game;
		const id = dataset.typeid;
		const itemData = foundry.utils.duplicate(this.item);
		
		if (type == "combination") {
			if (itemData.system.property[id] != undefined) {
				var e = document.getElementById("combination_name_"+id);
				const discipline = e.value;

				e = document.getElementById("combination_rating_"+id);
				const rating = e.value;

				let property = {
					discipline: discipline,
					value: parseInt(rating)
				}

				itemData.system.property[id] = property;
				await this.item.update(itemData);
				this.render();
				return;
			}
			/* else {
				ui.notifications.error(`Property row on item do not exist, rowId: ${id}`);
			} */
		}	

		return;		
	}

	async _onItemCreate(event) {
		event.preventDefault();

		const type = $(event.currentTarget).data("type");
		const game = $(event.currentTarget).data("game");
		const itemData = foundry.utils.duplicate(this.item);

		if ((type == "combination") && (game == CONFIG.worldofdarkness.sheettype.vampire.toLowerCase())) {
			let property = {
				discipline: "",
				value: 0
			}
			itemData.system.property.push(property);
		}	
		if (type == "bonus") {
			let bonus = {
				name: "",
				settingtype: "",
				type: "",
				value: 0,
				isactive: this.item.system.isactive
			}

			// A weapon's own bonus starts as an attack dice bonus and off; the GM sets it on by default in the bonus editor.
			if (BonusHelper.isWeaponItem(this.item)) {
				bonus.settingtype = BonusHelper.WEAPON_LOCAL_SETTING;
				bonus.type = "attack_buff";
				bonus.isactive = false;
			}

			if (!Array.isArray(itemData.system.bonuslist)) {
				itemData.system.bonuslist = [];
			}
			itemData.system.bonuslist.push(bonus);			
		}

		await this.item.update(itemData);
		this.render();
	}

	async _onItemEdit(event) {
		event.preventDefault();
        event.stopPropagation();

		const type = $(event.currentTarget).data("type");
		const id = $(event.currentTarget).data("id");	
		
		if (type == "bonus") {
			await BonusHelper.EditBonus(this.actor, this.item, id);
		}

		this.render();
	}

	async _onItemDelete(event) {
		event.preventDefault();

		if (this.locked) {
			ui.notifications.warn(this.game.i18n.localize("wod.system.sheetlocked"));
			return;
		}

		const itemId = $(event.currentTarget).data("item-id");
		const type = $(event.currentTarget).data("type");

		if (type == "bonus") {
			const itemData = foundry.utils.duplicate(this.item);

			if (!Array.isArray(itemData.system.bonuslist)) {
				itemData.system.bonuslist = [];
			}

			itemData.system.bonuslist.splice(itemId, 1);

			await this.item.update(itemData);
		}
		else if (type == "combination") {
			const itemData = foundry.utils.duplicate(this.item);
			itemData.system.property.splice(itemId, 1);

			await this.item.update(itemData);
		}
		
		this.render();  
	}

	_onImageClear(event) {
		event.preventDefault();

		if (this.locked) {
			ui.notifications.warn(game.i18n.localize("wod.system.sheetlocked"));
			return;
		}

		const imageField = $(event.currentTarget).data("image-field");
		const update = {};
		foundry.utils.setProperty(update, imageField, "");

		this.item.update(update);
	}

	_onDotCounterChange(event) {
		event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;
				
		const index = Number(dataset.index);
		const parent = $(element.parentNode);
		const fieldStrings = parent[0].dataset.name;
		const fields = fieldStrings.split(".");
		const steps = parent.find(".resource-value-step");

		if (index < 0 || index > steps.length) {
			return;
		}

		steps.removeClass("active");

		if (fields[1] === "spheres") {
			const itemData = foundry.utils.duplicate(this.item);
			
			if ((itemData.system[fields[2]] == 1) && (index == 0)) {
				this._assignToItemField(fields, 0);

				return;
			}
		}
		
		steps.each(function (i) {
			if (i <= index) {
				$(this).addClass("active");
			}
		});

		this._assignToItemField(fields, index + 1);
	}

	_assignToItemField(fields, value) {
		const itemData = foundry.utils.duplicate(this.item);		

		if (fields[1] === "spheres") {
			itemData.system[fields[2]] = value;
			this.item.update(itemData);
		}		
	}	
}


