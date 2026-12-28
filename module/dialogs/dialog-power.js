import { advantageDiceBonus } from "../scripts/advantage-dice-bonus.js";
import { DiceRoller } from "../scripts/roll-dice.js";
import { DiceRollContainer } from "../scripts/roll-dice.js";

import { virtueLabel } from "../scripts/select/virtue-labels.js";
import CombatHelper from "../scripts/combat-helpers.js";
import BonusHelper from "../scripts/bonus-helpers.js";
import { resolvePCRenownTrait } from "../scripts/renown-helpers.js";
import { isMissingTrait, missingTraitLabel } from "../scripts/advantage-traits.js";
import { countNightmareDice, getNightmare, getNightmarePreview } from "../scripts/nightmare-helpers.js";

export class BasePower {
    constructor(item) {
        this.attributeValue = 0;
        this.attributeName = "";

        this.abilityValue = 0;
        this.abilityName = "";

        this.bonus = 0;

        this.hasSpeciality = false;
        this.specialityText = "";

        this._id = item["_id"];
        this.name = item["name"];
        this.type = item.system["type"];
        this.dice1 = item.system["dice1"];
        this.dice2 = item.system["dice2"];

        if (typeof this.dice1 === "string" && this.dice1 !== "") {
            this.dice1 = this.dice1.toLowerCase();
        }
        if (typeof this.dice2 === "string" && this.dice2 !== "") {
            this.dice2 = this.dice2.toLowerCase();
        }

        this.bonus = parseInt(item.system["bonus"]);
        this.difficulty = parseInt(item.system["difficulty"]);
        this.description = item.system["description"];
        this.system = item.system["details"];

        if (this.dice1 === "custom") {
            this.secondaryabilityid = item.system["secondaryabilityid"];
        } else if (this.dice2 === "custom") {
            this.secondaryabilityid = item.system["secondaryabilityid"];
        }

        this.usedReducedDiff = false;
        this.canRoll = this.difficulty > -1;
        this.close = false;

        // Let subclasses define this
        this.sheettype = "mortalDialog";
    }
}

export class Gift extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "werewolfDialog";
    }
}

export class Charm extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "spiritDialog";
        this.itemType = item.type;
        this.rollresult = item.system.rollresult ?? "power";
    }
}

export class Power extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "creatureDialog";
    }
}

export class DisciplinePower extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "vampireDialog";
    }
}

export class PathPower extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "vampireDialog";
    }
}

export class RitualPower extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "vampireDialog";
    }
}

export class ArtPower extends BasePower {
    constructor(item) {
        super(item);

        this.parentid = item.system["parentid"];

        if (item.system["arttype"] == "") {
            this.arttype = game.i18n.localize("wod.dialog.power.notset");
        }
        else {
            this.arttype = item.system["arttype"];
            this.selectedarttype = "";

            if (this.arttype != "wod.labels.both") {
                this.selectedarttype = this.arttype;
            }
        } 

        this.dice1 = "art";
        this.dice2 = "realm";
        this.bonus = 0;
        this.difficulty = 8;

        if (this.dice1 === "custom") {
            this.secondaryabilityid = this.dice1 == "custom" ? item.system["secondaryabilityid"] : "";
        }
        else if (this.dice2 === "custom") {
            this.secondaryabilityid = this.dice2 == "custom" ? item.system["secondaryabilityid"] : "";
        }

        this.selectedRealms = [];
        this.isUnleashing = false;
        this.realmDice = 0;
        this.isShifted = false;
        this.canShift = false;
        // How far a difficulty chosen by hand is from the calculated one
        this.difficultyOffset = 0;

        this.sheettype = "changelingDialog";
    }

    _lowestRank() {
        let lowestRank = 99;

        for (const realm of this.selectedRealms) {
            if ((realm.label != "wod.realms.scene") && (realm.label != "wod.realms.time") && (realm.isselected)) {
                if (lowestRank > realm.value) {
                    lowestRank = realm.value;
                }                
            }
        }

        if (lowestRank == 99) {
            lowestRank = 0;
        }

        return lowestRank;
    }

    /**
     * Difficulty given by the current choices, before any change made by hand.
     * @returns {number}
     */
    _calculatedDifficulty() {
        if (this.isUnleashing) {
            return 7;
        }

        let difficulty = 8;
        let affinitySelected = false;

        for (const realm of this.selectedRealms) {
            if (!realm.isselected) {
                continue;
            }
            if (realm.isaffinity) {
                affinitySelected = true;
            }
            if ((realm.label == "wod.realms.scene") || (realm.label == "wod.realms.time")) {
                difficulty += 1;
            }
        }

        if (affinitySelected) {
            difficulty -= 1;
        }
        if (this.isShifted) {
            difficulty -= 1;
        }

        return difficulty;
    }
}

export class EdgePower extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "hunterDialog";
    }
}

export class LorePower extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "demonDialog";
    }
}

const pendingPathos = new WeakSet();

// Keep the first lock so a delayed first spend cannot succeed after the receipt rotates.
async function spendPathos(pool, cost) {
    const scope = "worldofdarkness";
    const previous = pool.getFlag(scope, "pathosReceipt");
    const receipt = foundry.utils.randomID();
    const remaining = pool.system.temporary - cost;
    const markers = (previous ? [receipt] : ["PathosFirstSpend", receipt]).map(_id => ({
        _id, name: "Pathos payment", disabled: true, transfer: false, flags: {[scope]: {pathosReceipt: receipt}}
    }));
    const operations = [
        {action: "update", documentName: "Item", parent: pool.parent, updates: [{
            _id: pool.id, "system.temporary": remaining, "flags.worldofdarkness.pathosReceipt": receipt
        }]},
        {action: "create", documentName: "ActiveEffect", parent: pool, keepId: true, data: markers}
    ];
    if (previous) operations.unshift({action: "delete", documentName: "ActiveEffect", parent: pool, ids: [previous]});

    const results = await foundry.documents.modifyBatch(operations);
    if (results.length !== operations.length) return false;
    const isMarker = (doc, id) => doc?.documentName === "ActiveEffect" && doc.parent === pool && doc.id === id;
    const [updated] = results.at(-2);
    return updated?.uuid === pool.uuid && updated._source.system.temporary === remaining &&
        updated.getFlag(scope, "pathosReceipt") === receipt &&
        markers.every(marker => results.at(-1).some(doc => isMarker(doc, marker._id) &&
            doc.getFlag(scope, "pathosReceipt") === receipt)) &&
        (!previous || results[0].some(doc => isMarker(doc, previous)));
}

