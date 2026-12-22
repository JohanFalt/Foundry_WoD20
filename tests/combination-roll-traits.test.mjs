import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installEnvWithRegister } from "./helpers/advantage-register.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { getPowerDice1List, getPowerDice2List } = await import("../module/scripts/select/power-roll.js");
const { DialogPower, DisciplinePower, Power } = await import("../module/dialogs/dialog-power.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

function vampire(type, pathLabel = "QA Road", pathRoll = 7) {
    const actor = {
        _id: "vampire", name: "Vampire", type, items: [],
        system: {
            attributes: { manipulation: { label: "Manipulation", value: 3, total: 3 } },
            abilities: {}, advantages: { virtues: {} },
            conditions: {}, health: { damage: { woundpenalty: 0, woundlevel: "" } },
            settings: { splat: "vampire", powers: {}, haspath: true, hasvirtue: true },
            listdata: { powerAbilities: [] }
        }
    };
    for (const [id, label, roll] of [["path", pathLabel, pathRoll], ["conscience", "Conscience", 4], ["selfcontrol", "Self-Control", 4]]) {
        const system = { id, label, roll, settings: { isvisible: true, useroll: true } };
        if (type === "PC") {
            const item = { type: "Advantage", _id: id, system };
            actor.items.push(item);
            actor.system.advantages[id] = structuredClone(item);
        } else if (id === "path") {
            actor.system.advantages.path = { roll, label: "custom", custom: pathLabel };
        } else {
            actor.system.advantages.virtues[id] = system;
        }
    }
    actor.items.get = id => actor.items.find(item => item._id === id);
    if (type === "PC") actor.api = new PCActorAPI(actor);
    return actor;
}

function selectors(type, actor) {
    const item = { type: "Power", actor, system: { type: "wod.types." + type, isrollable: true } };
    return [getPowerDice1List(item), getPowerDice2List(item)];
}

for (const edition of ["20th", "5th"]) {
    for (const type of ["unowned", "PC", "Vampire"]) {
        test(`Combination has both ordered Discipline selectors on ${type} in ${edition}`, () => {
            installFoundryEnv({ config: { attributeSettings: edition } });
            const actor = type === "unowned" ? null : vampire(type);
            assert.deepEqual(selectors("combination", actor), selectors("disciplinepower", actor));
        });
    }
}

// Baseline hashes cover both ordered lists, including translated-label keys and optgroups.
// They cover items without an actor and legacy actors, whose lists are fixed. PC lists follow the actor's
// Advantages and are checked explicitly in power-roll-lists.test.mjs, like types with Path, Virtues or Glamour.
const baseline = {
    edgepower: "390527e530e0dfd24658cb5cabfd318acc1985c42bf58c22d1f246cd77e0f51c",
    gift: "d09081268b818b15a87babf3cd20becf7582891e9ac07474a682bab9d5113a81",
    charm: "672378c24ef3c41f1dc9ca4bfaaae6aa828c03b942269a93cbff94c3a0cfc995",
};
for (const [type, expected] of Object.entries(baseline)) {
    test(`retains both baseline selectors for ${type}`, () => {
        const lists = [];
        for (const edition of ["20th", "5th"]) {
            // Edges read the Hunter Virtues from the register. The Gift hash is the list without any Renown.
            const install = type === "edgepower" ? installEnvWithRegister : installFoundryEnv;
            install({ config: { attributeSettings: edition } });
            for (const actor of [null, vampire("Vampire")]) {
                lists.push(selectors(type, actor));
            }
        }
        assert.equal(createHash("sha256").update(JSON.stringify(lists)).digest("hex"), expected);
    });
}

async function checkRoll(actor, type, dice1, dice2, count, caption) {
    const env = installFoundryEnv({ actors: [actor] });
    game.i18n.localize = key => key === "wod.advantages.path.humanity" ? "Humanity" : key;
    const item = { name: "Test power", type: "Power", system: {
        type: "wod.types." + type, dice1, dice2, bonus: 0, difficulty: 6, description: "", details: ""
    } };
    const power = type === "power" ? new Power(item) : new DisciplinePower(item);
    const dialog = new DialogPower(actor, power);
    await dialog.getData();
    const dice = installScriptedRoll(Array(count).fill(6));
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(env.chatMessages.length, 1);
    const [message] = env.chatMessages;
    assert.equal(message.rolls.length, count);
    assert.equal(dice.rolls.length, count);
    assert.ok(message.rolls.every(roll => roll.formula === "1d10" && roll.terms[0].results.length === 1));
    const card = env.renderedTemplates.at(-1);
    assert.equal(card.template, "systems/worldofdarkness/templates/dialogs/roll-template.hbs");
    assert.ok(card.data.data.title.includes(caption), card.data.data.title);
}

for (const type of ["combination", "disciplinepower", "power"]) {
    for (const [label, caption] of [["QA Road", "QA Road (7)"], ["wod.advantages.path.humanity", "Humanity (7)"]]) {
        test(`${type} counts PC Path in the second slot and names ${label} on the card`, async () => {
            const pc = vampire("PC", label);
            await checkRoll(pc, type, "manipulation", "path", 10, caption);
            await checkRoll(pc, type, "", "path", 7, caption);
        });
    }
}

test("legacy Road retains its custom name and rating in either slot", async () => {
    const legacy = vampire("Vampire");
    await checkRoll(legacy, "combination", "manipulation", "path", 10, "QA Road (7)");
    await checkRoll(legacy, "combination", "", "path", 7, "QA Road (7)");
    await checkRoll(legacy, "combination", "path", "", 7, "QA Road (7)");
});

test("legacy Humanity in dice2 shows the localized Path label on the chat card", async () => {
    const legacy = vampire("Vampire");
    legacy.system.advantages.path = { roll: 7, label: "wod.advantages.path.humanity", custom: "" };
    await checkRoll(legacy, "combination", "manipulation", "path", 10, "Humanity (7)");
});

test("primary PC Path and Virtues in either slot retain their ratings", async () => {
    await checkRoll(vampire("PC"), "combination", "path", "", 7, "QA Road (7)");
    for (const actor of [vampire("PC"), vampire("Vampire")]) {
        await checkRoll(actor, "combination", "conscience", "", 4, "Conscience (4)");
        await checkRoll(actor, "combination", "", "conscience", 4, "Conscience (4)");
        await checkRoll(actor, "combination", "manipulation", "selfcontrol", 7, "Self-Control (4)");
        await checkRoll(actor, "combination", "selfcontrol", "manipulation", 7, "Self-Control (4)");
    }
});

test("a missing PC Path contributes no dice", async () => {
    const actor = vampire("PC");
    actor.items = actor.items.filter(item => item.system.id !== "path");
    delete actor.system.advantages.path;
    await checkRoll(actor, "combination", "manipulation", "path", 3, "Manipulation (3)");
});

test("a present PC Road rated zero still has its name on the card", async () => {
    await checkRoll(vampire("PC", "QA Road", 0), "combination", "manipulation", "path", 3, "QA Road (0)");
});
