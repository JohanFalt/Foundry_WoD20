import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const { DialogPower, HekauPower } = await import("../module/dialogs/dialog-power.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

function mummy() {
    const ability = (id, value, speciality = "") => ({ _id: id, type: "Ability", system: { id, label: id, value, speciality,
        type: "wod.types.knowledgeability", settings: { isvisible: true } } });
    const actor = {
        _id: "mummy", name: "Mummy", type: "PC",
        items: [ability("occult", 4, "Rites"), ability("medicine", 2), ability("craft", 5, "Amulets"),
            { _id: "hekau", name: "Alchemy", type: "Power", system: { value: 3 } }],
        system: {
            attributes: { wits: { label: "Wits", value: 3, total: 3, speciality: "" } },
            abilities: {}, advantages: {}, conditions: {},
            health: { damage: { woundpenalty: 0, woundlevel: "" } },
            settings: { splat: "mummy", powers: {} }, listdata: { powerAbilities: [] }
        }
    };
    actor.items.get = id => actor.items.find(item => item._id === id);
    actor.getEmbeddedDocument = (_, id) => actor.items.get(id);
    actor.api = new PCActorAPI(actor);
    return actor;
}

async function roll(dice1, dice2) {
    const actor = mummy();
    const env = installFoundryEnv({ config: { specialityLevel: 4 }, actors: [actor] });
    const dialog = new DialogPower(actor, new HekauPower({ _id: "power", name: "Test", type: "Power", system: {
        type: "wod.types.hekaupower", parentid: "hekau", dice1, dice2, bonus: 0, difficulty: 6, description: "", details: ""
    } }));
    await dialog.getData();
    const dice = installScriptedRoll(Array(12).fill(6));
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(env.chatMessages.length, 1);
    return { count: dice.rolls.length, title: env.renderedTemplates.at(-1).data.data.title, object: dialog.object };
}

test("a PC Hekau power adds an Ability in dice1 to the Hekau rating", async () => {
    const { count, title, object } = await roll("occult", "");
    assert.equal(count, 7);
    assert.ok(title.includes("occult (4)") && title.includes("Alchemy (3)"), title);
    assert.equal(object.specialityText, "Rites");
});

test("a PC Hekau power adds the Abilities in both slots and keeps both specialties", async () => {
    const { count, title, object } = await roll("occult", "craft");
    assert.equal(count, 9);
    assert.ok(title.includes("occult (4)") && title.includes("craft (5)"), title);
    assert.equal(object.specialityText, "Rites, Amulets");
});

test("a PC Hekau power with an Attribute in dice1 keeps its pool", async () => {
    assert.equal((await roll("wits", "")).count, 6);
    assert.equal((await roll("wits", "medicine")).count, 5);
});