export class ArcanoiPower extends BasePower {
    constructor(item) {
        super(item);

        this.parentid = item.system["parentid"];

        this.pathosCost = item.flags?.worldofdarkness?.pathosCost === 1 ? 1 : 0;
        this.sheettype = "wraithDialog";
    }
}

export class HekauPower extends BasePower {
    constructor(item) {
        super(item);

        this.parentid = item.system["parentid"];

        this.sheettype = "mummyDialog";
    }
}

export class NuminaPower extends BasePower {
    constructor(item) {
        super(item);

        this.parentid = item.system["parentid"];

        this.sheettype = "mageDialog";
    }
}

export class Horror extends BasePower {
    constructor(item) {
        super(item);

        this.sheettype = "wraithDialog";
    }
}

export class ExaltedPower extends BasePower {
    constructor(item) {
        super(item);

        this.parentid = item.system["parentid"];

        this.sheettype = "exaltedDialog";
    }
}

export class DialogPower extends FormApplication {
    constructor(actor, power) {
        super(power, {submitOnChange: true, closeOnSubmit: false});
        this.actor = actor;
        if (power instanceof ArcanoiPower && (actor.type !== "PC" || actor.system.settings.splat !== "wraith")) {
            power.pathosCost = 0;
        }
        this.isDialog = true;
        let hasRealms = false;
        let realms = [];

        if (this.actor.type === "PC") {
            realms = this.actor.items.filter(item => item.type === "Realm" && item.system.settings.isvisible);
            hasRealms = true;
        }
        else if (this.actor.system.settings.powers.hasarts) {
            realms = this.actor.system.listdata.powers.arts.realms;          
            hasRealms = true;  
        }

        if (hasRealms) {
            if (this.actor.type === "PC") {
                // PC realms are embedded Item documents; normalize to the legacy realm shape
                this.object.selectedRealms = realms.map(realm => ({
                    label: realm.system?.label,
                    value: parseInt(realm.system?.value ?? 0),
                    isaffinity: realm.system?.isaffinity ?? false,
                    isvisible: realm.system?.settings?.isvisible ?? true,
                    speciality: realm.system?.speciality ?? "",
                    max: realm.system?.max ?? 5,
                    _id: realm._id ?? "",
                }));
            }
            else {
                // Legacy changeling already provides the correct shape
                this.object.selectedRealms = realms;
            }

            for (const realm of this.object.selectedRealms) {                
                realm.isselected = false;
            }
        }        
        
        this.options.title = `${this.actor.name}`;
    }


