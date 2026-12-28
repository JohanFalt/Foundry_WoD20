import test from "node:test";
import assert from "node:assert/strict";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";
import { installScriptedRoll } from "./helpers/scripted-roll.mjs";

installFoundryEnv();
// The general roll dialog adds a CSS class to its options, as Foundry's base class allows
globalThis.FormApplication = class {
    constructor(object, options) { this.object = object; this.options = { classes: [], ...options }; }
    getData() { return { object: this.object }; }
};
const { DialogGeneralRoll, GeneralRoll } = await import("../module/dialogs/dialog-generalroll.js");
const { DialogPower, Power } = await import("../module/dialogs/dialog-power.js");
const { DialogRoll: DialogTrait, OtherTrait } = await import("../module/dialogs/dialog-trait.js");
const { DialogItem, Magicitem } = await import("../module/dialogs/dialog-item.js");
const { default: PCActorAPI } = await import("../module/actor/api-handler.js");

function changeling(type, nightmare = 2) {
    const traits = {
        glamour: { label: "Glamour", permanent: 4, temporary: 4, roll: 4 },
        willpower: { label: "Willpower", permanent: 3, temporary: 3, roll: 3 }
    };
    if (nightmare !== null) traits.nightmare = { label: "Nightmare", permanent: 0, temporary: nightmare, roll: 0 };

    const actor = {
        _id: "changeling", name: "Changeling", type, items: [],
        system: {
            attributes: {}, abilities: {}, advantages: {}, conditions: {},
            health: { damage: { woundpenalty: 0, woundlevel: "" } },
            settings: { splat: "changeling", variantsheet: "changeling", dicesetting: "", powers: {} },
            listdata: { powerAbilities: [] }
        }
    };
    if (type === "PC") {
        for (const [id, values] of Object.entries(traits)) {
            const item = { _id: id, type: "Advantage", system: { id, ...values, settings: { useroll: true, isvisible: true } } };
            actor.items.push(item);
            actor.system.advantages[id] = structuredClone(item);
        }
        actor.api = new PCActorAPI(actor);
    }
    else {
        actor.system.advantages = traits;
    }
    actor.items.get = id => actor.items.find(item => item._id === id);
    actor.getEmbeddedDocument = async (documentName, id) => actor.items.get(id);
    return actor;
}

/** Fills the dialog, rolls it and returns the pool and the Nightmare dice on the chat card. */
async function rollDialog(open, rollMethod, actor) {
    const env = installFoundryEnv({ actors: [actor] });
    const dialog = open();
    dialog.render = () => {};
    dialog.close = () => {};
    await dialog.getData();
    dialog.object.canRoll = true;
    installScriptedRoll(Array(20).fill(6));
    await dialog[rollMethod]();
    await new Promise(resolve => setImmediate(resolve));
    const result = env.renderedTemplates.at(-1).data.data.multipleresult[0];
    return [result.dices.length, result.specialDices];
}

const sheetRoll = (actor, key) => rollDialog(
    () => new DialogGeneralRoll(actor, new GeneralRoll(key, "noability", actor)), "_generalRoll", actor);

const item = (type, dice1) => ({
    _id: "item", name: "Item", type, system: {
        type: type === "Trait" ? "wod.types.othertraits" : "wod.types.treasure",
        dice1, dice2: "", bonus: 0, difficulty: 6, description: "", details: ""
    }
});

const dialogs = {
    power: (actor, dice1) => rollDialog(() => new DialogPower(actor, new Power(item("Power", dice1))), "_rollPower", actor),
    trait: (actor, dice1) => rollDialog(() => new DialogTrait(actor, new OtherTrait(item("Trait", dice1))), "_rollPower", actor),
    item: (actor, dice1) => rollDialog(() => new DialogItem(actor, new Magicitem(item("Item", dice1))), "_rollPower", actor)
};

for (const type of ["PC", "Changeling"]) {
    test(`${type} a Glamour roll from the sheet has Nightmare dice and the same pool`, async () => {
        assert.deepEqual(await sheetRoll(changeling(type), "glamour"), [4, 2]);
        assert.deepEqual(await sheetRoll(changeling(type), "willpower"), [3, 0]);
    });

    test(`${type} an actor without Nightmare gets no Nightmare dice`, async () => {
        assert.deepEqual(await sheetRoll(changeling(type, null), "glamour"), [4, 0]);
    });

    test(`${type} the Glamour dialog shows the same Nightmare dice as the roll, bonus included`, async () => {
        const actor = changeling(type, 8);
        const env = installFoundryEnv({ actors: [actor] });
        const dialog = new DialogGeneralRoll(actor, new GeneralRoll("glamour", "noability", actor));
        dialog.render = () => {};
        dialog.close = () => {};

        assert.equal((await dialog.getData()).nightmarePreview.total, 4);

        dialog.object.bonus = 2;
        const { nightmarePreview } = await dialog.getData();
        assert.deepEqual([nightmarePreview.count, nightmarePreview.total], [6, 6]);
        assert.equal(nightmarePreview.dices.length, 6);

        dialog.object.canRoll = true;
        installScriptedRoll(Array(6).fill(6));
        await dialog._generalRoll();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(env.renderedTemplates.at(-1).data.data.multipleresult[0].specialDices, 6);
    });

    test(`${type} the sheet roll shows no Nightmare dice without Nightmare or Glamour`, async () => {
        for (const [nightmare, key] of [[0, "glamour"], [2, "willpower"]]) {
            const actor = changeling(type, nightmare);
            installFoundryEnv({ actors: [actor] });
            const dialog = new DialogGeneralRoll(actor, new GeneralRoll(key, "noability", actor));
            assert.equal((await dialog.getData()).nightmarePreview, undefined);
        }
    });

    for (const [name, open] of Object.entries(dialogs)) {
        test(`${type} a ${name} roll has Nightmare dice only with Glamour`, async () => {
            assert.deepEqual(await open(changeling(type), "glamour"), [4, 2]);
            assert.deepEqual(await open(changeling(type), "willpower"), [3, 0]);
        });
    }
}
