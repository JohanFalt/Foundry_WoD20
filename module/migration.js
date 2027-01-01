import MessageHelper from "./scripts/message-helpers.js"
import BonusHelper from "./scripts/bonus-helpers.js";
import MigrationWizard from "./ui/migration-wizard-helper.js";

/**
 * The newest version that changed the data of actors, items or compendiums (see updateActor, updateItem and updatePCActor).
 * Worlds installed at or above this version skip the scan of all world documents when the system is updated.
 * Raise this when a new data migration is added to those functions.
 */
const DATA_MIGRATION_VERSION = "7.3.1";

/**
 * Checks whether the installed version is older than the last data migration.
 * @param installedVersion   The version that is installed
 */
function _needsDataMigration(installedVersion) {
    return _compareVersion(installedVersion, DATA_MIGRATION_VERSION);
}

/**
 * Runs the data migrations on all world actors, items and compendiums.
 * @param installedVersion   The version that is installed
 * @param migrationVersion   The version that is being pushed at the world
 * @returns {Promise<boolean>}  true if any document failed to migrate
 */
async function _migrateWorldData(installedVersion, migrationVersion) {
    let isError = false;

    ui.notifications.warn(`Updating World from version ${installedVersion} to ${migrationVersion} do not close your game or shut down your server. Please wait this can take a while...`, {permanent: true});

    MessageHelper.printMessage("Updating World", "As you update the world each entity within it will be updated to the newest version. Depending on how large your world is this can take some time.<br />First is all Actors, then all Items and last any Compendium that are installed.");
    MessageHelper.printMessage("Starting with Actors", "");

    for (const id of game.actors.invalidDocumentIds) {
        try {
            const actor = game.actors.getInvalid(id);
            console.error(`Actor ${actor.name} is of a not valid type ${actor.type} and have been removed from the system`);
            //if (actor.type === "Spirit")
            // await actor.delete()
        }
        catch(err) {
            console.error(`invalidDocumentIds ${actor.name}: ${err.message}`);
            console.error(err);
        }
    }

    for (const id of game.items.invalidDocumentIds) {
        try {
            const item = game.items.getInvalid(id);
            console.error(`Item ${item.name} is of a not valid type ${item.type} and have been removed from the system`);
            await item.delete()
        }
        catch(err) {
            console.error(`invalidDocumentIds ${item.name}: ${err.message}`);
            console.error(err);
        }
    }

    //World Actors
    for (const actor of game.actors) {
        try {
            await updateActor(actor, migrationVersion);
        } catch(err) {
            err.message = `Failed migration for Actor ${actor.name}: ${err.message}`;
            console.error(err);
            isError = true;
        }

        for (const item of actor.items) {
            try {
                await updateItem(item);
            } catch(err) {
                console.error(`Failed migration for Actor ${actor.name} | Item ${item.name}: ${err.message}`);
                console.error(err);
                isError = true;
            }
        }
    }

    MessageHelper.printMessage("Starting with World Items", "");

    //World Items
    for (const item of game.items) {
        try {
            await updateItem(item);
        } catch(err) {
            console.error(`Failed migration for World Item ${item.name}: ${err.message}`);
            console.error(err);
            isError = true;
        }
    }

    MessageHelper.printMessage("Starting with World Compendiums", "");

    // World Compendiums
    for ( let pack of game.packs ) {
        try {
            if ( pack.metadata.packageType !== "world" ) continue;
            if ( !["Actor", "Item", "Scene"].includes(pack.documentName) ) continue;
            await updateCompendium(pack, migrationVersion);
        } catch(err) {
            console.error(`Failed migration forCompendium ${pack.collection}: ${err.message}`);
            console.error(err);
            isError = true;
        }
    }

    return isError;
}

/**
 * Time to update the entire world and patch it correctly
 * @param installedVersion   The version that is installed
 * @param migrationVersion   The version that is being pushed at the world
 */
export const UpdateWorld = async function (installedVersion, migrationVersion) {
    let updateWorld = false;
    let isError = false;    

    if (_compareVersion(installedVersion, migrationVersion)) {
        updateWorld = true;
        console.log(`WoD Migration | Updating from ${installedVersion} to ${migrationVersion}`);

        if (_needsDataMigration(installedVersion)) {
            isError = await _migrateWorldData(installedVersion, migrationVersion);
        }
        else {
            console.log(`WoD Migration | No actor, item or compendium data has changed since ${DATA_MIGRATION_VERSION}, skipping the world scan`);
        }
    }

    try {
        ui.notifications.warn("Checking character settings");
        await this.updates();
    }
    catch (e) {
    }

    if (updateWorld) {
        ui.notifications.info(`World updated to version ${game.system.version}!`, {permanent: true});
    }
    else {
        ui.notifications.info("Done!", {permanent: false});
    }

    if (isError) {
        ui.notifications.error(`An error occured during the system migration. Try restarting Foundry and try again. If this message appear again, please check the console (F12) for details and report the problem.`, {permanent: true});
    }
    else if (updateWorld) {
        _getVersionText(installedVersion, migrationVersion);  
    }
}


/**
 * Function to keep the world up-to-date with possible World settings that you might have altered since last time it opened.
 */
export  const updates = async () => {
    console.log('WoD Migration | Start verifying settings');

    let attributeSettings = "20th";
    let rollSettings = true;

    try {
        attributeSettings = game.settings.get("worldofdarkness", "attributeSettings");
        rollSettings = game.settings.get('worldofdarkness', 'advantageRolls');
    } 
    catch (e) {
        console.error("Error in migration.js");
    }    

    try {
        if (game.settings.get("worldofdarkness", "theRollofOne") === true) {
            game.settings.set("worldofdarkness", "theRollofOne", 1);
        }
        if (game.settings.get("worldofdarkness", "theRollofOne") === false) {
            game.settings.set("worldofdarkness", "theRollofOne", 0);    
        }
    }
    catch (e) {
        game.settings.set("worldofdarkness", "theRollofOne", 1);
    }

    for (const actor of game.actors) {
        if (actor.type === "PC") {
            continue;
        }

        // handle Game settings  
        let totalinit = -1;

        const actorData = foundry.utils.duplicate(actor);
        const systemBefore = JSON.stringify(actorData.system);

        if (actor.type != CONFIG.worldofdarkness.sheettype.spirit) {
            if (attributeSettings == "20th") {
                for (const attribute in CONFIG.worldofdarkness.attributes20) {
                    actorData.system.attributes[attribute].isvisible = true;
                }

                actorData.system.attributes.composure.isvisible = false;
                actorData.system.attributes.resolve.isvisible = false;
            }
            else if (attributeSettings == "5th") {
                for (const attribute in CONFIG.worldofdarkness.attributes) {
                    actorData.system.attributes[attribute].isvisible = true;
                }

                actorData.system.attributes.appearance.isvisible = false;
                actorData.system.attributes.perception.isvisible = false;
            }

            for (const advantage in actorData.system.advantages) {
                if (actorData.system.advantages[advantage] == undefined) {
                    continue;
                }
                if (actorData.system.advantages[advantage].temporary == undefined) {
                    continue;
                }
                if (actorData.system.advantages[advantage].roll == undefined) {
                    continue;
                }

                let permanentValue = 0;

                if (rollSettings) {
                    permanentValue = parseInt(actorData.system.advantages[advantage].permanent);
                }
                else {
                    permanentValue = parseInt(actorData.system.advantages[advantage].permanent) > parseInt(actorData.system.advantages[advantage].temporary) ? parseInt(actorData.system.advantages[advantage].temporary) : parseInt(actorData.system.advantages[advantage].permanent);
                }

                if (permanentValue > -1) {
                    actorData.system.advantages[advantage].roll = parseInt(permanentValue);
                }
            }

            // TODO: Does this really need to be run any longer given the new WoDActor update?
            actorData.system.settings.haswillpower = true;

            if (actorData.type == CONFIG.worldofdarkness.sheettype.werewolf) {
                actorData.system.settings.hasrage = true;
                actorData.system.settings.hasgnosis = true;
                actorData.system.settings.powers.hasgifts = true;
            }

            if (actorData.type == CONFIG.worldofdarkness.sheettype.changingbreed) {
                actorData.system.settings.hasrage = true;
                actorData.system.settings.hasgnosis = true;
                actorData.system.settings.powers.hasgifts = true;

                if ((actorData.system.changingbreed == "Ananasi") || (actorData.system.changingbreed == "Nuwisha")) {
                    actorData.system.settings.hasrage = false;
                }
                if (actorData.system.changingbreed == "Ananasi") {
                    actorData.system.settings.hasbloodpool = true;
                }
            }

            if (actorData.type == CONFIG.worldofdarkness.sheettype.vampire) {
                actorData.system.settings.haspath = true;
                actorData.system.settings.hasbloodpool = true;
                actorData.system.settings.hasvirtue = true;
                actorData.system.settings.powers.hasdisciplines = true;
            }

            if (actorData.type == CONFIG.worldofdarkness.sheettype.mage) {
            }

            if (actorData.type == CONFIG.worldofdarkness.sheettype.changeling) {
                actorData.system.settings.hasglamour = true;
                actorData.system.settings.hasbanality = true;
                actorData.system.settings.hasnightmare = true;
                actorData.system.settings.powers.hasarts = true;
            }

            if (actorData.type == CONFIG.worldofdarkness.sheettype.creatures) {
                actorData.system.settings.powers.haspowers = true;
            }
        }

        totalinit = parseInt(actor.system.initiative.base) + parseInt(actor.system.initiative.bonus);
        actorData.system.initiative.total = parseInt(totalinit);

        // Runs on every GM login. Only write when something changed, since every write adds to the world database log.
        if (JSON.stringify(actorData.system) !== systemBefore) {
            await actor.update(actorData);
        }

        // TODO: this should not be needed any longer or just add a patch.
        if (actor.type == CONFIG.worldofdarkness.sheettype.werewolf) {
            for (const effect of actor.effects) {
                if (effect.icon.includes(CONFIG.worldofdarkness.sheettype.werewolf)) {
                    const effectid = effect.id;
                    await actor.deleteEmbeddedDocuments("ActiveEffect", [effectid]);
                }                
            }
        }
    }
}

/* -------------------------------------------- */
/*  Entity Type Update Functions                */
/* -------------------------------------------- */

