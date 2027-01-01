import BonusHelper from "./bonus-helpers.js";
import CombatHelper from "./combat-helpers.js";
import CombatFlow from "./combat/combat-flow.js";
import { useCombatAction } from "./combat/roll-action.js";
import { effectiveTemporary } from "./advantage-capacity.js";

/**
 * Die colors of an actor. Nightmare dice use a color that differs from the other dice.
 * @param {Actor} [actor]
 * @returns {{base: string, special: string}} Color prefixes read by the SvgHtml helper
 */
export function GetDiceColors(actor) {
	const base = _GetBaseDiceColor(actor);

	return { base, special: base === "black_" ? "red_" : "black_" };
}

function _GetBaseDiceColor(actor) {
	let color = "black_";

	if (actor == undefined) {
		return color;
	}		

	let diceType = actor?.type.toLowerCase();	

	// For PC actors, use variantsheet or splat to determine dice type
	if (actor.type === "PC") {
		if (actor?.system?.settings?.splat && actor.system.settings.splat !== "") {
			diceType = actor.system.settings.splat.toLowerCase();
		}
		else if (actor?.system?.settings?.variantsheet && actor.system.settings.variantsheet !== "") {
			diceType = actor.system.settings.variantsheet.toLowerCase();
		}
	}

	if (actor?.system?.settings?.dicesetting != "") {
		diceType = actor.system.settings.dicesetting;
	}
	if ((actor.system.settings.variantsheet == CONFIG.worldofdarkness.sheettype.changeling) && (actor.system.settings.dicesetting == "")) { 
		color = "blue_";
	}
	if ((actor.system.settings.variantsheet == CONFIG.worldofdarkness.sheettype.werewolf) && (actor.system.settings.dicesetting == "")) {
		color = "brown_";
	}
	if ((actor.system.settings.variantsheet == CONFIG.worldofdarkness.sheettype.mage) && (actor.system.settings.dicesetting == "")) { 
		color = "purple_";
	}
	if ((actor.system.settings.variantsheet == CONFIG.worldofdarkness.sheettype.vampire) && (actor.system.settings.dicesetting == "")) { 
		color = "red_";
	}
	if ((actor.system.settings.variantsheet == CONFIG.worldofdarkness.sheettype.wraith) && (actor.system.settings.dicesetting == "")) { 
		color = "death_";
	}

	if (diceType == CONFIG.worldofdarkness.sheettype.mortal.toLowerCase()) {
		color = "blue_";
	} 
	if ((diceType == CONFIG.worldofdarkness.sheettype.werewolf.toLowerCase()) || (diceType == "changing breed")) {
		color = "brown_";
	}
	if (diceType == CONFIG.worldofdarkness.sheettype.mage.toLowerCase()) { 
		color = "purple_";
	}
	if (diceType == CONFIG.worldofdarkness.sheettype.vampire.toLowerCase()) { 
		color = "red_";
	}
	if (diceType == CONFIG.worldofdarkness.sheettype.changeling.toLowerCase()) { 
		color = "blue_";
	}	
	if ((diceType == CONFIG.worldofdarkness.sheettype.hunter.toLowerCase()) || (diceType == CONFIG.worldofdarkness.sheettype.demon.toLowerCase())) { 
		color = "orange_";
	}
	if ((diceType == CONFIG.worldofdarkness.sheettype.wraith.toLowerCase()) || (actor.system.settings.variantsheet == CONFIG.worldofdarkness.sheettype.wraith)) { 
		color = "death_";
	}
	if (diceType == CONFIG.worldofdarkness.sheettype.mummy.toLowerCase()) { 
		color = "yellow_";
	}
	if (diceType == "none") {
		color = "black_";
	}

	return color;
}

function _isFavoritedKey(actor, key) {
	if (!actor || !key || key === "noselected" || key === "") {
		return false;
	}

	if (actor.system.attributes?.[key]?.isfavorited) {
		return true;
	}

	if (actor.type === "PC") {
		const item = actor.items.get(key) || actor.items.find(i =>
			i.type === "Ability" && (i.system.id === key || i._id === key)
		);
		if (item?.system?.settings?.isfavorited) {
			return true;
		}
		if (item?.system?.isfavorited) {
			return true;
		}
		return false;
	}

	return !!(actor.system.abilities?.[key]?.isfavorited);
}

