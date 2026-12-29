import { calculateTotals } from "../../scripts/totals.js";
import { resolveWeaponEra } from "../../scripts/select/era.js";
import { isGift, isGiftCostResource, isSpiritCharm, parsePowerCost, warnPowerCost } from "../../scripts/power-costs.js";
import { advantageRollValue } from "../../scripts/advantage-traits.js";

function validateGiftCost(item, changes) {
	const system = changes.system;
	if (!system || !isGift({type: item.type, system: {type: system.type ?? item.system?.type}})) return true;
	if (Object.hasOwn(system, "giftCostResource") && system.giftCostResource !== "" &&
		!isGiftCostResource(system.giftCostResource)) return false;
	if (Object.hasOwn(system, "giftCostAmount")) {
		const amount = parsePowerCost(system.giftCostAmount);
		if (amount === null) return false;
		system.giftCostAmount = amount;
	}
	return true;
}

/**
 * Extend the basic Item with some very simple modifications.
 * @extends {Item}
 */
export class WoDItem extends Item {

    /**
   * Augment the basic Item data model with additional dynamic data.
   */
    prepareData() {
        super.prepareData();
    }

    async _preCreate(data, options, user) {
		await super._preCreate(data, options, user);
		if (!validateGiftCost(this, data)) {
			warnPowerCost("invalid");
			return false;
		}
		if (Object.hasOwn(data.system ?? {}, "giftCostAmount") && isGift(this)) {
			this.updateSource({"system.giftCostAmount": data.system.giftCostAmount});
		}
		if (isSpiritCharm(this) && Object.hasOwn(data.system ?? {}, "essenceCost")) {
			const cost = parsePowerCost(data.system.essenceCost);
			if (cost === null) {
				ui.notifications.warn(game.i18n.localize("wod.charmEssence.invalid"));
				return false;
			}
			this.updateSource({"system.essenceCost": cost});
		}
		
		try {
			const updates = {};

			// Ensure system object exists in updates
			if (!data.system) {
				data.system = {};
			}

			if (data.type === "Ability" || data.type === "Advantage" || data.type === "Sphere" || data.type === "Realm" || data.type === "Splat") {
				updates["system.settings.iscreated"] = true;
				updates["system.settings.version"] = game.system.version;
			}
			else if (data.type === "Armor" || 
						data.type === "Melee Weapon" || 
						data.type === "Ranged Weapon" || 
						data.type === "Power" || 
						data.type === "Item" || 
						data.type === "Rote" || 
						data.type === "Fetish" || 
						data.type === "Feature" || 
						data.type === "Bonus" || 
						data.type === "Trait" || 
						data.type === "Experience" ){
				updates["system.iscreated"] = true;
				updates["system.version"] = game.system.version;
			}
			else {
				return;
			}

			const imgUrl = _getImage(data);

			if (imgUrl != "") {
				updates.img = imgUrl;
			}

			if (data.type === "Trait" && data.system?.type === "wod.types.shapeform") {
				updates["system.usesoaksettings"] = false;
			}

			if (data.type === "Ability") {
				if (!data.system.label || data.system.label === "") {
					updates["system.label"] = data.name;
				}

				if (!data.system.id || data.system.id === "") {
					updates["system.id"] = (data.name || "").toLowerCase().replace(/\s+/g, '');
				}
				if (!data.system.type || data.system.type === "") {
					updates["system.type"] = "wod.abilities.ability";
				}
			}	
			
			if ((data.type === "Advantage") && (options?.parent !== null) && (options?.parent !== undefined)) {
				updates["system.settings.order"] = options.parent.items.filter(i => i.type === "Advantage").length;
			}

			// Equipment era: inherit actor sheet era and normalize short keys → wod.era.*
			const equipmentWithEra = ["Armor", "Melee Weapon", "Ranged Weapon", "Item", "Fetish"];
			if (equipmentWithEra.includes(data.type)) {
				const parent = options?.parent;
				const sourceEra = data.system?.era || parent?.system?.settings?.era;
				const resolvedEra = resolveWeaponEra(sourceEra);
				if (data.system?.era !== resolvedEra) {
					updates["system.era"] = resolvedEra;
				}
			}

			// Apply updates using updateSource (Foundry v10+)
			if (Object.keys(updates).length > 0) {
				this.updateSource(updates);
			}
		}
		catch (err) {
			err.message = `Failed _preCreate Item ${data?.name}: ${err.message}`;
			console.error(err);
		}
	}