/**
 * patch an actor to the latest version
 * @param {Actor} actor   The actor to Update
 * @param migrationVersion   The version that is being pushed at the world * 
 */
 export const updateActor = async function(actor, migrationVersion) {

    if (actor.type == "PC") {
        await updatePCActor(actor);
        return;
    }
    
    let update = false;
    let found = false;

    if (actor.system.settings.version == undefined) {
        console.warn("Skipping Actor " + actor.name + " ("+actor.type+"): does not seem to be a Word of Darkness Actor.");
        return;
    }

    // deprecated sheet
    if (actor.type == CONFIG.worldofdarkness.sheettype.spirit) {
        return;
    }

    if ((actor.system.settings.version == "") || (actor.system.settings.version == undefined)) {
        const updateData = foundry.utils.duplicate(actor);
        updateData.system.settings.version = "2.2.0";
        await actor.update(updateData);
    }

    if (_compareVersion(actor.system.settings.version, "1.5.0")) {
        
        const updateData = foundry.utils.duplicate(actor);

        updateData.system.settings.version = "1.5.0";

        if(updateData.system.settings.created != undefined) {
            updateData.system.settings.iscreated = updateData.system.settings.created;   
        }        

        if(updateData.system.settings.soak.bashing.roll != undefined) {
            updateData.system.settings.soak.bashing.isrollable = updateData.system.settings.soak.bashing.roll;            
        }

        if(updateData.system.settings.soak.lethal.roll != undefined) {
            updateData.system.settings.soak.lethal.isrollable = updateData.system.settings.soak.lethal.roll;            
        }        

        if(updateData.system.settings.soak.aggravated.roll != undefined) {
            updateData.system.settings.soak.aggravated.isrollable = updateData.system.settings.soak.aggravated.roll;            
        }        

        if(updateData.system.conditions.ignorepain != undefined) {
            updateData.system.conditions.isignoringpain = updateData.system.conditions.ignorepain;        
        }
        if(updateData.system.conditions.stunned != undefined) {
            updateData.system.conditions.isstunned = updateData.system.conditions.stunned;
        }
        

        if (updateData.type != CONFIG.worldofdarkness.sheettype.spirit) {
            for (const attribute in updateData.system.attributes) {
                if(updateData.system.attributes[attribute].visible != undefined) {
                    updateData.system.attributes[attribute].isvisible = updateData.system.attributes[attribute].visible;   
                }
            }

            for (const ability in updateData.system.abilities.talent) {
                if(updateData.system.abilities.talent[ability].visible != undefined) {
                    updateData.system.abilities.talent[ability].isvisible = updateData.system.abilities.talent[ability].visible;  
                }                  
            }

            for (const ability in updateData.system.abilities.skill) {
                if(updateData.system.abilities.skill[ability].visible != undefined) {
                    updateData.system.abilities.skill[ability].isvisible = updateData.system.abilities.skill[ability].visible; 
                }
            }

            for (const ability in updateData.system.abilities.knowledge) {
                if(updateData.system.abilities.knowledge[ability].visible != undefined) {
                    updateData.system.abilities.knowledge[ability].isvisible = updateData.system.abilities.knowledge[ability].visible; 
                }
            }
        }

        if (updateData.type == CONFIG.worldofdarkness.sheettype.werewolf) {
            if(updateData.system.conditions.frenzy != undefined) {
                updateData.system.conditions.isfrenzy = updateData.system.conditions.frenzy;
            }

            if(updateData.system.shapes.homid.active != undefined) {
                updateData.system.shapes.homid.isactive = updateData.system.shapes.homid.active;
            }
            if(updateData.system.shapes.glabro.active != undefined) {
                updateData.system.shapes.glabro.isactive = updateData.system.shapes.glabro.active;
            }
            if(updateData.system.shapes.crinos.active != undefined) {
                updateData.system.shapes.crinos.isactive = updateData.system.shapes.crinos.active;
            }
            if(updateData.system.shapes.hispo.active != undefined) {
                updateData.system.shapes.hispo.isactive = updateData.system.shapes.hispo.active;
            }
            if(updateData.system.shapes.lupus.active != undefined) {
                updateData.system.shapes.lupus.isactive = updateData.system.shapes.lupus.active;
            }
        } 

        await actor.update(updateData);
    }

    if (_compareVersion(actor.system.settings.version, "1.6.0")) {
        const updateData = foundry.utils.duplicate(actor);
        
        updateData.system.settings.version = "1.6.0";

        if (updateData.type == CONFIG.worldofdarkness.sheettype.creature) {
            update = true;            

            updateData.system.settings.hasrage = true;
            updateData.system.settings.hasgnosis = true;
            updateData.system.settings.haswillpower = true;
            updateData.system.settings.hasessence = false;
            updateData.system.settings.hasbloodpool = false;                    
        }   
        if (updateData.type == CONFIG.worldofdarkness.sheettype.werewolf) {
            update = true;  

            if (updateData.system.tribe == "Black Furies") {
                updateData.system.tribe = "wod.bio.werewolf.blackfuries";
            }
            if (updateData.system.tribe == "Bone Gnawers") {
                updateData.system.tribe = "wod.bio.werewolf.bonegnawer";
            }
            if (updateData.system.tribe == "Children of Gaia") {
                updateData.system.tribe = "wod.bio.werewolf.childrenofgaia";
            }
            if (updateData.system.tribe == "Fianna") {
                updateData.system.tribe = "wod.bio.werewolf.fianna";
            }
            if (updateData.system.tribe == "Get of Fenris") {
                updateData.system.tribe = "wod.bio.werewolf.getoffenris";
            }
            if (updateData.system.tribe == "Glass Walkers") {
                updateData.system.tribe = "wod.bio.werewolf.glasswalker";
            }
            if (updateData.system.tribe == "Red Talons") {
                updateData.system.tribe = "wod.bio.werewolf.redtalon";
            }
            if (updateData.system.tribe == "Shadow Lords") {
                updateData.system.tribe = "wod.bio.werewolf.shadowlord";
            }
            if (updateData.system.tribe == "Silent Striders") {
                updateData.system.tribe = "wod.bio.werewolf.silentstrider";
            }
            if (updateData.system.tribe == "Silver Fangs") {
                updateData.system.tribe = "wod.bio.werewolf.silverfang";
            }
            if (updateData.system.tribe == "Stargazers") {
                updateData.system.tribe = "wod.bio.werewolf.stargazer";
            }
            if (updateData.system.tribe == "Uktena") {
                updateData.system.tribe = "wod.bio.werewolf.uktena";
            }
            if (updateData.system.tribe == "Wendigo") {
                updateData.system.tribe = "wod.bio.werewolf.wendigo";
            }
            if (updateData.system.tribe == "Black Spiral Dancers") {
                updateData.system.tribe = "wod.bio.werewolf.blackspiraldancer";
            }
            if (updateData.system.tribe == "Skin Dancers") {
                updateData.system.tribe = "wod.bio.werewolf.skindancer";
            }
            if (updateData.system.tribe == "Bunyip") {
                updateData.system.tribe = "wod.bio.werewolf.bunyip";
            }
            if (updateData.system.tribe == "Croatan") {
                updateData.system.tribe = "wod.bio.werewolf.croatan";
            }
            if (updateData.system.tribe == "White Howlers") {
                updateData.system.tribe = "wod.bio.werewolf.whitehowler";
            }
        }       
        
        if (update) {
            await actor.update(updateData);
            update = false;
        }
    }

    if (_compareVersion(actor.system.settings.version, "2.1.0")) {
        let updateData = foundry.utils.duplicate(actor);

        if (updateData.type != CONFIG.worldofdarkness.sheettype.spirit) {
            updateData.system.settings.version = "2.1.0";            

            if (updateData.type == CONFIG.worldofdarkness.sheettype.mage) {
                update = true;

                updateData.system.affiliation = game.i18n.localize(updateData.system.affiliation);

                if (updateData.system.abilities.knowledge.technology.value != undefined) {
                    updateData.system.abilities.skill.technology.value = updateData.system.abilities.knowledge.technology.value;
                }
                if (updateData.system.abilities.knowledge.technology.speciality != undefined) {
                    updateData.system.abilities.skill.technology.speciality = updateData.system.abilities.knowledge.technology.speciality;
                }
                if (updateData.system.abilities.knowledge.technology.altlabel != undefined) {
                    updateData.system.abilities.skill.technology.altlabel = updateData.system.abilities.knowledge.technology.altlabel;
                }

                updateData.system.abilities.skill.technology.isvisible = true;

                updateData.system.abilities.knowledge.technology.value = 0;
                updateData.system.abilities.knowledge.technology.speciality = "";
                updateData.system.abilities.knowledge.technology.altlabel = "";
                updateData.system.abilities.knowledge.technology.isvisible = false;                                
            }
            else if (updateData.type == CONFIG.worldofdarkness.sheettype.werewolf) {
                update = true;

                updateData.system.tribe = game.i18n.localize(updateData.system.tribe);
            }
            else if (updateData.type == CONFIG.worldofdarkness.sheettype.vampire) {
                update = true;

                updateData.system.sect = game.i18n.localize(updateData.system.sect);
                updateData.system.clan = game.i18n.localize(updateData.system.clan);
            }
            else if (updateData.type == CONFIG.worldofdarkness.sheettype.creature) {
                update = true;

                updateData.system.settings.powers.haspowers = true;                            
            }

            for (const ability in updateData.system.abilities.talent) {
                if (issecondability(ability)) {
                    if (parseInt(actor.system.abilities.talent[ability].value) > 0) {
                        update = true;
                        let itemData = {
                            name: translateSecondaryAbility(actor.system.abilities.talent[ability].label),
                            type: "Trait",
                            data: {
                                iscreated: true,
                                ismeleeweapon: issecondabilitymelee(actor.system.abilities.talent[ability].label),
                                israngedeweapon: issecondabilityranged(actor.system.abilities.talent[ability].label),
                                version: migrationVersion,
                                value: parseInt(actor.system.abilities.talent[ability].value),
                                max: parseInt(actor.system.abilities.talent[ability].max),
                                label: translateSecondaryAbility(actor.system.abilities.talent[ability].label),
                                speciality: actor.system.abilities.talent[ability].speciality,
                                type: "wod.types.talentsecondability"
                            }
                        };

                        console.log(`WoD Migration | Adds ${actor.system.abilities.talent[ability].label} to ${actor.name}`);
                        await actor.createEmbeddedDocuments("Item", [itemData]);           
                    }

                    //updateData.system.abilities.talent['-=' + ability] = null;
                    update = true;
                }
            }
            for (const ability in updateData.system.abilities.skill) {
                if (issecondability(ability)) {
                    if (parseInt(updateData.system.abilities.skill[ability].value) > 0) {
                        update = true;
                        let itemData = {
                            name: translateSecondaryAbility(actor.system.abilities.skill[ability].label),
                            type: "Trait",
                            data: {
                                iscreated: true,
                                ismeleeweapon: issecondabilitymelee(actor.system.abilities.skill[ability].label),
                                israngedeweapon: issecondabilityranged(actor.system.abilities.skill[ability].label),
                                version: migrationVersion,
                                value: parseInt(actor.system.abilities.skill[ability].value),
                                max: parseInt(actor.system.abilities.skill[ability].max),
                                label: translateSecondaryAbility(actor.system.abilities.skill[ability].label),
                                speciality: actor.system.abilities.skill[ability].speciality,
                                type: "wod.types.skillsecondability"
                            }
                        };

                        console.log(`WoD Migration | Adds ${actor.system.abilities.skill[ability].label} to ${actor.name}`);
                        await actor.createEmbeddedDocuments("Item", [itemData]);                        
                    }

                    //updateData.system.abilities.skill['-=' + ability] = null;
                    update = true;
                }
            }
            for (const ability in updateData.system.abilities.knowledge) {
                if (issecondability(ability)) {
                    if (parseInt(updateData.system.abilities.knowledge[ability].value) > 0) {
                        update = true;
                        let itemData = {
                            name: translateSecondaryAbility(actor.system.abilities.knowledge[ability].label),
                            type: "Trait",
                            data: {
                                iscreated: true,
                                ismeleeweapon: issecondabilitymelee(actor.system.abilities.knowledge[ability].label),
                                israngedeweapon: issecondabilityranged(actor.system.abilities.knowledge[ability].label),
                                version: migrationVersion,
                                value: parseInt(actor.system.abilities.knowledge[ability].value),
                                max: parseInt(actor.system.abilities.knowledge[ability].max),
                                label: translateSecondaryAbility(actor.system.abilities.knowledge[ability].label),
                                speciality: actor.system.abilities.knowledge[ability].speciality,
                                type: "wod.types.knowledgesecondability"
                            }
                        };

                        console.log(`WoD Migration | Adds ${actor.system.abilities.knowledge[ability].label} to ${actor.name}`);
                        await actor.createEmbeddedDocuments("Item", [itemData]);                        
                    }

                    //updateData.system.abilities.knowledge['-=' + ability] = null;
                    update = true;
                }
            }
        }

        if (update) {

            await actor.update(updateData);
            update = false;
        }
    }  

    if (_compareVersion(actor.system.settings.version, "2.2.0")) {        
        let updateData = foundry.utils.duplicate(actor);

        updateData.system.settings.version = "2.2.0";

        // move of advantages to mortals
        if (updateData.type != CONFIG.worldofdarkness.sheettype.spirit) {
            if (updateData.system.willpower != undefined) {
                updateData.system.advantages.willpower = updateData.system.willpower;
            }
            if (updateData.system.bloodpool != undefined) {
                updateData.system.advantages.bloodpool = updateData.system.bloodpool;
            }

            updateData.system.settings.haswillpower = true;

            update = true;
        }

        if (updateData.type == CONFIG.worldofdarkness.sheettype.werewolf) {
            if (updateData.system.rage != undefined) {
                updateData.system.advantages.rage = updateData.system.rage;
            }
            if (updateData.system.gnosis != undefined) {
                updateData.system.advantages.gnosis = updateData.system.gnosis;
            }

            updateData.system.settings.hasrage = true;
            updateData.system.settings.hasgnosis = true;
            
            updateData.system.settings.powers.hasgifts = true;

            update = true;
        }        

        if (updateData.type == CONFIG.worldofdarkness.sheettype.vampire) {
            if (updateData.system.rage?.bonus != undefined) {
                updateData.system.advantages.rage.bonus = updateData.system.rage.bonus; 
            }      
            if (updateData.system.virtues != undefined) {
                updateData.system.advantages.virtues = updateData.system.virtues;
            }

            updateData.system.advantages.virtues.conscience.permanent = updateData.system.advantages.virtues.conscience.value;
            updateData.system.advantages.virtues.selfcontrol.permanent = updateData.system.advantages.virtues.selfcontrol.value;
            updateData.system.advantages.virtues.courage.permanent = updateData.system.advantages.virtues.courage.value;

            if (updateData.system.path != undefined) {
                updateData.system.advantages.path = updateData.system.path;
            }

            updateData.system.advantages.path.permanent = updateData.system.advantages.path.value;

            updateData.system.settings.haspath = true;
            updateData.system.settings.hasbloodpool = true;
            updateData.system.settings.hasvirtue = true;
            updateData.system.settings.powers.hasdisciplines = true;

            update = true;
        }

        if (updateData.type == CONFIG.worldofdarkness.sheettype.mage) {
            if (updateData.system.arete != undefined) {
                updateData.system.advantages.arete = updateData.system.arete;
            }

            update = true;
        }

        if (updateData.type == CONFIG.worldofdarkness.sheettype.changeling) {
            if (updateData.system.glamour != undefined) {
                updateData.system.advantages.glamour = updateData.system.glamour;
            }
            if (updateData.system.banality != undefined) {
                updateData.system.advantages.banality = updateData.system.banality;
            }
            if (updateData.system.nightmare != undefined) {
                updateData.system.advantages.nightmare = updateData.system.nightmare;
            }

            updateData.system.settings.hasglamour = true;
            updateData.system.settings.hasbanality = true;
            updateData.system.settings.hasnightmare = true;
            updateData.system.settings.powers.hasarts = true;

            update = true;
        }

        if (updateData.type == CONFIG.worldofdarkness.sheettype.changingbreed) {
            if (updateData.system.rage != undefined) {
                updateData.system.advantages.rage = updateData.system.rage;
            }
            if (updateData.system.gnosis != undefined) {
                updateData.system.advantages.gnosis = updateData.system.gnosis;
            }

            updateData.system.settings.hasrage = true;
            updateData.system.settings.hasgnosis = true;
            updateData.system.settings.powers.hasgifts = true;

            update = true;
        }

        if (updateData.type == CONFIG.worldofdarkness.sheettype.creature) {
            if (updateData.system.rage != undefined) {
                updateData.system.advantages.rage = updateData.system.rage;
            }
            if (updateData.system.gnosis != undefined) {
                updateData.system.advantages.gnosis = updateData.system.gnosis;
            }
            if (updateData.system.glamour != undefined) {
                updateData.system.advantages.glamour = updateData.system.glamour;
            }
            if (updateData.system.banality != undefined) {
                updateData.system.advantages.banality = updateData.system.banality;
            }
            if (updateData.system.nightmare != undefined) {
                updateData.system.advantages.nightmare = updateData.system.nightmare;
            }
            if (updateData.system.essence != undefined) {
                updateData.system.advantages.essence = updateData.system.essence;
            }

            updateData.system.settings.hasrage = true;
            updateData.system.settings.hasgnosis = true;
            updateData.system.settings.powers.haspowers = true;

            update = true;
        }

        if (updateData.type == CONFIG.worldofdarkness.sheettype.spirit) {
            if (updateData.system.rage != undefined) {
                updateData.system.advantages.rage = updateData.system.rage;
            }
            if (updateData.system.gnosis != undefined) {
                updateData.system.advantages.gnosis = updateData.system.gnosis;
            }
            if (updateData.system.willpower != undefined) {
                updateData.system.advantages.willpower = updateData.system.willpower;
            }
            if (updateData.system.bloodpool != undefined) {
                updateData.system.advantages.bloodpool = updateData.system.bloodpool;
            }
            if (updateData.system.essence != undefined) {
                updateData.system.advantages.essence = updateData.system.essence;
            }

            updateData.system.settings.hasrage = true;
            updateData.system.settings.hasgnosis = true;
            updateData.system.settings.haswillpower = true;
            updateData.system.settings.hasessence = true;

            updateData.system.settings.powers.hascharms = true;
            updateData.system.settings.powers.hasgifts = true;

            update = false;
        }

        if (update) {            
            await actor.update(updateData);
            update = false;
        }        
    }

    if (_compareVersion(actor.system.settings.version, "2.3.0")) {        
        let updateData = foundry.utils.duplicate(actor);

        updateData.system.settings.version = "2.3.0";
        
        if (updateData.type == CONFIG.worldofdarkness.sheettype.spirit) {
            if (updateData.system.advantages.essence.max == null) {
                updateData.system.advantages.essence.max = 20

                update = true;
            }
        }

        if (update) {
            await actor.update(updateData);
            update = false;
        }
    }

    if (_compareVersion(actor.system.settings.version, "3.1.0")) {        
        let updateData = foundry.utils.duplicate(actor);
        update = false;
        
        if (actor.type != CONFIG.worldofdarkness.sheettype.spirit) {
            update = true;

            // check for custom paths
            if (updateData.system.advantages.path.label != "custom") {
                for (const path in game.worldofdarkness.bio.path) {
                    if (((actor.system.advantages.path.label == game.worldofdarkness.bio.path[path])) || (actor.system.advantages.path.label.toLowerCase().replace(" ", "") == path)) {
                        updateData.system.advantages.path.label = game.worldofdarkness.bio.path[path];
                        found = true;
                        break;
                    }
                }     
    
                // if found then set the properties correct
                if (!found) {
                    updateData.system.advantages.path.custom = actor.system.advantages.path.label;
                    updateData.system.advantages.path.label = "custom";                
                }
    
                // reset found
                found = false; 
            }            

            if (actor.type == CONFIG.worldofdarkness.sheettype.vampire) {
                if (updateData.system.clan != "custom") {
                    // check for custom clans
                    for (const clan in game.worldofdarkness.bio.clan) {
                        if ((actor.system.clan == game.worldofdarkness.bio.clan[clan]) || (actor.system.clan.toLowerCase().replace(" ", "") == clan)) {
                            updateData.system.clan = game.worldofdarkness.bio.clan[clan];
                            found = true;
                            break;
                        }
                    }     
        
                    // if found then set the properties correct
                    if (!found) {
                        updateData.system.custom.clan = game.i18n.localize(actor.system.clan);
                        updateData.system.clan = "custom";                
                    }
        
                    // reset found
                    found = false;
                }

                if (updateData.system.sect != "custom") {
                    // check for custom sects
                    for (const sect in game.worldofdarkness.bio.sect) {
                        if ((actor.system.sect == game.worldofdarkness.bio.sect[sect]) || (actor.system.sect.toLowerCase().replace(" ", "") == sect)) {
                            updateData.system.sect = game.worldofdarkness.bio.sect[sect];
                            found = true;
                            break;
                        }
                    }     
        
                    // if found then set the properties correct
                    if (!found) {
                        updateData.system.custom.sect = game.i18n.localize(actor.system.sect);
                        updateData.system.sect = "custom";                
                    }
        
                    // reset found
                    found = false;
                }
            }

            if (actor.type == CONFIG.worldofdarkness.sheettype.werewolf) {
                if (updateData.system.tribe != "custom") {
                    // check for custom tribes
                    for (const tribe in game.worldofdarkness.bio.tribe) {
                        if ((actor.system.tribe == game.worldofdarkness.bio.tribe[tribe]) || (actor.system.tribe.toLowerCase().replace(" ", "") == tribe)) {
                            updateData.system.tribe = game.worldofdarkness.bio.tribe[tribe];
                            found = true;
                            break;
                        }
                    }     
        
                    // if found then set the properties correct
                    if (!found) {
                        updateData.system.custom.tribe = game.i18n.localize(actor.system.tribe);
                        updateData.system.tribe = "custom";                
                    }
        
                    // reset found
                    found = false;
                }
            }

            if (actor.type == CONFIG.worldofdarkness.sheettype.mage) {
                if (updateData.system.affiliation != "custom") {
                    // check for custom affiliations
                    for (const affiliation in game.worldofdarkness.bio.affiliation) {
                        if ((actor.system.affiliation == game.worldofdarkness.bio.affiliation[affiliation]) || (actor.system.affiliation.toLowerCase().replace(" ", "") == affiliation)) {
                            updateData.system.affiliation = game.worldofdarkness.bio.affiliation[affiliation];
                            found = true;
                            break;
                        }
                    }     
        
                    // if found then set the properties correct
                    if (!found) {
                        updateData.system.custom.affiliation = game.i18n.localize(actor.system.affiliation);
                        updateData.system.affiliation = "custom";                
                    }
        
                    // reset found
                    found = false;
                }

                if (updateData.system.sect != "custom") {
                    // check for custom sects
                    for (const affiliation in game.worldofdarkness.bio.affiliation) {
                        for (const sect in game.worldofdarkness.bio.magesect[affiliation]) {
                            if ((actor.system.sect == game.worldofdarkness.bio.magesect[affiliation][sect]) || (actor.system.sect.toLowerCase().replace(" ", "") == sect)) {
                                updateData.system.sect = game.worldofdarkness.bio.magesect[affiliation][sect];

                                if (updateData.system.affiliation == "custom") {
                                    updateData.system.affiliation = game.worldofdarkness.bio.affiliation[affiliation];
                                    updateData.system.custom.affiliation = "";
                                }
                                
                                found = true;
                                break;
                            }
                        }    
                    } 
        
                    // if found then set the properties correct
                    if (!found) {
                        updateData.system.custom.sect = game.i18n.localize(actor.system.sect);
                        updateData.system.sect = "custom";                
                    }
        
                    // reset found
                    found = false;
                }
            }

            if (actor.type == CONFIG.worldofdarkness.sheettype.changeling) {
                if (updateData.system.kith != "custom") {
                    // check for custom kiths
                    for (const kith in game.worldofdarkness.bio.kith) {
                        if ((actor.system.kith == game.worldofdarkness.bio.kith[kith]) || (actor.system.kith.toLowerCase().replace(" ", "") == kith)) {
                            updateData.system.kith = game.worldofdarkness.bio.kith[kith];
                            found = true;
                            break;
                        }
                    }     
        
                    // if found then set the properties correct
                    if (!found) {
                        updateData.system.custom.kith = game.i18n.localize(actor.system.kith);
                        updateData.system.kith = "custom";                
                    }
        
                    // reset found
                    found = false;
                }
            }

            if (actor.type != CONFIG.worldofdarkness.sheettype.creature) {
                let actorType = actor.type.toLowerCase();

                if (actor.type == CONFIG.worldofdarkness.sheettype.changingbreed) {
                    actorType = "werewolf";
                }

                // set correct type of ability
                for (const ability of game.worldofdarkness.abilities[actorType].modern.talents) {
                    updateData.system.abilities[ability].type = "talent";
                }

                for (const ability of game.worldofdarkness.abilities[actorType].modern.skills) {
                    updateData.system.abilities[ability].type = "skill";
                }

                for (const ability of game.worldofdarkness.abilities[actorType].modern.knowledges) {
                    updateData.system.abilities[ability].type = "knowledge";
                }
            }

            // translate abilities
            for (const ability in actor.system.abilities.talent) {
                if (actor.system.abilities.talent[ability].isvisible) {
                    updateData.system.abilities[ability] = actor.system.abilities.talent[ability];
                }                
            }
            for (const ability in actor.system.abilities.skill) {
                if (actor.system.abilities.skill[ability].isvisible) {
                    if (actor.type == CONFIG.worldofdarkness.sheettype.mage) {
                        updateData.system.abilities[ability] = actor.system.abilities.skill[ability];

                        if ((ability == "technology") || (ability == "research")) {
                            updateData.system.abilities[ability].type = "skill";
                        }
                    }
                    else if ((actor.type == CONFIG.worldofdarkness.sheettype.hunter) || (actor.type == CONFIG.worldofdarkness.sheettype.demon)) {
                        updateData.system.abilities[ability] = actor.system.abilities.skill[ability];

                        if (ability == "technology") {
                            updateData.system.abilities[ability].type = "skill";
                        }

                        if (ability == "research") {
                            updateData.system.abilities[ability].isvisible = false;
                        }
                    }
                    else {
                        updateData.system.abilities[ability] = actor.system.abilities.skill[ability];

                        if ((ability == "technology") || (ability == "research")) {
                            updateData.system.abilities[ability].isvisible = false;
                        }
                    }    
                }                
            }
            for (const ability in actor.system.abilities.knowledge) {
                if (actor.system.abilities.knowledge[ability].isvisible) {
                    if (actor.type == CONFIG.worldofdarkness.sheettype.mage) {
                        updateData.system.abilities[ability] = actor.system.abilities.knowledge[ability];

                        if ((ability == "technology") || (ability == "research")) {
                            updateData.system.abilities[ability].isvisible = false;
                        }
                    }
                    else if ((actor.type == CONFIG.worldofdarkness.sheettype.hunter) || (actor.type == CONFIG.worldofdarkness.sheettype.demon)) {
                        updateData.system.abilities[ability] = actor.system.abilities.knowledge[ability];

                        if (ability == "technology") {
                            updateData.system.abilities[ability].isvisible = false;
                        }
                    }
                    else {
                        updateData.system.abilities[ability] = actor.system.abilities.knowledge[ability];
                    }                              
                }                                                
            }                                   
        }

        if (update) {
            updateData.system.settings.version = "3.1.0";

            await actor.update(updateData);
            update = false;
        }
    }

    if (_compareVersion(actor.system.settings.version, "3.2.0")) {        
        let updateData = foundry.utils.duplicate(actor);
        update = false;

        if (actor.type == CONFIG.worldofdarkness.sheettype.mortal) {
            updateData.system.settings.variant = "general";
            update = true;
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.creature) {
            updateData.system.settings.variant = "general";
            update = true;
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.changingbreed) {
            updateData.system.settings.variant = "general";

            if (updateData.system.changingbreed == "Mokolé") {
                updateData.system.changingbreed = "Mokole";
            }
            
            update = true;
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.changeling) {
            updateData.system.settings.variant = "general";
            update = true;
        }

        if (update) {
            updateData.system.settings.version = "3.2.0";

            await actor.update(updateData);
            update = false;
        }
    }

    if (_compareVersion(actor.system.settings.version, "3.2.9")) {
        let updateData = foundry.utils.duplicate(actor);
        update = false;

        if (actor.type == CONFIG.worldofdarkness.sheettype.demon) {
            updateData.system.advantages.virtues.selfcontrol.label = "wod.advantages.virtue.conviction";
            update = true;
        }

        if (update) {
            updateData.system.settings.version = "3.2.9";

            await actor.update(updateData);
            update = false;
        }
    }  
    
    if (_compareVersion(actor.system.settings.version, "3.3.0")) {
        update = true;        

        for (const item of actor.items) {
            await updateItem(item)            ;
        }

        if (update) {
            let updateData = foundry.utils.duplicate(actor);
            updateData.system.settings.version = "3.3.0";

            await actor.update(updateData);
            update = false;
        }
    }

    if (_compareVersion(actor.system.settings.version, "4.1.0")) {
        update = false;    
        let updateData = foundry.utils.duplicate(actor);   
        
        if (actor.type == CONFIG.worldofdarkness.sheettype.werewolf) {            
            update = true;  

            if (actor.system.breed == "Homid") {
                updateData.system.breed = "wod.bio.breedname.homid";
            }
            else if (actor.system.breed == "Metis") {
                updateData.system.breed = "wod.bio.breedname.metis";
            }
            else if (actor.system.breed == "Lupus") {
                updateData.system.breed = "wod.bio.breedname.lupus";
            }
            else {
                updateData.system.breed = "";
            }

            if (actor.system.auspice == "Ragabash") {
                updateData.system.auspice = "wod.bio.auspicename.ragabash";
            }
            else if (actor.system.auspice == "Theurge") {
                updateData.system.auspice = "wod.bio.auspicename.theurge";
            }
            else if (actor.system.auspice == "Philodox") {
                updateData.system.auspice = "wod.bio.auspicename.philodox";
            }
            else if (actor.system.auspice == "Galliard") {
                updateData.system.auspice = "wod.bio.auspicename.galliard";
            }
            else if (actor.system.auspice == "Ahroun") {
                updateData.system.auspice = "wod.bio.auspicename.ahroun";
            }
            else {
                updateData.system.auspice = "";
            }            
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.hunter) {
            update = true;

            if (actor.system.creed == game.i18n.localize("wod.bio.hunter.avenger")) {
                updateData.system.creed = "wod.bio.hunter.avenger";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.defender")) {
                updateData.system.creed = "wod.bio.hunter.defender";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.hermit")) {
                updateData.system.creed = "wod.bio.hunter.hermit";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.innocent")) {
                updateData.system.creed = "wod.bio.hunter.innocent";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.judge")) {
                updateData.system.creed = "wod.bio.hunter.judge";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.martyr")) {
                updateData.system.creed = "wod.bio.hunter.martyr";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.redeemer")) {
                updateData.system.creed = "wod.bio.hunter.redeemer";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.visionary")) {
                updateData.system.creed = "wod.bio.hunter.visionary";
            }
            else if (actor.system.creed == game.i18n.localize("wod.bio.hunter.wayword")) {
                updateData.system.creed = "wod.bio.hunter.wayword";
            }
            else {
                updateData.system.creed = "";
            }
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.changingbreed) {
            if (actor.system.changingbreed == "Ajaba") {
                update = true;  

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Metis") {
                    updateData.system.breed = "wod.bio.breedname.metis";
                }
                else if (actor.system.breed == "Hyaenid") {
                    updateData.system.breed = "wod.bio.breedname.hyaenid";
                }
                else {
                    updateData.system.breed = "";
                }
    
                if (actor.system.auspice == "Dawn") {
                    updateData.system.auspice = "wod.bio.aspectname.dawn";
                }
                else if (actor.system.auspice == "Midnight") {
                    updateData.system.auspice = "wod.bio.aspectname.midnight";
                }
                else if (actor.system.auspice == "Dusk") {
                    updateData.system.auspice = "wod.bio.aspectname.dusk";
                }
                else {
                    updateData.system.auspice = "";
                }
            }  
            if (actor.system.changingbreed == "Ananasi") {
                update = true;  

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Arachnid") {
                    updateData.system.breed = "wod.bio.breedname.arachnid";
                }
                else {
                    updateData.system.breed = "";
                }
    
                if (actor.system.auspice == "Tenere") {
                    updateData.system.auspice = "wod.bio.aspectname.tenere";
                }
                else if (actor.system.auspice == "Hatar") {
                    updateData.system.auspice = "wod.bio.aspectname.hatar";
                }
                else if (actor.system.auspice == "Kumoti") {
                    updateData.system.auspice = "wod.bio.aspectname.kumoti";
                }
                else {
                    updateData.system.auspice = "";
                }

                if (actor.system.tribe == "Myrmidon") {
                    updateData.system.tribe = "wod.bio.factionname.myrmidon";
                }
                else if (actor.system.tribe == "Viskir") {
                    updateData.system.tribe = "wod.bio.factionname.viskir";
                }
                else if (actor.system.tribe == "Wyrsta") {
                    updateData.system.tribe = "wod.bio.factionname.wyrsta";
                }
                else {
                    updateData.system.tribe = "";
                }
            } 
            if (actor.system.changingbreed == "Apis") {
                update = true;  

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Bos") {
                    updateData.system.breed = "wod.bio.breedname.bos";
                }
                else {
                    updateData.system.breed = "";
                }
    
                if (actor.system.auspice == "Twilight") {
                    updateData.system.auspice = "wod.bio.auspicename.twilight";
                }
                else if (actor.system.auspice == "Solar") {
                    updateData.system.auspice = "wod.bio.auspicename.solar";
                }
                else if (actor.system.auspice == "Lunar") {
                    updateData.system.auspice = "wod.bio.auspicename.lunar";
                }
                else {
                    updateData.system.auspice = "";
                }
            }   
            if (actor.system.changingbreed == "Bastet") {
                update = true;  

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Metis") {
                    updateData.system.breed = "wod.bio.breedname.metis";
                }
                else if (actor.system.breed == "Feline") {
                    updateData.system.breed = "wod.bio.breedname.feline";
                }
                else {
                    updateData.system.breed = "";
                }
    
                if (actor.system.auspice == "Daylight") {
                    updateData.system.auspice = "wod.bio.pryioname.daylight";
                }
                else if (actor.system.auspice == "Twilight") {
                    updateData.system.auspice = "wod.bio.pryioname.twilight";
                }
                else if (actor.system.auspice == "Night") {
                    updateData.system.auspice = "wod.bio.pryioname.night";
                }
                else {
                    updateData.system.auspice = "";
                }

                if (actor.system.tribe == "Bagheera") {
                    updateData.system.tribe = "wod.bio.tribename.bagheera";
                }
                else if (actor.system.tribe == "Balam") {
                    updateData.system.tribe = "wod.bio.tribename.balam";
                }
                else if (actor.system.tribe == "Bubasti") {
                    updateData.system.tribe = "wod.bio.tribename.bubasti";
                }
                else if (actor.system.tribe == "Ceilican") {
                    updateData.system.tribe = "wod.bio.tribename.ceilican";
                }
                else if (actor.system.tribe == "Khan") {
                    updateData.system.tribe = "wod.bio.tribename.khan";
                }
                else if (actor.system.tribe == "Pumonca") {
                    updateData.system.tribe = "wod.bio.tribename.pumonca";
                }
                else if (actor.system.tribe == "Qualmi") {
                    updateData.system.tribe = "wod.bio.tribename.qualmi";
                }
                else if (actor.system.tribe == "Simba") {
                    updateData.system.tribe = "wod.bio.tribename.simba";
                }
                else if (actor.system.tribe == "Swara") {
                    updateData.system.tribe = "wod.bio.tribename.swara";
                }
                else {
                    updateData.system.tribe = "";
                }
            }      
            if (actor.system.changingbreed == "Corax") {
                update = true;  

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Corvid") {
                    updateData.system.breed = "wod.bio.breedname.corvid";
                }
                else {
                    updateData.system.breed = "";
                }
    
                if (actor.system.auspice == "Chasers") {
                    updateData.system.auspice = "wod.bio.tribename.chasers";
                }
                else if (actor.system.auspice == "Leshy") {
                    updateData.system.auspice = "wod.bio.tribename.leshy";
                }
                else if (actor.system.auspice == "Hermetic Order of Swift Light") {
                    updateData.system.auspice = "wod.bio.tribename.swiftlight";
                }
                else if (actor.system.auspice == "The Gulls of Battle") {
                    updateData.system.auspice = "wod.bio.tribename.gulls";
                }
                else if (actor.system.auspice == "The Morrigan") {
                    updateData.system.auspice = "wod.bio.tribename.morrigan";
                }
                else if (actor.system.auspice == "Murder's Gaughters") {
                    updateData.system.auspice = "wod.bio.tribename.gaughters";
                }
                else if (actor.system.auspice == "The Sun-Lost") {
                    updateData.system.auspice = "wod.bio.tribename.sunlost";
                }
                else if (actor.system.auspice == "Tulugaq") {
                    updateData.system.auspice = "wod.bio.tribename.tulugaq";
                }
                else {
                    updateData.system.auspice = "";
                }
            } 
            if (actor.system.changingbreed == "Grondr") {
                update = true;  

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Metis") {
                    updateData.system.breed = "wod.bio.breedname.metis";
                }
                else if (actor.system.breed == "Scrofa") {
                    updateData.system.breed = "wod.bio.breedname.scrofa";
                }
                else {
                    updateData.system.breed = "";
                }
            }  
            if (actor.system.changingbreed == "Gurahl") {
                update = true;

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Ursine") {
                    updateData.system.breed = "wod.bio.breedname.ursine";
                }
                else {
                    updateData.system.breed = "";
                }

                if (actor.system.auspice == "Arcas") {
                    updateData.system.auspice = "wod.bio.auspicename.arcas";
                }
                else if (actor.system.auspice == "Uzmati") {
                    updateData.system.auspice = "wod.bio.auspicename.uzmati";
                }
                else if (actor.system.auspice == "Kojubat") {
                    updateData.system.auspice = "wod.bio.auspicename.kojubat";
                }
                else if (actor.system.auspice == "Kieh") {
                    updateData.system.auspice = "wod.bio.auspicename.kieh";
                }
                else if (actor.system.auspice == "Rishi") {
                    updateData.system.auspice = "wod.bio.auspicename.rishi";
                }
                else {
                    updateData.system.auspice = "";
                }

                if (actor.system.tribe == "Forest Walkers") {
                    updateData.system.tribe = "wod.bio.tribename.forestwalkers";
                }
                else if (actor.system.tribe == "Ice Stalkers") {
                    updateData.system.tribe = "wod.bio.tribename.icestalkers";
                }
                else if (actor.system.tribe == "Mountain Guardians") {
                    updateData.system.tribe = "wod.bio.tribename.mountainguardians";
                }
                else if (actor.system.tribe == "River Keepers") {
                    updateData.system.tribe = "wod.bio.tribename.riverkeepers";
                }
                else {
                    updateData.system.tribe = "";
                }
            } 
            if (actor.system.changingbreed == "Kitsune") {
                update = true;

                if (actor.system.breed == "Kojin") {
                    updateData.system.breed = "wod.bio.breedname.kojin";
                }
                else if (actor.system.breed == "Shinju") {
                    updateData.system.breed = "wod.bio.breedname.shinju";
                }
                else if (actor.system.breed == "Roko") {
                    updateData.system.breed = "wod.bio.breedname.roko";
                }
                else {
                    updateData.system.breed = "";
                }

                if (actor.system.auspice == "Kataribe") {
                    updateData.system.auspice = "wod.bio.pathname.kataribe";
                }
                else if (actor.system.auspice == "Gukutsushi") {
                    updateData.system.auspice = "wod.bio.pathname.gukutsushi";
                }
                else if (actor.system.auspice == "Doshi") {
                    updateData.system.auspice = "wod.bio.pathname.doshi";
                }
                else if (actor.system.auspice == "Eji") {
                    updateData.system.auspice = "wod.bio.pathname.eji";
                }
                else {
                    updateData.system.auspice = "";
                }
            }
            if (actor.system.changingbreed == "Mokole") {
                update = true;

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Archid") {
                    updateData.system.breed = "wod.bio.breedname.archid";
                }
                else if (actor.system.breed == "Suchid") {
                    updateData.system.breed = "wod.bio.breedname.suchid";
                }
                else {
                    updateData.system.breed = "";
                }

                if (actor.system.auspice == "Rising Sun") {
                    updateData.system.auspice = "wod.bio.auspicename.risingsun";
                }
                else if (actor.system.auspice == "Noonday Sun") {
                    updateData.system.auspice = "wod.bio.auspicename.noondaysun";
                }
                else if (actor.system.auspice == "Setting Sun") {
                    updateData.system.auspice = "wod.bio.auspicename.settingsun";
                }
                else if (actor.system.auspice == "Shrouded Sun") {
                    updateData.system.auspice = "wod.bio.auspicename.shroudedsun";
                }
                else if (actor.system.auspice == "Midnight Sun") {
                    updateData.system.auspice = "wod.bio.auspicename.midnightsun";
                }
                else if (actor.system.auspice == "Decorated Sun") {
                    updateData.system.auspice = "wod.bio.auspicename.decoratedsun";
                }
                else if (actor.system.auspice == "Eclipsed Sun") {
                    updateData.system.auspice = "wod.bio.auspicename.eclipsedsun";
                }
                else {
                    updateData.system.auspice = "";
                }

                if (actor.system.tribe == "Champsa") {
                    updateData.system.tribe = "wod.bio.varnaname.champsa";
                }
                else if (actor.system.tribe == "Gharial") {
                    updateData.system.tribe = "wod.bio.varnaname.gharial";
                }
                else if (actor.system.tribe == "Halpatee") {
                    updateData.system.tribe = "wod.bio.varnaname.halpatee";
                }
                else if (actor.system.tribe == "Karna") {
                    updateData.system.tribe = "wod.bio.varnaname.karna";
                }
                else if (actor.system.tribe == "Makara") {
                    updateData.system.tribe = "wod.bio.varnaname.makara";
                }
                else if (actor.system.tribe == "Ora") {
                    updateData.system.tribe = "wod.bio.varnaname.ora";
                }
                else if (actor.system.tribe == "Paisa") {
                    updateData.system.tribe = "wod.bio.varnaname.paisa";
                }
                else if (actor.system.tribe == "Syrta") {
                    updateData.system.tribe = "wod.bio.varnaname.syrta";
                }
                else if (actor.system.tribe == "Unktehi") {
                    updateData.system.tribe = "wod.bio.varnaname.unktehi";
                }
                else {
                    updateData.system.tribe = "";
                }
            }
            if (actor.system.changingbreed == "Nagah") {
                update = true;

                if (actor.system.breed == "Balaram") {
                    updateData.system.breed = "wod.bio.breedname.balaram";
                }
                else if (actor.system.breed == "Ahi") {
                    updateData.system.breed = "wod.bio.breedname.ahi";
                }
                else if (actor.system.breed == "Vasuki") {
                    updateData.system.breed = "wod.bio.breedname.vasuki";
                }
                else {
                    updateData.system.breed = "";
                }

                if (actor.system.auspice == "Kamakshi") {
                    updateData.system.auspice = "wod.bio.auspicename.kamakshi";
                }
                else if (actor.system.auspice == "Kartikeya") {
                    updateData.system.auspice = "wod.bio.auspicename.kartikeya";
                }
                else if (actor.system.auspice == "Kamsa") {
                    updateData.system.auspice = "wod.bio.auspicename.kamsa";
                }
                else if (actor.system.auspice == "Kali") {
                    updateData.system.auspice = "wod.bio.auspicename.kali";
                }
                else {
                    updateData.system.auspice = "";
                }
            }
            if (actor.system.changingbreed == "Nuwisha") {
                update = true;

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Latrani") {
                    updateData.system.breed = "wod.bio.breedname.latrani";
                }
                else {
                    updateData.system.breed = "";
                }
            }
            if (actor.system.changingbreed == "Ratkin") {
                update = true;

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Metis") {
                    updateData.system.breed = "wod.bio.breedname.metis";
                }
                else if (actor.system.breed == "Rodens") {
                    updateData.system.breed = "wod.bio.breedname.rodens";
                }
                else {
                    updateData.system.breed = "";
                }

                if (actor.system.auspice == "Tunnel Runner") {
                    updateData.system.auspice = "wod.bio.aspectname.tunnelrunner";
                }
                else if (actor.system.auspice == "Shadow Seer") {
                    updateData.system.auspice = "wod.bio.aspectname.shadowseer";
                }
                else if (actor.system.auspice == "Knife Skulker") {
                    updateData.system.auspice = "wod.bio.aspectname.knifeskulker";
                }
                else if (actor.system.auspice == "Warrior") {
                    updateData.system.auspice = "wod.bio.aspectname.warrior";
                }
                else if (actor.system.auspice == "Engineers") {
                    updateData.system.auspice = "wod.bio.aspectname.engineers";
                }
                else if (actor.system.auspice == "Plague Lords") {
                    updateData.system.auspice = "wod.bio.aspectname.plaguelords";
                }
                else if (actor.system.auspice == "Munchmausen") {
                    updateData.system.auspice = "wod.bio.aspectname.munchmausen";
                }
                else if (actor.system.auspice == "Twitchers") {
                    updateData.system.auspice = "wod.bio.aspectname.twitchers";
                }
                else {
                    updateData.system.auspice = "";
                }
            }
            if (actor.system.changingbreed == "Rokea") {
                update = true;

                if (actor.system.breed == "Homid") {
                    updateData.system.breed = "wod.bio.breedname.homid";
                }
                else if (actor.system.breed == "Rodens") {
                    updateData.system.breed = "wod.bio.breedname.squamus";
                }
                else {
                    updateData.system.breed = "";
                }

                if (actor.system.auspice == "Brightwaters") {
                    updateData.system.auspice = "wod.bio.auspicename.brightwaters";
                }
                else if (actor.system.auspice == "Dimwater") {
                    updateData.system.auspice = "wod.bio.auspicename.dimwater";
                }
                else if (actor.system.auspice == "Darkwater") {
                    updateData.system.auspice = "wod.bio.auspicename.darkwater";
                }
                else {
                    updateData.system.auspice = "";
                }
            }
        }

        if (update) {
            updateData.system.settings.version = "4.1.0";

            await actor.update(updateData);
            update = false;
        }
    }

    if (_compareVersion(actor.system.settings.version, "4.2.0")) {
        update = false;    
        let updateData = foundry.utils.duplicate(actor);   

        if (actor.type == CONFIG.worldofdarkness.sheettype.mortal) {
            let variant = updateData.system.settings.variant;

            if (variant == 'orpheus') {
                update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.wraith;
			}
			if (variant == 'sorcerer') {
                update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.mage;
			}
			if (variant == 'autumnpeople') {
                update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.changeling;
			}
			if (variant == 'enchanted') {
                update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.changeling;
			}
			if (variant == 'ghoul') {
                update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.vampire;
			}
			if (variant == 'kinfolk') {
                update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.werewolf;
			}
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.werewolf) {            
            update = true;
            let itemData;

            /* GLABRO */
            itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);
        
            itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);
        
            itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.appearance"), "appearance", -1, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            /* CRINOS */
            itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 4, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 3, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.dexterity"), "dexterity", 1, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -3, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            /* HISPO */
            itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 3, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.bonus.dexterity"), "dexterity", 2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 3, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -3, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeDiff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.diff.perception"), "perception", -1, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeDiff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.diff.wits"), "wits", -1, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            /* LUPUS */
            itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 1, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.bonus.dexterity"), "dexterity", 2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -3, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);
            
            itemData = await BonusHelper.CreateAttributeDiff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.diff.perception"), "perception", -2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            itemData = await BonusHelper.CreateAttributeDiff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.diff.wits"), "wits", -2, false, "4.2.0");
            await actor.createEmbeddedDocuments("Item", [itemData]);

            updateData.system.settings.isshapecreated = true;
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.vampire) {
            updateData.system.settings.variant = "general";
            update = true;
        }

        if (actor.type == CONFIG.worldofdarkness.sheettype.creature) {
            let variant = updateData.system.settings.variant;

            if (variant == 'chimera') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.changeling;
			}
			if (variant == 'familiar') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.mage;
			}
			if (variant == 'construct') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.mage;
			}
			if (variant == 'warwolves') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.werewolf;
			}
			if (variant == 'anurana') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.werewolf;
			}
			if (variant == 'samsa') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.werewolf;
			}
			if (variant == 'kerasi') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.werewolf;
			}
			if (variant == 'yeren') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.werewolf;
			}
            if (variant == 'earthbound') {
				update = true;
				updateData.system.settings.variantsheet = CONFIG.worldofdarkness.sheettype.demon;
			}
        }

        if (update) {
            updateData.system.settings.version = "4.2.0";

            await actor.update(updateData);
            update = false;
        }
    }
    
    if (_compareVersion(actor.system.settings.version, "6.0.6")) {
        update = false;    
        let updateData = foundry.utils.duplicate(actor);

        if (actor.type == CONFIG.worldofdarkness.sheettype.werewolf) {            
            let items = actor.items.filter(i => i.type === "Bonus" && i.system.settingtype === 'all' && (i.system.parentid === "glabro" || i.system.parentid === "crinos" || i.system.parentid === "hispo" || i.system.parentid === "lupus") );
            if (items.length > 0) {
                let itemData;
                const version = "6.0.6";

                itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("glabro", game.i18n.localize("wod.shapes.glabro") + " - " + game.i18n.localize("wod.attributes.bonus.appearance"), "appearance", -1, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                /* CRINOS */
                itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 4, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 3, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.dexterity"), "dexterity", 1, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -3, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeFixedValue("crinos", game.i18n.localize("wod.shapes.crinos") + " - " + game.i18n.localize("wod.attributes.fixed.appearance"), "appearance", 0, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                /* HISPO */
                itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 3, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.bonus.dexterity"), "dexterity", 2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 3, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("hispo", game.i18n.localize("wod.shapes.hispo") + " " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -3, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]  );

                itemData = await BonusHelper.CreateAttributeDiff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.diff.perception"), "perception", -1, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeDiff("hispo", game.i18n.localize("wod.shapes.hispo") + " - " + game.i18n.localize("wod.attributes.diff.wits"), "wits", -1, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                /* LUPUS */
                itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.bonus.strength"), "strength", 1, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.bonus.dexterity"), "dexterity", 2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.bonus.stamina"), "stamina", 2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeBuff("lupus", game.i18n.localize("wod.shapes.lupus") + " " + game.i18n.localize("wod.attributes.bonus.manipulation"), "manipulation", -3, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);
                
                itemData = await BonusHelper.CreateAttributeDiff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.diff.perception"), "perception", -2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                itemData = await BonusHelper.CreateAttributeDiff("lupus", game.i18n.localize("wod.shapes.lupus") + " - " + game.i18n.localize("wod.attributes.diff.wits"), "wits", -2, false, version);
                await actor.createEmbeddedDocuments("Item", [itemData]);

                console.log("WoD Migration | Patch corrupted werewolf actor " + actor.name + ": recreated shapes.");
            }
        }           
        
        if (update) {
            updateData.system.settings.version = "6.0.6";

            await actor.update(updateData);
            update = false;
        }
    }

}

