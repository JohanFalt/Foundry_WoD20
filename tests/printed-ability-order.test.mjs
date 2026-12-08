import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { dataability } from "../assets/data/sheet/ability.js";
import { databio } from "../assets/data/sheet/bio.js";
import { createPcActor, createAbility, actorDocument } from "./helpers/fake-actor.mjs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

const rules = {};
installFoundryEnv({ settings: rules });
game.worldofdarkness = { bio: databio };
foundry.applications.sheets = { ActorSheetV2: class {} };
const { default: PCActorSheet, prepareStatContext, prepareSettingsContext } =
    await import("../module/actor/template/pc-actor-sheet.js");

const field = "system.settings.abilities.printedorder";
const categories = { talents: "talent", skills: "skill", knowledges: "knowledge" };
const dictionary = lang => JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), "utf8"));
const languages = { en: dictionary("en"), "pt-BR": dictionary("pt-BR") };
function useLanguage(lang) {
    game.i18n.lang = lang;
    game.i18n.localize = key => key.split(".").reduce((node, part) => node?.[part], languages[lang]) ?? key;
}
function ability(id, category, overrides = {}) {
    return createAbility({ id, type: `wod.abilities.${category}`, label: `wod.abilities.${id}`, ...overrides });
}
function pc(settings, items) {
    return createPcActor({ system: { settings, bio: { splatfields: {} } }, items });
}
const stats = actor => prepareStatContext({ tabs: { stats: {} } }, actor);
const settingsTab = actor => prepareSettingsContext({ tabs: { settings: {} } }, actor);
const ids = items => items.map(item => item.system.id);

test("an existing Werewolf can switch to each language's printed order and back to alphabetical", async () => {
    const items = dataability.werewolf.modern.talents.map(id => ability(id, "talent"));
    const expression = items.splice(4, 1)[0];
    expression.system.value = 3;
    items.push(expression); // The published Werewolf Splat stores Expression last.
    const changes = [];
    const actor = actorDocument(pc({ splat: "werewolf", game: "werewolf", era: "modern" }, items), patch => changes.push(patch));
    const originalItems = structuredClone(actor.items);
    const sheet = { actor, locked: true };
    const setOrder = checked => PCActorSheet.DEFAULT_OPTIONS.form.handler.call(sheet, {
        target: { tagName: "INPUT", type: "checkbox", name: field, checked }
    });

    useLanguage("pt-BR");
    const alphabetical = ids((await stats(actor)).talents);
    assert.equal(alphabetical.indexOf("expression"), 3);
    await setOrder(true);
    assert.deepEqual(changes, []);

    sheet.locked = false;
    await setOrder(true);
    assert.deepEqual(changes, [{ [field]: true }]);
    const reopened = structuredClone(actor);
    for (const lang of ["en", "pt-BR"]) {
        useLanguage(lang);
        const middlePair = lang === "en" ? ["leadership", "intimidation"] : ["intimidation", "leadership"];
        for (const prepare of [stats, settingsTab]) {
            const rows = (await prepare(reopened)).talents;
            assert.deepEqual(ids(rows), [
                "alertness", "athletics", "brawl", "empathy", "expression", ...middlePair,
                "primalurge", "streetwise", "subterfuge"
            ]);
            assert.equal(game.i18n.localize(rows[4].system.label), lang === "en" ? "Expression" : "Expressão");
            assert.equal(rows[4]._id, expression._id);
            assert.equal(rows[4].system.value, 3);
        }
    }
    await setOrder(false);
    assert.deepEqual(ids((await stats(actor)).talents), alphabetical);
    useLanguage("en");
    const englishAlphabetical = ids((await stats(actor)).talents);
    assert.deepEqual(englishAlphabetical.filter(id => ["intimidation", "leadership"].includes(id)), ["intimidation", "leadership"]);
    assert.deepEqual(actor.items, originalItems);
});

for (const [line, eras] of Object.entries(dataability)) {
    for (const [era, layout] of Object.entries(eras)) {
        test(`printed ${line}/${era} keeps the reference order in each category`, async () => {
            useLanguage("pt-BR");
            rules.demonSystemSettings = era === "modern20" ? "20th" : "revised";
            const items = Object.entries(categories).flatMap(([group, category]) =>
                layout[group].map(id => ability(id, category))).reverse();
            const isMortalVariant = ["orpheus", "sorcerer"].includes(line);
            const actor = pc({
                splat: isMortalVariant ? "mortal" : line,
                variant: isMortalVariant ? line : "general",
                game: isMortalVariant ? (line === "orpheus" ? "wraith" : "mage") : line,
                era: `wod.era.${era === "modern20" ? "modern" : era}`,
                abilities: { printedorder: true }
            }, items);
            const result = await stats(actor);
            for (const group of Object.keys(categories)) assert.deepEqual(ids(result[group]), layout[group]);
        });
    }
}

test("Dark Ages includes historical skills in their printed positions and keeps custom rows after them", async () => {
    const actor = pc({ splat: "vampire", era: "darkages", abilities: { printedorder: true } }, [
        ability("ride", "skill"), ability("custom", "skill", { label: "Alquimia" }),
        ability("commerce", "skill", { isvisible: false }), ability("animalken", "skill"),
        ability("craft", "skill"), ability("", "skill", { label: "wod.abilities.archery", _id: "legacy-archery" }),
        ability("stealth", "skill")
    ]);
    for (const lang of ["en", "pt-BR"]) {
        useLanguage(lang);
        assert.deepEqual(ids((await stats(actor)).skills), ["animalken", "", "craft", "ride", "stealth", "custom"]);
        assert.deepEqual(ids((await settingsTab(actor)).skills), ["animalken", "", "commerce", "craft", "ride", "stealth", "custom"]);
    }
});

test("unlisted layouts and duplicate custom IDs keep a stable order without a Splat item", async () => {
    const actor = pc({ splat: "custom", game: "custom", era: "custom", abilities: { printedorder: true } }, [
        ability("custom", "talent", { label: "Custom", _id: "custom-b" }),
        ability("brawl", "talent"), ability("custom", "talent", { label: "Custom", _id: "custom-a" }),
        ability("alertness", "talent")
    ]);
    for (const lang of ["en", "pt-BR"]) {
        useLanguage(lang);
        assert.deepEqual((await stats(actor)).talents.map(item => item._id), ["ability-alertness", "ability-brawl", "custom-a", "custom-b"]);
    }
});
