import * as BonusDialog from "../dialogs/dialog-bonus.js";
import { attributeBuffMatches } from "./attribute-category.js";
import { bonusActivation, bonusValue, isEntryActive, MAIN_POWER_TYPES } from "./bonus-rating.js";

export default class BonusHelper {

    /** Power system types that expose the embedded bonus list on item sheets. */
    static POWER_TYPES_WITH_BONUSES = [
        "wod.types.artpower",
        "wod.types.disciplinepower",
        "wod.types.combination",
        "wod.types.edgepower",
        "wod.types.lorepower",
        "wod.types.arcanoipower",
        "wod.types.hekaupower",
        "wod.types.numinapower",
        "wod.types.gift",
        "wod.types.charm",
        "wod.types.horror",
        "wod.types.stain",
        "wod.types.exaltedcharm",
        "wod.types.power",
        ...MAIN_POWER_TYPES
    ];

    /** Item types whose own bonuses apply only when attacking with that item. */
    static WEAPON_ITEM_TYPES = ["Melee Weapon", "Ranged Weapon"];

    /** Bonus types a weapon can carry for its own attacks. */
    static WEAPON_BONUS_TYPES = ["attack_buff", "attack_diff"];

    /**
     * settingtype of a bonus that belongs to the weapon carrying it. It never equals a
     * "TYPES.Item.*" category, so the category totals (GetAttackBuff, GetAttackDiff) skip it.
     */
    static WEAPON_LOCAL_SETTING = "weapon_local";

    static isWeaponItem(item) {
        return this.WEAPON_ITEM_TYPES.includes(item?.type);
    }

    /**
     * Whether a bonuslist entry is a weapon's own attack bonus, as opposed to an older
     * entry with a weapon category, which keeps counting for every weapon of that category.
     * @param {object} entry
     * @returns {boolean}
     */
    static isWeaponLocalBonus(entry) {
        return entry?.settingtype === this.WEAPON_LOCAL_SETTING && this.WEAPON_BONUS_TYPES.includes(entry?.type);
    }

    /**
     * The weapon's own attack bonuses as shown in the attack dialog. Read once when the dialog
     * opens; the roll uses these values, not the bonuslist index.
     * @param {Item|object} item
     * @returns {{name: string, type: string, value: number, checked: boolean}[]}
     */
    static getWeaponLocalBonuses(item) {
        if (!this.isWeaponItem(item)) {
            return [];
        }

        return this.asBonuslist(item.system?.bonuslist)
            .filter(entry => this.isWeaponLocalBonus(entry))
            .map(entry => ({
                name: entry.name ?? "",
                type: entry.type,
                value: parseInt(entry.value) || 0,
                checked: entry.isactive === true
            }));
    }

    /**
     * Normalize embedded bonuslist data to a safe array.
     * @param {*} bonuslist
     * @returns {object[]}
     */
    static asBonuslist(bonuslist) {
        return Array.isArray(bonuslist) ? bonuslist : [];
    }

    /**
     * Whether an item document supports embedded bonuses in system.bonuslist.
     * Mirrors templates/sheets/parts/item_bonus.html visibility rules.
     * @param {Item} item
     * @returns {boolean}
     */
    static supportsEmbeddedBonuses(item) {
        if (!item?.system || !Array.isArray(item.system.bonuslist)) {
            return false;
        }

        const itemType = item.type;
        const systemType = item.system.type ?? "";

        if (itemType === "Power") {
            return this.POWER_TYPES_WITH_BONUSES.includes(systemType);
        }

        if (this.isWeaponItem(item)) {
            return true;
        }

        if (["Rote", "Fetish", "Item", "Trait", "Feature"].includes(itemType)) {
            return systemType !== "wod.types.talen";
        }

        return false;
    }

