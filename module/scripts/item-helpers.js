import BonusHelper from "./bonus-helpers.js";

export default class ItemHelper {
	static async GetPowerId(item, actor) {
		let id = "";

		if ((item.system.type == "wod.types.disciplinepower") || 
				//(item.system.type == "wod.types.disciplinepathpower") ||
				(item.system.type == "wod.types.artpower") ||
				(item.system.type == "wod.types.edgepower") ||
				(item.system.type == "wod.types.lorepower") ||
				(item.system.type == "wod.types.arcanoipower") ||
				(item.system.type == "wod.types.hekaupower") ||
				(item.system.type == "wod.types.numinapower")	
			) {
			for (const i of actor.items) {
				if (i.name.toLowerCase() == item.system.parentid.toLowerCase()) {
					id = i._id;
					break;
				}
			}
		}

		return id;
	}

    static async sortActorItems(actor, config) {     
		actor.system.listdata = [];

		if (actor.system.listdata.settings == undefined) {
			actor.system.listdata.settings = [];
	   	}

        await this._sortAbilities(actor, config);
		await this._sortItems(actor);  	

		// ability lists are effected by both activated abilities and what items you have.
		actor.system.listdata.ability_talents = actor.system.listdata.ability_talents.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.ability_skills = actor.system.listdata.ability_skills.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.ability_knowledges = actor.system.listdata.ability_knowledges.sort((a, b) => a.name.localeCompare(b.name)); 		
    }

	// If removing a main power the secondary powers needs to be emptied of parentId
	static async cleanItemList(actor, removedItem) {
		for (const item of actor.items) {
			if (item.system.parentid == removedItem._id) {
				const itemData = foundry.utils.duplicate(item);
				itemData.system.parentid = "";
				await item.update(itemData);
			}
		}
	}

	static async removeItemBonus(actor, removedItem) {
		for (const item of actor.items) {
			if ((item.system.parentid == removedItem._id) && (item.type == "Bonus")) {
				await actor.deleteEmbeddedDocuments("Item", [item._id]);
			}
		}
	}

	static async removeConnectedItems(actor, removedItem) {
		for (const item of actor.items) {
			if (item.system.parentid == removedItem._id) {
				await actor.deleteEmbeddedDocuments("Item", [item._id]);
			}
		}
	}

    static async _sortAbilities(actor, config) {
		actor.system.listdata.ability_talents = [];
        actor.system.listdata.ability_skills = [];
        actor.system.listdata.ability_knowledges = [];
		actor.system.listdata.secondary_talents = [];
        actor.system.listdata.secondary_skills = [];
        actor.system.listdata.secondary_knowledges = [];

		for (const name in actor.system.abilities) {
			if (actor.system.abilities[name].isvisible) {
				let ability = actor.system.abilities[name];
				ability._id = name;
				ability.issecondary = false;
				ability.name = game.i18n.localize(ability.label);


				ability.label = game.i18n.localize(ability.label);

				

				if (actor.system.abilities[name].type == "talent") {
					actor.system.listdata.ability_talents.push(ability);
				}

				if (actor.system.abilities[name].type == "skill") {
					actor.system.listdata.ability_skills.push(ability);
				}

				if (actor.system.abilities[name].type == "knowledge") {
					actor.system.listdata.ability_knowledges.push(ability);
				}
			}
		}
    }

	static async _sortItems(actor) {
		actor.system.listdata.combat = [];

		actor.system.listdata.combat.naturalWeapons = [];
		actor.system.listdata.combat.meleeWeapons = [];
		actor.system.listdata.combat.rangedWeapons = [];
		actor.system.listdata.combat.armors = [];	

		actor.system.listdata.traits = [];

		actor.system.listdata.traits.passions = [];
		actor.system.listdata.traits.fetters = [];
		//actor.system.listdata.traits.othertraits = [];

		actor.system.listdata.powers = [];

		actor.system.listdata.meleeAbilities = [];
		actor.system.listdata.rangedAbilities = [];
		actor.system.listdata.powerAbilities = [];

		actor.system.listdata.bonus = [];

		if (actor.system.settings.powers.haspowers) {
			this._createSpecialPowersStructure(actor);
		}

		if (actor.system.settings.powers.hasgifts) {
			this._createGiftStructure(actor);
		}

		if (actor.system.settings.powers.hascharms) {
			this._createCharmStructure(actor);
		}

		if (actor.system.settings.powers.hasdisciplines) {
			this._createDisciplineStructure(actor);
		}

		if (actor.system.settings.powers.hasarts) {
			this._createArtStructure(actor);
		}

		if (actor.system.settings.powers.hasedges) {
			this._createEdgeStructure(actor);
		}

		if (actor.system.settings.powers.haslores) {
			this._createLoreStructure(actor);
		}

		if (actor.system.settings.powers.hasarcanois) {
			this._createArcanoiStructure(actor);
		}

		if (actor.system.settings.powers.hasstains) {
			this._createStainStructure(actor);
		}

		if (actor.system.settings.powers.hashorrors) {
			this._createHorrorStructure(actor);
		}

		// If no items then Power structure needs to be created regardless...
		for (const item of actor.items) {
			await this._sortCombat(item, actor);
			await this._sortTraits(item, actor);				
			await this._sortPowers(item, actor);
			await this._sortBonus(item, actor);
		}						

		actor.system.listdata.meleeAbilities.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.rangedAbilities.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powerAbilities.sort((a, b) => a.name.localeCompare(b.name));

		// Weapons
		actor.system.listdata.combat.naturalWeapons.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.combat.meleeWeapons.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.combat.rangedWeapons.sort((a, b) => a.name.localeCompare(b.name));

		// Armor
		actor.system.listdata.combat.armors.sort((a, b) => a.name.localeCompare(b.name));

		// Powers
		if (actor.system.settings.powers.haspowers) {
			await this._organizeSpecialPowers(actor);
		}

		if (actor.system.settings.powers.hasgifts) {
			await this._organizeGifts(actor);		
		}

		if (actor.system.settings.powers.hasdisciplines) {
			await this._organizeDisciplines(actor);
		}

		if (actor.system.settings.powers.hasarts) {
			await this._organizeArts(actor);
		}

		if (actor.system.settings.powers.hasedges) {
			await this._organizeEdges(actor);
		}

		if (actor.system.settings.powers.haslores) {
			await this._organizeLores(actor);
		}

		if (actor.system.settings.powers.hasarcanois) {
			await this._organizeArcanois(actor);
		}

		if (actor.system.settings.powers.hasstains) {
			await this._organizeStains(actor);
		}

		if (actor.system.settings.powers.hashorrors) {
			await this._organizeHorrors(actor);
		}
	}