	async _onCreate(data, options, userId) {
		await super._onCreate(data, options, userId);
	}

	async _preUpdate(updateData, options, user) {
		if (!validateGiftCost(this, updateData)) {
			warnPowerCost("invalid");
			return false;
		}
		if (isSpiritCharm(this) && Object.hasOwn(updateData.system ?? {}, "essenceCost")) {
			const cost = parsePowerCost(updateData.system.essenceCost);
			if (cost === null) {
				ui.notifications.warn(game.i18n.localize("wod.charmEssence.invalid"));
				return false;
			}
			updateData.system.essenceCost = cost;
		}
		try {
			if (!updateData.system) {
				updateData.system = {};
			}

			if (updateData.type === "Ability") {
				updateData = await this._handleAbilitiesCalculations(updateData);
			}

			if (updateData.type === "Advantage") {
				updateData = await this._handleAdvantagesCalculations(updateData);
			}                

			if (updateData.type === "Sphere") {
				updateData = await this._handlePowerCalculations(updateData);
			}  

			if (updateData.type === "Power") {
				updateData = await this._handlePowerCalculations(updateData);
			} 			
		}
		catch (err) {
			ui.notifications.error(`Cannot update Item ${updateData.name}. Please check console for details.`);
			err.message = `Cannot update Item ${updateData.name}: ${err.message}`;
			console.error(err);
		}

		await super._preUpdate(updateData, options, user);
	}

	async _onUpdate(updateData, options, user) {
		// try {
		// 	const item = this;

		// 	if ((item) && (item?.actor !== undefined) && (item?.actor !== null)) {
		// 		const actor = await game.actors.get(item.actor._id);

		// 		if (actor !== undefined) {
		// 			let actorData = foundry.utils.duplicate(this.actor);
		// 			actorData = await calculateTotals(actorData);
		// 			actorData.system.settings.isupdated = false;
		// 			await this.actor.update(actorData);
		// 		}
		// 	}			
		// }
		// catch (err) {
		// 	ui.notifications.error(`Cannot update Item ${updateData.name}. Please check console for details.`);
		// 	err.message = `Cannot update Item ${updateData.name}: ${err.message}`;
		// 	console.error(err);
		// }

		await super._onUpdate(updateData, options, user);
	}

	static migrateData(source) {
		// Foundry v13+ migrates export metadata from flags to _stats.
		// Do this eagerly to avoid deprecated field access warnings in v14.
		// const hasLegacyExportSource = source?.flags && Object.prototype.hasOwnProperty.call(source.flags, "exportSource");
		// const hasCurrentExportSource = source?._stats && Object.prototype.hasOwnProperty.call(source._stats, "exportSource");
		// let migratedLegacyExportSource = false;

		// if (hasLegacyExportSource && !hasCurrentExportSource) {
		// 	// Read the own-property descriptor to avoid triggering deprecated getter shims.
		// 	const exportSourceDescriptor = Object.getOwnPropertyDescriptor(source.flags, "exportSource");
		// 	source._stats ??= {};
		// 	if (exportSourceDescriptor && Object.prototype.hasOwnProperty.call(exportSourceDescriptor, "value")) {
		// 		source._stats.exportSource = exportSourceDescriptor.value;
		// 		migratedLegacyExportSource = true;
		// 	}
		// }

		// // Only delete legacy data if _stats already has a value or if we just migrated one.
		// if (hasLegacyExportSource && (hasCurrentExportSource || migratedLegacyExportSource)) {
		// 	delete source.flags.exportSource;
		// }

	    source = super.migrateData(source)
	    return source;
	}

	async _handleAbilitiesCalculations(itemData) {
        try {
            const item = this;
			let actor = null;
			
			if ((item.actor !== undefined) && (item.actor !== null)) {
				actor = game.actors.get(item.actor._id);

				if (actor === undefined) {
					actor = item.actor;
				}
			}

			let traitMax = 5;

			if (actor !== null) {
				traitMax = actor.system.settings.abilities.defaultmaxvalue;
			}

			if (itemData.system.max === traitMax) {
				return itemData;
			}

            itemData.system.max = traitMax;

			if (itemData.system.value > traitMax) {
				itemData.system.value = traitMax;
			}
        }
        catch (err) {
            err.message = `Failed _handleAbilitiesCalculations Item ${item.name}: ${err.message}`;
            console.error(err);
        }

        return itemData;
    }