    /**
     * Convert a world/compendium Bonus item into a bonuslist entry.
     * @param {Item} bonusItem
     * @param {boolean} [defaultIsActive=false]
     * @returns {object}
     */
    static bonusItemToListEntry(bonusItem, defaultIsActive = false) {
        const src = bonusItem.system ?? {};
        let settingtype = src.settingtype ?? "";

        if (src.type === "soak_buff" && settingtype === "") {
            settingtype = "all";
        }

        const value = src.type === "movement_buff"
            ? (parseFloat(src.value) || 0)
            : (parseInt(src.value) || 0);

        const entry = {
            name: bonusItem.name ?? "",
            settingtype,
            type: src.type ?? "",
            value,
            isactive: src.isactive ?? defaultIsActive
        };
        if (src.type === "movement_buff") entry.movementmode = src.movementmode ?? "multiply";
        return entry;
    }

    /**
     * Append a dropped Bonus item to a target item's bonuslist.
     * @param {Item} targetItem
     * @param {Item} bonusItem
     * @returns {Promise<{success: boolean, reason?: string, entry?: object}>}
     */
    static async applyDroppedBonus(targetItem, bonusItem) {
        if (bonusItem.type !== "Bonus") {
            return { success: false, reason: "notbonus" };
        }

        if (targetItem.id === bonusItem.id || targetItem._id === bonusItem._id) {
            return { success: false, reason: "self" };
        }

        if (!this.supportsEmbeddedBonuses(targetItem)) {
            return { success: false, reason: "unsupported" };
        }

        if (!bonusItem.system?.type) {
            return { success: false, reason: "incomplete" };
        }

        const itemData = foundry.utils.duplicate(targetItem);
        if (!Array.isArray(itemData.system.bonuslist)) {
            itemData.system.bonuslist = [];
        }

        const entry = this.bonusItemToListEntry(
            bonusItem,
            targetItem.system.isactive ?? false
        );

        if (this.isWeaponItem(targetItem)) {
            if (!this.WEAPON_BONUS_TYPES.includes(entry.type)) {
                return { success: false, reason: "weapontype" };
            }
            if ((entry.settingtype !== "") && (entry.settingtype !== `TYPES.Item.${targetItem.type}`)) {
                return { success: false, reason: "weaponmismatch" };
            }
            entry.settingtype = this.WEAPON_LOCAL_SETTING;
        }
        itemData.system.bonuslist.push(entry);

        await targetItem.update(itemData);

        const actor = targetItem.actor;
        if (actor) {
            await actor.update({ "system.settings.isupdated": false });
        }

        return { success: true, entry };
    }

    /**
     * Handle dropping a Bonus item onto an item sheet.
     * @param {Item} targetItem
     * @param {Item} droppedItem
     * @returns {Promise<boolean|null>} true/false when handled, null if not a Bonus drop
     */
    static async handleBonusDropOnItem(targetItem, droppedItem) {
        if (droppedItem.type !== "Bonus") {
            return null;
        }

        if (!targetItem.isOwner) {
            return false;
        }

        const result = await this.applyDroppedBonus(targetItem, droppedItem);

        if (!result.success) {
            const reasonKeys = {
                unsupported: "wod.labels.drop.bonusnounsupported",
                incomplete: "wod.labels.drop.bonusincomplete",
                self: "wod.labels.drop.bonusself",
                weapontype: "wod.labels.drop.bonusweapontype",
                weaponmismatch: "wod.labels.drop.bonusweaponmismatch",
                notbonus: "wod.labels.drop.bonusnounsupported"
            };
            const key = reasonKeys[result.reason] ?? "wod.labels.drop.bonusnounsupported";
            ui.notifications.warn(game.i18n.localize(key));
            return false;
        }

        let message = game.i18n.localize("wod.labels.drop.bonusadded");
        message = message.replace("{1}", droppedItem.name);
        message = message.replace("{2}", targetItem.name);
        ui.notifications.info(message);

        return true;
    }