/* klassen som man använder för att skicka in information in i RollDice */
export class DiceRollContainer {
    constructor(actor) {
		this.actor = actor; 	// rolling actor
		this.attribute = "noselected";
		this.ability = "noselected";
		this.dicetext = [];
		this.bonus = 0;
		this.extraInfo = [];
		this.origin = "";

		this.numDices = 0;
		this.numSpecialDices = 0;
		this.woundpenalty = 0;
		this.difficulty	= 6;
		this.action = "";
		this.targetlist = [];

		this.speciality = false;
		this.usewillpower = false;
		this.ignoreOnesPenalty = false;
		this.specialityText = "";		
		this.systemText = "";
		this.powerType = "";
		this.damageKey = "";
		this.incomingDamage = 0;
		this.maxApplicableDamage = null;
		this.halveBashing = false;
		this.combatAction = null;	// action id from the combat tracker
    }
}

/**
 * @returns {"off"|"core"|"playersguide"}
 */
export function GetEvocationTormentMode() {
	return game.settings.get("worldofdarkness", "demonEvocationTorment") || "off";
}

/**
 * Whether this Lore roll should resolve high- vs normal-Torment effect.
 * Legacy uses settings.hastorment; PC uses haslores / demon splat / Torment Advantage.
 */
function _ShouldEvaluateEvocationTorment(actor, powerType) {
	if (powerType !== "wod.types.lorepower") {
		return false;
	}
	if (GetEvocationTormentMode() === "off") {
		return false;
	}
	if (!actor) {
		return false;
	}

	if (actor.system?.settings?.hastorment) {
		return true;
	}

	// Legacy Demon actor type
	if (actor.type === CONFIG.worldofdarkness.sheettype.demon) {
		return true;
	}

	if (actor.type === "PC") {
		if (actor.system?.settings?.haslores) {
			return true;
		}

		const splat = (actor.system?.settings?.splat || "").toLowerCase();
		const sheet = (actor.system?.settings?.variantsheet || "").toLowerCase();
		if ((splat === "demon") || (sheet === "demon")) {
			return true;
		}

		return !!actor.items.find(item =>
			item.type === "Advantage" && item.system?.id === "torment"
		);
	}

	return false;
}

/**
 * Permanent Torment rating — Advantage item on PC, system.advantages on legacy.
 */
function _GetPermanentTorment(actor) {
	if (!actor) {
		return 0;
	}

	if (actor.type === "PC") {
		const torment = actor.items.find(item =>
			item.type === "Advantage" && item.system?.id === "torment"
		);
		return parseInt(torment?.system?.permanent ?? 0) || 0;
	}

	const torment = actor.system.advantages?.torment;
	// Permanent Torment is the rating used for Lore comparisons (not temporary)
	return parseInt(torment?.permanent ?? 0) || 0;
}

/**
 * Demon: The Fallen — among successful Lore dice, compare faces to Permanent Torment.
 *
 * Modes:
 * - core (rulebook): any success ≤ Permanent Torment → high-Torment effect
 * - playersguide (errata): high-Torment only when more than half of successes are ≤ Permanent Torment
 */
function _EvaluateEvocationTorment(dices, difficulty, permanentTorment, mode) {
	const successFaces = (dices ?? [])
		.map(d => d.value)
		.filter(value => value >= difficulty);

	if (successFaces.length === 0) {
		return null;
	}

	const tormentSuccesses = successFaces.filter(value => value <= permanentTorment).length;
	const normalSuccesses = successFaces.length - tormentSuccesses;

	let outcome = "normal";

	if (mode === "core") {
		// Core book: a single success ≤ Torment flips the whole evocation
		outcome = tormentSuccesses > 0 ? "high" : "normal";
	}
	else {
		// Players Guide errata: more than half of successes ≤ Torment
		if (tormentSuccesses > normalSuccesses) {
			outcome = "high";
		}
		else if (normalSuccesses > tormentSuccesses) {
			outcome = "normal";
		}
		else {
			outcome = "tie";
		}
	}

	return {
		outcome,
		mode,
		tormentSuccesses,
		normalSuccesses,
		permanentTorment,
		difficulty
	};
}