	static async _sortCombat(item, actor) {
		if (item.type == "Melee Weapon") {
			if (item.system.isnatural) {
				actor.system.listdata.combat.naturalWeapons.push(item);
			}
			if (!item.system.isnatural) {
				actor.system.listdata.combat.meleeWeapons.push(item);
			}
		}
		if (item.type == "Ranged Weapon") {
			actor.system.listdata.combat.rangedWeapons.push(item);
		}
		if (item.type == "Armor") {
			actor.system.listdata.combat.armors.push(item);
		}
	}

	static async _sortBonus(item, actor) {
		if (item.type == "Bonus") {
			actor.system.listdata.bonus.push(item); 
		}
	}

	static async _sortTraits(item, actor) {
		if (item.type == "Trait") {
			if (item.system.type == "wod.types.talentsecondability") {
				const trait = {
					issecondary: true,
					label: item.system.label,
					max: item.system.max,
					name: item.name,
					speciality: item.system.speciality,
					value: item.system.value,
					isvisible: item.system.isvisible,
					isfavorited: item.system.isfavorited,
					_id: item._id
				}

				if (item.system.isvisible) {
					actor.system.listdata.ability_talents.push(trait);
				}

				if (item.system.ismeleeweapon) {
					actor.system.listdata.meleeAbilities.push(item);
				}
				if (item.system.israngedeweapon) {
					actor.system.listdata.rangedAbilities.push(item);
				}
				if (item.system.ispower) {
					actor.system.listdata.powerAbilities.push(item);
				}

				actor.system.listdata.secondary_talents.push(trait);
			}
			if (item.system.type == "wod.types.skillsecondability") {
				const trait = {
					issecondary: true,
					label: item.system.label,
					max: item.system.max,
					name: item.name,
					speciality: item.system.speciality,
					value: item.system.value,
					isvisible: item.system.isvisible,
					isfavorited: item.system.isfavorited,
					_id: item._id
				}

				if (item.system.isvisible) {
					actor.system.listdata.ability_skills.push(trait);
				}
	
				if (item.system.ismeleeweapon) {
					actor.system.listdata.meleeAbilities.push(item);
				}
				if (item.system.israngedeweapon) {
					actor.system.listdata.rangedAbilities.push(item);
				}
				if (item.system.ispower) {
					actor.system.listdata.powerAbilities.push(item);
				}

				actor.system.listdata.secondary_skills.push(trait);
			}
			if (item.system.type == "wod.types.knowledgesecondability") {
				const trait = {
					issecondary: true,
					label: item.system.label,
					max: item.system.max,
					name: item.name,
					speciality: item.system.speciality,
					value: item.system.value,
					isvisible: item.system.isvisible,
					isfavorited: item.system.isfavorited,
					_id: item._id
				}

				if (item.system.isvisible) {
					actor.system.listdata.ability_knowledges.push(trait);
				}

				if (item.system.ismeleeweapon) {
					actor.system.listdata.meleeAbilities.push(item);
				}
				if (item.system.israngedeweapon) {
					actor.system.listdata.rangedAbilities.push(item);
				}
				if (item.system.ispower) {
					actor.system.listdata.powerAbilities.push(item);
				}

				actor.system.listdata.secondary_knowledges.push(trait);
			}
			if (item.system.type == "wod.types.passion") {
				actor.system.listdata.traits.passions.push(item);
			}
			if (item.system.type == "wod.types.fetter") {
				actor.system.listdata.traits.fetters.push(item);
			}
		}
	}

	static async _sortPowers(item, actor) {
		if (item.type == "Power") {
			if (actor.system.settings.powers.haspowers) {
				this._sortSpecialPowers(item, actor);
			}
			if (actor.system.settings.powers.hasgifts) {
				this._sortGifts(item, actor);
			}
			if (actor.system.settings.powers.hascharms) {
				this._sortCharms(item, actor);
			}
			if (actor.system.settings.powers.hasdisciplines) {
				this._sortDisciplines(item, actor);
			}
			if (actor.system.settings.powers.hasarts) {
				this._sortArts(item, actor);
			}
			if (actor.system.settings.powers.hasedges) {
				this._sortEdges(item, actor);
			}
			if (actor.system.settings.powers.haslores) {
				this._sortLores(item, actor);
			}			
			if (actor.system.settings.powers.hasarcanois) {
				this._sortArcanois(item, actor);
			}
			if (actor.system.settings.powers.hasstains) {
				this._sortStains(item, actor);
			}
			if (actor.system.settings.powers.hashorrors) {
				this._sortHorrors(item, actor);
			}
		}			
	}

