import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { registerFrom } from "./helpers/advantage-register.mjs";
import { actorDocument, createBonus, createPcActor } from "./helpers/fake-actor.mjs";

// Capacity bonuses (advantage_max_buff, #1447). Node fixture with Foundry stand-ins, not a Foundry run.
installFoundryEnv();
globalThis.Actor ??= class {};

const capacity = await import("../module/scripts/advantage-capacity.js");
const { WoDActor } = await import("../module/actor/data/wod-actor-base.js");
const { getNightmare } = await import("../module/scripts/nightmare-helpers.js");

const base = WoDActor.prototype;

function pool(id, { permanent = 0, temporary = 0, max = 10, usepermanent = false, highertemporary = false, isvisible = true } = {}) {
    return {
        _id: `adv-${id}`,
        type: "Advantage",
        name: id,
        system: {
            id, label: `wod.advantages.${id}`, permanent, temporary, max,
            settings: { usepermanent, usetemporary: true, highertemporary, isvisible }
        }
    };
}

const bonus = (id, value, options = {}) =>
    createBonus({ type: "advantage_max_buff", settingtype: id, value, _id: `bonus-${id}-${value}`, ...options });

const pc = (...items) => actorDocument(createPcActor({ items }));

test("the limit of a temporary pool is its max plus the active bonuses, never below 0", () => {
    const blood = pool("bloodpool", { temporary: 10 });
    const carried = {
        _id: "feature", type: "Feature", name: "feature",
        system: { isactive: true, bonuslist: [{ type: "advantage_max_buff", settingtype: "bloodpool", value: -1, isactive: true }] }
    };

    assert.equal(capacity.temporaryCap(pc(blood), blood.system), 10);
    assert.equal(capacity.temporaryCap(pc(blood, bonus("bloodpool", 2), carried), blood.system), 11);
    assert.equal(capacity.temporaryCap(pc(blood, bonus("bloodpool", 2, { isactive: false })), blood.system), 10);
    assert.equal(capacity.temporaryCap(pc(blood, bonus("yinchi", 2)), blood.system), 10);
    assert.equal(capacity.temporaryCap(pc(blood, bonus("bloodpool", -10), carried), blood.system), 0);
});

test("a legacy actor, and Advantages outside the pools, have no capacity limit of their own", () => {
    const blood = pool("bloodpool", { temporary: 10 });
    assert.equal(capacity.temporaryCap({ type: "Vampire", items: [] }, blood.system), undefined);

    for (const excluded of [
        pool("quintessence"), pool("paradox"), pool("corpus"),
        pool("rage", { usepermanent: true, highertemporary: true }),
        pool("banality", { highertemporary: true })
    ]) {
        assert.equal(capacity.temporaryCap(pc(excluded, bonus(excluded.system.id, 2)), excluded.system), undefined, excluded.system.id);
    }
});

test("the usable temporary points stop at the limit", () => {
    const blood = pool("bloodpool", { temporary: 10 });
    assert.equal(capacity.effectiveTemporary(pc(blood, bonus("bloodpool", -2)), blood.system), 8);
    assert.equal(capacity.effectiveTemporary(pc(blood, bonus("bloodpool", 2)), blood.system), 10);

    const nightmare = pool("nightmare", { temporary: 4 });
    const actor = pc(nightmare, bonus("nightmare", -8));
    actor.api = { getAdvantage: () => nightmare };
    assert.equal(getNightmare(actor), 2);
});

test("stored temporary points are only written down when they are above the limit, and max is never written", () => {
    const blood = pool("bloodpool", { temporary: 10 });
    const lowered = [];
    capacity.clampToCapacity(pc(blood, bonus("bloodpool", -1)), [blood], lowered);
    assert.deepEqual(lowered, [{ _id: "adv-bloodpool", "system.temporary": 9 }]);

    for (const value of [2, 0]) {
        const updates = [];
        capacity.clampToCapacity(pc(blood, bonus("bloodpool", value)), [blood], updates);
        assert.deepEqual(updates, [], `bonus ${value}`);
    }
});

test("generation still sets the Blood Pool max, and the bonus limits what is kept (13th generation)", () => {
    const run = (blood, value) => {
        const item = pool("bloodpool", { temporary: blood, max: 10 });
        item.system.perturn = 0;
        const actor = pc(item, bonus("bloodpool", value));
        Object.setPrototypeOf(actor, base);
        actor.system.bio = { splatfields: { generation: { value: 13, mod: 0 } } };
        actor.system.advantages = { bloodpool: structuredClone(item) };
        const updates = [];
        base._applyGenerationToBloodPool.call(actor, actor, "bloodpool", item, updates);
        capacity.clampToCapacity(actor, [item], updates);
        return updates.at(-1);
    };

    // Stored perturn is 0 here, so the generation step always writes.
    assert.equal(run(12, 2)["system.temporary"], 12);
    assert.equal(run(12, 2)["system.max"], 10);
    assert.equal(run(10, -1)["system.temporary"], 9);
    assert.equal(run(8, -1)["system.temporary"], 8);
});

