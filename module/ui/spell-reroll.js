import { DiceRollContainer, DiceRoller } from "../scripts/roll-dice.js";

function spellActor(message) {
    const snapshot = message.getFlag("worldofdarkness", "spellReroll");
    if (snapshot?.version !== 1 || !message.author || !message.isContentVisible) return;
    if (!game.user.isGM && !message.isAuthor) return;
    if (!Number.isSafeInteger(snapshot.numDices) || snapshot.numDices < 0 || snapshot.numDices > message.rolls.length ||
        !Number.isFinite(snapshot.difficulty) || !Number.isFinite(snapshot.bonusSuccesses) ||
        !Array.isArray(snapshot.dicetext) || !Array.isArray(snapshot.extraInfo) || !snapshot.rules) return;

    const speaker = message.speaker;
    const actor = speaker.token
        ? game.scenes.get(speaker.scene)?.tokens.get(speaker.token)?.actor
        : game.actors.get(speaker.actor);
    if (actor && actor.uuid === snapshot.actorUuid && actor.isOwner) return actor;
}

export async function rerollSpell(message) {
    const actor = spellActor(message);
    if (!actor) return;
    const snapshot = message.getFlag("worldofdarkness", "spellReroll");
    const roll = new DiceRollContainer(actor);
    roll.origin = "magic";
    roll.action = snapshot.action;
    roll.numDices = snapshot.numDices;
    roll.bonus = Number.isFinite(snapshot.bonus) ? snapshot.bonus : 0;
    roll.difficulty = snapshot.difficulty;
    roll.speciality = snapshot.speciality;
    roll.specialityText = snapshot.specialityText;
    roll.usewillpower = snapshot.usewillpower;
    roll.dicetext = snapshot.dicetext;
    roll.extraInfo = snapshot.extraInfo;
    if (snapshot.hasSystemText) {
        // Use the description already on the source card, including its Foundry secret markup.
        // No Item lookup or rich text in message flags, which are independent of HTML visibility.
        const card = document.createElement("template");
        card.innerHTML = message.content;
        roll.systemText = card.content.querySelector(".wod20-roll > .tray-info-area > .tray-system-area")?.innerHTML ?? "";
    }
    await DiceRoller(roll, { spellMessage: message });
}

export function addSpellRerollButton(message, html) {
    if (!spellActor(message)) return;
    const card = html.querySelector(".message-content .wod20-roll");
    if (!card || card.querySelector(".wod20-spell-reroll")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "wod20-spell-reroll ui-control";
    button.textContent = game.i18n.localize("wod.dialog.aretecasting.reroll");
    button.addEventListener("click", async () => {
        if (button.disabled) return;
        button.disabled = true;
        try {
            const source = game.messages.get(message.id);
            if (source) await rerollSpell(source);
        } finally {
            button.disabled = false;
        }
    });
    card.append(button);
}