/**
 * Spend one temporary Willpower point.
 * PC actors store Willpower as an Advantage item; legacy actors use system.advantages.willpower.
 * @param {Actor} actor
 * @returns {Promise<boolean>} true if a point was spent
 */
async function _spendTemporaryWillpower(actor) {
	if (!actor) {
		return false;
	}

	if (actor.type === "PC") {
		const willpower = actor.items.find(item =>
			item.type === "Advantage" && item.system?.id === "willpower"
		);

		const temporary = willpower ? effectiveTemporary(actor, willpower.system) : 0;
		if (temporary <= 0) {
			return false;
		}

		await willpower.update({
			"system.temporary": temporary - 1
		});
		return true;
	}

	const current = parseInt(actor.system.advantages?.willpower?.temporary ?? 0);
	if (current <= 0) {
		return false;
	}

	await actor.update({
		"system.advantages.willpower.temporary": current - 1
	});
	return true;
}

/**
 * Chat lines that explain what happened to incoming damage after a soak roll.
 * The halving line is only shown when damage was left to halve, and the "did not fit" line
 * only when the health track could not take all of it.
 * @param {DiceRollContainer} diceRoll
 * @param {number} incoming - Damage before soak
 * @param {number} successes - Soak successes
 * @returns {string[]}
 */
function _SoakDamageInfo(diceRoll, incoming, successes) {
	const type = game.i18n.localize(CONFIG.worldofdarkness.damageTypes[diceRoll.damageKey]);
	const soaked = Math.min(successes, incoming);
	const remaining = incoming - soaked;
	const halve = diceRoll.halveBashing === true;
	const damage = CombatHelper.GetDamageAfterSoak(incoming, successes, null, halve);
	const marked = CombatHelper.GetDamageAfterSoak(incoming, successes, diceRoll.maxApplicableDamage, halve);

	const lines = [
		game.i18n.format("wod.dice.incomingdamage", { amount: incoming, type: type }),
		game.i18n.format("wod.dice.soaked", { amount: soaked })
	];

	if (halve && (remaining > 0)) {
		lines.push(game.i18n.format("wod.dice.halvedvampire", { before: remaining, after: damage }));
	}

	lines.push(game.i18n.format("wod.dice.markedhealth", { amount: marked, type: type }));

	if (damage > marked) {
		lines.push(game.i18n.format("wod.dice.didnotfit", { amount: damage - marked }));
	}

	return lines;
}