	static async _sortSpecialPowers(item, actor) {
		if (item.system.type == "wod.types.power") {
			actor.system.listdata.powers.powerlist.push(item);			
		}			
	}

	static async _sortGifts(item, actor) {
		if (item.system.type == "wod.types.gift") {
			actor.system.listdata.powers.gifts.giftlist.push(item);

			if (item.system.isactive) {
				actor.system.listdata.powers.gifts.powercombat.push(item);
			}			
						
			if (item.system.level == 2) {				
				actor.system.listdata.powers.gifts.powerlist2.push(item);				
			}
			else if (item.system.level == 3) {
				actor.system.listdata.powers.gifts.powerlist3.push(item);
			}
			else if (item.system.level == 4) {
				actor.system.listdata.powers.gifts.powerlist4.push(item);
			}
			else if (item.system.level == 5) {
				actor.system.listdata.powers.gifts.powerlist5.push(item);
			}
			else if (item.system.level == 6) {
				actor.system.listdata.powers.gifts.powerlist6.push(item);
			}
			else {	
				actor.system.listdata.powers.gifts.powerlist1.push(item);
			}
		}				
		if (item.system.type == "wod.types.rite") {
			actor.system.listdata.powers.gifts.ritelist.push(item);
		}			
	}		

	static async _sortCharms(item, actor) {
		if (item.system.type == "wod.types.charm") {
			actor.system.listdata.powers.charms.charmlist.push(item);
		}
	}

	static _createSpecialPowersStructure(actor) {
		actor.system.listdata.powers.powerlist = _createList(actor.system.listdata.powers.powerlist);
	}

	static _createGiftStructure(actor) {
		actor.system.listdata.powers.gifts = _createList(actor.system.listdata.powers.gifts);
		// Gifts
		actor.system.listdata.powers.gifts.powerlist1 = _createList(actor.system.listdata.powers.gifts.powerlist1);
		actor.system.listdata.powers.gifts.powerlist2 = _createList(actor.system.listdata.powers.gifts.powerlist2);
		actor.system.listdata.powers.gifts.powerlist3 = _createList(actor.system.listdata.powers.gifts.powerlist3);
		actor.system.listdata.powers.gifts.powerlist4 = _createList(actor.system.listdata.powers.gifts.powerlist4);
		actor.system.listdata.powers.gifts.powerlist5 = _createList(actor.system.listdata.powers.gifts.powerlist5);
		actor.system.listdata.powers.gifts.powerlist6 = _createList(actor.system.listdata.powers.gifts.powerlist6);

		// All Gifts
		actor.system.listdata.powers.gifts.giftlist = _createList(actor.system.listdata.powers.gifts.giftlist);

		// Rites
		actor.system.listdata.powers.gifts.ritelist = _createList(actor.system.listdata.powers.gifts.ritelist);

		// Activate Gifts
		actor.system.listdata.powers.gifts.powercombat = _createList(actor.system.listdata.powers.gifts.powercombat);
	}

	static _createHorrorStructure(actor) {
		actor.system.listdata.powers.horrors = _createList(actor.system.listdata.powers.horrors);
	}

	static _createStainStructure(actor) {
		actor.system.listdata.powers.stains = _createList(actor.system.listdata.powers.stains);
	}

	static _createCharmStructure(actor) {
		actor.system.listdata.powers.charms = _createList(actor.system.listdata.powers.charms);
		actor.system.listdata.powers.charms.charmlist = _createList(actor.system.listdata.powers.charms.charmlist);
	}

	static async _organizeSpecialPowers(actor) {
		actor.system.listdata.powers.powerlist.sort((a, b) => a.name.localeCompare(b.name));
	}

	static async _organizeGifts(actor) {
		actor.system.listdata.powers.gifts.powerlist1.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.powerlist2.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.powerlist3.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.powerlist4.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.powerlist5.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.powerlist6.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.giftlist.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.powercombat.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.gifts.ritelist.sort((a, b) => a.name.localeCompare(b.name));
	}

	static async _sortDisciplines(item, actor) {
		if (item.system.type == "wod.types.discipline") {
			actor.system.listdata.powers.disciplines.listeddisciplines.push(item);
		}
		if (item.system.type == "wod.types.disciplinepower") {
			if (item.system.parentid != "") {
				item.system.level = item.system.level.toString();
				actor.system.listdata.powers.disciplines.listeddisciplinepowers.push(item);
			}
			else {
				item.system.parentid == "";
				actor.system.listdata.powers.disciplines.unlisteddisciplines.push(item);
			}					
		}
		if (item.system.type == "wod.types.combination") {
			actor.system.listdata.powers.disciplines.combinationlist.push(item);
		}

		// if (item.system.type == "wod.types.disciplinepath") {
		// 	actor.system.listdata.powers.disciplines.listedpaths.push(item);
		// }
		// if (item.system.type == "wod.types.disciplinepathpower") {
		// 	if (item.system.parentid != "") {
		// 		item.system.level = item.system.level.toString();
		// 		actor.system.listdata.powers.disciplines.listedpathpowers.push(item);
		// 	}
		// 	else {
		// 		actor.system.listdata.powers.disciplines.unlistedpaths.push(item);
		// 	}					
		// }

		if (item.system.type == "wod.types.ritual") {
			actor.system.listdata.powers.disciplines.rituallist.push(item);
		}
	}