    async _handleAdvantagesCalculations(itemData) {
        try {
			const item = this;
			let actor = null;
			
			if ((item.actor !== undefined) && (item.actor !== null)) {
				actor = game.actors.get(item.actor._id);

				if (actor === undefined) {
					actor = item.actor;
				}
			}

            let traitMax = 5;
			// let bloodpoolMax = 10;
			// let bloodSpending = 1;
			let advantageRollSetting = true;  

			try {
                advantageRollSetting = CONFIG.worldofdarkness.rollSettings;
            } 
            catch (e) {
                advantageRollSetting = true;
            }


			if (actor !== null) {
				traitMax = actor.system.settings.powers.defaultmaxvalue;
			}

			if ((itemData.system?.id === "willpower") && (actor !== null)) {
			 	if ((CONFIG.worldofdarkness.attributeSettings === "5th") && (CONFIG.worldofdarkness.fifthEditionWillpowerSetting === "5th") && (actor !== null)) {
					if (actor.system.settings.variant !== "spirit") {
						itemData.system.permanent = parseInt(actor.system.attributes.composure.value) + parseInt(actor.system.attributes.resolve.value);
					}			 		
			 	}
			}

			if (itemData.system?.group == "virtue") {       
				itemData.system.max = traitMax;
			}

			if (itemData.system?.id == "path") {          
				let bearing = 0;

				if (itemData.system.permanent <= 1) {
					bearing = 2;
				}
				else if ((itemData.system.permanent >= 2) && (itemData.system.permanent <= 3)) {
					bearing = 1;
				}
				else if ((itemData.system.permanent >= 4) && (itemData.system.permanent <= 7)) {
					bearing = 0;
				}
				else if ((itemData.system.permanent >= 8) && (itemData.system.permanent <= 9)) {
					bearing = -1;
				}
				else if (itemData.system.permanent == 10) {
					bearing = -2;
				}

				itemData.system.bearing = bearing;
			} 

			if ((itemData.system?.settings?.usepermanent) && (itemData.system?.settings?.usetemporary)) {
			 	if (itemData.system.permanent > itemData.system.max) {
			 	    itemData.system.permanent = itemData.system.max;
			 	}
				
			 	if ((itemData.system.permanent < itemData.system.temporary) && (!itemData.system.settings.highertemporary)) {
			 	    itemData.system.temporary = itemData.system.permanent;
			 	}
			}

			if (itemData.system?.settings?.useroll) {
				itemData.system.roll = advantageRollValue(itemData.system, advantageRollSetting);
			}
        }
        catch (err) {
            err.message = `Failed _handleAdvantagesCalculations Item ${itemData.name}: ${err.message}`;
            console.error(err);
        }				

        return itemData;
    }

	async _handlePowerCalculations(itemData) {
        try {
            const item = this;			
			let actor = null;
			
			if ((item.actor !== undefined) && (item.actor !== null)) {
				actor = game.actors.get(item.actor._id);

				if (actor === undefined) {
					actor = item.actor;
				}
			}

			let traitMax = 5;

			if (actor !== null) {
				traitMax = actor.system.settings.powers.defaultmaxvalue;
			}

			if (itemData.system.max === traitMax) {
				return itemData;
			}

            itemData.system.max = traitMax;

			if (itemData.system.value > traitMax) {
				itemData.system.value = traitMax;
			}
        }
        catch (err) {
            err.message = `Failed _handlePowerCalculations Item ${item.name}: ${err.message}`;
            console.error(err);
        }

        return itemData;
    }
}