// Function to roll dice
export async function DiceRoller(diceRoll, { recordSpell = false, spellMessage = null } = {}) {
	const replay = spellMessage?.getFlag("worldofdarkness", "spellReroll");
	const rules = replay?.rules ?? CONFIG.worldofdarkness;
	const actor = diceRoll.actor;
	// Before anything reads the pool, so that Willpower dice are added on top of it
	const combatActionRolled = replay ? null : useCombatAction(diceRoll);
	let difficulty = diceRoll.difficulty;
	let specialityText = diceRoll.specialityText;
	const systemText = diceRoll.systemText;
	let targetlist = diceRoll.targetlist;	
	let usewillpower = diceRoll.usewillpower;

	let diceResult;

	// multi damage dices
	const allDiceResult = [];
	let rollInfo = "";	
	
	// dices to Dice So Nice :)
	const allDices = [];
	
	let rolledDices;
	let success;
	let bonusSuccesses = 0;
	let rolledOne = false;
	let rolledAnySuccesses = false;
	let isfavorited = false;
	let canBotch = true;
	let rollResult = "";
	let info = [];
	let systemtext = [];
	

	if (!replay && difficulty < CONFIG.worldofdarkness.lowestDifficulty) {
		difficulty = CONFIG.worldofdarkness.lowestDifficulty;
	}

	if (replay) {
		bonusSuccesses = replay.bonusSuccesses;
		canBotch = replay.canBotch;
	}
	else if (actor != undefined) {
		if (await BonusHelper.CheckAttributeAutoBuff(actor, diceRoll.attribute)) {
			bonusSuccesses = await BonusHelper.GetAttributeAutoBuff(actor, diceRoll.attribute);			
		}
	}

	// Nightmare dice replace dice of the pool, so dice added by Willpower never become Nightmare dice
	const numSpecialDices = Math.max(0, Math.min(
		parseInt(diceRoll.numSpecialDices) || 0,
		diceRoll.numDices + (diceRoll.woundpenalty || 0)
	));

	if (usewillpower && !replay) {
		const spent = actor ? await _spendTemporaryWillpower(actor) : false;

		if (!spent) {
			usewillpower = false;
			if (actor) {
				ui.notifications.warn(game.i18n.format("wod.dice.nowillpower", {name: actor.name}));
			}
		}
		else if (rules.willpowerBonusDice) {
			canBotch = false;
			diceRoll.numDices += 3;
		}
		else {
			rolledAnySuccesses = true;
			bonusSuccesses += 1;
		}
	}

	if ((diceRoll.origin == "soak") && (!CONFIG.worldofdarkness.useOnesSoak)) {
		canBotch = false;
	}

	if ((diceRoll.origin == "damage") && (!CONFIG.worldofdarkness.useOnesDamage)) {
		canBotch = false;
	}

	// set correct dice colors
	const diceColors = GetDiceColors(actor);

	if (targetlist.length == 0) {
		let target = {
			numDices: diceRoll.numDices
		}
		targetlist.push(target);
	}

	for (const target of targetlist) {
		success = bonusSuccesses;
		rolledAnySuccesses = success > 0;
		rolledDices = 0;
		diceResult = [];
		diceResult.dices = [];
		diceResult.successes = success;
		diceResult.rolledAnySuccesses = rolledAnySuccesses;
		diceResult.specialDices = 0;
		diceResult.specialTens = 0;

		// Dice of the pool rolled so far. An extra die from an exploding 10 is not counted.
		let poolDices = 0;
		let isExtraDie = false;
		let isSpecial = false;

		let numberDices = target.numDices + diceRoll.woundpenalty;

		if (numberDices < 0) {
			numberDices = 0;
		}

		while (numberDices > rolledDices) {
			// An extra die is of the same kind as the die that gave it
			if (!isExtraDie) {
				poolDices += 1;
				isSpecial = poolDices <= numSpecialDices;

				if (isSpecial) {
					diceResult.specialDices += 1;
				}
			}
			let roll = await new Roll("1d10");
			await roll.evaluate();	
			allDices.push(roll);

			// Increment the number of dices that've been rolled
			rolledDices += 1;
			const rolledBeforeResult = rolledDices;
			
			// Evaluate each roll term
			roll.terms[0].results.forEach((dice) => {

				if (dice.result == 10) {				
					if ((rules.usespecialityAddSuccess) && (diceRoll.speciality)) {
						success += rules.specialityAddSuccess;
					}
					else if (rules.usetenAddSuccess) {
						success += rules.tenAddSuccess;
					}             
					else {
						success += 1;
					}   
					if (rules.useexplodingDice) {
						if ((rules.explodingDice == "speciality") && (diceRoll.speciality)) {
							rolledDices -= 1;
						}
						if ((rules.explodingDice == "nospeciality") && (!diceRoll.speciality)) {
							rolledDices -= 1;
						}
						if (rules.explodingDice == "always") {
							rolledDices -= 1;
						}
					}

					rolledAnySuccesses = true;
				}
				else if (dice.result >= difficulty) {
					rolledAnySuccesses = true;
					success += 1;
				}
				else if ((dice.result == 1) && (actor !== undefined)) {
					const attrFavorited = _isFavoritedKey(actor, diceRoll.attribute);
					const ablFavorited = _isFavoritedKey(actor, diceRoll.ability);

					if (rules.usehandleOnes && canBotch && !diceRoll.ignoreOnesPenalty
							&& !attrFavorited && !ablFavorited) {
						success = success - rules.handleOnes;
					}
					// special rules regardingh Exalted
					else if (attrFavorited || ablFavorited) {
						isfavorited = true;
					}
		
					rolledOne = true;
				}

				let result = {
					value: parseInt(dice.result),
					color: isSpecial ? diceColors.special : diceColors.base
				}

				if (isSpecial) {
					result.special = true;

					if (dice.result == 10) {
						diceResult.specialTens += 1;
					}
				}

				diceResult.dices.push(result);
			});

			// An exploding 10 lowers the count, which makes the loop roll one more die
			isExtraDie = rolledDices < rolledBeforeResult;
		}

		if ((usewillpower && !rules.willpowerBonusDice) && (success < 1)) {
			success = 1;
		}
		else if (success < 0) {
			success = 0;
		}

		if (success > 0) {
			rollResult = "success";
		}
		else if ((rules.usehandleOnes) && (rolledOne) && (!rolledAnySuccesses) && (canBotch)) {
			rollResult = "botch";
		}
		else if ((!rules.usehandleOnes) && (rolledOne) && (canBotch)) {
			rollResult = "botch";
		}
		else {
			rollResult = "fail";
		}	

		// if setting of speciality not allow botch is in effect it is a fail instead
		if ((rollResult == "botch") && (!rules.specialityAllowBotch) && (diceRoll.speciality)) {
			rollResult = "fail";
		}

		diceResult.successes = `${game.i18n.localize("wod.dice.successes")}: ${success}`;
		diceResult.rolledAnySuccesses = rolledAnySuccesses;
		diceResult.rollResult = rollResult;
		diceResult.hasNormalDices = diceResult.dices.some(die => !die.special);

		allDiceResult.push(diceResult);
	}

	for (const property of diceRoll.dicetext) {
		if (rollInfo != "") {
			rollInfo += " + ";
		}
		rollInfo += property;
	} 

	if ((diceRoll.bonus > 0) && (diceRoll.dicetext.length > 0)) {
		rollInfo += ` + ${diceRoll.bonus}`;
	}
	else if ((diceRoll.bonus > 0) || (diceRoll.bonus < 0)) {
		rollInfo += ` ${diceRoll.bonus}`;
	}

	// if attack then there will be a damage code in the information
	if (diceRoll.damageCode != undefined) {
		if (rollInfo != "") {
			rollInfo += " ";
		}
		rollInfo += diceRoll.damageCode;
	}	

	// if any wound penalty show in message
	if ((diceRoll.woundpenalty < 0) && (actor != undefined) && (actor.system.health != undefined) && (actor.system.health.damage.woundlevel != "")) {
		info.push(`${game.i18n.localize(actor.system.health.damage.woundlevel)} (${diceRoll.woundpenalty})`);
	}

	if (diceRoll.speciality) {

		if (specialityText == "") {
			specialityText = game.i18n.localize("wod.dialog.usingspeciality");
		}
	}
	else {
		specialityText = "";
	}	

	const numericDifficulty = difficulty;
	difficulty = `${game.i18n.localize("wod.labels.difficulty")}: ${difficulty}`;

	for (const property of diceRoll.extraInfo) {
		info.push(property);
	}

	if (difficulty != "") {
		info.push(difficulty);
	}
	if (specialityText != "") {
		info.push(specialityText);
	}
	if (usewillpower) {
		let willpowerText = "";
		if (rules.willpowerBonusDice) {
			willpowerText = ` (+3 ${game.i18n.localize("wod.dice.bonusdices")})`;
		}
		info.push(game.i18n.localize("wod.dice.usingwillpower") + willpowerText);				
	}
	if (!canBotch) {
		info.push(game.i18n.localize("wod.dice.nobotchpossible"));
	}
	if (diceRoll.ignoreOnesPenalty && actor) {
		info.push(game.i18n.localize("wod.dialog.general.ignoreonespenalty"));
	}
	if (systemText != "") {
		systemtext.push(systemText);
	}	
	if (bonusSuccesses > 0) {
		let text = game.i18n.localize("wod.dice.addedautosucc");
		info.push(text.replace("{0}", bonusSuccesses));
	}
	if (isfavorited) {
		info.push(game.i18n.localize("wod.dice.favored"));
	}

	// Soak: when incoming damage was specified, show each step from incoming damage to the health track
	const incomingDamage = parseInt(diceRoll.incomingDamage) || 0;
	if ((diceRoll.origin === "soak") && (incomingDamage > 0)) {
		info.push(..._SoakDamageInfo(diceRoll, incomingDamage, success));
	}

	// Lore powers: mention high-Torment effect in the roll card when it triggers
	if (_ShouldEvaluateEvocationTorment(actor, diceRoll.powerType)) {
		const permanentTorment = _GetPermanentTorment(actor);
		const evocationTorment = _EvaluateEvocationTorment(
			allDiceResult[0]?.dices,
			numericDifficulty,
			permanentTorment,
			GetEvocationTormentMode()
		);

		if (evocationTorment?.outcome === "high") {
			info.push(`<span class="danger">${game.i18n.localize("wod.dice.evocation.highchat")}</span>`);
		}
	}

	/* needs dividing - dice info , extra info and system texts */

    const templateData = {
        data: {
            actor: diceRoll.actor,
            type: diceRoll.origin,
            isSpellReroll: Boolean(spellMessage),
            action: spellMessage ? `${game.i18n.localize("wod.dialog.aretecasting.reroll")} — ${diceRoll.action}` : diceRoll.action,
            title: rollInfo,
			info: info,		
			systemtext: systemtext,	
			multipleresult: allDiceResult
        }
    };

    // Render the chat card template
    const template = `systems/worldofdarkness/templates/dialogs/roll-template.hbs`;
    const html = await foundry.applications.handlebars.renderTemplate(template, templateData);

    const chatData = {
        rolls: allDices,
        content: html,
		speaker: spellMessage?.speaker ?? ChatMessage.getSpeaker({ actor }),
    };

    if (recordSpell) {
        // getSpeaker can infer an unlinked token even when casting from the world actor sheet.
        const { scene, token } = chatData.speaker;
        if (token && game.scenes.get(scene)?.tokens.get(token)?.actor?.uuid !== actor.uuid) {
            chatData.speaker = {scene: null, token: null, actor: actor.id, alias: actor.name};
        }
        // Capture the resolved roll after Willpower was applied (or refused), before saving the card.
        const spellReroll = {
            version: 1, actorUuid: actor.uuid, action: diceRoll.action,
            numDices: Math.max(0, diceRoll.numDices), difficulty: numericDifficulty,
            speciality: Boolean(diceRoll.speciality), specialityText, usewillpower: Boolean(usewillpower),
            bonus: diceRoll.bonus, bonusSuccesses, canBotch, dicetext: diceRoll.dicetext, extraInfo: diceRoll.extraInfo,
            rules: {
                willpowerBonusDice: rules.willpowerBonusDice,
                usespecialityAddSuccess: rules.usespecialityAddSuccess,
                specialityAddSuccess: rules.specialityAddSuccess,
                usetenAddSuccess: rules.usetenAddSuccess,
                tenAddSuccess: rules.tenAddSuccess,
                useexplodingDice: rules.useexplodingDice,
                explodingDice: rules.explodingDice,
                usehandleOnes: rules.usehandleOnes,
                handleOnes: rules.handleOnes,
                specialityAllowBotch: rules.specialityAllowBotch,
            }
        };
        if (systemtext.length) spellReroll.hasSystemText = true;
        chatData.flags = {worldofdarkness: {spellReroll}};
    }
    if (spellMessage) {
        // Foundry includes the author when deciding who can see private rolls.
        chatData.author = spellMessage.author.id;
        chatData.whisper = [...spellMessage.whisper];
        chatData.blind = spellMessage.blind;
        chatData.style = spellMessage.style;
    } else {
        ChatMessage.applyMode(chatData);
    }
    const message = ChatMessage.create(chatData);
    if (recordSpell || spellMessage) await message;
	if (combatActionRolled) await combatActionRolled();

    return success;
}

