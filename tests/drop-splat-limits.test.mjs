import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

// PR-007 regression: a Splat with different ability and power limits must hand each limit
// to its own actor field, and the stored values must survive the PC's data preparation
// that runs again after a world reload. Node fixture with Foundry stand-ins, not a Foundry run.
installFoundryEnv();
globalThis.foundry.utils.duplicate = value => JSON.parse(JSON.stringify(value));
globalThis.Actor ??= class {};
game.packs = { get: () => undefined };
game.items = [];
globalThis.Dialog = { confirm: options => options.yes() };

const { default: DropHelper } = await import("../module/scripts/drop-helpers.js");
const { WoDActor } = await import("../module/actor/data/wod-actor-base.js");

const DAMAGE_TYPES = ["bashing", "lethal", "aggravated"];
const soak = () => ({
    ...Object.fromEntries(DAMAGE_TYPES.map(type => [type, { bonus: 0, isrollable: true }])),
    chimerical: Object.fromEntries(DAMAGE_TYPES.map(type => [type, { bonus: 0, isrollable: false }]))
});

/** Custom world copy of a mortal Splat; only the two limits differ from the standard 5/5. */
function customSplat(abilitiesMax, powersMax) {
    return {
        uuid: "Item.custom-splat", type: "Splat", name: `Custom ${abilitiesMax}/${powersMax}`,
        system: {
            settings: { id: "mortal", game: "mortal", era: "modern", variant: "general", variantsheet: "mortal",
                usechimerical: false, attributes: { defaultmaxvalue: 5 },
                abilities: { defaultmaxvalue: abilitiesMax }, powers: { defaultmaxvalue: powersMax }, soak: soak() },
            abilities: [], advantages: [], features: [], powers: [], health: {},
            bio: [{ key: "concept", label: "wod.bio.concept", value: "", type: "input", listdata: "" }]
        }
    };
}

/** Fresh PC; update() stores a JSON copy like a database write. */
function freshPC() {
    const actor = {
        _id: "pc", name: "PC", type: "PC", isOwner: true, items: [], stored: null,
        system: {
            attributes: {}, health: {}, abilities: {}, advantages: {},
            traits: { health: { totalhealthlevels: { value: 7, max: 7 } } },
            bio: { splatfields: {} },
            settings: { iscreated: true, era: "wod.era.modern", splat: "", game: "", variant: "", variantsheet: "",
                usechimerical: false, attributes: { defaultmaxvalue: 5 }, abilities: { defaultmaxvalue: 5 },
                powers: { defaultmaxvalue: 5 }, soak: soak() }
        },
        async createEmbeddedDocuments() {}, async deleteEmbeddedDocuments() {}, async updateEmbeddedDocuments() {},
        async update(data) { actor.stored = JSON.parse(JSON.stringify(data)); actor.system = actor.stored.system; }
    };
    return actor;
}

const limits = system => [system.settings.abilities.defaultmaxvalue, system.settings.powers.defaultmaxvalue];

for (const [abilitiesMax, powersMax] of [[5, 5], [6, 8], [8, 6]]) {
    test(`Splat ${abilitiesMax}/${powersMax}: limits stored and kept after reload`, async () => {
        const actor = freshPC();
        assert.deepEqual(limits(actor.system), [5, 5], "fresh PC");

        await DropHelper.DropSplatToActor(actor, customSplat(abilitiesMax, powersMax));
        assert.deepEqual(limits(actor.stored.system), [abilitiesMax, powersMax], "written by actor.update()");

        // Reload: data comes back from storage and the PC's preparation normalises the limits again.
        const reloaded = JSON.parse(JSON.stringify(actor.stored));
        await WoDActor.prototype._setAbilityMaxValue.call(reloaded, reloaded);
        assert.deepEqual(limits(reloaded.system), [abilitiesMax, powersMax], "after reload preparation");
    });
}