	static _createDisciplineStructure(actor) {
		actor.system.listdata.powers.disciplines = _createList(actor.system.listdata.powers.disciplines);
		// Disciplines
		actor.system.listdata.powers.disciplines.disciplinelist = _createList(actor.system.listdata.powers.disciplines.disciplinelist);
		actor.system.listdata.powers.disciplines.listeddisciplines = _createList(actor.system.listdata.powers.disciplines.listeddisciplines);
		actor.system.listdata.powers.disciplines.listeddisciplinepowers = _createList(actor.system.listdata.powers.disciplines.listeddisciplinepowers);
		actor.system.listdata.powers.disciplines.unlisteddisciplines = _createList(actor.system.listdata.powers.disciplines.unlisteddisciplines);	
		actor.system.listdata.powers.disciplines.combinationlist = _createList(actor.system.listdata.powers.disciplines.combinationlist);	

		// Paths
		actor.system.listdata.powers.disciplines.pathlist = _createList(actor.system.listdata.powers.disciplines.pathlist);
		actor.system.listdata.powers.disciplines.listedpaths = _createList(actor.system.listdata.powers.disciplines.listedpaths);
		actor.system.listdata.powers.disciplines.listedpathpowers = _createList(actor.system.listdata.powers.disciplines.listedpathpowers);
		actor.system.listdata.powers.disciplines.unlistedpaths = _createList(actor.system.listdata.powers.disciplines.unlistedpaths);

		// Rituals
		actor.system.listdata.powers.disciplines.rituallist = _createList(actor.system.listdata.powers.disciplines.rituallist);
	}

	static async _organizeDisciplines(actor) {
		actor.system.listdata.powers.disciplines.listeddisciplines.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.disciplines.listeddisciplinepowers.sort((a, b) => a.system.level.toString().localeCompare(b.system.level.toString()));	

		// add the correct discipline in the right list
		for (const discipline of actor.system.listdata.powers.disciplines.listeddisciplines) {
			actor.system.listdata.powers.disciplines.disciplinelist.push(discipline);

			for (const power of actor.system.listdata.powers.disciplines.listeddisciplinepowers) {
				if (power.system.parentid == discipline._id) {
					actor.system.listdata.powers.disciplines.disciplinelist.push(power);
				}
			}
		}

		// Now! It is possible that some powers don't have a listed parentId, if it has remove it's connection
		for (const power of actor.system.listdata.powers.disciplines.listeddisciplinepowers) {
			let found = false;

			for (const discipline of actor.system.listdata.powers.disciplines.listeddisciplines) {
				if (power.system.parentid == discipline._id) {
					found = true;
					break;
				}
			}

			if (!found) {
				const item = await actor.getEmbeddedDocument("Item", power._id);
				const itemData = foundry.utils.duplicate(item);
                itemData.system.parentid = "";
                await item.update(itemData);
			}
		}

		actor.system.listdata.powers.disciplines.listedpaths.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.disciplines.listedpathpowers.sort((a, b) => a.system.level.toString().localeCompare(b.system.level.toString()));	
		actor.system.listdata.powers.disciplines.combinationlist.sort((a, b) => a.name.localeCompare(b.name));

		// add the correct path in the right list
		for (const path of actor.system.listdata.powers.disciplines.listedpaths) {
			actor.system.listdata.powers.disciplines.pathlist.push(path);

			for (const power of actor.system.listdata.powers.disciplines.listedpathpowers) {
				if (power.system.parentid == path._id) {
					actor.system.listdata.powers.disciplines.pathlist.push(power);
				}
			}
		}

		actor.system.listdata.powers.disciplines.rituallist.sort((a, b) => a.name.localeCompare(b.name));

		actor.system.listdata.powers.disciplines.hasunlisteddisciplines = actor.system.listdata.powers.disciplines.unlisteddisciplines.length > 0 ? true : false;
		actor.system.listdata.powers.disciplines.hasunlistedpaths = actor.system.listdata.powers.disciplines.unlistedpaths.length > 0 ? true : false;
	}

	static async _sortArts(item, actor) {
		if (item.system.type == "wod.types.art") {
			actor.system.listdata.powers.arts.listedarts.push(item);
		}
		if (item.system.type == "wod.types.artpower") {
			if (item.system.parentid != "") {
				item.system.level = item.system.level.toString();
				actor.system.listdata.powers.arts.listedartpowers.push(item);
			}
			else {
				item.system.parentid == "";
				actor.system.listdata.powers.arts.unlistedarts.push(item);
			}					
		}
	}

	static _createArtStructure(actor) {
		actor.system.listdata.powers.arts = _createList(actor.system.listdata.powers.arts);
		// Arts
		actor.system.listdata.powers.arts.artlist = _createList(actor.system.listdata.powers.arts.artlist);
		actor.system.listdata.powers.arts.listedarts = _createList(actor.system.listdata.powers.arts.listedarts);
		actor.system.listdata.powers.arts.listedartpowers = _createList(actor.system.listdata.powers.arts.listedartpowers);
		actor.system.listdata.powers.arts.unlistedarts = _createList(actor.system.listdata.powers.arts.unlistedarts);
	}

	static async _organizeArts(actor) {
		actor.system.listdata.powers.arts.listedarts.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.arts.listedartpowers.sort((a, b) => a.system.level.toString().localeCompare(b.system.level.toString()));	

		// add the correct art in the right list
		for (const art of actor.system.listdata.powers.arts.listedarts) {
			actor.system.listdata.powers.arts.artlist.push(art);

			for (const power of actor.system.listdata.powers.arts.listedartpowers) {
				if (power.system.parentid == art._id) {
					actor.system.listdata.powers.arts.artlist.push(power);
				}
			}
		}

		actor.system.listdata.powers.arts.hasunlistedarts = actor.system.listdata.powers.arts.unlistedarts.length > 0 ? true : false;
	}