export async function InitiativeRoll(diceRoll) {
	const actor = diceRoll.actor;

	let allDiceResult = [];
	let diceResult = [];
	diceResult.dices = [];
	let info = [];

	let rollInfo = "";

	let foundToken = false;
	let foundEncounter = true;
	let rolledInitiative = false;
	let init = 0;
	let initAttribute;

	const token = CombatHelper.FindInitiativeToken(actor);

	if(token) foundToken = true;

	if (game.combat == null) {
		foundEncounter = false;
	}

	// set correct dice colors
	const diceColors = GetDiceColors(actor);

	let roll = new Roll("1d10");	
	await roll.evaluate();
	roll.terms[0].results.forEach((dice) => {
		init += parseInt(dice.result) + parseInt(actor.system.initiative.total);

		let result = {
			value: parseInt(dice.result),
			color: diceColors.base
		}

		diceResult.dices.push(result);

		rollInfo = `${dice.result} + ${actor.system.initiative.total} = ${dice.result + actor.system.initiative.total}`;
	});

	allDiceResult.push(diceResult);

	if ((foundToken) && (foundEncounter)) {
		let combatant = CombatHelper.GetCombatant(token, actor);

		// Only add to combat when no combatant exists yet (avoids duplicates).
		if (!combatant) {
			await token.toggleCombatant();
			combatant = CombatHelper.GetCombatant(token, actor);
		}

		if (combatant) {
			if (CONFIG.worldofdarkness.combatMode === "wod") {
				// The tracker also needs the values the tie-break is made from.
				const isStatic = CombatFlow.initiativeMode(game.combat) === "static";
				const die = isStatic ? 0 : init - parseInt(actor.system.initiative.total);
				const { _id, ...changes } = CombatFlow.initiativeUpdate(combatant, die);

				if (isStatic) {
					rollInfo = `${actor.system.initiative.total}`;
					allDiceResult = [];
				}
				await combatant.update(changes);
			}
			else {
				await combatant.update({ initiative: init });
			}
			rolledInitiative = true;
		}
	}	

	if (actor.type != CONFIG.worldofdarkness.sheettype.spirit) {
		if (parseInt(actor.system.attributes.dexterity.total) >= parseInt(actor.system.attributes.wits.total)) {
			initAttribute = game.i18n.localize(actor.system.attributes.dexterity.label) + " " + actor.system.attributes.dexterity.total;
		}
		else {
			initAttribute = game.i18n.localize(actor.system.attributes.wits.label) + " " + actor.system.attributes.wits.total;
		}			
	}
	else {
		initAttribute = game.i18n.localize(actor.system.advantages.willpower.label) + " " + actor.system.advantages.willpower.permanent;
	}

	//(into)
	if (!foundEncounter) {
		info.push(game.i18n.localize("wod.dice.noencounterfound"));
		allDiceResult = [];
	}
	else if (!foundToken) {
		info.push(game.i18n.localize("wod.dice.notokenfound"));
		allDiceResult = [];
	}
	else if (!rolledInitiative) {
		info.push(`${actor.name} ${game.i18n.localize("wod.dice.initiativealready")}`);
		allDiceResult = [];
	}

	const templateData = {
        data: {
            actor: diceRoll.actor,
            type: diceRoll.origin,
            action: game.i18n.localize("wod.dice.rollinginitiative"),
            title: rollInfo,
						info: info,			
						multipleresult: allDiceResult
        }
    };

    // Render the chat card template
    const template = `systems/worldofdarkness/templates/dialogs/roll-template.hbs`;
    const html = await foundry.applications.handlebars.renderTemplate(template, templateData);

    const chatData = {
        content: html,
		speaker: ChatMessage.getSpeaker({ actor: actor }),
    };
    ChatMessage.applyMode(chatData);
    ChatMessage.create(chatData);

	return true;
}
