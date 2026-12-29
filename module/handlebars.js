import { ADVANTAGE_DICE_BUFF, advantageTargetLabel } from "./scripts/advantage-dice-bonus.js";
import { sphereRatingHint, sphereTargetLabel } from "./scripts/sphere-rating.js";
import { ADVANTAGE_MAX_BUFF, capacityBonus, capacityTargetLabel, temporaryCap } from "./scripts/advantage-capacity.js";
import { virtueLabel } from "./scripts/select/virtue-labels.js";
import { isMissingTrait, missingTraitLabel } from "./scripts/advantage-traits.js";
import BonusHelper from "./scripts/bonus-helpers.js";
import { bonusActivation, isMainPower } from "./scripts/bonus-rating.js";
import ItemHelper from "./scripts/item-helpers.js";
import { getCorpusDamageStates, getCorpusPermanent } from "./scripts/health.js";
import { getBioViewer, isBioFieldVisible } from "./scripts/bio-visibility.js";
import { getPowerSourceUuid } from "./scripts/power-sync-helpers.js";

function displayBonusValue(bonus) {
	if (bonus?.followrating) return game.i18n.localize("wod.labels.bonus.followrating");
	if (bonus?.type !== "movement_buff") return bonus?.value;
	const value = parseFloat(bonus.value) || 0;
	if (bonus.movementmode !== "add") return `×${value}`;
	return value < 0 ? String(value) : `+${value}`;
}

function getSpecialityLevel() {
	const level = parseInt(CONFIG.worldofdarkness?.specialityLevel);
	return (level >= 1 && level <= 5) ? level : 4;
}

function getMeaningfulBonuses(bonuslist) {
	return BonusHelper.asBonuslist(bonuslist).filter(bonus => bonus?.type);
}

/**
 * Registers all Handlebars helpers used throughout the system.
 * This function registers over 50 Handlebars helpers for various template operations.
 */
/**
 * Name of a PC actor's Advantage, for example Renown or a custom one, that is not in CONFIG.
 * Attributes and Abilities with the same id come first, as in the roll dialog.
 */
function getPCAdvantageLabel(actor, id) {
	if (!id || actor?.type !== "PC" || actor.system?.attributes?.[id] !== undefined) {
		return undefined;
	}

	const find = type => actor.items?.find(item => item.type === type && item.system?.id === id);
	if (find("Ability")) {
		return undefined;
	}

	const advantage = find("Advantage");
	return advantage ? game.i18n.localize(advantage.system.label) || advantage.name : undefined;
}