    /**
     * Retrieves all bonus items from a list that match a specific parent id
     * @param {Array} itemList - The list of items to search through
     * @param {string} id - Parent id to match against
     * @returns {Array} List of bonus items that match the parent id
     */
    static getBonuses(itemList, id) {
        let bonusList = [];

        for (const i of itemList) {
            if ((i.type == "Bonus") && (i.system.parentid == id)) {
                bonusList.push(i);
            }
        }

        return bonusList;
    }

    /**
     * Creates an attribute difference bonus item that modifies an attribute
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {string} attribute - The attribute to modify
     * @param {number} value - The bonus value (can be negative)
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for attribute difference bonus
     */
    static async CreateAttributeDiff(id, name, attribute, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                settingtype: attribute,
                type: "attribute_diff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates an attribute buff bonus item that adds bonus to an attribute
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {string} attribute - The attribute to receive bonus
     * @param {number} value - The bonus value
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for attribute buff bonus
     */
    static async CreateAttributeBuff(id, name, attribute, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                settingtype: attribute,
                type: "attribute_buff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates an attribute fixed value bonus item that sets an attribute to a specific value
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {string} attribute - The attribute to set to fixed value
     * @param {number} value - The fixed value
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for attribute fixed value bonus
     */
    static async CreateAttributeFixedValue(id, name, attribute, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                settingtype: attribute,
                type: "attribute_fixed_value",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates an ability buff bonus item that adds bonus to an ability
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {string} ability - The ability to receive bonus
     * @param {number} value - The bonus value
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for ability buff bonus
     */
    static async CreateAbilityBuff(id, name, ability, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                settingtype: ability,
                type: "ability_buff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates an attack buff bonus item that adds bonus to attack
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {number} value - The bonus value
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for attack buff bonus
     */
    static async CreateAttackBuff(id, name, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                type: "attack_buff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates an attack difference bonus item that modifies attack
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {number} value - The bonus value (can be negative)
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for attack difference bonus
     */
    static async CreateAttackDiff(id, name, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                type: "attack_diff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates a soak buff bonus item that adds bonus to soak
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {number} value - The bonus value
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for soak buff bonus
     */
    static async CreateSoakBuff(id, name, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                type: "soak_buff",
                value: value,
                isactive: isactive,
                version: version,
                settingtype: 'all'
            }
        };

        return itemData;
    }

    /**
     * Creates a soak difference bonus item that modifies soak
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {number} value - The bonus value (can be negative)
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for soak difference bonus
     */
    static async CreateSoakDiff(id, name, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                type: "soak_diff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates a frenzy buff bonus item that adds bonus to frenzy
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {number} value - The bonus value
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for frenzy buff bonus
     */
    static async CreateFrenzyBuff(id, name, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                type: "frenzy_buff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Creates a frenzy difference bonus item that modifies frenzy
     * @param {string} id - Parent id for the bonus item
     * @param {string} name - Name of the bonus item
     * @param {number} value - The bonus value (can be negative)
     * @param {boolean} isactive - Whether the bonus is active or not
     * @param {string} version - Version of the bonus item
     * @returns {Object} ItemData object for frenzy difference bonus
     */
    static async CreateFrenzyDiff(id, name, value, isactive, version) {
        let itemData;

        itemData = {
            name: name,
            type: "Bonus",				
            system: {
                parentid: id,
                type: "frenzy_diff",
                value: value,
                isactive: isactive,
                version: version
            }
        };

        return itemData;
    }

    /**
     * Checks if an actor has an active attribute difference bonus for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to check
     * @returns {boolean} True if the actor has an active attribute difference bonus, otherwise false
     */
    static async CheckAttributeBonus(actor, attribute) {
        if (attribute === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_diff") && (i.system.settingtype == attribute)) {
				return true;
			}
            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        return true;
                    }
				}
			}
		}

        return false;
    } 
    
    /**
     * Checks if an actor has an active attribute buff bonus for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to check
     * @returns {boolean} True if the actor has an active attribute buff bonus, otherwise false
     */
    static async CheckAttributeBuff(actor, attribute) {
        if (attribute === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_buff") && attributeBuffMatches(i.system.settingtype, attribute)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_buff") && (isEntryActive(i.system.bonuslist[x], i)) && attributeBuffMatches(i.system.bonuslist[x].settingtype, attribute)) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active attribute fixed value bonus for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to check
     * @returns {boolean} True if the actor has an active attribute fixed value bonus, otherwise false
     */
    static async CheckAttributeFixedValue(actor, attribute) {
        if (attribute === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_fixed_value") && (i.system.settingtype == attribute)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_fixed_value") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active attribute dice buff bonus for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to check
     * @returns {boolean} True if the actor has an active attribute dice buff bonus, otherwise false
     */
    static async CheckAttributeDiceBuff(actor, attribute) {
        if (attribute === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_dice_buff") && (i.system.settingtype == attribute)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_dice_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active attribute auto buff bonus for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to check
     * @returns {boolean} True if the actor has an active attribute auto buff bonus, otherwise false
     */
    static async CheckAttributeAutoBuff(actor, attribute) {
        if (attribute === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_auto_buff") && (i.system.settingtype == attribute)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_auto_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        return true;
                    }
				}
			}
		}

        return false;
    }    

    /**
     * Checks if an actor has an active ability difference bonus for a specific ability
     * @param {Object} actor - The actor to check
     * @param {string} ability - The ability to check
     * @returns {boolean} True if the actor has an active ability difference bonus, otherwise false
     */
    static async CheckAbilityDiff(actor, ability) {
        if (ability === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "ability_diff") && (i.system.settingtype == ability)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == ability)) {
                        return true;
                    }

                    if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.talents[ability])) {
                        return true;
                    }

                    if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.skills[ability])) {
                        return true;
                    }

                    if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.knowledges[ability])) {
                        return true;
                    }
				}
			}
		}

        return false;
    } 
    
    /**
     * Checks if an actor has an active ability buff bonus for a specific ability
     * @param {Object} actor - The actor to check
     * @param {string} ability - The ability to check
     * @returns {boolean} True if the actor has an active ability buff bonus, otherwise false
     */
    static async CheckAbilityBuff(actor, ability) {
        if (ability === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "ability_buff") && (i.system.settingtype == ability)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == ability)) {
                        return true;
                    }

                    if ((i.system.bonuslist[x]?.type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.talents[ability])) {
                        return true;
                    }

                    if ((i.system.bonuslist[x]?.type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.skills[ability])) {
                        return true;
                    }

                    if ((i.system.bonuslist[x]?.type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.knowledges[ability])) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active attack difference bonus for a specific weapon type
     * @param {Object} actor - The actor to check
     * @param {string} weapontype - The weapon type to check
     * @returns {boolean} True if the actor has an active attack difference bonus, otherwise false
     */
    static async CheckAttackDiff(actor, weapontype) {
        if (weapontype === "") {
            return false;
        }

        if (weapontype === "Melee Weapon")  {
            weapontype = "TYPES.Item.Melee Weapon";
        }
        if (weapontype === "Ranged Weapon")  {
            weapontype = "TYPES.Item.Ranged Weapon";
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attack_diff") && (i.system.settingtype == weapontype)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x]?.type == "attack_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == weapontype)) {
                        return true;
                    }
				}
			}
		}

        return false;
    } 
    
    /**
     * Checks if an actor has an active attack buff bonus for a specific weapon type
     * @param {Object} actor - The actor to check
     * @param {string} weapontype - The weapon type to check
     * @returns {boolean} True if the actor has an active attack buff bonus, otherwise false
     */
    static async CheckAttackBuff(actor, weapontype) {
        if (weapontype === "") {
            return false;
        }

        if (weapontype === "Melee Weapon")  {
            weapontype = "TYPES.Item.Melee Weapon";
        }
        if (weapontype === "Ranged Weapon")  {
            weapontype = "TYPES.Item.Ranged Weapon";
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attack_buff") && (i.system.settingtype == weapontype)) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attack_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == weapontype)) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active initiative buff bonus
     * @param {Object} actor - The actor to check
     * @returns {boolean} True if the actor has an active initiative buff bonus, otherwise false
     */
    static async CheckInitiativeBuff(actor) {
        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "initiative_buff")) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "initiative_buff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active soak buff bonus
     * @param {Object} actor - The actor to check
     * @param {string} damagetype - The damage type to check (optional)
     * @returns {boolean} True if the actor has an active soak buff bonus, otherwise false
     */
    static async CheckSoakBuff(actor, damagetype="") {
        for (const i of actor.items) {
            if (damagetype !== "") {
                if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "soak_buff") && (i.system.settingtype == damagetype)) {
                    return true;
                }
            }
            else {
                if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "soak_buff")) {
                    return true;
                }
            }			

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
                for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if (damagetype !== "") {
                        if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "soak_buff") && (i.system.settingtype == damagetype)) {
                            return true;
                        }
                    }
                    else {
                        if ((i.system.bonuslist[x].type == "soak_buff") && (isEntryActive(i.system.bonuslist[x], i))) {
                            return true;
                        }
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active soak difference bonus
     * @param {Object} actor - The actor to check
     * @returns {boolean} True if the actor has an active soak difference bonus, otherwise false
     */
    static async CheckSoakDiff(actor) {
        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "soak_diff")) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "soak_diff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active frenzy difference bonus
     * @param {Object} actor - The actor to check
     * @returns {boolean} True if the actor has an active frenzy difference bonus, otherwise false
     */
    static async CheckFrenzyDiff(actor) {
        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "frenzy_diff")) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x]?.type == "frenzy_diff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        return true;
                    }
				}
			}
		}

        return false;
    } 
    
    /**
     * Checks if an actor has an active frenzy buff bonus
     * @param {Object} actor - The actor to check
     * @returns {boolean} True if the actor has an active frenzy buff bonus, otherwise false
     */
    static async CheckFrenzyBuff(actor) {
        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "frenzy_buff")) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "frenzy_buff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    /**
     * Checks if an actor has an active health level buff bonus
     * @param {Object} actor - The actor to check
     * @returns {boolean} True if the actor has an active health level buff bonus, otherwise false
     */
    static async CheckHealthlevelsBuff(actor) {
        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "health_buff")) {
				return true;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "health_buff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        return true;
                    }
				}
			}
		}

        return false;
    }

    // Existing movement multipliers are summed, including an explicit zero.
    // A missing multiplier leaves the base speed intact for additive-only bonuses.
    static #movementModifiers(actor, gait) {
        if (!gait) return;
        let modifiers;
        for (const item of actor.items) {
            const listed = this.asBonuslist(item.system?.bonuslist);
            const bonuses = item.type === "Bonus" ? [item.system, ...listed] : listed;
            for (const bonus of bonuses) {
                if (bonus?.type !== "movement_buff" || !isEntryActive(bonus, item) || bonus.settingtype !== gait) continue;
                modifiers ??= { multiplier: null, addition: 0 };
                const value = parseFloat(bonus.value) || 0;
                if (bonus.movementmode === "add") modifiers.addition += value;
                else modifiers.multiplier = (modifiers.multiplier ?? 0) + value;
            }
        }
        return modifiers;
    }

    static applyMovementBuffs(actor, gait, speed) {
        const modifiers = BonusHelper.#movementModifiers(actor, gait);
        if (!modifiers) return speed;
        // Flat bonuses are added to the gait's base speed (after any shapeshift form) before
        // the combined multiplier. A negative result stops at a standstill, not below it.
        return Math.max(0, (speed + modifiers.addition) * (modifiers.multiplier ?? 1));
    }

    static async CheckMovementBuff(actor, gait) {
        return BonusHelper.#movementModifiers(actor, gait) !== undefined;
    }

    /**
     * Gets the total value of all active attribute difference bonuses for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to get bonus for
     * @returns {number} Total value of all active attribute difference bonuses
     */
    static async GetAttributeBonus(actor, attribute) {
        if (attribute === "") {
            return 0;
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_diff") && (i.system.settingtype == attribute)) {
				bonus += parseInt(i.system.value);
			}   
            
            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active attribute buff bonuses for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to get bonus for
     * @returns {number} Total value of all active attribute buff bonuses
     */
    static async GetAttributeBuff(actor, attribute) {
        if (attribute === "") {
            return 0;
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_buff") && attributeBuffMatches(i.system.settingtype, attribute)) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_buff") && (isEntryActive(i.system.bonuslist[x], i)) && attributeBuffMatches(i.system.bonuslist[x].settingtype, attribute)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active attribute buff bonuses for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to get bonus for
     * @returns {number} Total value of all active attribute buff bonuses
     */
    static async GetFixedAttributeBuff(actor, attribute) {
        if (attribute === "") {
            return false;
        }

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_fixed_value") && (i.system.settingtype == attribute)) {
				return i.system.value;
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_fixed_value") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        return bonusValue(actor, i, i.system.bonuslist[x]);
                    }
				}
			}
		}

        return false; 
    }

    /**
     * Gets the total value of all active attribute dice buff bonuses for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to get bonus for
     * @returns {number} Total value of all active attribute dice buff bonuses
     */
    static async GetAttributeDiceBuff(actor, attribute) {
        if (attribute === "") {
            return 0;
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_dice_buff") && (i.system.settingtype == attribute)) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_dice_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active attribute auto buff bonuses for a specific attribute
     * @param {Object} actor - The actor to check
     * @param {string} attribute - The attribute to get bonus for
     * @returns {number} Total value of all active attribute auto buff bonuses
     */
    static async GetAttributeAutoBuff(actor, attribute) {
        if (attribute === "") {
            return 0;
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attribute_auto_buff") && (i.system.settingtype == attribute)) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attribute_auto_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == attribute)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active ability difference bonuses for a specific ability
     * @param {Object} actor - The actor to check
     * @param {string} ability - The ability to get bonus for
     * @returns {number} Total value of all active ability difference bonuses
     */
    static async GetAbilityDiff(actor, ability) {
        if (ability === "") {
            return 0;
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "ability_diff") && (i.system?.settingtype == ability)) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == ability)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
                    else if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.talents[ability])) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
                    else if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.skills[ability])) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
                    else if ((i.system.bonuslist[x]?.type == "ability_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.knowledges[ability])) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active ability buff bonuses for a specific ability
     * @param {Object} actor - The actor to check
     * @param {string} ability - The ability to get bonus for
     * @returns {number} Total value of all active ability buff bonuses
     */
    static async GetAbilityBuff(actor, ability) {
        if (ability === "") {
            return 0;
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "ability_buff") && (i.system.settingtype == ability)) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
               continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == ability)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
                    else if ((i.system.bonuslist[x]?.type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.talents[ability])) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
                    else if ((i.system.bonuslist[x]?.type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.skills[ability])) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
                    else if ((i.system.bonuslist[x]?.type == "ability_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == CONFIG.worldofdarkness.knowledges[ability])) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active attack buff bonuses for a specific weapon type
     * @param {Object} actor - The actor to check
     * @param {string} weapontype - The weapon type to get bonus for
     * @returns {number} Total value of all active attack buff bonuses
     */
    static async GetAttackBuff(actor, weapontype) {
        if (weapontype === "") {
            return 0;
        }

        if (weapontype === "Melee Weapon")  {
            weapontype = "TYPES.Item.Melee Weapon";
        }
        if (weapontype === "Ranged Weapon")  {
            weapontype = "TYPES.Item.Ranged Weapon";
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attack_buff") && (i.system.settingtype == weapontype)) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "attack_buff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x].settingtype == weapontype)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active attack difference bonuses for a specific weapon type
     * @param {Object} actor - The actor to check
     * @param {string} weapontype - The weapon type to get bonus for
     * @returns {number} Total value of all active attack difference bonuses
     */
    static async GetAttackDiff(actor, weapontype) {
        if (weapontype === "") {
            return 0;
        }

        if (weapontype === "Melee Weapon")  {
            weapontype = "TYPES.Item.Melee Weapon";
        }
        if (weapontype === "Ranged Weapon")  {
            weapontype = "TYPES.Item.Ranged Weapon";
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "attack_diff") && (i.system.settingtype == weapontype)) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x]?.type == "attack_diff") && (isEntryActive(i.system.bonuslist[x], i)) && (i.system.bonuslist[x]?.settingtype == weapontype)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active initiative buff bonuses
     * @param {Object} actor - The actor to check
     * @returns {number} Total value of all active initiative buff bonuses
     */
    static async GetInitiativeBuff(actor) {
        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "initiative_buff")) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "initiative_buff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }    

    

    /**
     * Whether a soak_buff settingtype counts as the requested damage type.
     * For "all", both "all" and "" match (legacy/compendium data used empty for all types).
     * @param {string} settingtype
     * @param {string} damagetype
     * @returns {boolean}
     */
    static matchesSoakBuffSetting(settingtype, damagetype) {
        if (damagetype === "all" || damagetype === "") {
            return settingtype === "all" || settingtype === "";
        }

        return settingtype === damagetype;
    }

    /**
     * Gets the total value of all active soak buff bonuses
     * @param {Object} actor - The actor to check
     * @param {string} damagetype - The damage type to get bonus for
     * @returns {number} Total value of all active soak buff bonuses
     */
    static async GetSoakBuff(actor, damagetype) {
        let bonus = 0;

        if (damagetype === "") {
            damagetype = "all";
        }

        for (const i of actor.items) {
            if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "soak_buff") && this.matchesSoakBuffSetting(i.system.settingtype, damagetype)) {
                bonus += parseInt(i.system.value);
            }

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "soak_buff") && (isEntryActive(i.system.bonuslist[x], i)) && this.matchesSoakBuffSetting(i.system.bonuslist[x].settingtype, damagetype)) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active soak difference bonuses
     * @param {Object} actor - The actor to check
     * @returns {number} Total value of all active soak difference bonuses
     */
    static async GetSoakDiff(actor) {
        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "soak_diff")) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "soak_diff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active frenzy buff bonuses
     * @param {Object} actor - The actor to check
     * @returns {number} Total value of all active frenzy buff bonuses
     */
    static async GetFrenzyBuff(actor) {
        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "frenzy_buff")) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "frenzy_buff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active frenzy difference bonuses
     * @param {Object} actor - The actor to check
     * @returns {number} Total value of all active frenzy difference bonuses
     */
    static async GetFrenzyDiff(actor) {
        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "frenzy_diff")) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x]?.type == "frenzy_diff") && (isEntryActive(i.system.bonuslist[x], i))) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /**
     * Gets the total value of all active health level buff bonuses for a specific health level
     * @param {Object} actor - The actor to check
     * @param {string} healthlevel - The health level to get bonus for
     * @returns {number} Total value of all active health level buff bonuses
     */
    static async GetHealthlevelsBuff(actor, healthlevel) {
        if (healthlevel === "") {
            return 0;
        }

        let bonus = 0;

        for (const i of actor.items) {
			if ((i.type == "Bonus") && (i.system.isactive) && (i.system.type == "health_buff") && ([healthlevel, "all"].includes(i.system.settingtype))) {
				bonus += parseInt(i.system.value);
			}

            if (!Array.isArray(i.system.bonuslist)) {
                continue;
            } 

            if (i.system.bonuslist.length > 0) {
				for (let x = 0; x <= i.system.bonuslist.length - 1; x++) {
                    if ((i.system.bonuslist[x].type == "health_buff") && ([healthlevel, "all"].includes(i.system.bonuslist[x].settingtype)) && (isEntryActive(i.system.bonuslist[x], i))) {
                        bonus += parseInt(bonusValue(actor, i, i.system.bonuslist[x]));
                    }
				}
			}
		}

        return bonus; 
    }

    /** Multiplier for callers of the original movement API. */
    static async GetMovementBuff(actor, gait) {
        const modifiers = BonusHelper.#movementModifiers(actor, gait);
        return modifiers ? (modifiers.multiplier ?? 1) : 0;
    }

    /**
     * Gets all bonus items of a specific type from an actor and adds them to a list
     * @param {Object} actor - The actor to get bonuses from
     * @param {Array} bonuslist - The list to add bonuses to
     * @param {string} type - The type of bonus to retrieve
     * @returns {Array} The list with all bonus items of the specified type
     */   

    static GetAllAttributeBonus(actor, bonuslist, type) {
        if (!actor?.items || !Array.isArray(bonuslist)) {
            return bonuslist;
        }

        for (const i of actor.items) {
            // Check direct bonus items
            if (i.type === "Bonus" && i.system?.type === type) {
                const bonusItem = foundry.utils.duplicate(i);
                bonusItem.origin = "";
                bonuslist.push(bonusItem);
            }
            
            // Check bonuslist array
            const bonuslistArray = i.system?.bonuslist;
            if (!Array.isArray(bonuslistArray) || bonuslistArray.length === 0) {
                continue;
            }

            for (const bonusEntry of bonuslistArray) {
                // A weapon's own bonus is listed on the weapon and in its attack dialog, not with the actor's effects.
                if (this.isWeaponLocalBonus(bonusEntry)) {
                    continue;
                }
                if (bonusEntry?.type === type) {
                    // Use parseFloat for movement_buff to support decimal multipliers
                    const value = (type === "movement_buff") 
                        ? (parseFloat(bonusEntry.value) || 0)
                        : (parseInt(bonusValue(actor, i, bonusEntry)) || 0);
                    
                    const itemData = {
                        name: bonusEntry.name,
                        type: "Bonus",
                        _id: i._id,
                        system: {
                            isremovable: false,
                            iscreated: true,
                            isactive: isEntryActive(bonusEntry, i),
                            version: i.system.version,
                            parentid: i._id,
                            settingtype: bonusEntry.settingtype,
                            type: type,
                            value: value
                        }
                    };

                    if (type === "movement_buff") itemData.system.movementmode = bonusEntry.movementmode ?? "multiply";
                    const item = new Item(itemData);
                    item.origin = i.name;
                    // The effects list cannot toggle these, so it marks them instead.
                    const activation = bonusActivation(bonusEntry, i);
                    // "item" follows the item's box, so the list can toggle it like any other.
                    item.activation = activation === "item" ? "" : activation;
                    bonuslist.push(item);
                }
            }
        }

        return bonuslist;
    }

    /**
     * Opens a dialog to edit a bonus item
     * @param {Object} actor - The actor that the bonus item belongs to
     * @param {Object} item - The bonus item to edit
     * @param {string} id - ID of the bonus item
     * @returns {void}
     */
    static async EditBonus(actor, item, id) {
		const bonus = new BonusDialog.Bonus(actor, item, id);
        // Passed in rather than imported by the dialog, which would make an import cycle.
        bonus.weaponLocal = this.isWeaponItem(item)
            ? { setting: this.WEAPON_LOCAL_SETTING, types: this.WEAPON_BONUS_TYPES }
            : null;
		let bonusUse = new BonusDialog.DialogBonus(actor, bonus);
		bonusUse.render(true);

        return;
    }
}