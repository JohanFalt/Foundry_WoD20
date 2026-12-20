import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogRoll, OtherTrait } = await import("../module/dialogs/dialog-trait.js");
const { DialogItem, Magicitem } = await import("../module/dialogs/dialog-item.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

function character(type) {
    const abilities = { occult: [4, "Rites"], medicine: [2, "Surgery"], craft: [1, "Amulets"] };
    const actor = {
        _id: "actor", name: "Actor", type, items: [],
        system: {
            attributes: { wits: { label: "Wits", value: 4, total: 4, speciality: "Quick" },
                strength: { label: "Strength", value: 2, total: 2, speciality: "" } },
            abilities: {}, advantages: {}, conditions: {},
            health: { damage: { woundpenalty: 0, woundlevel: "" } },
            settings: { splat: "vampire", powers: {} }, listdata: { powerAbilities: [] }
        }
    };
    for (const [id, [value, speciality]] of Object.entries(abilities)) {
        if (type === "PC") {
            actor.items.push({ _id: id, type: "Ability", system: { id, label: id, value, speciality, settings: {} } });
        }
        else {
            actor.system.abilities[id] = { _id: id, label: id, value, speciality };
        }
    }
    actor.items.get = id => actor.items.find(item => item._id === id);
    if (type === "PC") actor.api = new PCActorAPI(actor);
    return actor;
}

const dialogs = {
    "Other Trait": (actor, system) => new DialogRoll(actor, new OtherTrait({ name: "Trait", type: "Trait",
        system: { ...system, type: "wod.types.othertraits" } })),
    "magic item": (actor, system) => new DialogItem(actor, new Magicitem({ name: "Item", type: "Item",
        system: { ...system, type: "wod.types.treasure" } }))
};

function open(kind, type, dice1, dice2) {
    const actor = character(type);
    const env = installFoundryEnv({ config: { specialityLevel: 4 }, actors: [actor] });
    const dialog = dialogs[kind](actor, { value: 0, dice1, dice2, bonus: 0, difficulty: 6, description: "", details: "" });
    dialog.close = () => {};
    return { dialog, env };
}

for (const kind of Object.keys(dialogs)) {
    for (const type of ["PC", "Vampire"]) {
        test(`${type} ${kind} with a specialty Ability in dice2 opens and rolls both traits`, async () => {
            const { dialog, env } = open(kind, type, "strength", "occult");
            const { object } = await dialog.getData();
            assert.equal(object.hasSpeciality, true);
            assert.equal(object.specialityText, "Rites");

            const dice = installScriptedRoll(Array(6).fill(6));
            await dialog._rollPower();
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(dice.rolls.length, 6);
            assert.ok(env.renderedTemplates.at(-1).data.data.title.includes("occult (4)"));
        });

        test(`${type} ${kind} lists the specialties of both traits once, also after a re-render`, async () => {
            const { dialog } = open(kind, type, "wits", "occult");
            for (let render = 0; render < 3; render++) {
                assert.equal((await dialog.getData()).object.specialityText, "Quick, Rites");
            }
        });

        test(`${type} ${kind} below the specialty level has no specialty, unless the Ability always has one`, async () => {
            const low = (await open(kind, type, "strength", "medicine").dialog.getData()).object;
            assert.equal(low.hasSpeciality, false);
            assert.equal(low.specialityText, "");
            const always = (await open(kind, type, "strength", "craft").dialog.getData()).object;
            assert.equal(always.hasSpeciality, true);
            assert.equal(always.specialityText, "Amulets");
        });
    }
}