	static async _sortEdges(item, actor) {
		if (item.system.type == "wod.types.edge") {
			actor.system.listdata.powers.edges.listededges.push(item);
		}
		if (item.system.type == "wod.types.edgepower") {
			if (item.system.parentid != "") {
				item.system.level = item.system.level.toString();
				actor.system.listdata.powers.edges.listededgepowers.push(item);
			}
			else {
				item.system.parentid == "";
				actor.system.listdata.powers.edges.unlistededges.push(item);
			}					
		}
	}

	static _createEdgeStructure(actor) {
		actor.system.listdata.powers.edges = _createList(actor.system.listdata.powers.edges);
		// Edges
		actor.system.listdata.powers.edges.edgelist = _createList(actor.system.listdata.powers.edges.edgelist);
		actor.system.listdata.powers.edges.listededges = _createList(actor.system.listdata.powers.edges.listededges);
		actor.system.listdata.powers.edges.listededgepowers = _createList(actor.system.listdata.powers.edges.listededgepowers);
		actor.system.listdata.powers.edges.unlistededges = _createList(actor.system.listdata.powers.edges.unlistededges);
	}	

	static async _organizeEdges(actor) {
		actor.system.listdata.powers.edges.listededges.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.edges.listededgepowers.sort((a, b) => a.system.level.toString().localeCompare(b.system.level.toString()));	

		// add the correct edge in the right list
		for (const edge of actor.system.listdata.powers.edges.listededges) {
			actor.system.listdata.powers.edges.edgelist.push(edge);

			for (const power of actor.system.listdata.powers.edges.listededgepowers) {
				if (power.system.parentid == edge._id) {
					actor.system.listdata.powers.edges.edgelist.push(power);
				}
			}
		}

		actor.system.listdata.powers.edges.hasunlistededges = actor.system.listdata.powers.edges.unlistededges.length > 0 ? true : false;
	}

	static _createLoreStructure(actor) {
		actor.system.listdata.powers.lores = _createList(actor.system.listdata.powers.lores);

		// all Lores listed
		actor.system.listdata.powers.lores.listedlores = _createList(actor.system.listdata.powers.lores.listedlores);

		// all Lore Powers listed
		actor.system.listdata.powers.lores.listedlorepowers = _createList(actor.system.listdata.powers.lores.listedlorepowers);

		// all Lore Powers not connected to a Lore
		actor.system.listdata.powers.lores.unlistedlores = _createList(actor.system.listdata.powers.lores.unlistedlores);

		// all Lores and Lore Powers collected
		actor.system.listdata.powers.lores.lorelist = _createList(actor.system.listdata.powers.lores.lorelist);

		// Rituals
		actor.system.listdata.powers.lores.rituallist = _createList(actor.system.listdata.powers.lores.rituallist);
	}

	static async _sortLores(item, actor) {		
		if (item.system.type == "wod.types.lore") {
			actor.system.listdata.powers.lores.listedlores.push(item);
		}
		if (item.system.type == "wod.types.lorepower") {			

			if (item.system.parentid != "") {
				item.system.level = item.system.level.toString();
				actor.system.listdata.powers.lores.listedlorepowers.push(item);
			}
			else {
				item.system.parentid == "";
				actor.system.listdata.powers.lores.unlistedlores.push(item);
			}					
		}
		if (item.system.type == "wod.types.ritual") {
			actor.system.listdata.powers.lores.rituallist.push(item);
		}
	}

	static async _organizeLores(actor) {
		actor.system.listdata.powers.lores.listedlores.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.lores.listedlorepowers.sort((a, b) => a.system.level.toString().localeCompare(b.system.level.toString()));	
		actor.system.listdata.powers.lores.rituallist.sort((a, b) => a.name.localeCompare(b.name));

		// add the correct lore in the right list
		for (const lore of actor.system.listdata.powers.lores.listedlores) {
			actor.system.listdata.powers.lores.lorelist.push(lore);

			for (const power of actor.system.listdata.powers.lores.listedlorepowers) {
				if (power.system.parentid == lore._id) {
					actor.system.listdata.powers.lores.lorelist.push(power);
				}
			}
		}

		actor.system.listdata.powers.lores.hasunlistedlores = actor.system.listdata.powers.lores.unlistedlores.length > 0 ? true : false;		
	}

	static _createArcanoiStructure(actor) {
		actor.system.listdata.powers.arcanois = _createList(actor.system.listdata.powers.arcanois);

		// all Arcanoi listed
		actor.system.listdata.powers.arcanois.listedarcanois = _createList(actor.system.listdata.powers.arcanois.listedarcanois);

		// all Arcanoi Powers listed
		actor.system.listdata.powers.arcanois.listedarcanoipowers = _createList(actor.system.listdata.powers.arcanois.listedarcanoipowers);

		// all Arcanoi Powers not connected to an Arcanoi
		actor.system.listdata.powers.arcanois.unlistedarcanois = _createList(actor.system.listdata.powers.arcanois.unlistedarcanois);

		// all Arcanois and Arcanoi Powers collected
		actor.system.listdata.powers.arcanois.arcanoilist = _createList(actor.system.listdata.powers.arcanois.arcanoilist);
	}