export const registerHandlebarsHelpers = function () {
	Handlebars.registerHelper("displayBonusValue", displayBonusValue);
		
	Handlebars.registerHelper("add", function (num1, num2) {
		// An empty value counts as 0, so a row of dots is never lost on NaN.
		return (parseInt(num1) || 0) + (parseInt(num2) || 0);
	});

	Handlebars.registerHelper("subtract", function (num1, num2) {
		return parseInt(num1) - parseInt(num2);
	});

	Handlebars.registerHelper("concat", function (...args) {
		// Remove the last argument (options object) if present
		const strings = args.filter(arg => typeof arg === 'string');
		return strings.join('');
	});

	Handlebars.registerHelper("numLoop", function (num, options) {
		let ret = "";

		for (let i = 0, j = num; i < j; i++) {
			ret = ret + options.fn(i);
		}

		return ret;
	});

	Handlebars.registerHelper("numFromLoop", function (from, num, options) {
		let ret = "";

		for (let i = from; i <= num; i++) {
			ret = ret + options.fn(i);
		}

		return ret;
	});

	Handlebars.registerHelper("numDownToLoop", function (from, num, options) {
		let ret = "";

		for (let i = from; i >= num; i--) {
			ret = ret + options.fn(i);
		}

		return ret;
	});

	Handlebars.registerHelper('eqAny', function () {
		for(let i = 1; i < arguments.length; i++) {
		  	if(arguments[0] === arguments[i]) {
				return true;
		  	}
		}
		return false;
	});

	Handlebars.registerHelper('neAny', function () {
		for(let i = 1; i < arguments.length; i++) {
		  	if(arguments[0] === arguments[i]) {
				return false;
		  	}
		}
		return true;
	});

	Handlebars.registerHelper('eqAnyNot', function () {
		let found = false;

		for(let i = 1; i < arguments.length; i++) {
		  	if(arguments[0] === arguments[i]) {
				found = true;
		  	}
		}
		
		return !found;
	});

	Handlebars.registerHelper('le', function( a, b ){
		var next =  arguments[arguments.length-1];
		return (a <= b) ? next.fn(this) : next.inverse(this);
	});

	Handlebars.registerHelper("shorten", function (text, i) {
		if (text == undefined) {
			return "";
		}

		let result = text;

		if (text.length > i) {
			if (text.length > i + 3) {
				result = text.substring(0, i) + "...";
			}
		}

		return result;
	});

	Handlebars.registerHelper('SvgHtml', (icon, dice, sheettype, options) => {
		let value = dice.value;
		let color = dice.color;

		if ((options != "") && (options != undefined)) {
			sheettype = options;
		}

		if (value == 10) {
			value = 0;
		}

		if (sheettype === undefined) {
			sheettype = "mortal";
		}
		if (sheettype === "Changing Breed") {
			sheettype = "werewolf";
		}

		// Map color prefixes to correct sheettype for icon lookup
		if (color === "brown_") {
			sheettype = "werewolf";
		}
		else if (color === "blue_") {
			// blue_ can be changeling or mortal, use sheettype if available
			if (sheettype !== "changeling" && sheettype !== "mortal") {
				sheettype = "changeling"; // default to changeling for blue_
			}
		}
		else if (color === "purple_") {
			sheettype = "mage";
		}
		else if (color === "red_") {
			sheettype = "vampire";
		}
		else if (color === "death_") {
			sheettype = "wraith";
		}
		else if (color === "orange_") {
			sheettype = "hunter"; // hunter and demon use same icons
		}
		else if (color === "yellow_") {
			sheettype = "mummy";
		}

		if (color == "black_") {
			return encodeURIComponent(game.worldofdarkness.icons["black"][icon+value]);
		}
		else {
			return encodeURIComponent(game.worldofdarkness.icons[sheettype.toLowerCase()][icon+value]);
		}		
	});

	/**
	 * Returns the remainder after dividing value by mod.
	 * Useful for creating repeating patterns in loops (e.g., every nth item).
	 * @param {number} value - The number to divide
	 * @param {number} mod - The divisor
	 * @return {number} - The remainder (value % mod)
	 */
	Handlebars.registerHelper("mod", function (value, mod) {
		return value % mod;
	});

	Handlebars.registerHelper("getEra", function (actor) {
		let era = actor.system.settings.era;

		if (era ==  CONFIG.worldofdarkness.era.modern) {
			return "modern";
		}
		else if (era ==  CONFIG.worldofdarkness.era.victorian) {
			return "victorian";
		}
		else if (era ==  CONFIG.worldofdarkness.era.darkages) {
			return "darkages";
		}

		return "modern";
	});

	Handlebars.registerHelper("getVariant", function (actor) {
		let variant = actor.system.settings.variant;

		if ((actor.type != CONFIG.worldofdarkness.sheettype.mortal) && (actor.type != CONFIG.worldofdarkness.sheettype.changingbreed) && (actor.type != CONFIG.worldofdarkness.sheettype.changeling) && (actor.type != CONFIG.worldofdarkness.sheettype.creature)) {
			return "variantSelected";
		}
		else if (variant == undefined) {
			return "variantUnselected";
		}
		else if (variant == "") {
			return "variantUnselected";
		}
		else {
			return "variantSelected";
		}
	});	

	Handlebars.registerHelper("getVariantName", function (type, variant) {
		return CONFIG.worldofdarkness.variant[type][variant];
	});

	Handlebars.registerHelper("getBonusName", function (type) {
		return game.i18n.localize(CONFIG.worldofdarkness.bonus[type]);
	});	

	Handlebars.registerHelper("lookupListData", function (listData, listname, value) {
		if (value === "") {
			return value;
		}

		const entry = listData?.[listname];
		if (entry == null) {
			return value;
		}

		// v2 / sphere-style lists: array of { value, label }
		if (Array.isArray(entry)) {
			let returnvalue = game.i18n.localize(entry.find((i) => i.value === value)?.label ?? "");
			if (returnvalue === "" && value !== "") {
				return value;
			}
			return returnvalue;
		}

		// Werewolf / Fera `selectOptions` option maps: { "": placeholder, [valueKey]: localizedLabel, ... }
		if (typeof entry === "object") {
			const mapped = entry[value];
			if (mapped !== undefined && mapped !== null && mapped !== "") {
				return mapped;
			}
		}

		return value !== "" ? value : "";
	});	

	/* get advantages box mainly used on Core (application v1) */
	Handlebars.registerHelper("getGetStatArea", function (actor, stat, statname, isrollable, ispermanent, istemporary, showbanner = true) {
		let html = "";
		let permanent_html = "";
		let temporary_html = "";
		let stat_headline_text = game.i18n.localize(`wod.advantages.${statname}`);
		let rollable = "";
		let splat = CONFIG.worldofdarkness.sheettype.mortal;
		let splat_temporary = CONFIG.worldofdarkness.sheettype.mortal;
		let path = "advantages";

		if (isrollable) {
			rollable = " vrollable";
		}

		// vampire path
		if (statname == "path") {
			if (stat.label == "custom") {
				stat_headline_text = stat.custom;
			}
			else {
				stat_headline_text = game.i18n.localize(stat.label);
			}
		}

		// wraith corpus
		if (statname == "corpus") {
			splat_temporary = CONFIG.worldofdarkness.sheettype.wraith;
		}

		// wereweolf and shifter renown
		if ((statname == "glory") || (statname == "honor") || (statname == "wisdom")) {
			path = "renown";

			splat = CONFIG.worldofdarkness.sheettype.werewolf;
			if (actor.type == CONFIG.worldofdarkness.sheettype.werewolf) {
				stat_headline_text = game.i18n.localize(actor.GetShifterRenownName(actor.system.tribe, statname));
			}
			else {
				stat_headline_text = game.i18n.localize(actor.GetShifterRenownName(actor.system.changingbreed, statname));
			}
		}		

		if (showbanner) {
			html += `<div class="sheet-headline sheet-banner-small splatFont ${rollable}" data-type="${splat}" data-key="${statname}" data-noability="true"><span class="sheet-banner-text">${stat_headline_text}</span></div>`;	
		}
		else {
			html += `<div class="sheet-headline splatFont ${rollable}" data-type="${splat}" data-key="${statname}" data-noability="true"><span class="sheet-banner-text">${stat_headline_text}</span></div>`;
		}
		

		if (ispermanent) {
			let header = `<div class="sheet-boxcontainer ${statname}"><div class="resource-value permValueRow" data-value="${stat.permanent}" data-name="${path}.${statname}.permanent">`;
			let footer = `</div></div>`;

			for (let value = 0; value <= stat.max - 1; value++) {
				if ((actor.type == CONFIG.worldofdarkness.sheettype.changeling) && (statname == "willpower")) {
					let imbalance = "";
					let imbalance_title_text = "";

					let imbalanceValue = stat.permanent - stat.imbalance;

					if ((value >= imbalanceValue) && (value < stat.permanent)) {
						imbalance = `imbalance`;
						imbalance_title_text = game.i18n.localize(`wod.advantages.imbalance`);
					}

					permanent_html += `<span class="resource-value-step ${imbalance}" title="${imbalance_title_text}" data-type="${splat}" data-key="${statname}" data-index="${value}"></span>`;
				}
				else {
					permanent_html += `<span class="resource-value-step" data-type="${splat}" data-key="${statname}" data-index="${value}"></span>`;
				}
			}
					
			permanent_html = header + permanent_html + footer;
		}		

		if (istemporary) {
			let header = `<div class="sheet-boxcontainer"><div class="resource-counter tempSquareRow" data-value="${stat.temporary}" data-name="${path}.${statname}.temporary">`;
			let footer = `</div></div>`;

			for (let value = 0; value <= stat.max - 1; value++) {				
				let mark = "";

				if ((splat_temporary === CONFIG.worldofdarkness.sheettype.wraith) && (stat.label === "wod.advantages.corpus")) {
					if (stat.temporary > value) {
						mark = "/";
					}

					if (actor.system?.listdata?.health[value] !== undefined) {
						mark = actor.system.listdata.health[value].status;
					}					
				}
				else {
					if (stat.temporary > value) {
						mark = "x";
					}
				}				

				temporary_html += `<span class="resource-value-step" data-type="${splat_temporary}" data-key="${statname}" data-index="${value}" data-state="${mark}"></span>`;
			}			

			temporary_html = header + temporary_html + footer;
		}
		
		html += permanent_html + temporary_html;

		return html;
	});

	/* get advantages box mainly used on Core (application v2) */
	Handlebars.registerHelper("getGetStatArea_v2", function (actor, stat, showbanner = true) {

		const statname = stat.system.label;
		const statid = stat.system.id;
		const isrollable = stat.system.settings.useroll;
		const ispermanent = stat.system.settings.usepermanent;
		const istemporary = stat.system.settings.usetemporary;

		let html = "";
		let permanent_html = "";
		let temporary_html = "";
		let stat_headline_text = game.i18n.localize(statname);
		let rollable = "";
		let rollaction = "";
		let splat = CONFIG.worldofdarkness.sheettype.mortal;	
		let splat_temporary = CONFIG.worldofdarkness.sheettype.mortal;	

		let rankname = "";

		if (isrollable) {
			rollable = " vrollable";
			rollaction = `data-action="rollDice"`;
		}

		// wraith corpus
		if (statid == "corpus") {
			splat_temporary = CONFIG.worldofdarkness.sheettype.wraith;
		}

		// wereweolf and shifter renown
		if (stat.system.group == "renown") {
			splat = CONFIG.worldofdarkness.sheettype.werewolf;
			stat_headline_text = game.i18n.localize(statname);

			if (stat.system.id == "rank") {
				rankname = `<span class="splatFont">${actor.GetShifterRank()}</span>`;
			}			
		}

		if (showbanner) {
			html += `<div class="sheet-headline sheet-banner-small splatFont ${rollable}" data-type="${splat}" data-key="${statid}" data-noability="true" ${rollaction}><span class="sheet-banner-text">${stat_headline_text}</span></div>`;	
		}
		else {
			html += `<div class="sheet-headline splatFont ${rollable}" data-type="${splat}" data-key="${statname}" data-noability="true" ${rollaction}><span class="sheet-banner-text">${stat_headline_text}</span></div>`;
		}		

		if (ispermanent) {
			let header = `<div class="sheet-boxcontainer ${statid}"><div class="resource-value permValueRow" data-itemid="${stat._id}" data-key="${statid}" data-value="${stat.system.permanent}" data-name="system.permanent">`;
			let footer = `</div></div>`;

			

			for (let value = 0; value <= stat.system.max - 1; value++) {
				if ((actor.system.settings.splat == CONFIG.worldofdarkness.splat.changeling) && (statid == "willpower")) {
					let imbalance = "";
					let imbalance_title_text = "";

					let imbalanceValue = stat.system.permanent - stat.system.imbalance;

					if ((value >= imbalanceValue) && (value < stat.system.permanent)) {
						imbalance = `imbalance`;
						imbalance_title_text = game.i18n.localize(`wod.advantages.imbalance`);
					}

					permanent_html += `<span class="resource-value-step ${imbalance}" title="${imbalance_title_text}" data-itemid="${stat._id}" data-action="editDot" data-type="${splat}" data-index="${value}"></span>`;
				}
				else {
					permanent_html += `<span class="resource-value-step" data-action="editDot" data-type="${splat}" data-index="${value}"></span>`;
				}
			}
					
			permanent_html = header + permanent_html + rankname + footer;
		}		

		if (istemporary) {
			const isCorpus = (statid === "corpus");
			const corpusPermanent = isCorpus ? getCorpusPermanent(actor) : 0;
			// A capacity bonus adds boxes on a row of their own, or blocks the last ones.
			const bonus = temporaryCap(actor, stat.system) === undefined ? 0 : capacityBonus(actor, statid);
			const cap = bonus === 0 ? undefined : temporaryCap(actor, stat.system);
			// With a bonus, a pool with a permanent rating shows that many boxes before the extra row.
			const baseCount = (cap !== undefined) && ispermanent ? Number(stat.system.permanent) : stat.system.max;
			const boxCount = isCorpus ? corpusPermanent : Math.max(baseCount, cap ?? 0);
			const temporary = Math.min(stat.system.temporary, cap ?? stat.system.temporary);
			const corpusStates = isCorpus ? getCorpusDamageStates(actor) : null;

			let header = `<div class="sheet-boxcontainer"><div class="resource-counter tempSquareRow${isCorpus ? " health" : ""}" data-itemid="${stat._id}" data-key="${statid}" data-value="${stat.system.temporary}" data-name="system.temporary">`;
			let footer = `</div></div>`;

			for (let value = 0; value < boxCount; value++) {
				let mark = "";
				let action = "editDot";

				if (isCorpus) {
					mark = corpusStates[value] || "";
					action = "editHealth";
				}
				else if (temporary > value) {
					mark = "x";
				}

				if ((cap !== undefined) && (value === baseCount)) {
					temporary_html += `<div class="capacity-extra-row">`;
				}

				if ((cap !== undefined) && (value >= cap)) {
					temporary_html += `<span class="resource-value-step capacity-blocked" data-index="${value}" data-state=""></span>`;
					continue;
				}

				temporary_html += `<span class="resource-value-step${isCorpus ? " healthBox" : ""}${(cap !== undefined) && (value >= baseCount) ? " capacity-extra" : ""}" data-action="${action}" data-type="${splat_temporary}" data-index="${value}" data-state="${mark}"></span>`;
			}			

			if ((cap !== undefined) && (boxCount > baseCount)) {
				temporary_html += `</div>`;
			}

			temporary_html = header + temporary_html + footer;

			if (cap !== undefined) {
				temporary_html += `<div class="information-area centerText">${temporary}/${cap} (${baseCount} ${bonus > 0 ? "+" : "−"}${Math.abs(bonus)})</div>`;
			}
		}
		
		html += permanent_html + temporary_html;

		return html;
	});

	Handlebars.registerHelper("getMainPowerList", function (actor, powertype) {
		const items = (actor?.items || []).filter(item => item.type === "Power" && item.system.type === powertype);
		items.sort((a, b) => a.name.localeCompare(b.name));
		
		return items;
	});

	Handlebars.registerHelper("getUnsortedMainPowerList", function (actor, powertype) {
		const items = (actor?.items || []).filter(item => item.type === "Power" && item.system.type === powertype && item?.system?.parentid === "");
		items.sort((a, b) => a.name.localeCompare(b.name));
		
		return items;
	});

	Handlebars.registerHelper("couintUnsortedMainPowerList", function (actor, powertype) {
		const items = (actor?.items || []).filter(item => item.type === "Power" && item.system.type === powertype && item?.system?.parentid === "");
		items.sort((a, b) => a.name.localeCompare(b.name));
		
		return items.length;
	});

	Handlebars.registerHelper("getPowerList", function (actor, mainpowerId) {
		const items = (actor?.items || []).filter(item => item.type === "Power" && item.system.parentid === mainpowerId);
		items.sort((a, b) => {
			const levelComparison = a.system.level - b.system.level;
			if (levelComparison !== 0) return levelComparison;
			return a.name.localeCompare(b.name);
		});
		
		return items;
	});

	/* exalted */
	/**
	 * @deprecated Legacy Actor only - Used only by legacy Exalted actor sheets
	 */
	Handlebars.registerHelper("getExaltedCharmTypes", function (actor, categoryname, powertype) {
		const items = (actor?.items || []).filter(item => item.type === "Power" && item.system.type === powertype);

		if (Array.isArray(items)) {
			const uniqueVariants = [
				...new Set(
				items
					.map(item => {
						return item.system?.[categoryname] !== undefined ? item.system[categoryname] : null;
					})
					.filter(value => value !== null) // Ta bort null-värden som inte finns
				)
			];

			return uniqueVariants;
		}
	});

	/**
	 * @deprecated Legacy Actor only - Used only by legacy Exalted actor sheets
	 */
	Handlebars.registerHelper("getExaltedCharm", function (actor, categoryname, unique) {
		let charms = [];
		charms = actor?.items.filter(item => item.system?.[categoryname] === unique);

		return charms;		
	});

	/* Get the tooltip graphics */
	/**
	 * @deprecated Legacy Actor only - Used only by legacy actor sheets. PC Actor uses getToolTip_v2 instead.
	 */
	Handlebars.registerHelper("getToolTip", function (description, detail, bonuses, actor) {
		let listhtml = "";
		let descriptionhtml = "";
				
		if (description != "") {
			descriptionhtml = `<h3>${game.i18n.localize("wod.labels.description")}</h3> ${description}`;
		}

		let detailshtml = "";

		const meaningfulBonuses = getMeaningfulBonuses(bonuses);

		if ((detail != "") || (meaningfulBonuses.length > 0)) {
			detailshtml = `<h3>${game.i18n.localize("wod.labels.power.system")}</h3> ${detail}`;

			if (meaningfulBonuses.length > 0) {
				detailshtml += "<table><tr><td>"+game.i18n.localize("wod.labels.type")+"</td><td>"+game.i18n.localize("wod.effects.area")+"</td><td>"+game.i18n.localize("wod.labels.modifier")+"</td><tr>";
				for (const bonus of meaningfulBonuses) {
					detailshtml += "<tr><td>" + game.i18n.localize(CONFIG.worldofdarkness.bonus[bonus.type]) + "</td><td>" + game.i18n.localize(getAbility(actor, game.i18n.localize(getAttributes(bonus.settingtype)))) + "</td><td>" + displayBonusValue(bonus) + "</td></tr>";
				}
				detailshtml += "</table>";
			}			
		}

		if ((descriptionhtml != "") || (detailshtml != "")) {
			let description = descriptionhtml + detailshtml;

			listhtml = `
				<div class="pointer tooltip">
					<i class="icon fa-solid fa-memo"></i>
					<span class="tooltiptext">${description}</span>
				</div>`;
		}

		return listhtml;
	});

	Handlebars.registerHelper("showToolTip", function (item) {
		let description = item?.system?.description;

		if (description === undefined) {
			description = "";
		}
		else {
			description = description.trim();
		}

		let details = item?.system?.details;

		if (details === undefined) {
			details = "";
		}
		else {
			details = details.trim();
		}		

		if(item?.type === "Rote") return true;
		if (getMeaningfulBonuses(item?.system?.bonuslist).length > 0) return true;
		if (description !== "") return true;
		if (details !== "") return true;	

		return false;
	});

	Handlebars.registerHelper("getToolTip_v2", function (description, detail, bonuses, actor, item) {
		let descriptionhtml = "";
				
		if (description != "") {
			descriptionhtml = `<div class="headlineList">${game.i18n.localize("wod.labels.description")}</div><div class="tooltipText">${description}</div>`;
		}

		let detailshtml = "";
		const meaningfulBonuses = getMeaningfulBonuses(bonuses);

		if ((detail !== "") || (meaningfulBonuses.length > 0)) {
			detailshtml = `<div class="headlineList">${game.i18n.localize("wod.labels.power.system")}</div><div class="tooltipText">${detail}</div>`;

			if (meaningfulBonuses.length > 0) {
				detailshtml += `<div class="headlineRow description-itemlist">
									<div class="width-namebox">${game.i18n.localize("wod.labels.type")}</div>
									<div class="width-namebox">${game.i18n.localize("wod.effects.area")}</div>
									<div class="width-valuebox">${game.i18n.localize("wod.labels.modifier")}</div>
								</div>`;
				for (const bonus of meaningfulBonuses) {
					const target = bonus.type === "sphere_buff"
                        ? Handlebars.escapeExpression(sphereTargetLabel(actor, bonus.settingtype))
                        : bonus.type === ADVANTAGE_DICE_BUFF
						? Handlebars.escapeExpression(advantageTargetLabel(actor, bonus.settingtype))
						: bonus.type === ADVANTAGE_MAX_BUFF
						? Handlebars.escapeExpression(capacityTargetLabel(actor, bonus.settingtype))
						: game.i18n.localize(getAbility(actor, game.i18n.localize(getAttributes(bonus.settingtype))));
					detailshtml += `<div class="item-row-area description-itemlist">
										<div class="width-namebox tooltipText">${game.i18n.localize(CONFIG.worldofdarkness.bonus[bonus.type])}</div>
										<div class="width-namebox tooltipText">${target}</div>
										<div class="width-valuebox tooltipText">${displayBonusValue(bonus)}</div>
									</div>`;
				}
			}			
		}

		if ((item?.type === "Rote") && (actor?.type === "PC")) {
			let spheredescription = "";
			
			if (item.system.correspondence > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "correspondence")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.correspondence})</div>`;
				}				
			}
			if (item.system.entropy > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "entropy")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.entropy})</div>`;
				}
			}
			if (item.system.forces > 0) {		
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "forces")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.forces})</div>`;
				}
			}
			if (item.system.life > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "life")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.life})</div>`;
				}
			}
			if (item.system.matter > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "matter")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.matter})</div>`;
				}
			}
			if (item.system.mind > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "mind")[0];
				
				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.mind})</div>`;
				}
			}
			if (item.system.prime > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "prime")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.prime})</div>`;
				}
			}
			if (item.system.spirit > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "spirit")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.spirit})</div>`;
				}
			}
			if (item.system.time > 0) {
				const sphere = actor.items.filter(item => item.type === "Sphere" && item.system.id === "time")[0];

				if (sphere) {
					spheredescription += `<div>${game.i18n.localize(sphere.system.label)} (${item.system.time})</div>`;
				}
			}

			descriptionhtml += spheredescription;
		}

		return descriptionhtml + detailshtml;
	});

	Handlebars.registerHelper("getConnectedItemList", function (actor, type, variant, parentid) {
		let list = [];
		let items = (actor.items.filter(i => i.type === type && i.system.type === variant && i.system.parentid === parentid));

		if (items != undefined) {
			return items;
		}

		return list;
	});

	/* TRUE / FALSE if a list is empty */
	Handlebars.registerHelper("listNotEmpty", function (list) {
		return list.length > 0;
	});

	Handlebars.registerHelper("powerTraitLabel", function (item, actor, slot, fallback) {
		const trait = item.system[slot];
		// Checked first, because a hidden Advantage also counts as missing.
		if (isMissingTrait(actor, trait)) return missingTraitLabel(trait, item.system.game);
		return virtueLabel(actor, trait, slot, item.system.type) ?? getPCAdvantageLabel(actor, trait) ?? game.i18n.localize(fallback);
	});

	/* TRUE if a Power has a compendium source that power-sync can update it from */
	Handlebars.registerHelper("powerSyncSource", function (item) {
		return Boolean(getPowerSourceUuid(item));
	});

	Handlebars.registerHelper("getAttributes", function (attribute) {
		return getAttributes(attribute);
	});

	Handlebars.registerHelper("getSecondaryAbility", function (ability, actor, id) {
		let abilityName = game.i18n.localize("wod.labels.power.noabilityselected");

		if ((ability == "custom") && (id != "") ) {
			const item = actor.getEmbeddedDocument("Item", id);

			if (item !== undefined) {
				abilityName = item.system.label;
			}
		}

		return abilityName;
	});

	/* get all bonuses */
	Handlebars.registerHelper("getBonuses", function (actor, type, sort) {
		let bonuslist = [];

		if (type != "") {
			return BonusHelper.GetAllAttributeBonus(actor, bonuslist, type);
		}

		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "attribute_diff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "attribute_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "attribute_dice_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "attribute_auto_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "attribute_fixed_value");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "ability_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "ability_diff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "soak_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "soak_diff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "health_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "initiative_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "movement_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "attack_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "attack_diff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "frenzy_buff");
		bonuslist = BonusHelper.GetAllAttributeBonus(actor, bonuslist, "frenzy_diff");
		
		return bonuslist;
	});

	Handlebars.registerHelper("getItems", function (actor) {
		return ItemHelper.GetAllItems(actor);
	});

	Handlebars.registerHelper("getItemType", function (actor, itemtype, itemcategory) {
		return ItemHelper.GetItemType(actor, itemtype, itemcategory);
	});

	Handlebars.registerHelper("getNotes", function (actor, type, category) {
		if (type == "" || type == undefined || typeof type === "object") {
			return ItemHelper.GetAllNotes(actor);
		}
		else {
			return ItemHelper.GetItemType(actor, type, category);
		}		
	});

	Handlebars.registerHelper("getEarnedExperience", function (actor) {
		return ItemHelper.GetEarnedExperience(actor);
	});

	Handlebars.registerHelper("getSpendExperience", function (actor) {
		return ItemHelper.GetSpendExperience(actor);
	});

	Handlebars.registerHelper("getTotalExperience", function (actor, type) {
		const earnedExp = ItemHelper.GetEarnedExperience(actor);
		const spendExp = ItemHelper.GetSpendExperience(actor);		

		if (type == "total") {
			let earned = 0;
			let spent = 0;
			earnedExp.forEach(item => 
				earned += parseInt(item.system.amount));
			spendExp.forEach((item) => {
				if (item.system.isspent) {
					spent += parseInt(item.system.amount);
				}
			});

			return earned - spent;
		}
		if (type == "earned") {
			let earned = 0;
			earnedExp.forEach(item => earned += parseInt(item.system.amount));
			return earned;
		}
		if (type == "spent") {
			let spent = 0;
			spendExp.forEach((item) => {
				if (item.system.isspent) {
					spent += parseInt(item.system.amount);
				}
			});
			return spent;
			
		}
	});

	Handlebars.registerHelper("getAbility", function (ability, actor) {	
		
		if (ability == "") {
			return "";
		}

		if (actor != undefined) {
			if (actor.system.abilities[ability] != undefined) {
				if ((actor.system.abilities[ability].altlabel != "") && (actor.system.abilities[ability].altlabel != undefined)) {
					return actor.system.abilities[ability].altlabel;
				}
			}			
		}

		for (const i in CONFIG.worldofdarkness.talents) {
			if (i == ability) {
				return CONFIG.worldofdarkness.talents[i];
			}
		}

		for (const i in CONFIG.worldofdarkness.skills) {
			if (i == ability) {
				return CONFIG.worldofdarkness.skills[i];
			}
		}

		for (const i in CONFIG.worldofdarkness.knowledges) {
			if (i == ability) {
				return CONFIG.worldofdarkness.knowledges[i];
			}
		}	

		for (const i in CONFIG.worldofdarkness.advantages) {
			if (i == ability) {
				return CONFIG.worldofdarkness.advantages[i];
			}
		}

		// attribute then?
		let list;

		if (CONFIG.worldofdarkness.attributeSettings == "5th") {
			list = CONFIG.worldofdarkness.attributes;
		}
		else if (CONFIG.worldofdarkness.attributeSettings == "20th") {
			list = CONFIG.worldofdarkness.attributes20;
		}
		
		for (const i in list) {
			if (i == ability) {
				return list[i];
			}
		}

		for (const i in CONFIG.worldofdarkness.advantages) {
			if (i == ability) {
				return CONFIG.worldofdarkness.advantages[i];
			}
		}

		return ability;
	});

	Handlebars.registerHelper("getAbilityLabel", function (ability) {
		if ((ability.altlabel == "") || (ability.altlabel == undefined)) {
			return game.i18n.localize(ability.label);
		}
		
		return ability.altlabel;
	});

	Handlebars.registerHelper("topAttributes", function (attribute) {
		var list = ["strength","charisma","perception"];

		if (CONFIG.worldofdarkness.attributeSettings == "5th") {
			list = ["strength","charisma","intelligence"];
		}
		
		if (list.includes(attribute)) {
			return true;
		}
		else {
			return false;
		}
	});

	Handlebars.registerHelper("bottenAttributes", function (attribute) {
		var list = ["stamina","appearance","wits"];

		if (CONFIG.worldofdarkness.attributeSettings == "5th") {
			list = ["stamina","composure","resolve"];
		}
		
		if (list.includes(attribute)) {
			return true;
		}
		else {
			return false;
		}
	});

	Handlebars.registerHelper("showAbility", function (ability, abilityType, actor) {
		const sheetType = actor.type;
		const variant = actor.system.settings.variant;

		if (ability == "research") {
			if (((sheetType == CONFIG.worldofdarkness.sheettype.hunter)||(sheetType == CONFIG.worldofdarkness.sheettype.demon)) && 
					((sheetType == CONFIG.worldofdarkness.sheettype.mortal) && (variant == 'sorcerer')) &&
					(abilityType == "skills")) {
				return false;
			}
			else if (((sheetType == CONFIG.worldofdarkness.sheettype.hunter)||(sheetType == CONFIG.worldofdarkness.sheettype.demon)||(sheetType == CONFIG.worldofdarkness.sheettype.mummy)) && 
					((sheetType == CONFIG.worldofdarkness.sheettype.mortal) && (variant == 'sorcerer')) &&
					(abilityType == "knowledges")) {
				return true;
			}
			else if (abilityType == "skills") {
				return true;
			}
			else if (abilityType == "knowledges") {
				return false;
			}
		}
		if (ability == "technology") {
			if (((sheetType == CONFIG.worldofdarkness.sheettype.hunter)||(sheetType == CONFIG.worldofdarkness.sheettype.mage)||(sheetType == CONFIG.worldofdarkness.sheettype.demon)||(sheetType == CONFIG.worldofdarkness.sheettype.mummy)||
					((sheetType == CONFIG.worldofdarkness.sheettype.mortal) && ((variant == 'orpheus') || (variant == 'sorcerer'))) && 
					(abilityType == "skills"))) {
				return true;
			}
			else if (((sheetType == CONFIG.worldofdarkness.sheettype.hunter)||(sheetType == CONFIG.worldofdarkness.sheettype.mage)||(sheetType == CONFIG.worldofdarkness.sheettype.demon)||(sheetType == CONFIG.worldofdarkness.sheettype.mummy)||
					((sheetType == CONFIG.worldofdarkness.sheettype.mortal) && ((variant == 'orpheus') || (variant == 'sorcerer'))) && 
					(abilityType == "knowledges"))) {
				return false;
			}
			else if (abilityType == "skills") {
				return false;
			}
			else if (abilityType == "knowledges") {
				return true;
			}
		}

		return true;
	}); 

	Handlebars.registerHelper("getAbilityAttribute" , function (actor, ability, attribute) {
		let value = "";

		if (actor.system.abilities == undefined) {
			return value;
		}

		if (attribute == "label") {
			value = game.i18n.localize(actor.system.abilities[ability][attribute]);
		}
		if (attribute == "altlabel") {
			value = actor.system.abilities[ability][attribute];
		}
		if (attribute == "isvisible") {
			value = actor.system.abilities[ability][attribute];
		}		 

		return value;
	});

	Handlebars.registerHelper("specialityText", value => value?.trim());

	// Check if an ability should show the speciality icon (application_v1)
	Handlebars.registerHelper("hasSpeciality" , function (ability, type) {
		try {
			if (!ability) {
				return false;
			}

			// opens in dialog to edit speciality
			if (ability.typeform == "attribute") {
				return true;
			}

			const specialityLevel = getSpecialityLevel();

			if (ability.type === "Ability") {
				const value = Number(ability.system?.value) || 0;

				if (value >= specialityLevel) {
					return true;
				}

				return (value >= 1) && (ability.system?.settings?.alwaysspeciality === true);
			}

			// legacy
			const value = Number(ability.value) || 0;

			if (value >= specialityLevel) {
				return true;
			}
			if (value < 1) {
				return false;
			}

			// without a type argument, type is the Handlebars options object
			const lists = CONFIG.worldofdarkness?.alwaysspeciality ?? {};
			const key = (typeof type === "string") ? type.toLowerCase() : "";
			const list = lists[key] ?? lists.vampire ?? [];

			return list.includes(ability.id ?? ability._id);
		}
		catch (err) {
			console.warn("WoD | hasSpeciality failed", err);
			return false;
		}
	});

	Handlebars.registerHelper("getSpecialityIcon" , function (ability) {
		try {
			const value = Number(ability?.system?.value) || 0;
			const alwaysSpeciality = (value >= 1) && (ability?.system?.settings?.alwaysspeciality === true);

			if ((value < getSpecialityLevel()) && !alwaysSpeciality) {
				return "";
			}

			return (ability?.system?.speciality ?? "") !== "" ? 'item-notice' : 'item-warning';
		}
		catch (err) {
			console.warn("WoD | getSpecialityIcon failed", err);
			return "";
		}
	});

	/**
	 * @deprecated Legacy Actor only - Used only by legacy Werewolf and Changing Breed actor sheets
	 */
	Handlebars.registerHelper("shifterHasForm", function (actor, form) {
		if (actor.system.shapes[form].isactive) {
			return true;
		}
		else {
			return false;
		}
	});
	
	/**
	 * @deprecated Legacy Actor only - Used only by legacy Werewolf and Changing Breed actor sheets
	 */
	Handlebars.registerHelper("getShifterRank", function (actor) {
		return actor.GetShifterRank();
	});

	/**
	 * Fetches the total bonus a shifter have on the sheet and return the value
	 * @param actor 		- the actor in itself
	 * @param form			- the form you wish to fetch value from (homid, glabro, crinos, hispo, lupus)
	 * @param attribute		- the attribute searched for
	 * @param istext		- TRUE / FALSE if the return is to be a STRING or integer
	 * @return {Promise}
	 * @deprecated Legacy Actor only - Used only by legacy Werewolf and Changing Breed actor sheets
	 */
	Handlebars.registerHelper("getShifterAttrbuteBonus", function (actor, form, attribute, istext) {
		const type = "Bonus";

		let items = (actor.items.filter(i => i.type === type && i.system.parentid === form && i.system.settingtype === attribute));

		if (items.length == 0) {
			return "0";
		}

		if (istext) {
			if (items[0].system.value > 0) {
				return "+" + items[0].system.value;
			}
		}
		
		return items[0].system.value;
	});

	/**
	 * Gets all attribute bonuses from shapeform item's bonuslist, sorted by type (attribute_buff first, then attribute_diff)
	 * @param shapeformItem - the shapeform item
	 * @return {Array} - array of bonus objects sorted by type
	 */
	Handlebars.registerHelper("getShapeformAttributeBonuses", function (shapeformItem) {
		const bonuslist = BonusHelper.asBonuslist(shapeformItem?.system?.bonuslist);
		if (bonuslist.length === 0) {
			return [];
		}

		// Filter for attribute bonuses only (attribute_buff and attribute_diff)
		const attributeBonuses = bonuslist.filter(b => 
			b.type === "attribute_buff" || b.type === "attribute_diff" || b.type === "attribute_fixed_value"
		);

		// Sort: attribute_buff first, then attribute_diff
		attributeBonuses.sort((a, b) => {
			// attribute_buff comes before attribute_diff
			if (a.type === "attribute_buff" && b.type === "attribute_diff") {
				return -1;
			}
			if (a.type === "attribute_diff" && b.type === "attribute_buff") {
				return 1;
			}
			// Within same type, sort alphabetically by settingtype
			return a.settingtype.localeCompare(b.settingtype);
		});

		return attributeBonuses;
	});

	/**
	 * Gets attribute short name localization key from attribute name (e.g. "strength" -> "wod.attributes.short.str")
	 * @param attributeName - the attribute name (e.g. "strength", "dexterity")
	 * @return {String} - the full localization key (e.g. "wod.attributes.short.str") or full attribute name if no mapping
	 */
	/**
	 * Label for a bonus target in a bonus list: the localization key of an Attribute category, otherwise the stored value.
	 * @param settingtype - the settingtype stored on the bonus
	 * @return {String}
	 */
	Handlebars.registerHelper("advantageTargetLabel", advantageTargetLabel);
	Handlebars.registerHelper("capacityTargetLabel", capacityTargetLabel);
	Handlebars.registerHelper("sphereTargetLabel", sphereTargetLabel);
	Handlebars.registerHelper("sphereRatingHint", sphereRatingHint);
	Handlebars.registerHelper("bonusSettingLabel", function (settingtype) {
		return CONFIG.worldofdarkness.attributeCategoryBonus?.[settingtype]?.label ?? settingtype;
	});

	/** The translated target of a bonuslist entry, shown in the Section column of an item's bonus list. */
	Handlebars.registerHelper("bonusSectionLabel", function (actor, bonus) {
		const type = bonus?.type ?? "";
		const setting = bonus?.settingtype ?? "";
		const config = CONFIG.worldofdarkness;
		const localize = key => key ? game.i18n.localize(key) : "";

		if (setting === BonusHelper.WEAPON_LOCAL_SETTING) {
			return localize(bonus.isactive ? "wod.labels.bonus.defaulton" : "wod.labels.bonus.defaultoff");
		}
		// An empty soak type counts for all damage.
		if (type === "soak_buff") return localize(`wod.health.${setting || "all"}`);
		if (!setting) return "";
		if (type === ADVANTAGE_DICE_BUFF) return advantageTargetLabel(actor, setting);
		if (type === ADVANTAGE_MAX_BUFF) return capacityTargetLabel(actor, setting);
		if (type === "sphere_buff") return sphereTargetLabel(actor, setting);
		if (type === "health_buff") return localize(`wod.health.${setting}`);
		if (type === "movement_buff") return localize(`wod.combat.movement.${setting}`);
		if (type.startsWith("ability_")) {
			return localize(config.talents?.[setting] ?? config.skills?.[setting] ?? config.knowledges?.[setting] ?? setting);
		}
		if (type.startsWith("attribute_")) {
			return localize(config.attributeCategoryBonus?.[setting]?.label
				?? config.attributeslist?.[setting] ?? config.attributes20list?.[setting] ?? setting);
		}
		if (type.startsWith("attack_")) return localize(setting);
		// Other bonus types have no target; a value left over from an earlier type is not shown.
		return "";
	});

	/** The activation of a bonuslist entry, or "" when it is the default for the item. */
	Handlebars.registerHelper("bonusActivationLabel", function (item, bonus) {
		// A weapon's own bonus is ticked in the attack dialog instead.
		if (bonus?.settingtype === BonusHelper.WEAPON_LOCAL_SETTING) return "";

		const mainpower = isMainPower(item);
		const activation = bonusActivation(bonus, item);
		if (activation === (mainpower ? "always" : "")) return "";

		const keys = { always: "alwaysactive", inactive: "inactiveonly", item: "activationitem" };
		return keys[activation] ? game.i18n.localize(`wod.labels.bonus.${keys[activation]}`) : "";
	});

	Handlebars.registerHelper("getAttributeShortKey", function (attributeName) {
		const shortNameMap = {
			"strength": "wod.attributes.short.str",
			"dexterity": "wod.attributes.short.dex",
			"stamina": "wod.attributes.short.sta",
			"manipulation": "wod.attributes.short.man",
			"appearance": "wod.attributes.short.app",
			"perception": "wod.attributes.perception",
			"wits": "wod.attributes.wits",
			"intelligence": "wod.attributes.intelligence",
			"charisma": "wod.attributes.charisma",
			"composure": "wod.attributes.composure",
			"resolve": "wod.attributes.resolve"
		};

		const category = CONFIG.worldofdarkness.attributeCategoryBonus?.[attributeName];
		if (category) {
			return category.label;
		}

		return shortNameMap[attributeName?.toLowerCase()] || attributeName;
	});

	/**
	 * Formats bonus value as string with + prefix for positive values
	 * @param bonus - the bonus object with value property
	 * @return {String} - formatted bonus value (e.g. "+2", "-1", "0")
	 */
	Handlebars.registerHelper("formatBonusValue", function (bonus) {
		if (!bonus || bonus.value === undefined || bonus.value === null) {
			return "0";
		}

		const value = Number(bonus.value);
		if (value > 0) {
			return "+" + value;
		}
		return value.toString();
	});

	Handlebars.registerHelper("topSpheres", function (sphere) {
		var list = ["correspondence","life","prime"];

		if (list.includes(sphere)) {
			return true;
		}
		else {
			return false;
		}
	});

	Handlebars.registerHelper("bottenSpheres", function (sphere) {
		var list = ["forces","mind","time"];

		if (list.includes(sphere)) {
			return true;
		}
		else {
			return false;
		}
	});

	Handlebars.registerHelper("damageState", function (healthLevel, healthStates, index) {
		let num = 0;
		let oldHealthLevel = "";

		if (healthStates == undefined) {
			return "";
		}

		for (const i of healthStates) {
			if (oldHealthLevel != healthLevel) {
				num = 0;
				oldHealthLevel = healthLevel;
			}

			if (i.label == healthLevel) {
				if (num == index) {
					return i.status;
				}

				num += 1;
			}			
		}

		return "";
	});

	Handlebars.registerHelper("getInjuredLevel", function (type, health, damage) {
		//let totalDamage = health.damage.bashing + health.damage.lethal + health.damage.aggravated;
		let totalDamage = damage.bashing + damage.lethal + damage.aggravated;
		if (totalDamage == 0) return game.i18n.localize("wod.health.uninjured");

		totalDamage = totalDamage - health.bruised.total;
		if (totalDamage <= 0) return game.i18n.localize("wod.health.bruised");

		totalDamage = totalDamage - health.hurt.total;
		if (totalDamage <= 0) return game.i18n.localize("wod.health.hurt");

		totalDamage = totalDamage - health.injured.total;
		if (totalDamage <= 0) return game.i18n.localize("wod.health.injured");

		totalDamage = totalDamage - health.wounded.total;
		if (totalDamage <= 0) return game.i18n.localize("wod.health.wounded");

		totalDamage = totalDamage - health.mauled.total;
		if (totalDamage <= 0) return game.i18n.localize("wod.health.mauled");

		totalDamage = totalDamage - health.crippled.total;
		if (totalDamage <= 0) return game.i18n.localize("wod.health.crippled");

		if (type != CONFIG.worldofdarkness.sheettype.mummy) {
			return game.i18n.localize("wod.health.incapacitated");
		}

		//totalDamage = totalDamage - health.damage.bashing;
		totalDamage = totalDamage - damage.bashing;
		
		if (totalDamage <= 1) return game.i18n.localize("wod.health.incapacitated");
		if (totalDamage == 2) return game.i18n.localize("wod.health.broken");
		if (totalDamage == 3) return game.i18n.localize("wod.health.crushed");
		if (totalDamage == 4) return game.i18n.localize("wod.health.dismembered");
		if (totalDamage == 5) return game.i18n.localize("wod.health.pulverized");
		if (totalDamage >= 6) return game.i18n.localize("wod.health.dust");
	});	

	/**
	 * @deprecated Legacy Actor only - Used only by legacy Mage actor sheets. PC Actor uses quintessenceWheel_v2 instead.
	 */
	Handlebars.registerHelper("quintessenceWheel", function (quintessence, paradox, index) {
		let state = "";
		const square = index + 1;

		if ((paradox.permanent > 0) && (20 - paradox.permanent  < square)) {
			state = "*";
			return state;
		}

		if ((paradox.temporary > 0) && (20 - (paradox.permanent + paradox.temporary) < square)) {
			state = "x";
			return state;
		}

		if ((quintessence.temporary > 0) && (square <= quintessence.temporary))  {
			state = "Ψ";
			return state;
		}

		return state;
	});

	Handlebars.registerHelper("quintessenceWheel_v2", function (quintessence, paradox, index) {
		let state = "";

		if (quintessence == undefined) {
			return state;
		}

		const max = parseInt(quintessence.system.max) || 20;
		const square = index + 1;

		if (paradox != undefined) {
			if ((paradox.system.permanent > 0) && (max - paradox.system.permanent  < square)) {
				state = "*";
				return state;
			}

			if ((paradox.system.temporary > 0) && (max - (paradox.system.permanent + paradox.system.temporary) < square)) {
				state = "x";
				return state;
			}
		}

		if ((quintessence.system.temporary > 0) && (square <= quintessence.system.temporary))  {
			state = "Ψ";
			return state;
		}

		return state;
	});

	/**
	 * @deprecated Legacy Actor only - Used only by legacy Werewolf actor sheets
	 */
	Handlebars.registerHelper("getGiftList", function (gifts, rank) {
		let list = [];

		if (rank == 1) {
			list = gifts.powerlist1;
		}
		else if (rank == 2) {
			list = gifts.powerlist2;
		}
		else if (rank == 3) {
			list = gifts.powerlist3;
		}
		else if (rank == 4) {
			list = gifts.powerlist4;
		}
		else if (rank == 5) {
			list = gifts.powerlist5;
		}
		else if (rank == 6) {
			list = gifts.powerlist6;
		}

		return list;
	});

	/**
	 * @deprecated Legacy Actor only - Used only by legacy actor sheets
	 */
	Handlebars.registerHelper("getProperty", function (properties, name) {
		if (properties.length == 0) {
			return "";
		}

		if (properties[name] == undefined) {
			return "";
		}

		return game.i18n.localize(properties[name]);
	});

	/**
	 * @deprecated Legacy Actor only - Used only by legacy actor sheets
	 */
	Handlebars.registerHelper("translateConceal", function (conceal, era, fullname) {

		if (era == undefined) {
			era = CONFIG.worldofdarkness.era.modern;
		}
		else if (CONFIG.worldofdarkness.era[era]) {
			era = CONFIG.worldofdarkness.era[era];
		}
		
		if (fullname) {
			if (era == CONFIG.worldofdarkness.era.modern) {
				if (conceal == "P") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.pocket");
				}
				if (conceal == "J") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.jacket");
				}
				if (conceal == "T") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.trenchcoat");
				}
				if (conceal == "NA") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.na");
				}
			}

			if (era == CONFIG.worldofdarkness.era.victorian) {
				if (conceal == "P") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.pocket");
				}
				if (conceal == "J") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.jacket");
				}
				if (conceal == "T") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.trenchcoat");
				}
				if (conceal == "NA") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.na");
				}
			}

			if ((era == CONFIG.worldofdarkness.era.darkages) || (era == CONFIG.worldofdarkness.era.classical) || (era == CONFIG.worldofdarkness.era.livinggods)) {
				if (conceal == "P") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.pouch");
				}
				if (conceal == "J") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.loose");
				}
				if (conceal == "T") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.cloak");
				}
				if (conceal == "NA") {
					conceal = game.i18n.localize("wod.combat.weapon.conceal.notbeconcealed");
				}
			}
		}
		else {
			if (era == CONFIG.worldofdarkness.era.darkages) {
				if (conceal == "J") {
					conceal = "C";
				}
				if (conceal == "T") {
					conceal = "L";
				}
			}
		}		

		return conceal;
	});

	Handlebars.registerHelper("getBioList", function(list, section) {
		if (list == undefined) {
			return [];
		}
		if (list[section] == undefined) {
			return [];
		}

		return list[section];
	});

 	Handlebars.registerHelper("isChecked", function(value) {
		if (value == undefined) {
			return "";
		}

		if (value) {
			return "checked";
		}

		return "";
	}); 

	Handlebars.registerHelper("isActive", function(stat, value) {
		if (stat == value) {
			return "active";
		}

		return "";
	});

	Handlebars.registerHelper("captilizeFirst", function (text) {
		return text.charAt(0).toUpperCase() + text.slice(1);
	});

	Handlebars.registerHelper("firstLetter", function (text) {
		return text.charAt(0).toUpperCase();
	});

	Handlebars.registerHelper("checkSystemsetting", function (text) {
		if (text == "attributeSettings") {
			return CONFIG.worldofdarkness.attributeSettings;
		}

		if (text == "fifthEditionWillpowerSetting") {
			return CONFIG.worldofdarkness.fifthEditionWillpowerSetting;
		}

		if (text == "willpowerBonusDice") {
			return CONFIG.worldofdarkness.willpowerBonusDice;
		}

		if (text == "rollSettings") {
			return CONFIG.worldofdarkness.rollSettings;
		}

		if (text == "specialityLevel") {
			return CONFIG.worldofdarkness.specialityLevel;
		}

		if (text == "theRollofOne") {
			return CONFIG.worldofdarkness.handleOnes;
		}

		if (text == "useOnesDamage") {
			return CONFIG.worldofdarkness.useOnesDamage;
		}

		if (text == "useOnesSoak") {
			return CONFIG.worldofdarkness.useOnesSoak;
		}

		if (text == "lowestDifficulty") {
			return CONFIG.worldofdarkness.lowestDifficulty;
		}

		if (text == "lowestDifficulty") {
			return CONFIG.worldofdarkness.lowestDifficulty;
		}

		if (text == "specialityAddSuccess") {
			return CONFIG.worldofdarkness.specialityAddSuccess;
		}				

		if (text == "specialityReduceDiff") {
			return CONFIG.worldofdarkness.specialityReduceDiff;
		}

		if (text == "specialityAllowBotch") {
			return CONFIG.worldofdarkness.specialityAllowBotch;
		}	

		if (text == "specialityAllowBotch") {
			return CONFIG.worldofdarkness.specialityAllowBotch;
		}	
		
		if (text == "tenAddSuccess") {
			return CONFIG.worldofdarkness.tenAddSuccess;
		}

		if (text == "explodingDice") {
			return CONFIG.worldofdarkness.explodingDice;
		}

		if (text == "wererwolfrageSettings") {
			return CONFIG.worldofdarkness.wererwolfrageSettings;
		}		

		if (text == "virtuesLimit") {
			return CONFIG.worldofdarkness.virtuesLimit;
		}

		if (text == "viewBiotabPermission") {
			if (game.user.isGM) {
				return "full";
			}

			if (this.actor.isOwner) {
				return "full";
			}

			if (this.actor.limited) {
				return CONFIG.worldofdarkness.limitedSeeFullActor;
			}

			return CONFIG.worldofdarkness.observersSeeFullActor;
		}

		return false;
	});

	Handlebars.registerHelper("captilize", function (text) {
		return text.toUpperCase();
	});

	// Bio tab: is this field shown to the current user? (GM and owners always see it)
	Handlebars.registerHelper("isBioFieldVisible", function (actor, fieldId) {
		const viewer = getBioViewer({
			isGM: game.user?.isGM,
			isOwner: actor?.isOwner,
			limited: actor?.limited
		});
		return isBioFieldVisible(actor?.system?.bio?.visibility, fieldId, viewer);
	});

	Handlebars.registerHelper("lowercase", function (text) {
		return text.toLowerCase();
	});

	Handlebars.registerHelper("isEmpty", function (list) {
		if (list == undefined) {
			return true;
		}

		if (list.length == 0) {
			return true;
		}
		else {
			return false;
		}
	});

	Handlebars.registerHelper("convertDamageCode", function (attribute, bonus, type) {
		let code = "";

		if ((type != undefined) && (type != "")) {
			type = game.i18n.localize(CONFIG.worldofdarkness.damageTypes[type]).charAt(0).toUpperCase();
		}
		else {
			type = "";
		}		

		if ((attribute != undefined) && (attribute != "")) {
			const attributeList = (CONFIG.worldofdarkness.attributeSettings === "5th")
				? CONFIG.worldofdarkness.attributes
				: CONFIG.worldofdarkness.attributes20;
			const attributeLabel = attributeList?.[attribute]
				? game.i18n.localize(attributeList[attribute])
				: "";
			if (attributeLabel) {
				code = attributeLabel.substring(0, 3);
			}
		}		

		if (code == "") {
			code = bonus;
		}
		else if (bonus > 0) {
			code += "+"+bonus;
		}
		else if (bonus < 0) {
			code += "-"+bonus;
		}

		code += " " + type;

		return code;
	});

	Handlebars.registerHelper("ignorePain", function (value) {
		let ignoresPain = false;

		if (this.actor.system.conditions?.isignoringpain)
		{
			ignoresPain = true;
		}

		if (this.actor.system.conditions?.isfrenzy)
		{
			ignoresPain = true;
		}

		if (ignoresPain) {
			return 0;
		}
		else {
			return value;
		}
	});

	// Handlebars.registerHelper("calculateHight", function (area, list) {
	// 	if (area == "rotes") {
	// 		if (list.length < 26) {
	// 			return "max-height: 350px";
	// 		}
	// 		else {
	// 			const height = Math.ceil(350 / 25 *list.length);

	// 			return "max-height: " + height + "px";
	// 		}
	// 	}
	// });

	function getAttributes(attribute) {
		let list;

		// A weapon's own attack bonus (BonusHelper.WEAPON_LOCAL_SETTING).
		if (attribute === "weapon_local") {
			return "wod.labels.bonus.thisweapon";
		}

		// An attribute buff for a whole category (all_physical, all_social, all_mental).
		if (CONFIG.worldofdarkness.attributeCategoryBonus?.[attribute]) {
			return CONFIG.worldofdarkness.attributeCategoryBonus[attribute].label;
		}

		if (CONFIG.worldofdarkness.attributeSettings == "5th") {
			list = CONFIG.worldofdarkness.attributes;
		}
		else if (CONFIG.worldofdarkness.attributeSettings == "20th") {
			list = CONFIG.worldofdarkness.attributes20;
		}
		
		for (const i in list) {
			if (i == attribute) {
				return list[i];
			}
		}

		for (const i in CONFIG.worldofdarkness.advantages) {
			if (i == attribute) {
				return CONFIG.worldofdarkness.advantages[i];
			}
		}

		return attribute;
	}

	function getAbility(actor, ability) {
		if (ability == "") {
			return "";
		}

		if (actor != undefined) {
			if (actor.system.abilities[ability] != undefined) {
				if ((actor.system.abilities[ability].altlabel != "") && (actor.system.abilities[ability].altlabel != undefined)) {
					return actor.system.abilities[ability].altlabel;
				}
			}			
		}

		for (const i in CONFIG.worldofdarkness.talents) {
			if (i == ability) {
				return CONFIG.worldofdarkness.talents[i];
			}
		}

		for (const i in CONFIG.worldofdarkness.skills) {
			if (i == ability) {
				return CONFIG.worldofdarkness.skills[i];
			}
		}

		for (const i in CONFIG.worldofdarkness.knowledges) {
			if (i == ability) {
				return CONFIG.worldofdarkness.knowledges[i];
			}
		}	

		for (const i in CONFIG.worldofdarkness.advantages) {
			if (i == ability) {
				return CONFIG.worldofdarkness.advantages[i];
			}
		}

		// attribute then?
		let list;

		if (CONFIG.worldofdarkness.attributeSettings == "5th") {
			list = CONFIG.worldofdarkness.attributes;
		}
		else if (CONFIG.worldofdarkness.attributeSettings == "20th") {
			list = CONFIG.worldofdarkness.attributes20;
		}
		
		for (const i in list) {
			if (i == ability) {
				return list[i];
			}
		}

		for (const i in CONFIG.worldofdarkness.advantages) {
			if (i == ability) {
				return CONFIG.worldofdarkness.advantages[i];
			}
		}

		return ability;
	}
}