    /**
        * Extend and override the default options used by the WoD Actor Sheet
        * @returns {Object}
    */
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["wod20 wod-dialog power-dialog compact-roll-dialog"],
            template: "systems/worldofdarkness/templates/dialogs/dialog-power.hbs",
            closeOnSubmit: false,
            submitOnChange: true,
            resizable: true,
            // Keep the scroll position when a choice renders the dialog again
            scrollY: [".dialog-roll-body"]
        });
    }

    async getData() {
        const data = super.getData();

        // Use objects to allow modification in helper functions
        const attributeSpeciality = { value: "" };
        const abilitySpeciality = { value: "" };

        data.actorData = this.actor.system;
        data.config = CONFIG.worldofdarkness;     

        if (this.actor.type == "PC") {
            //data.config.powerAbilities = [];

            const abilities = Object.values(this.actor.system.abilities ?? {});

            data.config.powerAbilities = abilities
                                .filter(item => item.type === "Ability" && item.system.settings.isvisible && item.system.settings.ispower)
                                .sort((a, b) => game.i18n.localize(a.system.label).localeCompare(game.i18n.localize(b.system.label)));
        }
        else {
            data.config.powerAbilities = this.actor.system.listdata.powerAbilities; 
        }        
        
        const actortype = this._getActorType();

        for (const [slot, name] of [["dice1", "attributeName"], ["dice2", "abilityName"]]) {
            const key = data.object[slot];
            const label = virtueLabel(this.actor, key, slot, data.object.type);
            // A PC Ability in dice1 is displayed by the existing ability handler.
            if (label !== undefined && !(slot === "dice1" && this.actor.type === "PC" && this.actor.api?.getAbility(key))) {
                data.object[name] = label;
            }
        }

        const usedAdvantages = [];
        // Handle dice1 (attribute/primary dice)
        if ((this.actor.type == "PC") && (data.object.dice1 == "path")) {
            await this._handleDice1PathPC(data);
            usedAdvantages.push(this.actor.items.get?.(this.actor.system.advantages.path?._id));
        }
        else if ((this.actor.type != "PC") && (data.object.dice1 == "path")) {
            this._handleDice1PathLegacy(data);
        }                    
        else if (data.object.dice1 == "custom") {
            await this._handleDice1Custom(data, abilitySpeciality);
        }
        else if ((data.object.dice1 == "art") && (data.object.type == "wod.types.artpower")) {
            await this._handleDice1Art(data);
            if (this.object.isUnleashing && this.actor.type === "PC") {
                usedAdvantages.push(this._getChangelingAdvantage("glamour").item);
            }
        }
        else if ((this.actor.system?.attributes != undefined) && (this.actor.system.attributes[data.object.dice1]?.value != undefined)) {
            await this._handleDice1Attribute(data, attributeSpeciality);
        }
        else if ((this.actor.type == "PC") && this.actor.api && data.object.dice1 && data.object.dice1 !== "") {
            const abilityItem = this.actor.api.getAbility(data.object.dice1);
            if (abilityItem) {
                this._handleDice1AbilityPC(data, actortype, attributeSpeciality);
            }
            else if (!this._applyMissingTrait(data, "attribute", data.object.dice1)) {
                const advantage = this.actor.api.getAdvantage(data.object.dice1);
                const isRenown = this._applyPCRenown(data, "attribute", advantage);
                if (!isRenown && advantage && advantage.system?.roll != undefined) {
                    usedAdvantages.push(advantage);
                    this._handleDice1AdvantagePC(data, attributeSpeciality);
                }
            }
        }
        else if ((this.actor.system?.abilities != undefined) && (this.actor.system.abilities[data.object.dice1]?.value != undefined)) {
            this._handleDice1AbilityLegacy(data, actortype, attributeSpeciality);
        }
        else if (this.actor.system.advantages[data.object.dice1]?.roll != undefined) {
            this._handleDice1AdvantageLegacy(data, attributeSpeciality);
        }
        else if ((this.actor.type == "PC") && (this.actor.system?.advantages != undefined) && (this.actor.system.advantages[data.object.dice1]?.system?.group === "virtue") && (this.actor.system.advantages[data.object.dice1]?.system?.roll != undefined)) {
            this._handleDice1VirtuePC(data);
        }
        else if ((this.actor.system.advantages.virtues != undefined) && (this.actor.system.advantages.virtues[data.object.dice1]?.roll != undefined)) {
            this._handleDice1VirtueLegacy(data);
        }

        // Handle dice2 (ability/secondary dice)
        if (data.object.dice2 != "") {
            if (data.object.dice2 == "path") {
                this._handleDice2Path(data);
                if (this.actor.type === "PC") usedAdvantages.push(this.actor.items.get?.(this.actor.system.advantages.path?._id));
            }
            else if (data.object.dice2 == "custom") {
                await this._handleDice2Custom(data, abilitySpeciality);
            }
            else if ((data.object.dice2 == "realm") && (data.object.type == "wod.types.artpower")) {
                this._handleDice2Realm(data);
            }
            else if ((this.actor.system?.attributes != undefined) && (this.actor.system.attributes[data.object.dice2]?.value != undefined)) {
                await this._handleDice2Attribute(data, abilitySpeciality);
            }
            else if ((this.actor.type == "PC") && this.actor.api && data.object.dice2 && data.object.dice2 !== "") {
                const abilityItem = this.actor.api.getAbility(data.object.dice2);
                if (abilityItem) {
                    this._handleDice2AbilityPC(data, actortype, abilitySpeciality);
                }
                else if (!this._applyMissingTrait(data, "ability", data.object.dice2)) {
                    const advantage = this.actor.api.getAdvantage(data.object.dice2);
                    const isRenown = this._applyPCRenown(data, "ability", advantage);
                    if (!isRenown && advantage && advantage.system?.roll != undefined) {
                        usedAdvantages.push(advantage);
                        this._handleDice2AdvantagePC(data, abilitySpeciality);
                    }
                }
            }
            else if ((this.actor.system?.abilities != undefined) && (this.actor.system.abilities[data.object.dice2]?.value != undefined)) {
                this._handleDice2AbilityLegacy(data, actortype, abilitySpeciality);
            }
            else if ((this.actor.type == "PC") && (this.actor.system?.advantages != undefined) && (this.actor.system.advantages[data.object.dice2]?.system?.group === "virtue") && (this.actor.system.advantages[data.object.dice2]?.system?.roll != undefined)) {
                this._handleDice2VirtuePC(data);
            }
            else if ((this.actor.system.advantages.virtues != undefined) && (this.actor.system.advantages.virtues[data.object.dice2]?.roll != undefined)) {
                this._handleDice2VirtueLegacy(data);
            }
        }
        // Handle Arcanoi, Hekau, or Numina power types (uses parent power value as ability)
        else if ((data.object.type == "wod.types.arcanoipower") || (data.object.type == "wod.types.hekaupower") || (data.object.type == "wod.types.numinapower")) {
            await this._handleArcanoiHekauNumina(data);
        }

        // Combine specialities and apply final calculations
        data.object.specialityText = this._combineSpecialityText(data, attributeSpeciality.value, abilitySpeciality.value);
        data.object.advantageBonus = advantageDiceBonus(this.actor, ...usedAdvantages);
        this._handleNightmareDice(data);
        await this._applyAbilityBuffs(data);

        return data;
    }

    /**
     * Get actor type for speciality checks
     * @returns {string} Actor type (vampire, mage, etc.)
     */
    _getActorType() {
        let actortype = this.actor.type.toLowerCase();

        if (this.actor?.system?.settings?.splat !== undefined) {
            actortype = this.actor.system.settings.splat;
        }

        if (CONFIG.worldofdarkness.alwaysspeciality[actortype] == undefined) {
            actortype = CONFIG.worldofdarkness.sheettype.vampire.toLowerCase();
        }

        return actortype;
    }

    /**
     * Use the permanent rating when the advantage is Renown (PC actors).
     * Renown has no standalone roll, so its stored `system.roll` is not kept up to date.
     * @param {Object} data - Dialog data object
     * @param {string} slot - "attribute" for dice1 or "ability" for dice2
     * @param {Object} advantage - Advantage item
     * @returns {boolean} True when the advantage was Renown
     */
    _applyPCRenown(data, slot, advantage) {
        const renown = resolvePCRenownTrait(advantage);
        if (!renown) {
            return false;
        }

        data.object[`${slot}Value`] = renown.value;
        data.object[`${slot}Name`] = game.i18n.localize(renown.label);
        return true;
    }

    /**
     * Name a Renown, Virtue or Hunter Virtue that the PC lacks. It adds no dice and does not stop the roll.
     * @param {Object} data - Dialog data object
     * @param {string} slot - "attribute" for dice1 or "ability" for dice2
     * @param {string} id - Saved trait id
     * @returns {boolean} True when the trait is missing
     */
    _applyMissingTrait(data, slot, id) {
        if (!isMissingTrait(this.actor, id)) {
            return false;
        }

        data.object[`${slot}Value`] = 0;
        data.object[`${slot}Name`] = missingTraitLabel(id);
        return true;
    }

    /**
     * Handle dice1 when it's a Path
     * @param {Object} data - Dialog data object
     */
    _handleDice1PathPC(data) {
        if (this.actor.system.advantages.path?.system?.label === "custom") {
            data.object.attributeName = this.actor.system.advantages.path?.custom;
        }
        else {
            data.object.attributeName = game.i18n.localize(this.actor.system.advantages.path?.system?.label);
        }
        data.object.attributeValue = parseInt(this.actor.system.advantages.path?.system?.roll ?? 0);
    }

    /**
     * Handle dice1 when it's a Path
     * @param {Object} data - Dialog data object
     */
    _handleDice1PathLegacy(data) {
        if (this.actor.system.advantages.path?.label === "custom") {
            data.object.attributeName = this.actor.system.advantages.path?.custom;
        }
        else {
            data.object.attributeName = game.i18n.localize(this.actor.system.advantages.path?.label);
        }
        data.object.attributeValue = parseInt(this.actor.system.advantages.path?.roll ?? 0);
    }

    /**
     * Handle dice1 when it's a custom secondary ability
     * @param {Object} data - Dialog data object
     * @param {string} abilitySpeciality - Reference to ability speciality string
     * @returns {Promise<void>}
     */
    async _handleDice1Custom(data, abilitySpeciality) {
        if (this.object.secondaryabilityid != "") {
            const item = await this.actor.getEmbeddedDocument("Item", this.object.secondaryabilityid);

            if (!item) {
                return;
            }

            this.object.attributeValue = parseInt(item.system.value);
            this.object.attributeName = item.system.label;

            if (parseInt(item.system.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
                data.object.hasSpeciality = true;
                abilitySpeciality.value = item.system.speciality;
            }
        }
    }

    /**
     * Read Glamour or Nightmare. A PC keeps them as Advantage items, a legacy actor on its system data.
     * A missing trait gives no dice.
     * @param {string} id - "glamour" or "nightmare"
     * @returns {{item: (Object|undefined), name: string, roll: number, temporary: number}}
     */
    _getChangelingAdvantage(id) {
        const item = this.actor.type === "PC" ? this.actor.api?.getAdvantage(id) : undefined;
        const trait = this.actor.type === "PC" ? item?.system : this.actor.system.advantages[id];

        return {
            item,
            name: game.i18n.localize(trait?.label || `wod.advantages.${id}`),
            roll: parseInt(trait?.roll) || 0,
            temporary: parseInt(trait?.temporary) || 0
        };
    }

    /**
     * Handle dice1 when it's an Art (Changeling)
     * @param {Object} data - Dialog data object
     * @returns {Promise<void>}
     */
    async _handleDice1Art(data) {
        if (!this.object.isUnleashing) {
            const art = await this.actor.getEmbeddedDocument("Item", data.object.parentid);
            data.object.attributeValue = parseInt(art.system.value);
            data.object.attributeName = art.name;
        }
        else {
            const glamour = this._getChangelingAdvantage("glamour");
            data.object.attributeValue = glamour.roll;
            data.object.attributeName = glamour.name;
        }
    }

    /**
     * Handle dice1 when it's an Attribute
     * @param {Object} data - Dialog data object
     * @param {string} attributeSpeciality - Reference to attribute speciality string
     * @returns {Promise<void>}
     */
    async _handleDice1Attribute(data, attributeSpeciality) {
        data.object.attributeValue = parseInt(this.actor.system.attributes[data.object.dice1].total);
        data.object.attributeName = game.i18n.localize(this.actor.system.attributes[data.object.dice1].label);

        if (parseInt(this.actor.system.attributes[data.object.dice1].value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
            data.object.hasSpeciality = true;
            attributeSpeciality.value = this.actor.system.attributes[data.object.dice1].speciality;
        }

        if (await BonusHelper.CheckAttributeDiceBuff(this.actor, data.object.dice1)) {
            let bonus = await BonusHelper.GetAttributeDiceBuff(this.actor, data.object.dice1);
            data.object.attributeValue += parseInt(bonus);
        }
    }

    /**
     * Handle dice1 when it's an Ability (PC actors)
     * @param {Object} data - Dialog data object
     * @param {string} actortype - Actor type
     * @param {string} attributeSpeciality - Reference to attribute speciality string
     */
    _handleDice1AbilityPC(data, actortype, attributeSpeciality) {
        if (!data.object.dice1 || data.object.dice1 === "" || !this.actor.api) {
            return;
        }
        const abilityItem = this.actor.api.getAbility(data.object.dice1);
        if (!abilityItem) {
            return;
        }

        data.object.attributeValue = parseInt(abilityItem.system.value);
        data.object.attributeName = game.i18n.localize(abilityItem.system.label);

        if ((parseInt(abilityItem.system.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) || 
            (CONFIG.worldofdarkness.alwaysspeciality[actortype].includes(abilityItem.system.id))) {
            data.object.hasSpeciality = true;
            attributeSpeciality.value = abilityItem.system.speciality;
        }
    }

    /**
     * Handle dice1 when it's an Ability (Legacy actors)
     * @param {Object} data - Dialog data object
     * @param {string} actortype - Actor type
     * @param {string} attributeSpeciality - Reference to attribute speciality string
     */
    _handleDice1AbilityLegacy(data, actortype, attributeSpeciality) {
        data.object.attributeValue = parseInt(this.actor.system.abilities[data.object.dice1].value);

        if (this.actor.system.abilities[data.object.dice1] == undefined) {
            data.object.attributeName = game.i18n.localize(this.actor.system.abilities[data.object.dice1].label);
        }
        else {
            data.object.attributeName = (this.actor.system.abilities[data.object.dice1].altlabel == "") ? 
                game.i18n.localize(this.actor.system.abilities[data.object.dice1].label) : 
                this.actor.system.abilities[data.object.dice1].altlabel;
        }

        const hasSpeciality = CONFIG.worldofdarkness.alwaysspeciality[actortype].includes(this.actor.system.abilities[data.object.dice1]._id);

        if ((parseInt(this.actor.system.abilities[data.object.dice1].value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) || (hasSpeciality)) {
            data.object.hasSpeciality = true;
            attributeSpeciality.value = this.actor.system.abilities[data.object.dice1].speciality;
        }
    }

    /**
     * Handle dice1 when it's an Advantage (PC actors)
     * @param {Object} data - Dialog data object
     * @param {string} attributeSpeciality - Reference to attribute speciality string
     */
    _handleDice1AdvantagePC(data, attributeSpeciality) {
        const advantage = this.actor.api?.getAdvantage(data.object.dice1);
        if (!advantage) {
            return;
        }
        data.object.attributeValue = parseInt(advantage.system.roll ?? 0);
        data.object.attributeName = game.i18n.localize(advantage.system.label);

        // Handle willpower speciality for 5th edition
        if ((advantage.system.label == "wod.advantages.willpower") && 
            (CONFIG.worldofdarkness.attributeSettings == "5th")) {
            this._handleWillpowerSpeciality(data, attributeSpeciality);
        }
    }

    /**
     * Handle dice1 when it's an Advantage (Legacy actors)
     * @param {Object} data - Dialog data object
     * @param {string} attributeSpeciality - Reference to attribute speciality string
     */
    _handleDice1AdvantageLegacy(data, attributeSpeciality) {
        data.object.attributeValue = parseInt(this.actor.system.advantages[data.object.dice1].roll);
        data.object.attributeName = game.i18n.localize(this.actor.system.advantages[data.object.dice1].label);

        // Handle willpower speciality for 5th edition
        if ((this.actor.system.advantages[data.object.dice1].label == "wod.advantages.willpower") && 
            (CONFIG.worldofdarkness.attributeSettings == "5th")) {
            this._handleWillpowerSpeciality(data, attributeSpeciality);
        }
    }

    /**
     * Handle willpower speciality (composure + resolve)
     * @param {Object} data - Dialog data object
     * @param {string} attributeSpeciality - Reference to attribute speciality string
     */
    _handleWillpowerSpeciality(data, attributeSpeciality) {
        if (parseInt(this.actor.system.attributes?.composure.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
            data.object.hasSpeciality = true;
            if (attributeSpeciality.value != "") {
                attributeSpeciality.value += ", ";
            }
            attributeSpeciality.value += this.actor.system.attributes.composure.speciality;
        }
        if (parseInt(this.actor.system.attributes?.resolve.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
            data.object.hasSpeciality = true;
            if (attributeSpeciality.value != "") {
                attributeSpeciality.value += ", ";
            }
            attributeSpeciality.value += this.actor.system.attributes.resolve.speciality;
        }
    }

    /**
     * Handle dice1 when it's a Virtue (PC actors)
     * @param {Object} data - Dialog data object
     */
    _handleDice1VirtuePC(data) {
        const advantage = this.actor.api?.getAdvantage(data.object.dice1);
        if (!advantage) {
            return;
        }
        data.object.attributeValue = parseInt(advantage.system.roll ?? 0);
        data.object.attributeName = game.i18n.localize(advantage.system.label);
    }

    /**
     * Handle dice1 when it's a Virtue (Legacy actors)
     * @param {Object} data - Dialog data object
     */
    _handleDice1VirtueLegacy(data) {
        data.object.attributeValue = parseInt(this.actor.system.advantages.virtues[data.object.dice1].roll);
        data.object.attributeName = game.i18n.localize(this.actor.system.advantages.virtues[data.object.dice1].label);
    }

    /**
     * Handle dice2 when it's a Path
     * @param {Object} data - Dialog data object
     */
    _handleDice2Path(data) {
        const path = this.actor.system.advantages.path;
        const trait = this.actor.type === "PC" ? path?.system : path;
        if (trait?.label === "custom") {
            data.object.abilityName = path?.custom;
        }
        else {
            data.object.abilityName = trait?.label && game.i18n.localize(trait.label);
        }
        data.object.abilityValue = parseInt(trait?.roll ?? 0);
    }

    /**
     * Handle dice2 when it's a custom secondary ability
     * @param {Object} data - Dialog data object
     * @param {string} abilitySpeciality - Reference to ability speciality string
     * @returns {Promise<void>}
     */
    async _handleDice2Custom(data, abilitySpeciality) {
        if (this.object.secondaryabilityid != "") {
            const item = await this.actor.getEmbeddedDocument("Item", this.object.secondaryabilityid);

            if (!item) {
                return;
            }

            this.object.abilityValue = parseInt(item.system.value);
            this.object.abilityName = item.system.label;

            if (parseInt(item.system.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
                data.object.hasSpeciality = true;
                abilitySpeciality.value = item.system.speciality;
            }
        }
    }

    /**
     * Handle dice2 when it's a Realm (Changeling)
     * @param {Object} data - Dialog data object
     */
    _handleDice2Realm(data) {
        // The Realm dice are kept apart from the bonus, which the player types in
        if (!this.object.isUnleashing) {
            data.object.abilityValue = 0;
            data.object.abilityName = "";
            data.object.realmDice = parseInt(data.object._lowestRank());
        }
        else {
            // Nightmare has no roll of its own on a PC, the rating is the temporary value
            const nightmare = this._getChangelingAdvantage("nightmare");
            data.object.abilityValue = nightmare.temporary;
            data.object.abilityName = nightmare.name;
            data.object.realmDice = 0;

            for (const realm of data.object.selectedRealms) {
                realm.isselected = false;
            }
        }
    }

    /**
     * Handle dice2 when it's an Attribute
     * @param {Object} data - Dialog data object
     * @param {string} abilitySpeciality - Reference to ability speciality string
     * @returns {Promise<void>}
     */
    async _handleDice2Attribute(data, abilitySpeciality) {
        data.object.abilityValue = parseInt(this.actor.system.attributes[data.object.dice2].total);
        data.object.abilityName = game.i18n.localize(this.actor.system.attributes[data.object.dice2].label);

        if (parseInt(this.actor.system.attributes[data.object.dice2].value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) {
            data.object.hasSpeciality = true;
            abilitySpeciality.value = this.actor.system.attributes[data.object.dice2].speciality;
        }

        if (await BonusHelper.CheckAttributeDiceBuff(this.actor, data.object.dice2)) {
            let bonus = await BonusHelper.GetAttributeDiceBuff(this.actor, data.object.dice2);
            data.object.abilityValue += parseInt(bonus);
        }
    }

    /**
     * Handle dice2 when it's an Ability (PC actors)
     * @param {Object} data - Dialog data object
     * @param {string} actortype - Actor type
     * @param {string} abilitySpeciality - Reference to ability speciality string
     */
    _handleDice2AbilityPC(data, actortype, abilitySpeciality) {
        if (!data.object.dice2 || data.object.dice2 === "" || !this.actor.api) {
            return;
        }
        const abilityItem = this.actor.api.getAbility(data.object.dice2);
        if (!abilityItem) {
            return;
        }

        data.object.abilityValue = parseInt(abilityItem.system.value);
        data.object.abilityName = game.i18n.localize(abilityItem.system.label);

        if ((parseInt(abilityItem.system.value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) || 
            (CONFIG.worldofdarkness.alwaysspeciality[actortype].includes(abilityItem.system.id))) {
            data.object.hasSpeciality = true;
            abilitySpeciality.value = abilityItem.system.speciality;
        }
    }

    /**
     * Handle dice2 when it's an Ability (Legacy actors)
     * @param {Object} data - Dialog data object
     * @param {string} actortype - Actor type
     * @param {string} abilitySpeciality - Reference to ability speciality string
     */
    _handleDice2AbilityLegacy(data, actortype, abilitySpeciality) {
        data.object.abilityValue = parseInt(this.actor.system.abilities[data.object.dice2].value);

        if (this.actor.system.abilities[data.object.dice2] == undefined) {
            data.object.abilityName = game.i18n.localize(this.actor.system.abilities[data.object.dice2].label);
        }
        else {
            data.object.abilityName = (this.actor.system.abilities[data.object.dice2].altlabel == "") ? 
                game.i18n.localize(this.actor.system.abilities[data.object.dice2].label) : 
                this.actor.system.abilities[data.object.dice2].altlabel;
        }

        const hasSpeciality = CONFIG.worldofdarkness.alwaysspeciality[actortype].includes(this.actor.system.abilities[data.object.dice2]._id);

        if ((parseInt(this.actor.system.abilities[data.object.dice2].value) >= parseInt(CONFIG.worldofdarkness.specialityLevel)) || (hasSpeciality)) {
            data.object.hasSpeciality = true;
            abilitySpeciality.value = this.actor.system.abilities[data.object.dice2].speciality;
        }
    }

    /**
     * Handle dice2 when it's an Advantage (PC actors)
     * @param {Object} data - Dialog data object
     * @param {string} abilitySpeciality - Reference to ability speciality string
     */
    _handleDice2AdvantagePC(data, abilitySpeciality) {
        const advantage = this.actor.api?.getAdvantage(data.object.dice2);
        if (!advantage) {
            return;
        }
        data.object.abilityValue = parseInt(advantage.system.roll ?? 0);
        data.object.abilityName = game.i18n.localize(advantage.system.label);

        // Handle willpower speciality for 5th edition
        if ((advantage.system.label == "wod.advantages.willpower") &&
            (CONFIG.worldofdarkness.attributeSettings == "5th")) {
            this._handleWillpowerSpeciality(data, abilitySpeciality);
        }
    }

    /**
     * Handle dice2 when it's a Virtue (PC actors)
     * @param {Object} data - Dialog data object
     */
    _handleDice2VirtuePC(data) {
        const advantage = this.actor.api?.getAdvantage(data.object.dice2);
        if (!advantage) {
            return;
        }
        data.object.abilityValue = parseInt(advantage.system.roll ?? 0);
        data.object.abilityName = game.i18n.localize(advantage.system.label);
    }

    /**
     * Handle dice2 when it's a Virtue (Legacy actors)
     * @param {Object} data - Dialog data object
     */
    _handleDice2VirtueLegacy(data) {
        data.object.abilityValue = parseInt(this.actor.system.advantages.virtues[data.object.dice2].roll);
        data.object.abilityName = game.i18n.localize(this.actor.system.advantages.virtues[data.object.dice2].label);
    }

    /**
     * Handle Arcanoi, Hekau, or Numina power types
     * @param {Object} data - Dialog data object
     * @returns {Promise<void>}
     */
    async _handleArcanoiHekauNumina(data) {
        const power = await this.actor.getEmbeddedDocument("Item", data.object.parentid);
        data.object.abilityValue = parseInt(power.system.value);
        data.object.abilityName = power.name;
    }

    /**
     * Combine attribute and ability specialities into speciality text
     * @param {Object} data - Dialog data object
     * @param {string} attributeSpeciality - Attribute speciality text
     * @param {string} abilitySpeciality - Ability speciality text
     * @returns {string} Combined speciality text
     */
    _combineSpecialityText(data, attributeSpeciality, abilitySpeciality) {
        if (!data.object.hasSpeciality) {
            return "";
        }

        if ((attributeSpeciality != "") && (abilitySpeciality != "")) {
            return attributeSpeciality + ", " + abilitySpeciality;
        }
        else if (attributeSpeciality != "") {
            return attributeSpeciality;
        }
        else if (abilitySpeciality != "") {
            return abilitySpeciality;
        }
        return "";
    }

    /**
     * Wound penalty of the roll, 0 or negative.
     * @returns {number}
     */
    _getWoundPenalty() {
        if (CombatHelper.ignoresPain(this.actor)) {
            return 0;
        }

        return parseInt(this.actor.system.health.damage.woundpenalty) || 0;
    }

    /**
     * Nightmare dice and difficulty of a cantrip (Changeling art powers)
     * @param {Object} data - Dialog data object
     */
    _handleNightmareDice(data) {
        if (data.object.type != "wod.types.artpower") {
            return;
        }

        const pool = Math.max(0, data.object.attributeValue + data.object.abilityValue + data.object.bonus + data.object.realmDice + (data.object.advantageBonus || 0) + this._getWoundPenalty());
        const nightmare = getNightmare(this.actor);

        // Three dice that are not already Nightmare dice are needed to shift them
        this.object.canShift = !this.object.isUnleashing && (pool - nightmare >= 3);

        if (!this.object.canShift) {
            this.object.isShifted = false;
        }

        const difficulty = this.object._calculatedDifficulty() + this.object.difficultyOffset;
        this.object.difficulty = Math.min(10, Math.max(CONFIG.worldofdarkness.lowestDifficulty, difficulty));
        this.object.canRoll = true;

        const count = countNightmareDice({ nightmare, pool, isShifted: this.object.isShifted });
        data.nightmarePreview = getNightmarePreview(this.actor, pool, count);
    }

    /**
     * Apply ability buffs to dice2
     * @param {Object} data - Dialog data object
     * @returns {Promise<void>}
     */
    async _applyAbilityBuffs(data) {
        if (await BonusHelper.CheckAbilityBuff(this.actor, data.object.dice2)) {
            let bonus = await BonusHelper.GetAbilityBuff(this.actor, data.object.dice2);
            this.object.abilityValue += parseInt(bonus);
        }
    }

    activateListeners(html) {
        super.activateListeners(html);

        html
            .find('.dialog-difficulty-button')
            .click(this._setDifficulty.bind(this));    
            
        html
            .find('.dialog-secondaryability-button')
            .click(this._setSecondaryAbility.bind(this));

        html
            .find('.actionbutton')
            .click(this._rollPower.bind(this));

        html
            .find('.dialog-realm-button')
            .click(this._selectRealm.bind(this));     

        html
            .find('.dialog-arttype-button')
            .click(this._selectArttype.bind(this));

        html
            .find('.dialog-shift-button')
            .click(this._toggleShift.bind(this));

        html
            .find('.dialog-unleashing-button')
            .click(this._toggleUnleashing.bind(this));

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
        
        this.object.useSpeciality = formData["specialty"];          // om ändrad???
        this.object.useWillpower = formData["useWillpower"];

        this.object.bonus = parseInt(formData["bonus"]) || 0;

        if (this.object.useSpeciality && CONFIG.worldofdarkness.usespecialityReduceDiff && !this.object.usedReducedDiff) {
            this.object.difficulty -= parseInt(CONFIG.worldofdarkness.specialityReduceDiff);
            this.object.usedReducedDiff = true;
        }
        else if (!this.object.useSpeciality && CONFIG.worldofdarkness.usespecialityReduceDiff && this.object.usedReducedDiff){
            this.object.difficulty += parseInt(CONFIG.worldofdarkness.specialityReduceDiff);
            this.object.usedReducedDiff = false;
        }

        this.object.canRoll = this.object.difficulty > -1 ? true : false;

        this.render();
    }

    close() {
        // do something for 'on close here'
        super.close()
    }

    _setDifficulty(event) {
        event.preventDefault();

        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-difficulty-button");
        const index = parseInt(element.value);   

        this.object.difficulty = index;   

        if (this.object.type == "wod.types.artpower") {
            this.object.difficultyOffset = index - this.object._calculatedDifficulty();
        }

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

    async _setSecondaryAbility(event) {
        event.preventDefault();

        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-secondaryability-button");
        const key = element.value;

        if (key == "") {
            steps.removeClass("active");
            return;
        }

        const abilityId = key;
        const item = await this.actor.getEmbeddedDocument("Item", abilityId);

        this.object.abilityValue = parseInt(item.system.value);
        this.object.abilityName = item.system.label;
        this.object.secondaryabilityid = item._id;

        steps.removeClass("active");

        steps.each(function (i) {
            if (this.value == key) {
                $(this).addClass("active");
            }
        });

        this.render();
    }

    _selectRealm(event) {
        const element = event.currentTarget;
        const parent = $(element.parentNode);
        const steps = parent.find(".dialog-realm-button");
        const key = element.value;

        if (key == "") {
            steps.removeClass("active");            
            return;
        }

        event.preventDefault();

        this.object.selectedRealms = this._changedSelectedRealm(this.object.selectedRealms, key);
        this.render();
    }

    _selectArttype(event) {
        event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;

        this.object.selectedarttype = dataset.value;
        this.render();
    }

    _toggleShift(event) {
        event.preventDefault();

        this.object.isShifted = !this.object.isShifted;
        this.render();
    }

    _toggleUnleashing(event) {
        event.preventDefault();

        this.object.isUnleashing = !this.object.isUnleashing;
        // Unleashing has its own difficulty, so a choice made by hand does not carry over
        this.object.difficultyOffset = 0;
        this.render();
    }

    _changedSelectedRealm(selected, realmid) {
        for (const i of selected) {
            if (i._id == realmid) {
                i.isselected = !i.isselected;
            }
        }

        return selected;
    }

    // Roll the power. In a cantrip, Nightmare dice replace dice of the pool (C20 p. 194, 274-275).
    async _rollPower(event) {
        if (this.object.close) {
            this.close();
            return;
        }

        this.object.canRoll = this.object.difficulty > -1 ? true : false;
        let woundPenaltyVal = 0;
        let numSpecialDices = 0;
        let template = [];
        let extraInfo = [];

        let selectedRealms = [];

        if (!this.object.canRoll) {
            ui.notifications.warn(game.i18n.localize("wod.dialog.missingdifficulty"));
            return;
        }

        if (this.object.pathosCost) {
            if (!this.actor.isOwner) return;
            const pool = this.actor.items.find(item => item.type === "Advantage" && item.system.id === "pathos");
            if (!pool || pool.system.temporary < this.object.pathosCost) {
                ui.notifications.warn(game.i18n.localize("wod.dialog.power.insufficientPathos"));
                return;
            }
            if (pendingPathos.has(pool)) return;
            pendingPathos.add(pool);
            try {
                if (!await spendPathos(pool, this.object.pathosCost)) {
                    ui.notifications.warn(game.i18n.localize("wod.dialog.power.pathosUnconfirmed"));
                    return;
                }
            } catch (error) {
                console.warn("WoD | Pathos payment could not be confirmed", error);
                ui.notifications.warn(game.i18n.localize("wod.dialog.power.pathosUnconfirmed"));
                return;
            } finally {
                pendingPathos.delete(pool);
            }
        }

        if ((this.object.dice1 == "custom") || (this.object.dice2 == "custom")) {
            let item = await this.actor.getEmbeddedDocument("Item", this.object._id);
            const itemData = foundry.utils.duplicate(item);
            itemData.system.secondaryabilityid = this.object.secondaryabilityid;
            await item.update(itemData);
        }

        template.push(`${this.object.attributeName} (${this.object.attributeValue})`);

        if (this.object.abilityName != "") {
            template.push(`${this.object.abilityName} (${this.object.abilityValue})`);
        }

        // add selected Realms
        if (this.object.type == "wod.types.artpower") {
            if (this.object.selectedarttype == "") {
                ui.notifications.warn(game.i18n.localize("wod.dialog.power.noarttype"));
                return;
            }

            if (!this.object.isUnleashing) {
                this.object.canRoll = false;

                for (const realm of this.object.selectedRealms) {
                    if (realm.isselected) {
                        extraInfo.push(`${game.i18n.localize(realm.label)} (${realm.value})`);
                        this.object.canRoll = true;
                    }
                }

                if (!this.object.canRoll) {
                    ui.notifications.warn(game.i18n.localize("wod.dialog.power.missingrealm"));
                    return;
                }

            }
            else {
                extraInfo.push(`${game.i18n.localize('wod.dialog.power.unleashing')}`);
            }

            if (this.object.isShifted) {
                extraInfo.push(game.i18n.localize('wod.dialog.power.shiftnightmaredice'));
            }

            if (this.object.selectedarttype != undefined) {
                extraInfo.push(`${game.i18n.localize(this.object.selectedarttype)}`);
            }            
        }

        const bonus = parseInt(this.object.bonus) + (this.object.realmDice || 0) + (this.object.advantageBonus || 0);
        const numDices = parseInt(this.object.attributeValue) + parseInt(this.object.abilityValue) + bonus;
        let specialityText = "";
        this.object.close = true;

        if (this.object.useSpeciality) {
            specialityText = this.object.specialityText;
        }

        const damageType = this.object instanceof Charm &&
            Object.hasOwn(CONFIG.worldofdarkness.damageTypes, this.object.rollresult)
            ? this.object.rollresult : null;
        if (damageType) {
            woundPenaltyVal = CombatHelper.weaponDamageWoundPenalty(this.actor, this.object.itemType);
        }
        else {
            woundPenaltyVal = this._getWoundPenalty();
        }

        if (this.object.type == "wod.types.artpower") {
            // Unleashing marks as many dice as the Nightmare rating, a cantrip can also have shifted dice
            numSpecialDices = countNightmareDice({
                nightmare: getNightmare(this.actor),
                pool: numDices + woundPenaltyVal,
                isShifted: this.object.isShifted
            });
        }
        else if ((this.object.dice1 === "glamour") || (this.object.dice2 === "glamour")) {
            numSpecialDices = getNightmare(this.actor);
        }

        const powerRoll = new DiceRollContainer(this.actor);
        powerRoll.action = this.object.name;
        powerRoll.attribute = this.object.dice1;     
        powerRoll.ability = this.object.abilityKey;   
        powerRoll.origin = damageType ? "damage" : "power";
        if (damageType) {
            powerRoll.damageCode = `(${game.i18n.localize(CONFIG.worldofdarkness.damageTypes[damageType])})`;
        }
        powerRoll.powerType = this.object.type;
        powerRoll.numDices = numDices;
        powerRoll.bonus = bonus;
        powerRoll.numSpecialDices = numSpecialDices;
        powerRoll.woundpenalty = parseInt(woundPenaltyVal);
        powerRoll.difficulty = parseInt(this.object.difficulty);          
        powerRoll.speciality = this.object.useSpeciality;
        powerRoll.specialityText = specialityText;
        powerRoll.dicetext = template;
        powerRoll.extraInfo = extraInfo;
        powerRoll.systemText = this.object.system;
        powerRoll.usewillpower = this.object.useWillpower;
        
        if (this.object.pathosCost && this.rendered) this.close();
        DiceRoller(powerRoll);
    }

    /* clicked to close form */
    _closeForm(event) {
        this.object.close = true;
    }    

}
