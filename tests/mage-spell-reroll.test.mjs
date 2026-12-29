import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogAreteCasting, Rote } = await import("../module/dialogs/dialog-aretecasting.js");
const { rerollSpell, addSpellRerollButton } = await import("../module/ui/spell-reroll.js");

function laboratory(type, { bonusDice = false, wp = 1 } = {}) {
    const changes = [];
    const sphere = { id: "forces", settings: { isvisible: true }, value: 4, speciality: "Fire", label: "wod.spheres.forces" };
    const actor = actorDocument(createPcActor({ type, system: {
        settings: { splat: "mage" }, spheres: { forces: sphere },
        advantages: { arete: { roll: 3 }, willpower: { temporary: wp } }
    } }), update => changes.push(update));
    const arete = createAdvantage({ id: "arete", permanent: 4 });
    arete.system.roll = 3;
    const willpower = createAdvantage({ id: "willpower", permanent: 5, temporary: wp });
    willpower.update = async data => {
        changes.push(data);
        willpower.system.temporary = data["system.temporary"];
    };
    if (type === "PC") {
        actor.items.push(arete, willpower, { type: "Sphere", system: sphere });
        actor.api = { getAdvantage: key => actor.items.find(item => item.system.id === key) };
    }
    const env = installFoundryEnv({ actors: [actor], config: { willpowerBonusDice: bonusDice, specialityLevel: 4 } });
    game.scenes = new Map();
    game.messages = new Map();
    game.user = { id: "caster", isGM: false };
    ChatMessage.getSpeaker = () => ({ actor: actor.id, alias: "Caster", scene: null, token: null });
    ChatMessage.applyMode = data => Object.assign(data, { whisper: [], blind: false, style: 0 });
    const cast = async (options = {}, item) => {
        const spell = new Rote(item);
        if (!item) Object.assign(spell, {
            selectedSpheres: { forces: 2 }, spelltype: "vulgar", witnesses: true,
            useSpeciality: true, useWillpower: true, areteModifier: 1,
            sumSelectedDifficulty: 1, difficultyModifier: 1, quintessence: -1,
            selectedMods: ["distant target"]
        });
        Object.assign(spell, options);
        const dialog = new DialogAreteCasting(actor, spell);
        dialog.close = () => {};
        installScriptedRoll(Array(7).fill(8));
        await dialog._castSpell();
        const data = env.chatMessages.at(-1);
        const source = { ...data, id: "cast", author: { id: "caster" }, isAuthor: true,
            isContentVisible: true, flags: structuredClone(data.flags),
            getFlag(scope, key) { return this.flags?.[scope]?.[key]; } };
        game.messages.set(source.id, source);
        return source;
    };
    return { actor, arete, willpower, changes, env, cast };
}

for (const type of ["PC", "Mage"]) {
    for (const bonusDice of [false, true]) {
        test(type + " preserves the resolved spell and spends Willpower just once, bonus dice=" + bonusDice, async () => {
            const { actor, arete, changes, env, cast } = laboratory(type, { bonusDice });
            const source = await cast();
            const snapshot = source.getFlag("worldofdarkness", "spellReroll");
            const count = bonusDice ? 7 : 4;
            assert.equal(snapshot.version, 1);
            assert.equal(snapshot.numDices, count);
            assert.equal(snapshot.difficulty, 8);
            assert.equal(snapshot.specialityText, "Fire");
            assert.equal(snapshot.usewillpower, true);
            assert.equal(changes.length, 1);
            assert.equal(source.rolls.length, count);
            arete.system.roll = actor.system.advantages.arete.roll = 1;
            Object.assign(CONFIG.worldofdarkness, { lowestDifficulty: 10, willpowerBonusDice: !bonusDice });
            installScriptedRoll(Array(count).fill(1));
            await rerollSpell(source);
            assert.equal(changes.length, 1);
            assert.equal(env.chatMessages.length, 2);
            const [original, reroll] = env.renderedTemplates.map(entry => entry.data.data);
            assert.equal(original.isSpellReroll, false);
            assert.equal(reroll.isSpellReroll, true);
            assert.equal(reroll.type, "magic");
            assert.match(reroll.action, /reroll.*castingarete/i);
            assert.equal(reroll.title, original.title);
            assert.deepEqual(reroll.info, original.info);
            assert.ok(reroll.info.includes("distant target"));
            assert.ok(reroll.info.includes("wod.labels.difficulty: 8"));
            assert.deepEqual(original.multipleresult[0].dices.map(die => die.value), Array(count).fill(8));
            assert.deepEqual(reroll.multipleresult[0].dices.map(die => die.value), Array(count).fill(1));
            assert.equal(reroll.multipleresult[0].successes, "wod.dice.successes: " + (bonusDice ? 0 : 1));
            assert.equal(reroll.multipleresult[0].rollResult, bonusDice ? "fail" : "success");
        });
    }
}