/**
 * patch an item to the latest version
 * @param {Item} item   The Item to Update
 * 
 */
 export const updateItem = async function(item) {
    let altered = false;
    let itemversion = item.system.version;

    if (itemversion === undefined) {
        if (item.system.settings.version == undefined) {
            console.warn("Skipping Item " + item.name + ": does not seem to be a Word of Darkness Item.");
            return;
        }

        itemversion = item.system.settings.version;
    }

    if (_compareVersion(itemversion, "1.5.0")) {
        const itemData = foundry.utils.duplicate(item);

        if (item.type == "Armor") {
            itemData.system.forms.hashomid = itemData.system.forms.homid;
            itemData.system.forms.hasglabro = itemData.system.forms.glabro;
            itemData.system.forms.hascrinos = itemData.system.forms.crinos;
            itemData.system.forms.hashispo = itemData.system.forms.hispo;
            itemData.system.forms.haslupus = itemData.system.forms.lupus;
        }

        // Weapons
        if ((item.type == "Melee Weapon") || (item.type == "Ranged Weapon")) {
            itemData.system.attack.isrollable = itemData.system.attack.roll;
            itemData.system.damage.isrollable = itemData.system.damage.roll;

            if (itemData.system.diff != undefined) {
                itemData.system.difficulty = parseInt(itemData.system.diff);
            }
            
            itemData.system.istwohanded = itemData.system.twohanded;
        }

        if (item.type == "Melee Weapon") {
            itemData.system.isnatural = itemData.system.natural;
        }

        if (item.type == "Ranged Weapon") {
            itemData.system.mode.hasreload = itemData.system.mode.reload;
            itemData.system.mode.hasburst = itemData.system.mode.burst;
            itemData.system.mode.hasfullauto = itemData.system.mode.fullauto;
            itemData.system.mode.hasspray = itemData.system.mode.spray;
        }

        if (item.type == "Fetish") {
            itemData.system.difficulty = parseInt(itemData.system.diff);
        }

        // Alla actor items POWER skall flytta active -> isactive
        if (item.type == "Power") {
            itemData.system.isactive = itemData.system.active;
            itemData.system.isrollable = itemData.system.rollable;                 
        }                      

        if (item.type == "Rote") {
            itemData.system.instrument.ispersonalized = itemData.system.instrument.personalized;
            itemData.system.instrument.isunique = itemData.system.instrument.unique;
        }

        if (item.type == "Feature") {
            itemData.system.isrollable = itemData.system.roll;
        }
        
        if (item.type == "Experience") {
            itemData.system.isspent = itemData.system.spent;
        }

        itemData.system.version = "1.5.0";
        itemData.system.iscreated = true;

        altered = true;

        if (altered) {
            await item.update(itemData);

            altered = false;
        }
    }

    if (_compareVersion(itemversion, "2.1.0")) {
        const itemData = foundry.utils.duplicate(item);
        itemData.system.version = "2.1.0";

        if (item.type == "Melee Weapon") {
            if ((itemData.system.attack.ability != "athletics") && (itemData.system.attack.ability != "brawl") && (itemData.system.attack.ability != "martialarts") && (itemData.system.attack.ability != "melee")) {
                itemData.system.attack.ability = "custom";
                altered = true;
            }            
        }

        if (item.type == "Ranged Weapon") {
            if ((itemData.system.attack.ability != "athletics") && (itemData.system.attack.ability != "firearms")) {
                itemData.system.attack.ability = "custom";
                altered = true;
            }            
        }

        if (altered) {
            await item.update(itemData);

            altered = false;
        }

        if (altered) {
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "2.2.0")) {
        const itemData = foundry.utils.duplicate(item);
        itemData.system.version = "2.2.0";

        if (item.type == "Power") {
            itemData.system.details = itemData.system.system;

            altered = true;
        }
        if (item.type == "Fetish") {
            itemData.system.difficulty = 6;
            altered = true;
        }

        if (altered) {
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "2.3.0")) {
        const itemData = foundry.utils.duplicate(item);        

        if (item.type == "Power") {
            if ((item.system.type == "wod.types.art") || (item.system.type == "wod.types.artpower")) {
                itemData.system.game = "changeling";
                altered = true;
            }
            else if ((item.system.type == "wod.types.edge") || (item.system.type == "wod.types.edgepower")) {
                itemData.system.game = "hunter";
                altered = true;
            }
            else if ((item.system.type == "wod.types.discipline") || (item.system.type == "wod.types.disciplinepower") ||
                    (item.system.type == "wod.types.disciplinepath") || (item.system.type == "wod.types.disciplinepathpower") ||
                    (item.system.type == "wod.types.ritual")) {
                itemData.system.game = CONFIG.worldofdarkness.sheettype.vampire.toLowerCase();
                altered = true;
            }
            else if ((item.system.type == "wod.types.gift") || (item.system.type == "wod.types.rite")) {
                itemData.system.game = CONFIG.worldofdarkness.sheettype.werewolf;
                altered = true;            
            }            
            else {
                itemData.system.game = "";
                altered = true;
            }
        }

        if (altered) {
            itemData.system.version = "2.3.0";
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "3.1.0")) {
        const itemData = foundry.utils.duplicate(item);        

        if (item.type == "Power") {
            if (item.system.type == "wod.types.artpower") {
                itemData.system.property = {
                    arttype: ""
                };
                altered = true;
            }           
            if ((item.system.type == "wod.types.ritual") && (item.system.game.toLowerCase() == CONFIG.worldofdarkness.sheettype.vampire.toLowerCase())) {
                itemData.system.category = "wod.power.thaumaturgy";

                altered = true;
            }
        }

        if (altered) {
            itemData.system.version = "3.1.0";
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "3.2.0")) {
        const itemData = foundry.utils.duplicate(item);

        if (item.type == "Power") {
            if (item.system.type == "wod.types.artpower") {
                let property = itemData.system.property;
                let arttype = property['arttype'];

                itemData.system.arttype = arttype;
                altered = true;
            } 
        }

        if (altered) {
            itemData.system.version = "3.2.0";
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "3.3.0")) {
        let itemData = foundry.utils.duplicate(item);

        if ((item.type == "Bonus") && ((item.system.parentid != "") && (item.system.parentid != "glabro") && (item.system.parentid != "crinos") && (item.system.parentid != "hispo") && (item.system.parentid != "lupus") && item.actor != null)) {
            console.log(`WoD Migration | Bonus found on ${item.actor.name} type ${item.system.type}`);

            let bonus = item.actor.getEmbeddedDocument("Item", item.system.parentid);
            if (!bonus) {
                console.warn(`WoD Migration | Bonus parent id ${item.system.parentid} missing on ${item.actor.name}; removing orphan bonus ${item.name}`);
                await item.actor.deleteEmbeddedDocuments("Item", [item._id]);
            }
            else {
                itemData = foundry.utils.duplicate(bonus);

                let bonusData = {
                    name: item.name,
                    settingtype: item.system.settingtype,
                    type: item.system.type,
                    value: parseInt(item.system.value),
                    isactive: item.system.isactive
                }

                itemData.system.bonuslist.push(bonusData);
                itemData.system.version = "3.3.0";

                await bonus.update(itemData);   
                console.log(`WoD Migration | Adding bonus to ${item.actor.name} bonusname ${item.name}`);

                await item.actor.deleteEmbeddedDocuments("Item", [item._id]);
                console.log(`WoD Migration | Removing bonus id ${item._id} bonusname ${item.name}`);
            }
        }
        if (item.type == "Power") {
            if (item.system.type == "wod.types.artpower")  {
                if (item.system.arttype == "wod.power.wyld") {
                    console.log(`WoD Migration | Artpower bonusname ${item.name} was type: ${item.system.arttype}`);
                    itemData.system.arttype == "wod.types.wyrd";                    
                }

                altered = true;
            } 
        }

        if (altered) {
            itemData.system.version = "3.3.0";
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "4.2.0")) {
        let itemData = foundry.utils.duplicate(item);

        if ((item.type == "Fetish") && (item.system.type == "wod.types.fetish")) {
            altered = true;

            itemData.system.isrollable = true;
        }

        if ((item.type == "Bonus") && (item.system.type == "health_buff") && (item.system.settingtype == "")) {
            altered = true;

            itemData.system.settingtype = "bruised";
        }

        const embeddedBonuslist = Array.isArray(item.system.bonuslist) ? item.system.bonuslist : [];
        if (embeddedBonuslist.length > 0) {
            for (const bonus in embeddedBonuslist) {
                if ((embeddedBonuslist[bonus].type == "health_buff") && (itemData.system.bonuslist[bonus].settingtype == "")) {
                    altered = true;

                    itemData.system.bonuslist[bonus].settingtype = "bruised";
                }
            }
        }

        if (altered) {
            itemData.system.version = "4.2.0";
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "5.0.0")) {
        let itemData = foundry.utils.duplicate(item);

        if (item.type == "Ranged Weapon") {
            altered = true;

            itemData.system.clip.value = parseInt(itemData.system.clip.max);
        }
        if (item.type == "Rote") {
            altered = true;

            itemData.system.type = "wod.types.rote";
        }

        if (altered) {
            itemData.system.version = "5.0.0";
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "6.0.0")) {
        let itemData = foundry.utils.duplicate(item);

        if (item.type === "Splat") {
            altered = true;

            itemData.img = "systems/worldofdarkness/assets/img/items/skills.svg";
        }

        if (item.type === "Ability") {
            altered = true;
            
            itemData.img = "systems/worldofdarkness/assets/img/items/feature.svg";
        }

        if (item.type === "Advantage") {
            altered = true;
            
            itemData.img = "systems/worldofdarkness/assets/img/items/feature.svg";
        }

        if (item.type === "Power") {
            if (item.system.type == "wod.types.artpower") {
                itemData.system.isrollable = true;
                itemData.system.difficulty = "";
                altered = true;
            }

            if (item.system.type == "wod.types.disciplinepath") {
                itemData.system.type = "wod.types.discipline";
                altered = true;                
            }
            if (item.system.type == "wod.types.disciplinepathpower") {
                itemData.system.type = "wod.types.disciplinepower";
                altered = true;
            }            
        } 

        if (item.type === "Bonus" && item.system.type === "soak_buff") {
            itemData.system.settingtype = 'all';
            altered = true;
        }

        if (altered) {
            if (itemData.system?.settings?.version !== undefined) {
                itemData.system.settings.version = "6.0.0";
            }
            else {
                itemData.system.version = "6.0.0";
            }
            
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "6.0.6")) {
        let itemData = foundry.utils.duplicate(item);

        if (item.type === "Bonus" && item.system.settingtype === 'all' && (item.system.parentid === "glabro" || item.system.parentid === "crinos" || item.system.parentid === "hispo" || item.system.parentid === "lupus")) {
            if (item.actor !== null) {
                await item.delete();

                console.log("WoD Migration | Removed corrupted shape bonus item " + item.name + " on actor " + item.actor.name);
                altered = false;
            }                
        }                 

        if (altered) {
            if (itemData.system?.settings?.version !== undefined) {
                itemData.system.settings.version = "6.0.6";
            }
            else {
                itemData.system.version = "6.0.6";
            }
            
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "6.0.8")) {
        let itemData = foundry.utils.duplicate(item);

        if ((item.type === "Trait" && item.system.type === 'wod.types.shapeform')) {
            if (Array.isArray(item.system.label)) {
                itemData.system.label = item.name;
                altered = true;
            }
        }                

        if (altered) {
            if (itemData.system?.settings?.version !== undefined) {
                itemData.system.settings.version = "6.0.8";
            }
            else {
                itemData.system.version = "6.0.8";
            }
            
            await item.update(itemData);
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "7.0.0")) {
        let itemData = foundry.utils.duplicate(item);

        if ((item.type === "Ability") && (item.system.id === "archery")) {
            itemData.system.settings.israngedeweapon = true;
            altered = true;
        }                

        if (altered) {
            if (itemData.system?.settings?.version !== undefined) {
                itemData.system.settings.version = "7.0.0";
            }
            else {
                itemData.system.version = "7.0.0";
            }
            
            await item.update(itemData);

            console.log("WoD Migration | Updated archery ability to be marked as ranged weapon.");
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "7.2.2")) {
        let itemData = foundry.utils.duplicate(item);

        if ((item.type === "Advantage") && (item.system.id === "paradox")) {
            if ((item?.actor?.type === "PC") && (item?.actor?.system?.settings?.splat === "mage")) {
                itemData.system.settings.isvisible = true;
                altered = true;
            }
        }

        if (altered) {
            if (itemData.system?.settings?.version !== undefined) {
                itemData.system.settings.version = "7.2.2";
            }
            else {
                itemData.system.version = "7.2.2";
            }
            
            await item.update(itemData);

            console.log("WoD Migration | Updated paradox advantage to be visible.");
            
            altered = false;
        }
    }

    if (_compareVersion(itemversion, "7.2.7")) {
        let itemData = foundry.utils.duplicate(item);

        if (item.type === "Advantage" || item.type === "Ability") {
            if (item.system?.settings?.iscreated === false) {
                itemData.system.settings.iscreated = true;
                altered = true;
            }
        }

        if (altered) {
            if (itemData.system?.settings?.version !== undefined) {
                itemData.system.settings.version = "7.2.7";
            }
            else {
                itemData.system.version = "7.2.7";
            }
            
            await item.update(itemData);

            console.log("WoD Migration | Updated items not set to iscreated.");
            
            altered = false;
        }
    }
 };

 /**
 * patch an compendium to the latest version
 * @param {Pack} pack   The pack to Update
 * @param migrationVersion   The version that is being pushed at the world
 * 
 */
 export const updateCompendium = async function(pack, migrationVersion) {
    const entity = pack.documentName;
    let success = true;
    if ( !["Actor", "Item"].includes(entity) ) return;

    // Unlock the pack for editing
    const wasLocked = pack.locked;
    await pack.configure({locked: false});

    // Begin by requesting server-side data model migration and get the migrated content
    await pack.migrate();
    const content = await pack.getDocuments();

    // Iterate over compendium entries - applying fine-tuned migration functions
    for ( let ent of content ) {
        try {
            switch (entity) {
                case "Actor":
                    await updateActor(ent, migrationVersion);
                    break;
                case "Item":
                    await updateItem(ent);
                    break;
            }
        }
        // Handle migration failures
        catch(err) {
            console.error(`Failed migration for entity ${ent.name} in pack ${pack.collection}: ${err.message}`);
            console.error(err);
            success = false;
        }
    }

    // Apply the original locked status for the pack
    await pack.configure({locked: wasLocked});

    if (success) {
        console.log(`WoD Migration | Migrated all ${entity} entities from Compendium ${pack.collection}`);
    }    
    else {
        console.error(`WoD Migration | Failed to migrate all ${entity} entities from Compendium ${pack.collection}`);
    }
 };

 /* 
 
    To patch existing PC actors to the latest version, we need to check if they have the gnosis advantage and set the hasgnosis setting accordingly. 
    This is necessary because in version 7.2.4, the hasgnosis setting was introduced to track whether a PC has the gnosis advantage or not. 
 
 */
 async function updatePCActor(actor) {
    let update = false;

    if (_compareVersion(actor.system.settings.version, "7.2.4")) {

        update = false;    
        let updateData = foundry.utils.duplicate(actor);

        if (actor.type === "PC") {
            let items = actor.items.filter(i => i.type === "Advantage" && i.system.id === 'gnosis');

            if (items.length > 0) {
                updateData.system.settings.hasgnosis = true;
                update = true;
            }            
        }

        if (update) {
            updateData.system.settings.version = "7.2.4";

            await actor.update(updateData);
            update = false;
        }
    }

    // 7.3.1: fix apocalyptic-form High Torment flags.
    if (_compareVersion(actor.system.settings.version, "7.3.1")) {
        const apocalypticForms = actor.items.filter(i =>
            i.type === "Trait" && i.system.type === "wod.types.apocalypticform"
        );

        const formUpdates = [];

        apocalypticForms.forEach((form, index) => {
            const isHT = index >= 4;
            formUpdates.push({
                _id: form.id,
                "system.ishightorment": isHT,
                "system.order": isHT ? index - 4 : index
            });
        });

        if (formUpdates.length > 0) {
            await actor.updateEmbeddedDocuments("Item", formUpdates);
        }

        const updateData = foundry.utils.duplicate(actor);
        updateData.system.settings.version = "7.3.1";
        await actor.update(updateData);
    }
}

  /**
 * Fetches the update information text as an updated is being made.
 * @param installedVersion   The version that is being pushed at the world
 * @param migrationVersion   The version that is being pushed at the world
 * 
 */
 function _getVersionText(installedVersion, migrationVersion) {
    let patch110 = false;
    let patch120 = false;
    let patch130 = false;
    let patch140 = false;
    let patch150 = false;
    let patch160 = false;
    let patch210 = false;
    let patch220 = false;
    let patch230 = false;
    let patch300 = false;
    let patch310 = false;
    let patch320 = false;
    let patch330 = false;
    let patch400 = false;
    let patch410 = false;
    let patch420 = false;
    let patch500 = false;
    let patch600 = false;
    let patch700 = false;
    let patch710 = false;
    let patch720 = false;
    let patch730 = false;
    let patch740 = false;
    let patch750 = false;
    let patch760 = false;
    let patch770 = false;

    let newfunctions = "";

    try {
        // add the new setting in settings.js
        patch110 = game.settings.get('worldofdarkness', 'patch110');
        patch120 = game.settings.get('worldofdarkness', 'patch120');
        patch130 = game.settings.get('worldofdarkness', 'patch130');
        patch140 = game.settings.get('worldofdarkness', 'patch140');
        patch150 = game.settings.get('worldofdarkness', 'patch150');
        patch160 = game.settings.get('worldofdarkness', 'patch160');
        patch210 = game.settings.get('worldofdarkness', 'patch210');
        patch220 = game.settings.get('worldofdarkness', 'patch220');
        patch230 = game.settings.get('worldofdarkness', 'patch230');
        patch300 = game.settings.get('worldofdarkness', 'patch300');
        patch310 = game.settings.get('worldofdarkness', 'patch310');
        patch320 = game.settings.get('worldofdarkness', 'patch320');
        patch330 = game.settings.get('worldofdarkness', 'patch330');
        patch400 = game.settings.get('worldofdarkness', 'patch400');
        patch410 = game.settings.get('worldofdarkness', 'patch410');
        patch420 = game.settings.get('worldofdarkness', 'patch420');
        patch500 = game.settings.get('worldofdarkness', 'patch500');
        patch600 = game.settings.get('worldofdarkness', 'patch600');
        patch700 = game.settings.get('worldofdarkness', 'patch700');
        patch710 = game.settings.get('worldofdarkness', 'patch710');
        patch720 = game.settings.get('worldofdarkness', 'patch720');
        patch730 = game.settings.get('worldofdarkness', 'patch730');
        patch740 = game.settings.get('worldofdarkness', 'patch740');
        patch750 = game.settings.get('worldofdarkness', 'patch750');
        patch760 = game.settings.get('worldofdarkness', 'patch760');
        patch770 = game.settings.get('worldofdarkness', 'patch770');
    } 
    catch (e) {
    }

    if (!patch110) {
        game.settings.set('worldofdarkness', 'patch110', true);
    }

    if (!patch120) {
        game.settings.set('worldofdarkness', 'patch120', true);
    }

    if (!patch130) {
        game.settings.set('worldofdarkness', 'patch130', true);
    }

    if (!patch140) {
        game.settings.set('worldofdarkness', 'patch140', true);
    }

    if (!patch150) {
        game.settings.set('worldofdarkness', 'patch150', true);
    } 

    if (!patch160) {
        game.settings.set('worldofdarkness', 'patch160', true);
    }

    if (!patch210) {
        game.settings.set('worldofdarkness', 'patch210', true);    
    }

    if (!patch220) {
        game.settings.set('worldofdarkness', 'patch220', true);
    }

    if (!patch230) {
        game.settings.set('worldofdarkness', 'patch230', true);
    }

    if (!patch300) {
        game.settings.set('worldofdarkness', 'patch300', true);
    }

    if (!patch310) {
        game.settings.set('worldofdarkness', 'patch310', true);
    }

    if (!patch320) {
        game.settings.set('worldofdarkness', 'patch320', true);
    }

    if (!patch330) {
        game.settings.set('worldofdarkness', 'patch330', true);
    }

    if (!patch400) {
        game.settings.set('worldofdarkness', 'patch400', true);

        newfunctions += "<li>Foundry version 12</li>";
        newfunctions += '<li>Added Ukrainian support</li>';        
    }

    if (!patch410) {
        game.settings.set('worldofdarkness', 'patch410', true);

        newfunctions += "<li>If creating item to actor edit opens automatically</li>";
        newfunctions += "<li>Textareas can be resized</li>";
        newfunctions += "<li>Added graphical rules if screen is smaller than 1024px width</li>";
        newfunctions += "<li>Added checkbox to add the selection of use of Willpower</li>";
        newfunctions += "<li>Added world setting who Willpower is calculated</li>";
        newfunctions += "<li>Added world setting to add health penalties to damage rolls</li>";
        newfunctions += "<li>[MtA] The graphics of the listing of Rotes has been reworked</li>";
        newfunctions += "<li>[MtA] Can alter a difficulty of a Rote roll manually</li>";
        newfunctions += "<li>Fixed a bunch of bugs and other minor issues</li>";
    }

    if (!patch420) {
        game.settings.set('worldofdarkness', 'patch420', true);

        newfunctions += '<li>[MtR] Added support for Mummy the Resurrection Revised. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/878">[#878]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/140">[#140]</a></li>';
        newfunctions += '<li>[Exalted] Added support for Exalted vs WoD. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/904">[#904]</a></li>';
        newfunctions += '<li>[MtA] Added support for Sorcerer 20th ed, now a variant Mortal sheet. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/880">[#880]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/391">[#391]</a></li>';
        newfunctions += '<li>[WtO] Added support for Orpheus, now a variant Mortal sheet. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/907">[#907]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/391">[#391]</a></li>';
        newfunctions += '<li>[VtM] Adding support for Kindred of the East, now as a variant Vampire sheet. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/503">[#503]</a></li>';
        newfunctions += '<li>[DtF] Added Earthbound as Creature variant. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/959">[#959]</a></li>';
        newfunctions += '<li>Removed the old Spirit sheet from the system. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/940">[#940], <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/942">[#942]</a></a></li>';

        newfunctions += '<li>[VtM] Adding support for Vampire Classical Era and Age of Living Gods Era (mortal and vampire sheets). <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/912">[#912]</a></li>';
        newfunctions += '<li>[VtM] Adding support for 16th generation vampire. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1009">[#1009]</a></li>';

        newfunctions += '<li>[WtA] Changed how form modifiers are handled, the new way is by bonuses directly making them come up on the new Effect tab. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/918">[#918]</a></li>';
        newfunctions += '<li>[CtD] Imbalance is now shown in correct order. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/963">[#963]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/964">[#964]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/985">[#985]</a></li>';

        newfunctions += '<li>[DtF] Added Compendium for Demon the Fallen with Apocalyptic Forms. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1015">[#1015]</a></li>';
        newfunctions += '<li>[Exalted] Added Compendium for Exalted vs WoD handling Lunar Exalted character generation. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/989">[#989]</a></li>';
        newfunctions += '<li>[Exalted] Added Compendium for Exalted vs WoD handling Infernal Exalted character generation. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/991">[#991]</a></li>';

        newfunctions += '<li>Added a new tab called Effect. From there you can control all bonuses one the sheet. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/916">[#916]</a></li>';
        newfunctions += '<li>Reworked listing of magical items in the Gear tab. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/938">[#938]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/934">[#934]</a></li>';
        newfunctions += '<li>Reworked listing of features in the Note tab. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/957">[#957]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/934">[#934]</a></li>';
        newfunctions += '<li>Reworked how add items to sheet by only use one button down to the right. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/935">[#935]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/934">[#934]</a></li>';

        newfunctions += '<li>Fixed how Willpower spending effect number of successes in a roll so it follows the rules of 20th ed. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/980">[#980]</a></li>';
        newfunctions += '<li>On the sheet setting you can now set what type of dice you want to roll. The hidden vampire will now not be spoiled by the dices rolled. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/914">[#914]</a></li>';
        
        newfunctions += '<li>Fixed a bunch of bugs and other minor issues</li>';        
    }

    if (!patch500) {
        game.settings.set('worldofdarkness', 'patch500', true);

        newfunctions += '<li>Foundry version 13</li>';
        newfunctions += '<li>Added support for <a href="https://github.com/JohanFalt/Foundry_WoD20/wiki/Feature:-Drag-and-drop-between-Actors" target="">Drag and Drop</a> between Actors</li>';
        newfunctions += '<li>The general roll has been moved from the d10 by the chat to the globe.</li>';
        newfunctions += '<li>How tooltip works has been altered.</li>';
        newfunctions += '<li>How Items are listed on Actors has been altered.</li>';
        newfunctions += '<li>[MtA] Can now see speciallities as you cast spells.</li>';
        newfunctions += '<li>Fixed a bunch of bugs and other minor issues</li>';  
    }

    if (!patch600) {
        game.settings.set('worldofdarkness', 'patch600', true);

        newfunctions += '<li>Added new type of <a href="https://github.com/JohanFalt/Foundry_WoD20/wiki/PC-Actor">Actor - PC</a></li>';
        newfunctions += '<li>Added <a href="https://github.com/JohanFalt/Foundry_WoD20/wiki/Feature:-API">API</a> för PC actor</li>';
        newfunctions += '<li>Added character creation compendium for PC actor</li>';
        newfunctions += '<li>Added item drag and drop between both PC actor and legacy actors</li>';
        newfunctions += '<li>Added new types of bonuses</li>';
        newfunctions += '<li>Dark mode setting now follow Foundry setting</li>';
        newfunctions += '<li>The internal lists of existing powers used to connect powers onto powers (e.g disciplines) now reads from compendiums as well</li>';
        newfunctions += '<li>[WtA] Added support for Savage Age (PC actor only)</li>';
        newfunctions += '<li>[WtA] Auspice is now calculated in rage rolls</li>';
        newfunctions += '<li>[VtM] Discipline paths has been removed and converted into disciplines</li>';
        newfunctions += '<li>[MtA] Corrected difficulty calculations regarding casting spells connected to spirit gauntlet</li>';
        newfunctions += '<li>[MtA] Fixed problem with Arete rolls being cleared.</li>';
        newfunctions += '<li>[CtD] Fixed problem to see type of cantrip in art list</li>';
        newfunctions += '<li>Fixed a bunch of bugs and other minor issues</li>';
    }

    if (!patch700) {
        game.settings.set('worldofdarkness', 'patch700', true);

        newfunctions += '<li>Foundry version 14</li>';
        newfunctions += '<li>Fixed problems with Dark Ages ranged weapons</li>';
        newfunctions += '<li>Fixed the dodge modifier</li>';
        newfunctions += '<li>[MtA] You can now roll rotes on PC Actors</li>';
    }

    if (!patch710) {
        game.settings.set('worldofdarkness', 'patch710', true);

        newfunctions += '<li>Handle bio fields in the template item directly.</li>';
        newfunctions += '<li>[CtD]] Added template items in compendium for Changelings the Dreaming.</li>';
        newfunctions += '<li>[WtA] Added template items in compendium for Changing breeds.</li>';                
        newfunctions += '<li>[WtA] Added template items in compendium for Savage Age Changing breeds.</li>';                
    }

    if (!patch720) {
        game.settings.set('worldofdarkness', 'patch720', true);

        newfunctions += '<li>[PC Actor DtF] Added template items in compendium for Demon the Fallen.</li>';
        newfunctions += '<li>[PC Actor DtF] Added relic as gear items.</li>';
        newfunctions += '<li>[PC Actor DtF] New world setting that handles low/high torment effects on.</li>';
        newfunctions += '<li>[PC Actor HtR] Added template items in compendium for Hunter the Reckoning.</li>';
        newfunctions += '<li>[PC Actor] Improved design and fixed a few bugs regarding the shape handling.</li>';
        newfunctions += '<li>[PC Actor] Other traits can now be directed to power or note tab.</li>';
        newfunctions += '<li>[WtA] Fixed bug that cause wrong difficulty to activate fetishes.</li>';
        newfunctions += '<li>You can now drag bonus items onto items that handle bonuses.</li>';
        newfunctions += '<li>Soak now handle incoming damage.</li>';
        newfunctions += '<li>If failing frenzy rolls the condition frenzy is triggered.</li>';
        newfunctions += '<li>New system setting: 10s explode if not speciality.</li>';
        newfunctions += '<li>Fixed bug that caused temporary willpower not to be removed if using willpower on rolls.</li>';

        newfunctions += '<li>[PC Actor] Fixed problems showing virtues correctly aligned on sheet.</li>';
        newfunctions += '<li>[PC Actor] Fixed width problem that caused the graphics to be crushed at certain screen settings.</li>';
        newfunctions += '<li>Fixed problems with soak bonuses that was not calculated correctly to stamina.</li>';
        newfunctions += '<li>Fixed some translations.</li>';
        newfunctions += '<li>[PC Actor MtA] Fixed problems showing paradox correctly on mage sheets.</li>';
        newfunctions += '<li>Fixed a bunch of bugs and other minor issues</li>';
    }   

    if (!patch730) {
        game.settings.set('worldofdarkness', 'patch730', true);

        newfunctions += '<li>[PC Actor Exalted] Added template items in compendium for Exalted vs WoD.</li>';
        newfunctions += '<li>[PC Actor WtO] Added template items in compendium for Wraith the Oblivion.</li>';
        newfunctions += '<li>[PC Actor MtR] Added template items in compendium for Mummy the Resurrection Revised.</li>';
    }

    if (!patch740) {
        game.settings.set('worldofdarkness', 'patch740', true);

        newfunctions += '<li>[PC Actor] Added Augment Attributes, opened from the macro icons when the character has a visible Blood Pool. Temporarily raise Strength, Dexterity or Stamina with +/- and reset them with "Reset all". Blood expenditure is still tracked manually. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1366">[#1366]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1501">[PR #1501]</a></li>';
        newfunctions += '<li>[PC Actor] Added Bio tab visibility settings. In Settings, under the Bio tab, choose per field whether Limited players and Observers can see Nature, Demeanor, Concept, Derangement, Appearance, Background and template fields. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1506">[#1506]</a></li>';
        newfunctions += '<li>[Creature] Spirit natural attacks (Melee Weapon) can now use Rage or Willpower as the attack attribute. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1500">[#1500]</a></li>';
        newfunctions += '<li>[PC Actor] Fixed attribute dots disappearing from the sheet when an attribute is above 9. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1503">[#1503]</a></li>';
        newfunctions += '<li>[PC Actor] Fixed Blood Pool being displayed in rows of 12 instead of rows of ten when the maximum is above ten. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1498">[#1498]</a></li>';
    }

    if (!patch750) {
        game.settings.set('worldofdarkness', 'patch750', true);

        newfunctions += '<li>The legacy actor sheets are now marked as deprecated in every language, the same way as in English.</li>';
        newfunctions += '<li>Movement bonuses can now add a flat value, such as +2 Walk, as well as multiply, and can be negative. Walk, Jog and Run never go below zero. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1488">[#1488]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1509">[PR #1509]</a></li>';
        newfunctions += '<li>There are a new setting to handle the wound penalty (Game settings -> Rolling dice rules) for damage rolls it is now split into one for melee and natural weapons and one for ranged weapons. Existing worlds keep their current choice for both. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1173">[#1173]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1510">[PR #1510]</a></li>';        
        newfunctions += '<li>By adding bonus items or adding the bonus on the itemn iself melee or ranged weapons can have their own attack dice and difficulty bonuses. Each one is ticked by default on the weapon, and you can change the tick for a single attack in the attack dialog. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/575">[#575]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1519">[PR #1519]</a></li>';

        newfunctions += '<li>[PC Actor bug] Fixed the Virtues headline and dots overlapping the headline below them, such as Glory, on actors that show both Virtues and Renown.</li>';
        newfunctions += '<li>[PC Actor bug] Fixed changing template on an actor that already has one, which did nothing after you confirmed the warning.</li>';
        newfunctions += '<li>[PC Actor bug] Fixed installing a template by drag and drop, which could leave the actor without its template item. Replacing a template no longer fails, and a missing compendium no longer stops the import. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1512">[PR #1512]</a></li>';
        newfunctions += '<li>[PC Actor bug] Fixed a custom template\'s Power limit being set to its Ability limit when the template was installed. Existing PCs keep their current values. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1513">[PR #1513]</a></li>';

        newfunctions += '<li>[PC Actor] Added a warning when you drop an item, such as a template, on an actor you do not have permission to edit. You need to be the owner of the actor or a GM.</li>';               
        newfunctions += '<li>[PC Actor] The attack roll bonus can be edited before rolling damage for single-target attacks, so you can lower the bonus successes used as damage dice. Spray is unchanged. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/843">[#843]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1511">[PR #1511]</a></li>';
        
        newfunctions += '<li>[PC Actor VtM/Legacy VtM] A vampire never rolls more Self-Control dice in a frenzy check than the blood left in the Blood Pool. The chat card shows when the limit applies. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1517">[#1517]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1520">[PR #1520]</a></li>';
        newfunctions += '<li>[PC Actor VtM/Legacy VtM] Vampires, including Kindred of the East, now take half of the bashing damage left after soak, rounded down. The chat card and the health track show the same result. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1516">[#1516]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1518">[PR #1518]</a></li>';       
    }

    if (!patch760) {
        game.settings.set('worldofdarkness', 'patch760', true);

        newfunctions += '<li>Spirit Charms can roll bashing, lethal or aggravated damage instead of a power test. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/478">[#478]</a></li>';
        newfunctions += '<li>An Attribute bonus can now target All Physical, All Social or All Mental Attributes. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1275">[#1275]</a></li>';
        newfunctions += '<li>[PC Actor] A button on the Stats tab shows the Attribute and Ability specialties under each trait. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1339">[#1339]</a></li>';
        newfunctions += '<li>[PC Actor] New setting "Use printed sheet order" under Settings, Abilities lists the Abilities in the order of the printed character sheet. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1394">[#1394]</a></li>';
        newfunctions += '<li>[PC Actor MtA/Legacy MtA] Cast Spell chat cards have a Reroll button that repeats the roll without spending more Willpower or Quintessence. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1481">[#1481]</a></li>';
        newfunctions += '<li>[PC Actor VtM/Legacy VtM] Vampires of the 14th to 16th generation now have a Blood Pool of 10 and the sheet shows the most blood that can be used at a full pool. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/973">[#973]</a></li>';
        newfunctions += '<li>[PC Actor WtA] Gifts on the PC sheet can have an optional category and are grouped by that category within each rank. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1381">[#1381]</a></li>';
        newfunctions += '<li>[PC Actor Exalted] Aspects can be linked to a shapeform on the aspect sheet and turn on or off with that form.</li>';

        newfunctions += '<li>Flat movement bonuses are now added before movement multipliers, so Walk 7 with +2 and x3 gives 27. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1524">[#1524]</a></li>';
        newfunctions += '<li>A Spray attack against a single target now applies half of the attack successes, as in the rules. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1526">[#1526]</a></li>';
        newfunctions += '<li>Renaming an Item no longer removes secret blocks or other rich text from its description and details. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1532">[#1532]</a></li>';
        newfunctions += '<li>Renaming a legacy Actor no longer changes biography and other rich-text fields that were not edited. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1535">[#1535]</a></li>';
        newfunctions += '<li>[PC Actor bug] Dropping a Splat with an Ability that cannot be found now shows an error and leaves the actor unchanged. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1508">[#1508]</a></li>';
        newfunctions += '<li>[PC Actor Exalted bug] Aspects are now listed on the Power tab.</li>';
        newfunctions += '<li>[Creature bug] Rites are now shown on the legacy Creature sheet. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1218">[#1218]</a></li>';
    }

    if (!patch770) {
        game.settings.set('worldofdarkness', 'patch770', true);

        newfunctions += '<li>Updating the system no longer scans every Actor, Item and compendium in the world when nothing in them needs to change, which keeps the world database from growing after an update. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1546">[#1546]</a></li>';
        newfunctions += '<li>Legacy Actors are no longer rewritten every time the GM logs in, only when the system has something to change in them. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1546">[#1546]</a></li>';
        newfunctions += '<li>[PC Actor] Powers of every type except Charms can use any rollable Advantage of the character, including custom ones, as well as Renown and the Hunter Virtues, in either dice slot. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/831">[#831]</a></li>';
        newfunctions += '<li>[PC Actor] A GM or Assistant GM can update a Power on a character from its compendium source, choosing which of the description, system text, difficulty and dice pool (dice, bonus and rollable) to replace, and the button is disabled when the Power has no compendium source. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1539">[#1539]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1549">[#1549]</a></li>';
        newfunctions += '<li>[PC Actor] Powers that are not on a character offer the Renown, Virtues and Hunter Virtues of their own game, read from the splat compendium (including a Demon\'s own Conviction and Changing Breed Renown), and a trait the character lacks is shown as Not set and rolls no dice. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1548">[#1548]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1550">[#1550]</a></li>';

        newfunctions += '<li>Numina powers no longer show an unused Ability field on the item sheet when another module replaces the Handlebars "and" helper.</li>';
        newfunctions += '<li>Power roll selectors show each Virtue and Glamour once with the correct name, and Path is listed under Advantages in both selectors. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/831">[#831]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1542">[#1542]</a></li>';
        newfunctions += '<li>The roll dialogs for magic items and Other Traits list each specialty once instead of repeating it when an option is changed.</li>';
        newfunctions += '<li>[PC Actor bug] Abilities no longer all show the missing specialty warning when another module replaces the Handlebars "and" helper.</li>';
        newfunctions += '<li>[PC Actor bug] Power rolls can use the Conviction of a Demon, power rows and roll dialogs show the Virtue names of the character, and saving a Power no longer resets a dice choice that is not offered for its owner. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1547">[#1547]</a></li>';
        newfunctions += '<li>[PC Actor bug] Power rows show the name of a custom Advantage or Renown used in the roll instead of its id, and so do magic items in Gear.</li>';
        newfunctions += '<li>[PC Actor bug] The roll dialog opens again for Other Traits that use an Ability with a specialty.</li>';
        newfunctions += '<li>[PC Actor HtR bug] Mercy, Vision and Zeal now add their permanent rating to Edge and Other Trait rolls instead of a single die. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1540">[#1540]</a></li>';
        newfunctions += '<li>[PC Actor MtR bug] Hekau powers with an Ability in the first dice slot now add the dice from that Ability to the roll.</li>';
        newfunctions += '<li>[PC Actor WtA bug] Other Trait rolls using Renown, including the Changing Breed Renown traits, now roll the permanent Renown rating. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1543">[#1543]</a></li>';
    }

    if (newfunctions == "") {
        newfunctions += 'Issues fixed in version:<br />';   
    }

    if (_compareVersion(installedVersion, '7.7.1')) {
        newfunctions += '<li>A bonus on a power can follow the rating of its Discipline or other main power, and main powers can now have bonuses of their own.</li>';
        newfunctions += '<li>Main powers have a box for activating them.</li>';
        newfunctions += '<li>The soak card now shows each step from incoming damage to what is marked on health, and the damage roll names the dice that come from attack successes.</li>';
        newfunctions += '<li>A bonus can be set to count always or only while its item is not active, and the Effects tab shows which.</li>';
        newfunctions += '<li>[PC Actor] A new bonus type, Advantage dice bonus, adds dice to rolls that use a chosen rollable Advantage. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1553">[#1553]</a></li>';
        newfunctions += '<li>[VtM] A Vampire with Instinct now goes into frenzy without a roll and rolls Instinct to act consciously during it.</li>';

        newfunctions += '<li>[bug] Rolls made from Other Traits and items now include attribute dice bonuses.</li>';
        newfunctions += '<li>[bug] The bonus list on an item is now shown as text instead of boxes that looked editable, and clicking a bonus opens it.</li>';
        newfunctions += '<li>[bug] The Section of a bonus now shows its translated name instead of the stored value.</li>';
        newfunctions += '<li>[PC Actor CtD bug] Cantrips now use the Glamour and Nightmare of the character, so Unleashing rolls the correct dice pool and Nightmare dice are included in the roll. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1558">[#1558]</a></li>';
        newfunctions += '<li>[CtD bug] A bonus typed into the cantrip roll dialog is kept and added to the Realm dice, and unchecking Unleashing removes Nightmare from the dice pool. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1558">[#1558]</a></li>';
        newfunctions += '<li>[VtM bug] A Vampire frenzy check now adds up successes over several rolls until five are reached, instead of ending after the first success. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1552">[#1552]</a></li>';
        newfunctions += '<li>[bug] Long texts on the Effects tab now wrap inside their column instead of running into the next one, and the Area is shown in full.</li>';
        newfunctions += '<li>[bug] Bonus to max rating on a Discipline no longer offers an empty choice, which removed all of its dots. The list now starts at 0.</li>';
    }

    if (_compareVersion(installedVersion, '7.7.2')) {
        newfunctions += '<li>The roll dialog for powers now has the same compact layout as the other roll dialogs.</li>';
        newfunctions += '<li>The compact roll dialogs are now only as tall as their content.</li>';
        newfunctions += '<li>[CtD] The roll card now shows Nightmare dice on a row of their own, with their 10s highlighted and counted.</li>';
        newfunctions += '<li>[CtD] The cantrip dialog now shows how many dice in the pool are Nightmare dice, and Unleashing and the Nightmare dice option are now buttons.</li>';
        newfunctions += '<li>[CtD] Glamour rolls outside cantrips now include Nightmare dice, and a Glamour roll from the sheet shows how many before rolling.</li>';

        newfunctions += '<li>[CtD bug] Unleashing now marks the Nightmare dice in the roll.</li>';
        newfunctions += '<li>[CtD bug] Replacing dice with Nightmare dice to lower the difficulty of a cantrip now replaces three dice instead of one.</li>';
        newfunctions += '<li>[CtD bug] Nightmare dice are now marked correctly when 10s explode and when the dice color is set to none.</li>';
        newfunctions += '<li>[CtD bug] A difficulty chosen by hand in the cantrip dialog is no longer reset when another option is changed.</li>';
    }

    if (_compareVersion(installedVersion, '7.7.3')) {
        newfunctions += '<li>A World of Darkness combat tracker (beta) is on by default and can be turned off under Combat settings by choosing the Foundry combat tracker. It has multiple and extra actions, delaying, turn order by initiative and a choice of rules (20th Anniversary or Dark Ages) and initiative method.</li>';
        newfunctions += '<li>In a World of Darkness combat a roll can be made as one of the actions declared in the tracker, which sets the dice, ticks the action off and names it after the roll.</li>';
        newfunctions += '<li>The weapon roll dialog now has the same compact layout as the other roll dialogs.</li>';
        newfunctions += '<li>[PC Actor] A bonus can raise or lower how many temporary points an Advantage such as Blood Pool or Willpower can hold while it is active; Quintessence, Paradox and Corpus are not affected. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1447">[#1447]</a>, <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1554">[#1554]</a></li>';
        newfunctions += '<li>[PC Actor] The Health level bonus on a power such as a Discipline now has Follows the rating, for example +1 Bruised per dot, and can be set to All to add to every health level. <a href="https://github.com/JohanFalt/Foundry_WoD20/issues/1563">[#1563]</a></li>';
        newfunctions += '<li>[PC Actor MtA] Items and bonuses can raise a Sphere while active, and Spheres and the Arete roll are now limited by Arete and permanent Willpower even without a bonus, so existing mages may see lower values. <a href="https://github.com/JohanFalt/Foundry_WoD20/pull/1556">[#1556]</a></li>';

        newfunctions += '<li>[bug] A character in Frenzy no longer has the wound penalty on initiative.</li>';
        newfunctions += '<li>[bug] Rolling initiative from the sheet of an unlinked token no longer sets it on another copy of the same character.</li>';
        newfunctions += '<li>[PC Actor bug] The wound penalty now lowers the initiative of a wounded character.</li>';
    }

    if (_compareVersion(installedVersion, '7.8.0')) {
    }

    game.settings.set('worldofdarkness', 'worldVersion', migrationVersion);

    const headline = "Version "+migrationVersion+" installed";

    let message = 'New version of the system has been installed. All new functions, alterations and bug fixes can be read in detail at <a href="https://github.com/JohanFalt/Foundry_WoD20/wiki/Changelog#fix-of-v77">Changelog</a>.<br /><br />';
    message += 'If you find any problems, are missing things or just would like a feature that the System is lacking, please report these <a href="https://github.com/JohanFalt/Foundry_WoD20/issues">HERE</a><br /><br />';
    message += 'If you wish to read about the system you can do so <a href="https://github.com/JohanFalt/Foundry_WoD20/wiki">HERE</a><br /><br />';
    message += '<p>To see how the PC actor is used and how to use it, please check the Foundry tour for this purpose.</p>';

    if (installedVersion != "1") {
        message += '<h3>Summary of update:</h3>';
        message += '<ul>';
        message += newfunctions;
        message += '</ul>';
    } 

    message += '<h3>Support my work</h3>';
    message += '<a href="https://ko-fi.com/johanfk"><img src="https://ko-fi.com/img/githubbutton_sm.svg" /></a>';

    MessageHelper.printMessage(headline, message);
}

  /**
 * Compares two version numbers to see if the new one is newer than the old one
 * @param oldVersion   The existing version no: e.g. 1.5.9
 * @param newVersion   The new version no: e.g. 1.5.10
 */
  function _compareVersion(oldVersion, newVersion) {
    try {
        if (newVersion == undefined) {
            return false;
        }

        if (oldVersion == undefined) {
            return false;
        }

        if (newVersion == "") {
            return false;
        }
    
        if (oldVersion == "") {
            return true;
        }
    
        if (oldVersion.toLowerCase().includes("alpha")) {
        oldVersion = oldVersion.toLowerCase().replace("alpha", "");
        oldVersion = oldVersion.toLowerCase().replace("-", "");
        oldVersion = oldVersion.toLowerCase().replace(" ", "");
        }
    
        if (newVersion.toLowerCase().includes("alpha")) {
        newVersion = newVersion.toLowerCase().replace("alpha", "");
        newVersion = newVersion.toLowerCase().replace("-", "");
        newVersion = newVersion.toLowerCase().replace(" ", "");
        }
    
        if (oldVersion == "1") {
            return true;
        } 
    
        if (oldVersion == newVersion) {
            return false;
        }
  
    
        const newfields = newVersion.split(".");
        const oldfields = oldVersion.split(".");
    
        for (let i = 0; i <= 2; i++) {
            let varde1 = 0;
            let varde2 = 0;
            
            if (newfields[i] != undefined) {
                varde1 = newfields[i];
            }
            if (oldfields[i] != undefined) {
                varde2 = oldfields[i];
            }
            if (parseInt(varde1) > parseInt(varde2)) {
                return true;
            }
            else if (parseInt(varde1) < parseInt(varde2)) {
                return false;
            }
        }
    }
    catch {
    }
  
    return false
  }