function _getImage(item) {
	if (item.type == "Armor") {
		return "systems/worldofdarkness/assets/img/items/armor.svg";
	}

	if (item.type == "Fetish") {
		return "systems/worldofdarkness/assets/img/items/fetish.svg";
	}

	if (item.type == "Item") {
		
	}

	if ((item.type == "Melee Weapon") && (item.system.isnatural)) {
		return "systems/worldofdarkness/assets/img/items/naturalweapons.svg";
	}

	if ((item.type == "Melee Weapon") && (!item.system.isnatural)) {
		return "systems/worldofdarkness/assets/img/items/meleeweapons.svg";
	}

	if (item.type == "Ranged Weapon") {
		return "systems/worldofdarkness/assets/img/items/rangedweapons.svg";
	}

	if (item.type == "Feature") {
		return "systems/worldofdarkness/assets/img/items/feature.svg";
	}

	if (item.type == "Experience") {
		return "systems/worldofdarkness/assets/img/items/feature.svg";
	}

	if (item.type == "Splat") {
		return "systems/worldofdarkness/assets/img/items/skills.svg";
	}

	if (item.type == "Ability") {
		return "systems/worldofdarkness/assets/img/items/feature.svg";
	}

	if (item.type == "Advantage") {
		return "systems/worldofdarkness/assets/img/items/feature.svg";
	}

	if (item.type == "Sphere") {
		return "systems/worldofdarkness/assets/img/items/mainpower_mage.svg";
	}

	if (item.type == "Realm") {
		return "systems/worldofdarkness/assets/img/items/mainpower_changeling.svg";
	}

	if (item.type == "Power") {
		if ((item.system.type == "wod.types.discipline") /*|| (item.system.type == "wod.types.disciplinepath")*/) {
			return "systems/worldofdarkness/assets/img/items/mainpower_vampire.svg";
		}

		if ((item.system.type == "wod.types.disciplinepower") /*|| (item.system.type == "wod.types.disciplinepathpower")*/ || (item.system.type == "wod.types.combination")) {
			return "systems/worldofdarkness/assets/img/items/power_vampire.svg";
		}

		if ((item.system.type == "wod.types.ritual") && (item.system.game == CONFIG.worldofdarkness.sheettype.vampire.toLowerCase())) {
			return "systems/worldofdarkness/assets/img/items/ritual_vampire.svg";
		}

		if (item.system.type == "wod.types.art") {
			return "systems/worldofdarkness/assets/img/items/mainpower_changeling.svg";
		}

		if (item.system.type == "wod.types.artpower") {
			return "systems/worldofdarkness/assets/img/items/power_changeling.svg";
		}

		if (item.system.type == "wod.types.edge") {
			return "systems/worldofdarkness/assets/img/items/mainpower_hunter.svg";
		}

		if (item.system.type == "wod.types.edgepower") {
			return "systems/worldofdarkness/assets/img/items/power_hunter.svg";
		}

		if (item.system.type == "wod.types.lore") {
			return "systems/worldofdarkness/assets/img/items/mainpower_demon.svg";
		}

		if (item.system.type == "wod.types.lorepower") {
			return "systems/worldofdarkness/assets/img/items/power_demon.svg";
		}

		if ((item.system.type == "wod.types.arcanoi")||(item.system.type == "wod.types.stain")||(item.system.type == "wod.types.horror")) {
			return "systems/worldofdarkness/assets/img/items/mainpower_wraith.svg";
		}

		if (item.system.type == "wod.types.arcanoipower") {
			return "systems/worldofdarkness/assets/img/items/power_wraith.svg";
		}

		if (item.system.type == "wod.types.hekau") {
			return "systems/worldofdarkness/assets/img/items/mainpower_mummy.svg";
		}

		if (item.system.type == "wod.types.hekaupower") {
			return "systems/worldofdarkness/assets/img/items/power_mummy.svg";
		}

		if ((item.system.type == "wod.types.exaltedcharm") || (item.system.type == "wod.types.exaltedsorcery")) {
			return "systems/worldofdarkness/assets/img/items/power_exalted.svg";
		}

		if (item.system.type == "wod.types.numina") {
			return "systems/worldofdarkness/assets/img/items/mainpower_mage.svg";
		}

		if (item.system.type == "wod.types.numinapower") {
			return "systems/worldofdarkness/assets/img/items/power_mage.svg";
		}

		if ((item.system.type == "wod.types.ritual") && (item.system.game == "demon")) {
			return "systems/worldofdarkness/assets/img/items/ritual_demon.svg";
		}

		if (item.system.type == "wod.types.gift") {
			return "systems/worldofdarkness/assets/img/items/power_werewolf.svg";
		}

		if (item.system.type == "wod.types.rite") {
			return "systems/worldofdarkness/assets/img/items/ritual_werewolf.svg";
		}

		return "systems/worldofdarkness/assets/img/items/power.svg";
	}

	if (item.type == "Rote") {
		return "systems/worldofdarkness/assets/img/items/rote_mage.svg";
	}

	return "";
}
