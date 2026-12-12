import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { actorDocument, createPcActor, createAdvantage } from "./helpers/fake-actor.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogAreteCasting, Rote } = await import("../module/dialogs/dialog-aretecasting.js");
const { rerollSpell, addSpellRerollButton } = await import("../module/ui/spell-reroll.js");

function laboratory(type, { bonusDice = false, wp = 1 } = {}) {
    const changes = [];
    const sphere = { id: "forces", value: 4, speciality: "Fire", label: "wod.spheres.forces" };
    const actor = actorDocument(createPcActor({ type, system: {
        settings: { splat: "mage" }, spheres: { forces: sphere },
        advantages: { arete: { roll: 3 }, willpower: { temporary: wp } }
    } }), update => changes.push(update));
    const arete = createAdvantage({ id: "arete" });
    arete.system.roll = 3;
    const willpower = createAdvantage({ id: "willpower", temporary: wp });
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
    const cast = async (options = {}) => {
        const spell = Object.assign(new Rote(), {
            selectedSpheres: { forces: 2 }, spelltype: "vulgar", witnesses: true,
            useSpeciality: true, useWillpower: true, areteModifier: 1,
            sumSelectedDifficulty: 1, difficultyModifier: 1, quintessence: -1,
            selectedMods: ["distant target"]
        }, options);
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

test("extended casts, saved Rotes and old or unsupported messages have no reroll", async () => {
    const { cast, env } = laboratory("Mage");
    for (const options of [{ isExtendedCasting: true }, { isRote: true }]) {
        const source = await cast(options);
        assert.equal(source.flags, undefined);
        await rerollSpell(source);
    }
    const source = await cast();
    source.flags.worldofdarkness.spellReroll.version = 2;
    await rerollSpell(source);
    const snapshot = source.flags.worldofdarkness.spellReroll;
    snapshot.version = 1;
    snapshot.numDices = source.rolls.length + 1;
    await rerollSpell(source);
    assert.equal(env.chatMessages.length, 3);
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
