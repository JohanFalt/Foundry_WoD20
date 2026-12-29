import assert from "node:assert/strict";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createBonus, createPcActor } from "./helpers/fake-actor.mjs";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { mockPowerBalance } from "./helpers/power-balance.mjs";

installFoundryEnv();
globalThis.Actor = class { _onUpdate() {} _onUpdateDescendantDocuments() {} };
foundry.appv1 = {sheets: {ActorSheet: class {}}};
const { WoDActor } = await import("../module/actor/data/wod-actor-base.js");
const { default: WerewolfActorSheet } = await import("../module/actor/template/werewolf-actor-sheet.js");
const { default: MortalActorSheet } = await import("../module/actor/template/mortal-actor-sheet.js");
const { default: VampireActorSheet } = await import("../module/actor/template/vampire-actor-sheet.js");
const { default: MageActorSheet } = await import("../module/actor/template/mage-actor-sheet.js");
const { default: ChangingBreedActorSheet } = await import("../module/actor/template/changingbreed-actor-sheet.js");
const { payPowerCost, writePowerBalance } = await import("../module/scripts/power-costs.js");

for (const resource of ["rage", "gnosis", "willpower"]) {
    test(`a legacy Crinos shift and its Bonus recalculation preserve a newer ${resource} payment`, async t => {
        const bonus = createBonus({type: "attribute_buff", value: 2, settingtype: "dexterity", isactive: false});
        bonus.id = bonus._id;
        bonus.system.parentid = "crinos";
        const actor = Object.assign(new WoDActor(), createPcActor({type: "Werewolf", permission: 3, items: [bonus], system: {
            traits: {health: {totalhealthlevels: {max: 0, value: 0}}},
            settings: {variant: "general", presentform: "wod.shapes.homid",
                isupdated: true, hasrage: true, hasgnosis: true,
                abilities: {defaultmaxvalue: 5}, powers: {defaultmaxvalue: 5}},
            advantages: Object.fromEntries(["rage", "gnosis", "willpower"].map(key =>
                [key, {max: 10, permanent: 4, temporary: 4, roll: 4}])),
            shapes: Object.fromEntries(["homid", "glabro", "crinos", "hispo", "lupus"].map(key =>
                [key, {label: `wod.shapes.${key}`, isactive: key === "homid"}])),
            abilities: {}
        }}));
        installFoundryEnv({actors: [actor], config: {attributeSettings: "20th", rollSettings: true}});
        const effects = mockPowerBalance(actor, resource).effects;
        const errors = [];
        ui.notifications.error = message => errors.push(message);

        const clone = foundry.utils.duplicate;
        foundry.utils.duplicate = data => data === actor ? structuredClone({
            _id: actor.id, type: actor.type, name: actor.name, system: actor.system,
            items: actor.items, flags: {worldofdarkness: {[resource + "CostReceipt"]: actor.getFlag()}}, effects: [...effects]
        }) : clone(data);
        foundry.utils.diffObject = function diff(before, after) {
            return Object.fromEntries(Object.entries(after).flatMap(([key, value]) => {
                if (isDeepStrictEqual(before[key], value)) return [];
                if (value?.constructor === Object && before[key]?.constructor === Object) return [[key, diff(before[key], value)]];
                return [[key, value]];
            }));
        };
        function apply(target, patch) {
            for (const [key, value] of Object.entries(patch)) {
                if (value?.constructor === Object && target[key]?.constructor === Object) apply(target[key], value);
                else target[key] = structuredClone(value);
            }
        }
        actor.getEmbeddedDocument = (_, id) => actor.items.find(item => item.id === id);
        const actorWrites = [];
        const descendant = Promise.withResolvers();
        actor.update = async patch => {
            actorWrites.push(structuredClone(patch));
            apply(actor, patch);
            if (patch.system?.settings?.isupdated === false) await actor._onUpdate(patch, {}, "owner-b");
            else descendant.resolve();
            return actor;
        };

        const sentBonus = Promise.withResolvers();
        const releaseBonus = Promise.withResolvers();
        actor.updateEmbeddedDocuments = async (type, changes) => {
            assert.equal(type, "Item");
            assert.deepEqual(changes, [{_id: bonus.id, "system.isactive": true}]);
            sentBonus.resolve();
            await releaseBonus.promise;
            bonus.system.isactive = true;
            actor._onUpdateDescendantDocuments(actor, "items", [bonus], changes, {}, "owner-b");
            await descendant.promise;
        };

        const sheet = Object.assign(Object.create(WerewolfActorSheet.prototype), {actor, render() {}});
        const shift = sheet._onShiftForm({preventDefault() {}, currentTarget: {dataset: {form: "wod.shapes.crinos"}}});
        await sentBonus.promise;
        assert.equal(await payPowerCost(actor, {resource, amount: 1}), true);
        const paid = actor.getFlag();
        releaseBonus.resolve();
        await shift;

        assert.deepEqual(errors, []);
        assert.equal(actor.system.shapes.crinos.isactive, true);
        assert.equal(actor.system.shapes.homid.isactive, false);
        assert.equal(bonus.system.isactive, true);
        assert.equal(actor.system.attributes.dexterity.total, 4);
        assert.equal(actor.system.advantages[resource].temporary, 3);
        assert.equal(actor.getFlag(), paid);
        assert.ok(effects.has(paid));
        assert.ok(actorWrites.some(patch => patch.system?.shapes?.crinos?.isactive === true));
        for (const patch of actorWrites) {
            assert.deepEqual(Object.keys(patch), ["system"]);
            for (const key of ["rage", "gnosis", "willpower"]) assert.equal(patch.system.advantages?.[key]?.temporary, undefined);
        }

        const original = globalThis.$;
        globalThis.$ = () => ({0: {dataset: {name: `advantages.${resource}.temporary`}}, find: () => ({length: 10})});
        t.after(() => { if (original === undefined) delete globalThis.$; else globalThis.$ = original; });
        await sheet._onDotCounterChange({preventDefault() {}, currentTarget: {dataset: {type: "Mortal", index: "1"}, parentNode: {}}});
        assert.equal(actor.system.advantages[resource].temporary, 2);
        assert.notEqual(actor.getFlag(), paid);
        assert.ok(effects.has(actor.getFlag()));
    });
}