test("refused Willpower stays refused and the spell keeps its specialty rules", async () => {
    const { env, willpower, changes, cast } = laboratory("PC", { wp: 0 });
    Object.assign(CONFIG.worldofdarkness, { usespecialityAddSuccess: true, specialityAddSuccess: 2,
        useexplodingDice: true, explodingDice: "speciality" });
    const source = await cast();
    willpower.system.temporary = 5;
    Object.assign(CONFIG.worldofdarkness, { usespecialityAddSuccess: false, useexplodingDice: false });
    installScriptedRoll([10, 3, 3, 3, 8]);
    await rerollSpell(source);
    assert.equal(willpower.system.temporary, 5);
    assert.equal(changes.length, 0);
    assert.equal(env.chatMessages[1].rolls.length, 5);
    assert.equal(env.renderedTemplates[1].data.data.multipleresult[0].successes, "wod.dice.successes: 3");
});

function roteItem(isextended) {
    return { type: "Rote", name: "Trace the Flame", system: {
        forces: 2, spelltype: "vulgar", instrument: { ispersonalized: true }, isextended,
        description: '<p>Trace <em>the flame</em>.</p><section class="secret">Private annotation</section>',
        details: "Private Item details"
    } };
}

test("ordinary Rote replays its saved card after the Item changes, without copying private data into flags", async t => {
    const { cast, env, changes } = laboratory("PC");
    const item = roteItem(false);
    const source = await cast({ useWillpower: true, quintessence: -1 }, item);
    const original = env.renderedTemplates[0].data.data;
    const [description] = original.systemtext;
    assert.equal(description, item.system.description);
    assert.equal(original.action, "Trace the Flame");
    assert.equal(source.getFlag("worldofdarkness", "spellReroll").hasSystemText, true);
    assert.doesNotMatch(JSON.stringify(source.flags), /Private annotation|Private Item details/);

    // Stub the chat template and detached DOM used to read its original description.
    const selector = ".wod20-roll > .tray-info-area > .tray-system-area";
    source.content = '<div class="wod20-roll"><div class="tray-info-area"><div class="tray-system-area">'
        + description + '</div></div></div>';
    const template = { content: { querySelector(path) {
        assert.equal(path, selector);
        assert.equal(template.innerHTML, source.content);
        return { innerHTML: description };
    } } };
    globalThis.document = { createElement: tag => { assert.equal(tag, "template"); return template; } };
    t.after(() => delete globalThis.document);
    item.name = "Renamed";
    item.system.description = "Edited later";
    installScriptedRoll([5, 6, 9]);
    await rerollSpell(source);
    const repeat = env.renderedTemplates[1].data.data;
    assert.equal(changes.length, 1);
    assert.deepEqual(repeat.systemtext, original.systemtext);
    assert.deepEqual(repeat.info, original.info);
    assert.equal(repeat.title, original.title);
    assert.equal(repeat.action, "wod.dialog.aretecasting.reroll — Trace the Flame");
    assert.equal(repeat.isSpellReroll, true);
    assert.equal(env.chatMessages[1].rolls.length, source.rolls.length);
});

test("extended free casting and extended Rotes do not offer rerolls", async () => {
    const { cast, env } = laboratory("Mage");
    const free = await cast({ isExtendedCasting: true });
    const rote = await cast({}, roteItem(true));
    for (const source of [free, rote]) {
        assert.equal(source.flags, undefined);
        await rerollSpell(source);
    }
    assert.equal(env.chatMessages.length, 2);
});