	static async _sortArcanois(item, actor) {		
		if (item.system.type == "wod.types.arcanoi") {
			actor.system.listdata.powers.arcanois.listedarcanois.push(item);
		}
		if (item.system.type == "wod.types.arcanoipower") {			

			if (item.system.parentid != "") {
				item.system.level = item.system.level.toString();
				actor.system.listdata.powers.arcanois.listedarcanoipowers.push(item);
			}
			else {
				item.system.parentid == "";
				actor.system.listdata.powers.arcanois.unlistedarcanois.push(item);
			}					
		}
		if (item.system.type == "wod.types.ritual") {
			actor.system.listdata.powers.arcanois.rituallist.push(item);
		}
	}

	static async _organizeArcanois(actor) {
		actor.system.listdata.powers.arcanois.listedarcanois.sort((a, b) => a.name.localeCompare(b.name));
		actor.system.listdata.powers.arcanois.listedarcanoipowers.sort((a, b) => a.system.level.toString().localeCompare(b.system.level.toString()));	

		// add the correct arcanoi in the right list
		for (const arcanoi of actor.system.listdata.powers.arcanois.listedarcanois) {
			actor.system.listdata.powers.arcanois.arcanoilist.push(arcanoi);

			for (const power of actor.system.listdata.powers.arcanois.listedarcanoipowers) {
				if (power.system.parentid == arcanoi._id) {
					actor.system.listdata.powers.arcanois.arcanoilist.push(power);
				}
			}
		}

		actor.system.listdata.powers.arcanois.hasunlistedarcanois = actor.system.listdata.powers.arcanois.unlistedarcanois.length > 0 ? true : false;		
	}

	static async _sortStains(item, actor) {		
		if (item.system.type == "wod.types.stain") {
			actor.system.listdata.powers.stains.push(item);
		}
	}

	static async _organizeStains(actor) {
		actor.system.listdata.powers.stains.sort((a, b) => a.name.localeCompare(b.name));
	}

	static async _sortHorrors(item, actor) {		
		if (item.system.type == "wod.types.horror") {
			actor.system.listdata.powers.horrors.push(item);
		}
	}

	static async _organizeHorrors(actor) {
		actor.system.listdata.powers.horrors.sort((a, b) => a.name.localeCompare(b.name));
	}

	
	/**
   * Handle collapsing of item lists, mainly bonus lists.
   */
	static _onTableCollapse(event, actorId) {
		const element = event.currentTarget;
		const dataset = element.dataset;

		let isApacalypticForm = false;

		if (dataset.type.includes("apocalypticform")) {
			isApacalypticForm = true;
		}

		const et = $(event.currentTarget);

		if (et.hasClass('fa-angles-right')) { // collapsed
			et.removeClass("fa-angles-right");
			et.addClass("fa-angles-down");

			if (isApacalypticForm) {
				et.parent().parent().siblings('.'+dataset.type).removeClass("hide");
				et.parent().parent().siblings('.'+dataset.type).addClass("show");
			}
			else {
				et.parent().parent().parent().siblings('.'+dataset.type).removeClass("hide");
				et.parent().parent().parent().siblings('.'+dataset.type).addClass("show");
			}
		  
		  	// Update user flags, so that collapsed state is saved
			let updateData = {'flags':{'wod':{[actorId]:{[dataset.type]:{collapsed: false}}}}};
			game.user.update(updateData);
		  
		} 
		else { // not collapsed
		  	et.removeClass("fa-angles-down");
		  	et.addClass("fa-angles-right");

			if (isApacalypticForm) {
				et.parent().parent().siblings('.'+dataset.type).removeClass("show");
				et.parent().parent().siblings('.'+dataset.type).addClass("hide");
			}
			else {
				et.parent().parent().parent().siblings('.'+dataset.type).removeClass("show");
				et.parent().parent().parent().siblings('.'+dataset.type).addClass("hide");
			}
		  
		  	// Update user flags, so that collapsed state is saved
			let updateData = {'flags':{'wod':{[actorId]:{[dataset.type]:{collapsed: true}}}}};
			game.user.update(updateData);
		}
	}


	static GetAllItems(actor) {
		let items = actor.items.filter(item => item.type === "Item" || item.type === "Fetish");

		return items.sort((a, b) => {
			return a.system.type.localeCompare(b.system.type) || a.name.localeCompare(b.name);
		});
	}


	static GetAllNotes(actor) {
		let items = actor.items.filter(item => item.type === "Feature" || (item.type == "Trait" && (item.system.type == "wod.types.othertraits") || (item.system.type == "wod.types.shapeform") || (item.system.type == "wod.types.aspect")));

		return items.sort((a, b) => {
			return a.system.type.localeCompare(b.system.type) || a.name.localeCompare(b.name);
		});
	}


	static GetItemType(actor, type, category) {
		let items;
		
		if (category === undefined) {
			category = "";
		}

		if (category != "") {
			items = actor.items.filter(item => item.type === type && item.system.type === category);
		}
		else {
			items = actor.items.filter(item => item.type === type);
		}	

		return items.sort((a, b) => {
			return a.system.type.localeCompare(b.system.type) || a.name.localeCompare(b.name);
		});
	}


	// Is used in power tab for PC Actor
	static GetPowersByType(actor, systemType, sort = false) {
		if (actor?.type !== "PC") {
			return [];
		}

		const sortByName = (a, b) => a.name.localeCompare(b.name);
		let powers = actor.items.filter(item => item.type === "Power");

		if (systemType) {
			powers = powers.filter(item => item.system.type === systemType);
		}

		if (sort) {
			powers.sort(sort === true ? sortByName : sort);
		}

		return powers;
	}