function legacyActor(type, resource) {
    const actor = Object.assign(new WoDActor(), createPcActor({type, permission: 3, system: {
        abilities: {},
        traits: {health: {totalhealthlevels: {max: 0, value: 0}}},
        settings: {isupdated: true, abilities: {defaultmaxvalue: 5}, powers: {defaultmaxvalue: 5}},
        advantages: {
            willpower: {permanent: 4, temporary: 4, max: 10, roll: 4},
            rage: {permanent: 4, temporary: 4, max: 10, roll: 4},
            arete: {permanent: 1}
        },
        paradox: {temporary: 0, permanent: 0},
        ...(type === "Changing Breed" && {shapes: Object.fromEntries(
            ["homid", "glabro", "crinos", "hispo", "lupus"].map(key =>
                [key, {label: `wod.shapes.${key}`, isactive: key === "homid"}])
        )})
    }}));
    installFoundryEnv({actors: [actor], config: {attributeSettings: "20th", rollSettings: true}});
    const writes = [], errors = [];
    const ledger = mockPowerBalance(actor, resource, patch => {
        const permanent = patch[`system.advantages.${resource}.permanent`];
        if (permanent !== undefined) ledger.pool.permanent = permanent;
        writes.push(structuredClone(patch));
    });
    const clone = foundry.utils.duplicate;
    foundry.utils.duplicate = data => data === actor ? structuredClone({
        _id: actor.id, type, system: actor.system, items: [],
        flags: {worldofdarkness: {[resource + "CostReceipt"]: actor.getFlag()}}, effects: [...ledger.effects]
    }) : clone(data);
    ui.notifications.error = message => errors.push(message);
    function apply(target, patch) {
        for (const [key, value] of Object.entries(patch)) {
            if (value?.constructor === Object && target[key]?.constructor === Object) apply(target[key], value);
            else target[key] = structuredClone(value);
        }
    }
    actor.update = async patch => {
        writes.push(structuredClone(patch));
        apply(actor, patch);
        return actor;
    };
    const Sheet = {Mortal: MortalActorSheet, Vampire: VampireActorSheet, Mage: MageActorSheet,
        "Changing Breed": ChangingBreedActorSheet}[type];
    const sheet = Object.assign(Object.create(Sheet.prototype), {actor});
    return {actor, sheet, writes, errors, ...ledger};
}