/**
 * Checks if a certain ability is not part of the main ones.
 * @param ability   
 */
function issecondability(ability) {
    if (CONFIG.worldofdarkness.talents[ability] != undefined) {
        return false;
    }
    if (CONFIG.worldofdarkness.skills[ability] != undefined) {
        return false;
    }
    if (CONFIG.worldofdarkness.knowledges[ability] != undefined) {
        return false;
    }

    return true;
}

function issecondabilitymelee(ability) {
    if (ability == "wod.abilities.do") {
        return true;
    }
    if (ability == "wod.abilities.fencing") {
        return true;
    }

    return false;
}

function issecondabilityranged(ability) {
    if (ability == "wod.abilities.archery") {
        return true;
    }
    if (ability == "wod.abilities.energyweapons") {
        return true;
    }
    if (ability == "wod.abilities.heavyweapons") {
        return true;
    }

    return false;
    
}

function translateSecondaryAbility(label) {
    /* Talents */
    if (label == "wod.abilities.animalkinskip") {
        if (CONFIG.language == "de") {
            return "Tiergespühr";
        }
        else if (CONFIG.language == "es") {
            return "Afinidad Animal";
        }
        else if (CONFIG.language == "fr") {
            return "Animaux";
        }
        else if (CONFIG.language == "it") {
            return "Affinità Animale";
        }
        else {
            return "Animal Kinship";
        }
    }
    if (label == "wod.abilities.blatancy") {
        if (CONFIG.language == "de") {
            return "Dreistigkeit";
        }
        else if (CONFIG.language == "es") {
            return "Descaro";
        }
        else if (CONFIG.language == "fr") {
            return "Aplomb";
        }
        else if (CONFIG.language == "it") {
            return "Vistosità";
        }
        else {
            return "Blatancy";
        }
    }
    if (label == "wod.abilities.carousing") {
        if (CONFIG.language == "de") {
            return "Zechen";
        }
        else if (CONFIG.language == "es") {
            return "Juerga";
        }
        else if (CONFIG.language == "fr") {
            return "Picoler";
        }
        else if (CONFIG.language == "it") {
            return "Gozzovigliare";
        }
        else {
            return "Carousing";
        }
    }
    if (label == "wod.abilities.cooking") {
        if (CONFIG.language == "de") {
            return "Kochen";
        }
        else if (CONFIG.language == "es") {
            return "Cocinar";
        }
        else if (CONFIG.language == "fr") {
            return "Cuisiner";
        }
        else if (CONFIG.language == "it") {
            return "Cucinare";
        }
        else {
            return "Cooking";
        }
    }
    if (label == "wod.abilities.diplomacy") {
        if (CONFIG.language == "de") {
            return "Diplomatie";
        }
        else if (CONFIG.language == "es") {
            return "Diplomacia";
        }
        else if (CONFIG.language == "fr") {
            return "Diplomatie";
        }
        else if (CONFIG.language == "it") {
            return "Diplomazia";
        }
        else {
            return "Diplomacy";
        }
    }
    if (label == "wod.abilities.do") {
        if (CONFIG.language == "es") {
            return "Hacer";
        }
        else {
            return "Do";
        }
    }
    if (label == "wod.abilities.gestures") {
        if (CONFIG.language == "de") {
            return "Gesten";
        }
        else if (CONFIG.language == "es") {
            return "Gestos";
        }
        else if (CONFIG.language == "it") {
            return "Gesti";
        }
        else {
            return "Gestures";
        }
    }
    if (label == "wod.abilities.highritual") {
        if (CONFIG.language == "de") {
            return "Hohes Ritual";
        }
        else if (CONFIG.language == "es") {
            return "Alto Ritual";
        }
        else if (CONFIG.language == "fr") {
            return "Haut rituel";
        }
        else if (CONFIG.language == "it") {
            return "Alto Ritualismo";
        }
        else {
            return "High Ritual";
        }
    }
    if (label == "wod.abilities.instruction") {
        if (CONFIG.language == "de") {
            return "Anleitung";
        }
        else if (CONFIG.language == "es") {
            return "Instrucción";
        }
        else if (CONFIG.language == "fr") {
            return "Enseignement";
        }
        else if (CONFIG.language == "it") {
            return "Insegnare";
        }
        else {
            return "Instruction";
        }
    }
    if (label == "wod.abilities.intrigue") {
        if (CONFIG.language == "de") {
            return "Intrige";
        }
        else if (CONFIG.language == "es") {
            return "Intriga";
        }
        else if (CONFIG.language == "it") {
            return "Intrighi";
        }
        else {
            return "Intrigue";
        }
    }
    if (label == "wod.abilities.intuition") {
        if (CONFIG.language == "de") {
            return "Sechster Sinn";
        }
        else if (CONFIG.language == "es") {
            return "Intuición";
        }
        else if (CONFIG.language == "fr") {
            return "Intuition";
        }
        else if (CONFIG.language == "it") {
            return "Intuizione";
        }
        else {
            return "Intuition";
        }
    }
    if (label == "wod.abilities.legerdemain") {
        if (CONFIG.language == "de") {
            return "Taschenspielertricks";
        }
        else if (CONFIG.language == "es") {
            return "Prestidigitación";
        }
        else if (CONFIG.language == "it") {
            return "Rapidità di Mano";
        }
        else {
            return "Legerdemain";
        }
    }
    if (label == "wod.abilities.luciddreaming") {
        if (CONFIG.language == "de") {
            return "Luzides Träumen";
        }
        else if (CONFIG.language == "es") {
            return "Sueño Lúcido";
        }
        else if (CONFIG.language == "fr") {
            return "Rêve éveillé";
        }
        else if (CONFIG.language == "it") {
            return "Sogno Lucido";
        }
        else {
            return "Lucid Dreaming";
        }
    }
    if (label == "wod.abilities.mimicry") {
        if (CONFIG.language == "de") {
            return "Nachahmung";
        }
        else if (CONFIG.language == "es") {
            return "Mimetismo";
        }
        else if (CONFIG.language == "fr") {
            return "Imitation";
        }
        else if (CONFIG.language == "it") {
            return "Mimica";
        }
        else {
            return "Mimicry";
        }
    }
    if (label == "wod.abilities.negotiation") {
        if (CONFIG.language == "de") {
            return "Verhandlung";
        }
        else if (CONFIG.language == "es") {
            return "Negociación";
        }
        else if (CONFIG.language == "fr") {
            return "Négotiation";
        }
        else if (CONFIG.language == "it") {
            return "Negoziare";
        }
        else {
            return "Negotiation";
        }
    }
    if (label == "wod.abilities.newspeak") {
        if (CONFIG.language == "de") {
            return "Newspeak";
        }
        else if (CONFIG.language == "es") {
            return "Neolengua";
        }
        else if (CONFIG.language == "it") {
            return "Propaganda";
        }
        else {
            return "Newspeak";
        }
    }
    if (label == "wod.abilities.scan") {
        if (CONFIG.language == "de") {
            return "Scannen";
        }
        else if (CONFIG.language == "es") {
            return "Otear";
        }
        else {
            return "Scan";
        }
    }
    if (label == "wod.abilities.scrounging") {
        if (CONFIG.language == "de") {
            return "Schnorren";
        }
        else if (CONFIG.language == "es") {
            return "Rebuscar";
        }
        else if (CONFIG.language == "it") {
            return "Cercare";
        }
        else {
            return "Scrounging";
        }
    }
    if (label == "wod.abilities.seduction") {
        if (CONFIG.language == "de") {
            return "Verführung";
        }
        else if (CONFIG.language == "es") {
            return "Sedución";
        }
        else if (CONFIG.language == "fr") {
            return "Séduction";
        }
        else if (CONFIG.language == "it") {
            return "Sedurre";
        }
        else {
            return "Seduction";
        }
    }
    if (label == "wod.abilities.style") {
        if (CONFIG.language == "de") {
            return "Stil";
        }
        else if (CONFIG.language == "es") {
            return "Estilo";
        }
        else if (CONFIG.language == "it") {
            return "Stile";
        }
        else {
            return "Style";
        }
    }

    /* Skills */
    if (label == "wod.abilities.archery") {
        if (CONFIG.language == "de") {
            return "Bogenschießen";
        }
        else if (CONFIG.language == "es") {
            return "Arqueria";
        }
        else if (CONFIG.language == "fr") {
            return "Tir à l'arc";
        }
        else if (CONFIG.language == "it") {
            return "Tiro con l'Arco";
        }
        else {
            return "Archery";
        }
    }
    if (label == "wod.abilities.biotech") {
        if (CONFIG.language == "de") {
            return "Biotechnologie";
        }
        else if (CONFIG.language == "es") {
            return "Biotecnología";
        }
        else if (CONFIG.language == "fr") {
            return "Biotechnologie";
        }
        else if (CONFIG.language == "it") {
            return "Biotecnologia";
        }
        else {
            return "Biotech";
        }
    }
    if (label == "wod.abilities.blindfighting") {
        if (CONFIG.language == "de") {
            return "Blind Kämpfen";
        }
        else if (CONFIG.language == "es") {
            return "Lucha a Ciegas";
        }
        else if (CONFIG.language == "fr") {
            return "Combat aveugle";
        }
        else if (CONFIG.language == "it") {
            return "Combattere alla Cieca";
        }
        else {
            return "Blind Fighting";
        }
    }
    if (label == "wod.abilities.bonecraft") {
        if (CONFIG.language == "de") {
            return "Knochenkunst";
        }
        else if (CONFIG.language == "es") {
            return "Moldear Hueso";
        }
        else if (CONFIG.language == "it") {
            return "Artigianato di Ossa";
        }
        else {
            return "Bone Craft";
        }
    }
    if (label == "wod.abilities.climbing") {
        if (CONFIG.language == "de") {
            return "Klettern";
        }
        else if (CONFIG.language == "es") {
            return "Escalada";
        }
        else if (CONFIG.language == "it") {
            return "Scalare";
        }
        else {
            return "Climbing";
        }
    }
    if (label == "wod.abilities.commerce") {
        if (CONFIG.language == "de") {
            return "Handel";
        }
        else if (CONFIG.language == "es") {
            return "Comerciar";
        }
        else if (CONFIG.language == "it") {
            return "Commercio";
        }
        else {
            return "Commerce";
        }
    }
    if (label == "wod.abilities.disguise") {
        if (CONFIG.language == "de") {
            return "Verkleidung";
        }
        else if (CONFIG.language == "es") {
            return "Disfraz";
        }
        else if (CONFIG.language == "it") {
            return "Camuffare";
        }
        else {
            return "Disguise";
        }
    }
    if (label == "wod.abilities.elusion") {
        if (CONFIG.language == "de") {
            return "Trugbild";
        }
        else if (CONFIG.language == "es") {
            return "Elusion";
        }
        else if (CONFIG.language == "it") {
            return "Eludere";
        }
        else {
            return "Elusion";
        }
    }
    if (label == "wod.abilities.energyweapons") {
        if (CONFIG.language == "de") {
            return "Energiewaffen";
        }
        else if (CONFIG.language == "es") {
            return "Armas de Energía";
        }
        else if (CONFIG.language == "fr") {
            return "Armes à Energie";
        }
        else if (CONFIG.language == "it") {
            return "Armi a Energia";
        }
        else {
            return "Energy Weapons";
        }
    }
    if (label == "wod.abilities.escapology") {
        if (CONFIG.language == "de") {
            return "Fesselung";
        }
        else if (CONFIG.language == "es") {
            return "Escapología";
        }
        else if (CONFIG.language == "fr") {
            return "Art de l'évasion";
        }
        else if (CONFIG.language == "it") {
            return "Artista della Fuga";
        }
        else {
            return "Escapology";
        }
    }
    if (label == "wod.abilities.fastdraw") {
        if (CONFIG.language == "de") {
            return "Schnellziehen";
        }
        else if (CONFIG.language == "es") {
            return "Desenfundado Rápido";
        }
        else if (CONFIG.language == "fr") {
            return "Duel au Colt";
        }
        else {
            return "Fast-draw";
        }
    }
    if (label == "wod.abilities.fasttalk") {
        if (CONFIG.language == "de") {
            return "Fast-talk";
        }
        else if (CONFIG.language == "es") {
            return "Charlatanería";
        }
        else if (CONFIG.language == "it") {
            return "Parlata Veloce";
        }
        else {
            return "Fast-talk";
        }
    }
    if (label == "wod.abilities.fencing") {
        if (CONFIG.language == "de") {
            return "Fechten";
        }
        else if (CONFIG.language == "es") {
            return "Esgrima";
        }
        else {
            return "Fencing";
        }
    }
    if (label == "wod.abilities.fortunetelling") {
        if (CONFIG.language == "de") {
            return "Weisagung";
        }
        else if (CONFIG.language == "es") {
            return "Clarividencia";
        }
        else if (CONFIG.language == "fr") {
            return "Voyance";
        }
        else if (CONFIG.language == "it") {
            return "Divinare";
        }
        else {
            return "Fortune-telling";
        }
    }
    if (label == "wod.abilities.gambling") {
        if (CONFIG.language == "de") {
            return "Glückspiel";
        }
        else if (CONFIG.language == "es") {
            return "Juegos de Azar";
        }
        else if (CONFIG.language == "fr") {
            return "Jeux d'argent";
        }
        else if (CONFIG.language == "it") {
            return "Azzardo";
        }
        else {
            return "Gambling";
        }
    }
    if (label == "wod.abilities.heavyweapons") {
        if (CONFIG.language == "de") {
            return "Schwere Waffen";
        }
        else if (CONFIG.language == "es") {
            return "Armamento Pesado";
        }
        else if (CONFIG.language == "fr") {
            return "Armes Lourdes";
        }
        else if (CONFIG.language == "it") {
            return "Armi Pesanti";
        }
        else {
            return "Heavy Weapons";
        }
    }
    if (label == "wod.abilities.hypertech") {
        if (CONFIG.language == "de") {
            return "Hypertechnologie";
        }
        else if (CONFIG.language == "es") {
            return "Hipertecnología";
        }
        else if (CONFIG.language == "fr") {
            return "Hypertechnologie";
        }
        else if (CONFIG.language == "it") {
            return "Ipertecnologia";
        }
        else {
            return "Hypertech";
        }
    }
    if (label == "wod.abilities.hypnotism") {
        if (CONFIG.language == "de") {
            return "Hypnose";
        }
        else if (CONFIG.language == "es") {
            return "Hipnotismo";
        }
        else if (CONFIG.language == "fr") {
            return "Hypnotisme";
        }
        else if (CONFIG.language == "it") {
            return "Ipnotizzare";
        }
        else {
            return "Hypnotism";
        }
    }
    if (label == "wod.abilities.hunting") {
        if (CONFIG.language == "de") {
            return "Jagen";
        }
        else if (CONFIG.language == "es") {
            return "Caza";
        }
        else if (CONFIG.language == "fr") {
            return "";
        }
        else if (CONFIG.language == "it") {
            return "";
        }
        else {
            return "Hunting";
        }
    }
    if (label == "wod.abilities.juryrigging") {
        if (CONFIG.language == "de") {
            return "Jury-Täuschung";
        }
        else if (CONFIG.language == "es") {
            return "Apañar";
        }
        else if (CONFIG.language == "it") {
            return "Cacciare";
        }
        else {
            return "Jury-rigging";
        }
    }
    if (label == "wod.abilities.microgravityoperations") {
        if (CONFIG.language == "de") {
            return "Mikrogravitationsoperationen";
        }
        else if (CONFIG.language == "es") {
            return "Operaciones en Microgravedad";
        }
        else if (CONFIG.language == "it") {
            return "Operare in Microgravità";
        }
        else {
            return "Microgravity Operations";
        }
    }
    if (label == "wod.abilities.misdirections") {
        if (CONFIG.language == "de") {
            return "Irreführungen";
        }
        else if (CONFIG.language == "es") {
            return "Distracción";
        }
        else if (CONFIG.language == "it") {
            return "Reindirizzare";
        }
        else {
            return "Misdirections";
        }
    }
    if (label == "wod.abilities.networking") {
        if (CONFIG.language == "de") {
            return "Netzwerkarbeit";
        }
        else if (CONFIG.language == "es") {
            return "Hacer Contactos";
        }
        else {
            return "Net-working";
        }
    }
    if (label == "wod.abilities.pilot") {
        if (CONFIG.language == "de") {
            return "Pilot";
        }
        else if (CONFIG.language == "es") {
            return "Pilotaje";
        }
        else if (CONFIG.language == "fr") {
            return "Piloter";
        }
        else if (CONFIG.language == "it") {
            return "Pilotare";
        }
        else {
            return "Pilot";
        }
    }
    if (label == "wod.abilities.psychology") {
        if (CONFIG.language == "de") {
            return "Psychologie";
        }
        else if (CONFIG.language == "es") {
            return "Psicología";
        }
        else if (CONFIG.language == "fr") {
            return "Psychologie";
        }
        else if (CONFIG.language == "it") {
            return "Psicoanalizzare";
        }
        else {
            return "Psychology";
        }
    }
    if (label == "wod.abilities.riding") {
        if (CONFIG.language == "de") {
            return "Reiten";
        }
        else if (CONFIG.language == "es") {
            return "Equitación";
        }
        else if (CONFIG.language == "fr") {
            return "Equitation";
        }
        else if (CONFIG.language == "it") {
            return "Cavalcare";
        }
        else {
            return "Riding";
        }
    }
    if (label == "wod.abilities.security") {
        if (CONFIG.language == "de") {
            return "Sicherheit";
        }
        else if (CONFIG.language == "es") {
            return "Seguridad";
        }
        else if (CONFIG.language == "fr") {
            return "Securité";
        }
        else if (CONFIG.language == "it") {
            return "Sicurezza";
        }
        else {
            return "Security";
        }
    }
    if (label == "wod.abilities.speedreading") {
        if (CONFIG.language == "de") {
            return "Schnelllesen";
        }
        else if (CONFIG.language == "es") {
            return "Lectura Rápida";
        }
        else if (CONFIG.language == "it") {
            return "Lettura Rapida";
        }
        else {
            return "Speed-reading";
        }
    }
    if (label == "wod.abilities.swimming") {
        if (CONFIG.language == "de") {
            return "Schwimmen";
        }
        else if (CONFIG.language == "es") {
            return "Natación";
        }
        else if (CONFIG.language == "it") {
            return "Nuotare";
        }
        else {
            return "Swimming";
        }
    }
    if (label == "wod.abilities.torture") {
        if (CONFIG.language == "de") {
            return "Folter";
        }
        else if (CONFIG.language == "es") {
            return "Tortura";
        }
        else if (CONFIG.language == "it") {
            return "Torturare";
        }
        else {
            return "Torture";
        }
    }

    /* Knowledges */
    if (label == "wod.abilities.ancientmedicine") {
        if (CONFIG.language == "de") {
            return "Antike Medizin";
        }
        if (CONFIG.language == "fr") {
            return "Médecine Ancienne";
        }
        if (CONFIG.language == "it") {
            return "Medicina Antica";
        }
        if (CONFIG.language == "es") {
            return "Medicina Antigua";
        }
        else {
            return "Ancient Medicine";
        }
    }
    if (label == "wod.abilities.astrology") {
        if (CONFIG.language == "de") {
            return "Astrologie";
        }
        if (CONFIG.language == "fr") {
            return "Astrologie";
        }
        if (CONFIG.language == "it") {
            return "Astrologia";
        }
        if (CONFIG.language == "es") {
            return "Astrología";
        }
        else {
            return "Astrology";
        }
    }
    if (label == "wod.abilities.bureaucracy") {
        if (CONFIG.language == "de") {
            return "Bürokratie";
        }
        else if (CONFIG.language == "es") {
            return "Burocracia";
        }
        else if (CONFIG.language == "fr") {
            return "Bureaucracie";
        }
        else if (CONFIG.language == "it") {
            return "Costrutti Politici";
        }
        else {
            return "Bureaucracy";
        }
    }
    if (label == "wod.abilities.chantry") {
        if (CONFIG.language == "de") {
            return "Glaubenssysteme";
        }
        else if (CONFIG.language == "es") {
            return "Capilla";
        }
        else if (CONFIG.language == "fr") {
            return "Fondation";
        }
        else {
            return "Chantry";
        }
    }
    if (label == "wod.abilities.chemistry") {
        if (CONFIG.language == "de") {
            return "Chemie";
        }
        else if (CONFIG.language == "es") {
            return "Química";
        }
        else if (CONFIG.language == "fr") {
            return "Chimie";
        }
        else if (CONFIG.language == "it") {
            return "Chimica";
        }
        else {
            return "Chemistry";
        }
    }
    if (label == "wod.abilities.conspiracytheory") {
        if (CONFIG.language == "de") {
            return "Verschwörungstheorie";
        }
        else if (CONFIG.language == "es") {
            return "Teorías de la Conspiración";
        }
        else if (CONFIG.language == "it") {
            return "Teorie Complottiste";
        }
        else {
            return "Conspiracy Theor";
        }
    }
    if (label == "wod.abilities.covertculture") {
        if (CONFIG.language == "de") {
            return "Verborgene Kultur";
        }
        else if (CONFIG.language == "es") {
            return "Cultura Encubierta";
        }
        else if (CONFIG.language == "it") {
            return "Cultura Nascosta";
        }
        else {
            return "Covert Culture";
        }
    }
    if (label == "wod.abilities.cryptography") {
        if (CONFIG.language == "de") {
            return "Kryptographie";
        }
        else if (CONFIG.language == "es") {
            return "Criptografía";
        }
        else if (CONFIG.language == "fr") {
            return "Cryptographie";
        }
        else if (CONFIG.language == "it") {
            return "Criptografia";
        }
        else {
            return "Cryptography";
        }
    }
    if (label == "wod.abilities.culturalsavvy") {
        if (CONFIG.language == "de") {
            return "Kulturelles Geschick";
        }
        else if (CONFIG.language == "es") {
            return "Destreza Cultural";
        }
        else if (CONFIG.language == "it") {
            return "Esperto Culturale";
        }

        else {
            return "Cultural Savvy";
        }
    }
    if (label == "wod.abilities.culture") {
        if (CONFIG.language == "de") {
            return "Kultur";
        }
        else if (CONFIG.language == "es") {
            return "Cultura";
        }
        else {
            return "Culture";
        }
    }
    if (label == "wod.abilities.customs") {
        if (CONFIG.language == "de") {
            return "Bräuche";
        }
        else if (CONFIG.language == "es") {
            return "Costumbres";
        }
        else if (CONFIG.language == "fr") {
            return "Coutumes";
        }
        else if (CONFIG.language == "it") {
            return "Usanze";
        }
        else {
            return "Customs";
        }
    }
    if (label == "wod.abilities.hearthwisdom") {
        if (CONFIG.language == "de") {
            return "Herzensweisheit";
        }
        else if (CONFIG.language == "es") {
            return "Sabiduria de corazón";
        }
        else if (CONFIG.language == "fr") {
            return "Sagesse populaire";
        }
        else if (CONFIG.language == "it") {
            return "Saggezza Popolare";
        }
        else {
            return "Hearth Wisdom";
        }
    }
    if (label == "wod.abilities.herbalism") {
        if (CONFIG.language == "de") {
            return "Kräuterkunde";
        }
        else if (CONFIG.language == "es") {
            return "Herbalismo";
        }
        else if (CONFIG.language == "fr") {
            return "Herboristerie";
        }
        else if (CONFIG.language == "it") {
            return "Erboristeria";
        }
        else {
            return "Herbalism";
        }
    }
    if (label == "wod.abilities.helmsman") {
        if (CONFIG.language == "de") {
            return "Steuermann";
        }
        else if (CONFIG.language == "es") {
            return "Helmsman";
        }
        else if (CONFIG.language == "it") {
            return "Navigare (Astronavi)";
        }
        else {
            return "Helmsman";
        }
    }
    if (label == "wod.abilities.history") {
        if (CONFIG.language == "de") {
            return "Geschichte";
        }
        else if (CONFIG.language == "es") {
            return "Historia";
        }
        else if (CONFIG.language == "fr") {
            return "Histoire";
        }
        else if (CONFIG.language == "it") {
            return "Storia";
        }
        else {
            return "History";
        }
    }
    if (label == "wod.abilities.legends") {
        if (CONFIG.language == "de") {
            return "Legenden";
        }
        else if (CONFIG.language == "es") {
            return "Leyendas";
        }
        else if (CONFIG.language == "fr") {
            return "Légendes";
        }
        else if (CONFIG.language == "it") {
            return "Leggende";
        }
        else {
            return "Legends";
        }
    }
    if (label == "wod.abilities.media") {
        if (CONFIG.language == "de") {
            return "Medien";
        }
        else if (CONFIG.language == "es") {
            return "Medios";
        }
        else if (CONFIG.language == "fr") {
            return "Média";
        }
        else if (CONFIG.language == "it") {
            return "Media";
        }
        else {
            return "Media";
        }
    }
    if (label == "wod.abilities.mythology") {
        if (CONFIG.language == "de") {
            return "Mythologie";
        }
        if (CONFIG.language == "fr") {
            return "Mythologie";
        }
        if (CONFIG.language == "it") {
            return "Mitologia";
        }
        if (CONFIG.language == "es") {
            return "Mitología";
        }
        else {
            return "Mythology";
        }
    }
    if (label == "wod.abilities.philosophy") {
        if (CONFIG.language == "de") {
            return "Philosophie";
        }
        if (CONFIG.language == "fr") {
            return "Philosophie";
        }
        if (CONFIG.language == "it") {
            return "Filosofia";
        }
        if (CONFIG.language == "es") {
            return "Filosofía";
        }
        else {
            return "Philosophy";
        }
    }
    if (label == "wod.abilities.ritualistics") {
        if (CONFIG.language == "de") {
            return "Ritualistik";
        }
        if (CONFIG.language == "fr") {
            return "Ritualistique";
        }
        if (CONFIG.language == "it") {
            return "Ritualistica";
        }
        if (CONFIG.language == "es") {
            return "Ritualística";
        }
        else {
            return "Ritualistics";
        }
    }
    if (label == "wod.abilities.powerbrokering") {
        if (CONFIG.language == "es") {
            return "Juegos de Poder";
        }
        else {
            return "Power-brokering";
        }
    }
    if (label == "wod.abilities.propaganda") {
        if (CONFIG.language == "fr") {
            return "Propagande";
        }
        else {
            return "Propaganda";
        }
    }
    if (label == "wod.abilities.religion") {
        if (CONFIG.language == "es") {
            return "Religión";
        }
        else if (CONFIG.language == "it") {
            return "Religione";
        }
        else {
            return "Religion";
        }
    }
    if (label == "wod.abilities.seneschal") {
        if (CONFIG.language == "es") {
            return "Senescal";
        }
        else if (CONFIG.language == "it") {
            return "Governo Domestico";
        }
        else {
            return "Seneschal";
        }
    }
    if (label == "wod.abilities.theology") {
        if (CONFIG.language == "de") {
            return "Theologie";
        }
        else if (CONFIG.language == "es") {
            return "Tecnología";
        }
        else if (CONFIG.language == "fr") {
            return "Théologie";
        }
        else if (CONFIG.language == "it") {
            return "Teologia";
        }
        else {
            return "Theology";
        }
    }
    if (label == "wod.abilities.unconventionalwarfare") {
        if (CONFIG.language == "de") {
            return "Unkonventionelle Kriegsführung";
        }
        else if (CONFIG.language == "es") {
            return "Unconventional Warfare";
        }
        else if (CONFIG.language == "it") {
            return "Terrorismo";
        }
        else {
            return "Unconventional Warfare";
        }
    }
    if (label == "wod.abilities.vice") {
        if (CONFIG.language == "de") {
            return "Laster";
        }
        else if (CONFIG.language == "es") {
            return "Vicio";
        }
        else if (CONFIG.language == "fr") {
            return "Débauche";
        }
        else if (CONFIG.language == "it") {
            return "Vizi";
        }
        else {
            return "Vice";
        }
    }
    if (label == "wod.abilities.writing") {
        if (CONFIG.language == "de") {
            return "Schreiben";
        }
        if (CONFIG.language == "fr") {
            return "Écriture";
        }
        if (CONFIG.language == "it") {
            return "Scrittura";
        }
        if (CONFIG.language == "es") {
            return "Escritura";
        }
        else {
            return "Writing";
        }
    }

    return label;
}
