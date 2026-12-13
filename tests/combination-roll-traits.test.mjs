import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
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
const baseline = {
    disciplinepower: "71ef69cda67731d0cc0d5828d3359f97cf6ca84e86c19ece19fd59e6b396bb9d",
    power: "242b72cf103051b9488e320e1867d5d72ce95dcb82521b97e628e922e472f5e4",
    edgepower: "e28e49f702f62219eab3c2a91168e0349d3a7bdd1d31a80e51ca9190d3ff5453",
    othertraits: "f1c29a49a91862476cfbf469a026b342509b04126e715ea1756ab17f374518df",
    gift: "9f4a389e78354fcfd0ccb37073e33ff8ea255a17b6c0408c393407bb6e88502c",
    charm: "db7545bdba86e5dde2c23b0581eeaa634d2cdfeec0a175d9e2ab242cadeec1d7",
};
for (const [type, expected] of Object.entries(baseline)) {
    test(`retains both baseline selectors for ${type}`, () => {
        const lists = [];
        for (const edition of ["20th", "5th"]) {
            installFoundryEnv({ config: { attributeSettings: edition } });
            for (const actor of [null, vampire("PC"), vampire("Vampire")]) {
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