test("resource notice is translated in all seven languages and gated on a reroll in the chat template", () => {
    const messages = ["en", "de", "es", "fr", "it", "pt-BR", "uk"].map(lang => {
        const json = readFileSync(new URL("../lang/" + lang + ".json", import.meta.url), "utf8");
        return JSON.parse(json.replace(/^\uFEFF/, "")).wod.dialog.aretecasting.rerollResources;
    });
    for (const message of messages) assert.ok(message?.trim());
    assert.equal(new Set(messages).size, messages.length);
    assert.equal(messages[0], "Willpower and Quintessence modifiers carried over from the original roll. No additional points spent.");
    const template = readFileSync(new URL("../templates/dialogs/roll-template.hbs", import.meta.url), "utf8");
    assert.match(template, /{{#if data\.isSpellReroll}}\s*<div[^>]*><strong>{{localize "wod\.dialog\.aretecasting\.rerollResources"}}<\/strong><\/div>\s*{{\/if}}/);
});

test("unsupported or corrupt snapshots cannot be replayed", async () => {
    const { cast, env } = laboratory("Mage");
    const source = await cast();
    source.flags.worldofdarkness.spellReroll.version = 2;
    await rerollSpell(source);
    const snapshot = source.flags.worldofdarkness.spellReroll;
    snapshot.version = 1;
    snapshot.numDices = source.rolls.length + 1;
    await rerollSpell(source);
    assert.equal(env.chatMessages.length, 1);
});

test("preserves source audience, blind status, author and token after the current mode and selection change", async () => {
    for (const [whisper, blind] of [[[], false], [["caster"], false], [["gm"], false], [["gm"], true]]) {
        const { cast, env, actor } = laboratory("PC");
        actor.uuid = "Scene.scene.Token.token.Actor." + actor.id;
        game.scenes.set("scene", { tokens: new Map([["token", { actor }]]) });
        ChatMessage.getSpeaker = () => ({ scene: "scene", token: "token", actor: actor.id, alias: "Token Mage" });
        ChatMessage.applyMode = data => Object.assign(data, { whisper, blind, style: 0 });
        const source = await cast();
        ChatMessage.getSpeaker = ChatMessage.applyMode = () => assert.fail("used current speaker or mode");
        game.user.isGM = true;
        source.isAuthor = false;
        installScriptedRoll([3,3,3,3]);
        await rerollSpell(source);
        const repeat = env.chatMessages[1];
        assert.deepEqual(repeat.speaker, source.speaker);
        assert.deepEqual(repeat.whisper, whisper);
        assert.equal(repeat.blind, blind);
        assert.equal(repeat.author, "caster");
        assert.equal(repeat.style, source.style);
        game.scenes.get("scene").tokens.delete("token");
        await rerollSpell(source);
        assert.equal(env.chatMessages.length, 2);
    }
});

test("world actor cast keeps its identity when Foundry infers an unrelated synthetic actor", async () => {
    const { cast, actor } = laboratory("PC");
    game.scenes.set("scene", { tokens: new Map([["other", { actor: { uuid: "another" } }]]) });
    ChatMessage.getSpeaker = () => ({ actor: actor.id, scene: "scene", token: "other", alias: "Other" });
    const source = await cast();
    assert.deepEqual(source.speaker, { scene: null, token: null, actor: actor.id, alias: actor.name });
});

test("chat button checks visibility, authorship and ownership again on click and ignores repeated clicks during creation", async t => {
    const { cast, env, actor } = laboratory("PC");
    const source = await cast();
    const card = { button: null, append(button) { this.button = button; }, querySelector() { return this.button; } };
    const html = { querySelector: () => card };
    const mockButton = { addEventListener(event, fn) { this.click = fn; } };
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    globalThis.document = { createElement: () => mockButton };
    t.after(() => originalDocument ? Object.defineProperty(globalThis, "document", originalDocument) : delete globalThis.document);
    source.isContentVisible = false;
    addSpellRerollButton(source, html);
    source.isContentVisible = true;
    source.isAuthor = false;
    addSpellRerollButton(source, html);
    assert.equal(card.button, null);
    source.isAuthor = true;
    addSpellRerollButton(source, html);
    assert.equal(card.button.textContent, "wod.dialog.aretecasting.reroll");
    actor.isOwner = false;
    await card.button.click();
    assert.equal(env.chatMessages.length, 1);
    actor.isOwner = true;
    installScriptedRoll([2,2,2,2]);
    await Promise.all([card.button.click(), card.button.click()]);
    assert.equal(env.chatMessages.length, 2);
    game.messages.delete("cast");
    await card.button.click();
    assert.equal(env.chatMessages.length, 2);
});

test("a spell reroll retains the original Arete bonus in its caption and dice", async () => {
    const {actor, arete, env, cast} = laboratory("PC");
    arete.system.settings.useroll = true;
    const bonus = {type: "Bonus", system: {type: "advantage_dice_buff",
        settingtype: '["","arete"]', isactive: true, value: 2}};
    actor.items.push(bonus);
    const source = await cast({areteModifier: 0, useWillpower: false, useSpeciality: false});
    bonus.system.value = 6;
    installScriptedRoll(Array(5).fill(5));
    await rerollSpell(source);
    assert.deepEqual(env.chatMessages.map(m => m.rolls.length), [5, 5]);
    const titles = env.renderedTemplates.map(t => t.data.data.title);
    assert.match(titles[0], /arete \(3\) \+ 2/i);
    assert.equal(titles[1], titles[0]);
});