for (const type of ["Mortal", "Vampire", "Mage", "Changing Breed"]) {
    test(`${type} sheet, actor recalculation and Item recalculation keep newer payments`, async () => {
        const resource = type === "Changing Breed" ? "rage" : "willpower";
        const {actor, sheet, pool, effects, writes, errors} = legacyActor(type, resource);
        assert.equal(await writePowerBalance(actor, resource, 4), true);
        const firstReceipt = actor.getFlag();

        const sentSheet = Promise.withResolvers(), releaseSheet = Promise.withResolvers();
        const update = actor.update;
        actor.update = async patch => {
            sentSheet.resolve();
            await releaseSheet.promise;
            return update(patch);
        };
        const edit = sheet._onsheetChange({preventDefault() {}, currentTarget: {
            dataset: {source: "attribute", attribute: "dexterity"}, value: "2"
        }});
        await sentSheet.promise;
        assert.equal(await payPowerCost(actor, {resource, amount: 1}), true);
        const sheetReceipt = actor.getFlag();
        releaseSheet.resolve();
        await edit;
        actor.update = update;
        assert.notEqual(sheetReceipt, firstReceipt);
        assert.equal(pool.temporary, 3);
        assert.equal(actor.system.attributes.dexterity.bonus, 2);

        const awaitingItem = Promise.withResolvers(), itemAck = Promise.withResolvers();
        actor._setItems = async () => { awaitingItem.resolve(); await itemAck.promise; };
        const recalc = actor._onUpdate({}, {}, "owner-b");
        await awaitingItem.promise;
        assert.equal(await payPowerCost(actor, {resource, amount: 1}), true);
        const recalcReceipt = actor.getFlag();
        itemAck.resolve();
        await recalc;
        assert.equal(pool.temporary, 2);
        assert.equal(actor.getFlag(), recalcReceipt);
        assert.equal(actor.system.attributes.dexterity.total, 4);

        const loadingActor = Promise.withResolvers(), loaded = Promise.withResolvers();
        const written = Promise.withResolvers();
        game.actors.get = async () => { loadingActor.resolve(); await loaded.promise; return actor; };
        actor.update = async patch => { await update(patch); written.resolve(); return actor; };
        actor._onUpdateDescendantDocuments(actor, "items", [{type: "Bonus"}], [], {}, "owner-b");
        await loadingActor.promise;
        assert.equal(await payPowerCost(actor, {resource, amount: 1}), true);
        const lastReceipt = actor.getFlag();
        loaded.resolve();
        await written.promise;
        assert.equal(pool.temporary, 1);
        assert.equal(actor.getFlag(), lastReceipt);
        assert.ok(effects.has(lastReceipt));
        assert.ok(!effects.has(firstReceipt) && !effects.has(sheetReceipt) && !effects.has(recalcReceipt));
        assert.deepEqual(errors, []);
        const ordinaryWrites = writes.filter(patch => patch.system);
        assert.equal(ordinaryWrites.length, 3);
        for (const patch of ordinaryWrites) {
            assert.deepEqual(Object.keys(patch), ["system"]);
            assert.equal(patch.system.advantages?.[resource]?.temporary, undefined);
        }
    });
}

test("lowering legacy permanent Willpower clamps temporary Willpower in the same receipt write", async () => {
    const {actor, sheet, pool, effects, writes} = legacyActor("Mortal", "willpower");
    await writePowerBalance(actor, "willpower", 4);
    const oldReceipt = actor.getFlag();
    await sheet._assignToActorField(["advantages", "willpower", "permanent"], 2);
    assert.deepEqual([pool.temporary, pool.permanent], [2, 2]);
    assert.equal(writes.length, 2);
    assert.equal(writes.at(-1)["system.advantages.willpower.permanent"], 2);
    assert.equal(writes.at(-1)["system.advantages.willpower.temporary"], 2);
    assert.ok(effects.has(actor.getFlag()) && !effects.has(oldReceipt));
});

test("recalculation caps a legacy Willpower pool when V5 attributes lower its permanent rating", async () => {
    const {actor, pool, effects, errors} = legacyActor("Mortal", "willpower");
    Object.assign(CONFIG.worldofdarkness, {attributeSettings: "5th", fifthEditionWillpowerSetting: "5th"});
    actor.system.attributes.composure = {value: 1};
    actor.system.attributes.resolve = {value: 2};
    actor.system.settings.isupdated = false;
    await writePowerBalance(actor, "willpower", 4);
    const oldReceipt = actor.getFlag();
    await actor._onUpdate({}, {}, "owner-b");
    assert.deepEqual(errors, []);
    assert.deepEqual([pool.temporary, pool.permanent], [3, 3]);
    assert.ok(effects.has(actor.getFlag()) && !effects.has(oldReceipt));
});