	static BuildPowerSections(actor, context, splat, powerConfig = {}) {
		const sections = [];
		const config = powerConfig || {};
		const splatConfig = config[splat] || {};

		const buildPowerSection = (powerId) => {
			const definitions = {
				disciplines: {
					id: "disciplines",
					template: "hierarchical",
					data: { items: context.disciplines },
					localizeKey: "wod.power.disciplines",
					condition: actor.system.settings.hasdisciplines && context.disciplines?.length
				},
				arts: {
					id: "arts",
					template: "hierarchical",
					data: { items: context.arts },
					localizeKey: "wod.power.arts",
					condition: actor.system.settings.hasrealms && context.arts?.length
				},
				lores: {
					id: "lores",
					template: "hierarchical",
					data: { items: context.lores },
					localizeKey: "wod.power.lores",
					condition: actor.system.settings.haslores && context.lores?.length
				},
				edges: {
					id: "edges",
					template: "hierarchical",
					data: { items: context.edges },
					localizeKey: "wod.power.edges",
					condition: actor.system.settings.hasedges && context.edges?.length
				},
				numinas: {
					id: "numinas",
					template: "hierarchical",
					data: { items: context.numinas },
					localizeKey: "wod.power.numinas",
					condition: actor.system.settings.hasnuminas && context.numinas?.length
				},
				combinations: {
					id: "combinations",
					template: "simple",
					data: { items: context.combinations },
					localizeKey: "wod.power.combinations",
					condition: actor.system.settings.hascombinationdisciplines && context.combinations?.length
				},
				rituals: {
					id: "rituals",
					template: "simple",
					data: { items: context.rituals },
					localizeKey: "wod.power.rituals",
					condition: actor.system.settings.hasrituals && context.rituals?.length
				},
				gifts: {
					id: "gifts",
					template: "gifts",
					data: { gifts: context.gifts, giftsByRank: context.giftsByRank },
					localizeKey: "wod.power.gifts",
					condition: actor.system.settings.hasgifts && context.gifts?.length
				},
				rites: {
					id: "rites",
					template: "simple",
					data: { items: context.rites },
					localizeKey: "wod.power.rites",
					condition: actor.system.settings.hasrites && context.rites?.length
				},
				rotes: {
					id: "rotes",
					template: "column",
					data: { items: context.rotes },
					localizeKey: "wod.spheres.rotes",
					condition: actor.system.settings.hasrotes && context.rotes?.length
				},
				resonances: {
					id: "resonances",
					template: "simpledots",
					data: { items: context.resonances },
					localizeKey: "wod.types.resonance",
					condition: actor.system.settings.hasresonances && context.resonances?.length
				},
				arcanois: {
					id: "arcanois",
					template: "hierarchical",
					data: { items: context.arcanois },
					localizeKey: "wod.power.arcanoi",
					condition: actor.system.settings.hasarcanois && context.arcanois?.length
				},
				passions: {
					id: "passions",
					template: "simpledots",
					data: { items: context.passions },
					localizeKey: actor.system.settings.variant === "shadow" ? "wod.bio.wraith.darkpassions" : "wod.power.passions",
					condition: actor.system.settings.haspassions && context.passions?.length
				},
				fetters: {
					id: "fetters",
					template: "simpledots",
					data: { items: context.fetters },
					localizeKey: "wod.power.fetters",
					condition: actor.system.settings.hasfetters && context.fetters?.length
				},
				horrors: {
					id: "horrors",
					template: "column",
					data: { items: context.horrors },
					localizeKey: "wod.power.horrors",
					condition: actor.system.settings.hashorrors && context.horrors?.length
				},
				stains: {
					id: "stains",
					template: "column",
					data: { items: context.stains },
					localizeKey: "wod.power.stains",
					condition: actor.system.settings.hasstains && context.stains?.length
				},
				hekau: {
					id: "hekau",
					template: "hierarchical",
					data: { items: context.hekaus },
					localizeKey: "wod.power.hekaus",
					condition: actor.system.settings.hashekau && context.hekaus?.length
				},
				exaltedcharms: {
					id: "exaltedcharms",
					template: "grouped",
					data: { groups: context.charmsByType, items: context.exaltedcharms },
					localizeKey: "wod.power.exaltedcharm",
					condition: actor.system.settings.hasexaltedcharms && context.exaltedcharms?.length
				},
				exaltedsorcery: {
					id: "exaltedsorcery",
					template: "column",
					data: { items: context.exaltedsorcery },
					localizeKey: "wod.power.exaltedsorcery",
					condition: actor.system.settings.hasexaltedcharms && context.exaltedsorcery?.length
				}
			};

			const definition = definitions[powerId];
			if (!definition || !definition.condition) return null;
			return foundry.utils.duplicate(definition);
		};

		const addSection = (powerId, priority) => {
			const section = buildPowerSection(powerId);
			if (section) {
				section.priority = priority;
				sections.push(section);
			}
		};

		// Primary sections
		if (Array.isArray(splatConfig.primary)) {
			for (const primary of splatConfig.primary) {
				addSection(primary, 1);
			}
		}

		// Default order for remaining sections
		const addedPrimary = splatConfig.primary || [];
		const defaultOrder = config.defaultOrder || [];
		for (const entry of defaultOrder) {
			if (addedPrimary.includes(entry)) continue;
			addSection(entry, 2);
		}

		// Unsorted sections
		if (context.unsorteddisciplines?.length) {
			sections.push({
				id: "unsorteddisciplines",
				priority: config.unsorted?.priority || 99,
				template: "unsorted",
				data: { items: context.unsorteddisciplines },
				localizeKey: "wod.power.unsorteddisciplines",
				sortAction: "SortDisciplinePower",
				condition: true
			});
		}

		if (context.unsortedarts?.length) {
			sections.push({
				id: "unsortedarts",
				priority: config.unsorted?.priority || 99,
				template: "unsorted",
				data: { items: context.unsortedarts },
				localizeKey: "wod.power.unsortedarts",
				sortAction: "SortArtPower",
				condition: true
			});
		}

		if (context.unsortedlores?.length) {
			sections.push({
				id: "unsortedlores",
				priority: config.unsorted?.priority || 99,
				template: "unsorted",
				data: { items: context.unsortedlores },
				localizeKey: "wod.power.unsortedlores",
				sortAction: "SortLorePower",
				condition: true
			});
		}

		if (context.unsortededges?.length) {
			sections.push({
				id: "unsortededges",
				priority: config.unsorted?.priority || 99,
				template: "unsorted",
				data: { items: context.unsortededges },
				localizeKey: "wod.power.unsortededges",
				sortAction: "SortEdgePower",
				condition: true
			});
		}

		if (context.unsortednuminas?.length) {
			sections.push({
				id: "unsortednuminas",
				priority: config.unsorted?.priority || 99,
				template: "unsorted",
				data: { items: context.unsortednuminas },
				localizeKey: "wod.power.unsortednuminas",
				sortAction: "SortNuminaPower",
				condition: true
			});
		}

		if (context.unsortedarcanois?.length) {
			sections.push({
				id: "unsortedarcanois",
				priority: config.unsorted?.priority || 99,
				template: "unsorted",
				data: { items: context.unsortedarcanois },
				localizeKey: "wod.power.unsortedarcanois",
				sortAction: "SortArcanoiPower",
				condition: true
			});
		}

		if (context.unsortedhekaus?.length) {
			sections.push({
				id: "unsortedhekaus",
				priority: config.unsorted?.priority || 99,
				template: "unsorted",
				data: { items: context.unsortedhekaus },
				localizeKey: "wod.power.unsortedhekaus",
				sortAction: "SortHekauPower",
				condition: true
			});
		}

		// if (context.unsortedpaths?.length) {
		// 	sections.push({
		// 		id: "unsortedpaths",
		// 		priority: config.unsorted?.priority || 99,
		// 		template: "unsorted",
		// 		data: { items: context.unsortedpaths },
		// 		localizeKey: "wod.power.unsortedpaths",
		// 		sortAction: "SortPathPower",
		// 		condition: true
		// 	});
		// }

		return sections.sort((a, b) => a.priority - b.priority);
	}

