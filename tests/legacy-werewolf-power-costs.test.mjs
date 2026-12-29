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
const { payPowerCost } = await import("../module/scripts/power-costs.js");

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
