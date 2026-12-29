import test from "node:test";
import assert from "node:assert/strict";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogPower, Gift, Power } = await import("../module/dialogs/dialog-power.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

function werewolf(type = "PC", glory = 4) {
    const advantages = {
        // Renown has no standalone roll, so its saved roll is stale
        glory: { group: "renown", permanent: glory, roll: 1, useroll: false },
        rage: { group: "temper", permanent: 5, roll: 2, useroll: true },
        gnosis: { group: "temper", permanent: 6, roll: 6, useroll: true }
    };
    const actor = {
        _id: "werewolf", name: "Werewolf", type, items: [],
        system: {
            attributes: { wits: { label: "Wits", value: 3, total: 3, speciality: "" } },
            abilities: {}, advantages: {}, conditions: {},
            health: { damage: { woundpenalty: 0, woundlevel: "" } },
            settings: { splat: "werewolf", powers: {} },
            listdata: { powerAbilities: [] }
        }
    };
    if (type === "PC") {
        for (const [id, { useroll, ...values }] of Object.entries(advantages)) {
            const item = { _id: id, type: "Advantage", system: { id, label: id, ...values, settings: { useroll, isvisible: true } } };
            actor.items.push(item);
            actor.system.advantages[id] = structuredClone(item);
        }
        actor.items.push({ _id: "rituals", type: "Ability", system: { id: "rituals", label: "rituals", value: 2,
            type: "wod.types.knowledgeability", speciality: "", settings: { isvisible: true } } });
        actor.api = new PCActorAPI(actor);
    }
    else {
        for (const id of ["rage", "gnosis"]) actor.system.advantages[id] = { label: id, roll: advantages[id].roll };
        actor.system.renown = { glory: { permanent: glory } };
        actor.system.abilities.rituals = { _id: "rituals", label: "rituals", altlabel: "", value: 2, speciality: "" };
    }
    actor.items.get = id => actor.items.find(item => item._id === id);
    return actor;
}

async function checkRoll(actor, type, dice1, dice2, count, captions) {
    const env = installFoundryEnv({ actors: [actor] });
    const item = { _id: "power", name: "Test power", type: "Power", system: {
        type: "wod.types." + type, dice1, dice2, bonus: 0, difficulty: 6, description: "", details: ""
    } };
    actor.items.push(item);
    const dialog = new DialogPower(actor, type === "power" ? new Power(item) : new Gift(item));
    const { object } = await dialog.getData();
    const shown = [`${object.attributeName} (${object.attributeValue})`];
    if (dice2) shown.push(`${object.abilityName} (${object.abilityValue})`);
    assert.deepEqual(shown, captions);

    const dice = installScriptedRoll(Array(Math.max(count, 1)).fill(6));
    await dialog._rollPower();
    actor.items.pop();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(dice.rolls.length, count);
    assert.equal(env.chatMessages.length, 1);
    for (const caption of captions) {
        assert.ok(env.renderedTemplates.at(-1).data.data.title.includes(caption), caption);
    }
}

test("a new PC Renown track contributes permanent dots in either field of every Power", async () => {
    const actor = werewolf();
    const item = actor.api.getAdvantage("glory");
    Object.assign(item.system, {id: "newtrack", label: "New track", temporary: 9});
    for (const type of ["gift", "rite", "power"]) {
        await checkRoll(actor, type, "wits", "newtrack", 7, ["Wits (3)", "New track (4)"]);
        await checkRoll(actor, type, "newtrack", "wits", 7, ["New track (4)", "Wits (3)"]);
    }
    // Set to have a roll of its own, it uses the stored roll.
    item.system.settings.useroll = true;
    for (const type of ["gift", "rite", "power"]) {
        await checkRoll(actor, type, "wits", "newtrack", 4, ["Wits (3)", "New track (1)"]);
    }
});

test("a Renown, Virtue or Hunter Virtue the PC lacks adds no dice in either slot", async () => {
    const hidden = werewolf();
    hidden.api.getAdvantage("glory").system.settings.isvisible = false;
    for (const [actor, id, name] of [[werewolf(), "ferocity", "wod.advantages.ferocity"], [hidden, "glory", "wod.advantages.glory"],
        [werewolf(), "conviction", "wod.advantages.virtue.conviction"], [werewolf(), "zeal", "wod.advantages.virtue.zeal"]]) {
        const missing = `${name} (wod.dialog.power.notset) (0)`;
        for (const type of ["gift", "power"]) {
            await checkRoll(actor, type, "wits", id, 3, ["Wits (3)", missing]);
            await checkRoll(actor, type, id, "wits", 3, [missing, "Wits (3)"]);
        }
    }
});

for (const type of ["gift", "rite", "power"]) {
    test(`PC ${type} rolls the permanent Renown rating in either slot`, async () => {
        await checkRoll(werewolf(), type, "wits", "glory", 7, ["Wits (3)", "glory (4)"]);
        await checkRoll(werewolf(), type, "glory", "wits", 7, ["glory (4)", "Wits (3)"]);
        await checkRoll(werewolf(), type, "glory", "", 4, ["glory (4)"]);
    });
}

test("a PC Power rolls a rollable Advantage in either slot, also together with Renown", async () => {
    for (const type of ["gift", "rite", "disciplinepower", "edgepower", "power"]) {
        await checkRoll(werewolf(), type, "wits", "gnosis", 9, ["Wits (3)", "gnosis (6)"]);
        await checkRoll(werewolf(), type, "gnosis", "rage", 8, ["gnosis (6)", "rage (2)"]);
        await checkRoll(werewolf(), type, "gnosis", "glory", 10, ["gnosis (6)", "glory (4)"]);
    }
});

test("Willpower in dice2 brings its specialties in 5th edition, like in dice1", async () => {
    const actor = werewolf();
    actor.system.attributes.composure = { label: "Composure", value: 4, total: 4, speciality: "Steady" };
    actor.system.attributes.resolve = { label: "Resolve", value: 5, total: 5, speciality: "Focused" };
    actor.items.push({ _id: "willpower", type: "Advantage", system: { id: "willpower", label: "wod.advantages.willpower",
        group: "", permanent: 7, roll: 7, settings: { useroll: true, isvisible: true } } });
    for (const [edition, text] of [["5th", "Steady, Focused"], ["20th", ""]]) {
        for (const [dice1, dice2] of [["wits", "willpower"], ["willpower", "wits"]]) {
            installFoundryEnv({ config: { attributeSettings: edition, specialityLevel: 4 }, actors: [actor] });
            const dialog = new DialogPower(actor, new Gift({ _id: "gift", name: "Gift", system: {
                type: "wod.types.gift", dice1, dice2, bonus: 0, difficulty: 6, description: "", details: "" } }));
            const { object } = await dialog.getData();
            assert.equal(object.attributeValue + object.abilityValue, 10);
            assert.equal(object.specialityText, text);
        }
    }
});

test("a Rite with Renown and Rituals adds both ratings", async () => {
    await checkRoll(werewolf(), "rite", "glory", "rituals", 6, ["glory (4)", "rituals (2)"]);
});

test("Renown with a permanent rating of zero adds no dice", async () => {
    await checkRoll(werewolf("PC", 0), "gift", "wits", "glory", 3, ["Wits (3)", "glory (0)"]);
    await checkRoll(werewolf("PC", 0), "gift", "glory", "wits", 3, ["glory (0)", "Wits (3)"]);
});

for (const type of ["PC", "Werewolf"]) {
    test(`${type} Gifts and Rites with Rage, Gnosis or an Attribute keep their pools`, async () => {
        for (const power of ["gift", "rite"]) {
            await checkRoll(werewolf(type), power, "rage", "", 2, ["rage (2)"]);
            await checkRoll(werewolf(type), power, "gnosis", "rituals", 8, ["gnosis (6)", "rituals (2)"]);
            await checkRoll(werewolf(type), power, "wits", "rituals", 5, ["Wits (3)", "rituals (2)"]);
        }
    });
}

test("a legacy Werewolf Gift still ignores Renown", async () => {
    const actor = werewolf("Werewolf");
    const dialog = new DialogPower(actor, new Gift({ _id: "gift", name: "Gift", system: {
        type: "wod.types.gift", dice1: "wits", dice2: "glory", bonus: 0, difficulty: 6, description: "", details: ""
    } }));
    const { object } = await dialog.getData();
    assert.deepEqual([object.attributeValue, object.abilityValue, object.abilityName], [3, 0, ""]);
});