	static GroupGiftsByRank(giftItems) {
		const sortByName = (a, b) => a.name.localeCompare(b.name);
		const groups = {};

		for (const gift of giftItems) {
			const rank = String(Number(gift.system.level || gift.system.rank || 0));
			if (!groups[rank]) groups[rank] = [];
			groups[rank].push(gift);
		}

		for (const rank in groups) {
			groups[rank].sort(sortByName);
		}

		const giftsByRank = Object.keys(groups)
			.map(Number)
			.sort((a, b) => a - b)
			.map(rank => {
				const categories = this.GroupGiftsByCategory(groups[String(rank)]);

				return {
					rank: String(rank),
					categories,
					gifts: categories.flatMap(group => group.gifts)
				};
			});

		return {
			giftsByRank,
			flatGifts: giftsByRank.flatMap(group => group.gifts)
		};
	}

	/**
	 * Groups the Gifts of one rank by their optional category (system.category).
	 * Gifts without a category come first in a group with an empty label, so the sheet
	 * shows them as before, without a heading. Categories that differ only in case or
	 * surrounding spaces share one group, labelled with the first spelling by name order.
	 * @param {Item[]} gifts Gifts of one rank, already sorted by name
	 * @returns {{category: string, gifts: Item[]}[]}
	 */
	static GroupGiftsByCategory(gifts) {
		const groups = new Map();

		for (const gift of gifts) {
			const category = typeof gift.system.category === "string" ? gift.system.category.trim() : "";
			const key = category.toLocaleLowerCase();

			if (!groups.has(key)) groups.set(key, { category, gifts: [] });
			groups.get(key).gifts.push(gift);
		}

		return [...groups.entries()]
			.sort(([a], [b]) => {
				if (a === "") return -1;
				if (b === "") return 1;
				return a.localeCompare(b);
			})
			.map(([, group]) => group);
	}

	static GroupCharmsByType(charmItems) {
		const sortByName = (a, b) => a.name.localeCompare(b.name);
		const groups = {};

		for (const charm of charmItems) {
			const charmtype = charm.system.charmtype || "";
			const key = charmtype || "_none";
			if (!groups[key]) groups[key] = [];
			groups[key].push(charm);
		}

		for (const key in groups) {
			groups[key].sort(sortByName);
		}

		return Object.keys(groups)
			.sort((a, b) => {
				if (a === "_none") return 1;
				if (b === "_none") return -1;
				return a.localeCompare(b);
			})
			.map(key => ({
				charmtype: key === "_none" ? "" : key,
				label: key === "_none" ? "" : key,
				charms: groups[key]
			}));
	}

	static GetEarnedExperience(actor) {
		let items = actor.items.filter(item => item.type === "Experience" && (item.system.type == "wod.types.expgained"));

		return [...items].reverse();
	}

	static GetSpendExperience(actor) {
		let items = actor.items.filter(item => item.type === "Experience" && (item.system.type == "wod.types.expspent"));

		return [...items].reverse();
	}
}

function _createList(list) {
	if (list == undefined) {
		list = [];
	}

	return list;
}