test("a PC chooses among its own pools, and without an actor among the pools of the Splats", async () => {
    const splat = (gameId, advantages) => ({ type: "Splat", system: { settings: { game: gameId }, advantages } });
    const register = await registerFrom([
        splat("vampire", [pool("bloodpool"), pool("willpower", { usepermanent: true }), pool("rage", { highertemporary: true })]),
        splat("mage", [pool("quintessence"), pool("paradox", { highertemporary: true })]),
        splat("werewolf", [pool("bloodpool")])
    ]);
    game.worldofdarkness = { advantageTraits: register };

    assert.deepEqual(capacity.capacityTargetOptions(undefined).map(option => option.value), ["bloodpool", "willpower"]);
    assert.deepEqual(capacity.capacityTargetOptions(pc(pool("yinchi"), pool("quintessence"))).map(option => option.value), ["yinchi"]);
    assert.deepEqual(capacity.capacityTargetOptions({ type: "Vampire", items: [] }), []);

    // A saved target that the actor lacks stays selectable and does nothing.
    const saved = capacity.capacityTargetOptions(pc(pool("yinchi")), "bloodpool").find(option => option.value === "bloodpool");
    assert.match(saved.label, /^wod\.advantages\.bloodpool \(wod\.dialog\.power\.notset\)$/);
});

const rated = (id, values) => pool(id, { usepermanent: true, ...values });

test("a pool with a permanent rating is limited by it plus the bonus, also above the max", () => {
    const willpower = rated("willpower", { permanent: 5, temporary: 5 });

    assert.equal(capacity.temporaryCap(pc(willpower), willpower.system), 5);
    assert.equal(capacity.temporaryCap(pc(willpower, bonus("willpower", 1)), willpower.system), 6);
    assert.equal(capacity.temporaryCap(pc(willpower, bonus("willpower", -2)), willpower.system), 3);
    assert.equal(capacity.temporaryCap(pc(willpower, bonus("willpower", -10)), willpower.system), 0);

    const full = rated("willpower", { permanent: 10, temporary: 10 });
    assert.equal(capacity.temporaryCap(pc(full, bonus("willpower", 1)), full.system), 11);
});

test("Willpower, Gnosis and Glamour lose what is above the limit; permanent and max stay", () => {
    for (const id of ["willpower", "gnosis", "glamour"]) {
        const item = rated(id, { permanent: 5, temporary: 5 });
        const updates = [];
        capacity.clampToCapacity(pc(item, bonus(id, -2)), [item], updates);
        assert.deepEqual(updates, [{ _id: `adv-${id}`, "system.temporary": 3 }]);

        // With +1 the sixth point is kept, and it goes when the bonus does.
        const sixth = rated(id, { permanent: 5, temporary: 6 });
        const kept = [];
        capacity.clampToCapacity(pc(sixth, bonus(id, 1)), [sixth], kept);
        assert.deepEqual(kept, [], id);
        const removed = [];
        capacity.clampToCapacity(pc(sixth), [sixth], removed);
        assert.deepEqual(removed, [{ _id: `adv-${id}`, "system.temporary": 5 }]);
    }
});

test("an Item update keeps temporary points up to the limit of a PC", async () => {
    globalThis.Item ??= class {};
    const { WoDItem } = await import("../module/items/data/wod-item-base.js");
    const update = async (temporary, value) => {
        const item = rated("willpower", { permanent: 5, temporary: 5 });
        const actor = pc(item, bonus("willpower", value));
        actor.system.settings.powers = { defaultmaxvalue: 5 };
        const data = structuredClone(item);
        data.system.temporary = temporary;
        const result = await WoDItem.prototype._handleAdvantagesCalculations.call({ ...item, actor }, data);
        return [result.system.temporary, result.system.permanent, result.system.max];
    };

    assert.deepEqual(await update(6, 1), [6, 5, 10]);
    assert.deepEqual(await update(8, 1), [6, 5, 10]);
    assert.deepEqual(await update(5, -2), [3, 5, 10]);
    assert.deepEqual(await update(8, 0), [5, 5, 10]);
});

test("Willpower, Gnosis and Glamour are targets, Rage and Renown are not", () => {
    const actor = pc(
        rated("willpower", {}), rated("gnosis", {}), rated("glamour", {}),
        rated("rage", { highertemporary: true }), rated("glory", { highertemporary: true })
    );
    assert.deepEqual(capacity.capacityTargetOptions(actor).map(option => option.value), ["glamour", "gnosis", "willpower"]);
});

test("the PC sheet draws an extra row for a bonus and blocks boxes for a penalty", async () => {
    const helpers = new Map();
    globalThis.Handlebars = {
        registerHelper: (name, helper) => helpers.set(name, helper),
        escapeExpression: value => value
    };
    const { registerHandlebarsHelpers } = await import("../module/handlebars.js");
    registerHandlebarsHelpers();

    const count = (html, pattern) => html.match(pattern)?.length ?? 0;
    const temporaryRow = (item, ...bonuses) => {
        const html = helpers.get("getGetStatArea_v2")(pc(item, ...bonuses), item);
        return html.slice(html.indexOf("tempSquareRow"));
    };
    const steps = /resource-value-step/g;
    const willpower = rated("willpower", { permanent: 5, temporary: 5 });

    // Without a bonus the row is unchanged: one box per point of max.
    assert.equal(count(temporaryRow(willpower), steps), 10);

    const raised = temporaryRow(willpower, bonus("willpower", 1));
    assert.equal(count(raised, steps), 6);
    assert.equal(count(raised, /capacity-extra(?!-row)/g), 1);

    const lowered = temporaryRow(willpower, bonus("willpower", -2));
    assert.equal(count(lowered, steps), 5);
    assert.equal(count(lowered, /capacity-blocked/g), 2);

    const blood = pool("bloodpool", { temporary: 10 });
    const bloodRaised = temporaryRow(blood, bonus("bloodpool", 2));
    assert.equal(count(bloodRaised, steps), 12);
    assert.equal(count(bloodRaised, /capacity-extra(?!-row)/g), 2);
    assert.equal(count(temporaryRow(blood, bonus("bloodpool", -2)), /capacity-blocked/g), 2);
});
