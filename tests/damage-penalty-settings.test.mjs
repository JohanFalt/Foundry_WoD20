import assert from "node:assert/strict";
import test from "node:test";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

installFoundryEnv();
const { systemSettings, Dices } = await import("../module/settings.js");
const system = "worldofdarkness";
const previous = "usePenaltyDamage";
const melee = "usePenaltyDamageMelee";
const ranged = "usePenaltyDamageRanged";

function worldSettings(values = {}) {
    return new Map(Object.entries(values).map(([key, value]) => [system + "." + key, value]));
}

// Foundry stores explicit values in WorldSettings; registered defaults are separate.
function client(saved, activeGM = true) {
    installFoundryEnv();
    const registered = new Map();
    const writes = [];
    const hooks = new Map();
    Hooks.once = (name, fn) => hooks.set(name, fn);
    game.user = { isActiveGM: activeGM, can: () => activeGM };
    game.settings = {
        settings: registered,
        storage: new Map([["world", { getItem: key => saved.has(key) ? JSON.stringify(saved.get(key)) : null }]]),
        register(namespace, key, definition) { registered.set(namespace + "." + key, { namespace, key, ...definition }); },
        registerMenu() {},
        get(namespace, key) {
            const id = namespace + "." + key;
            return saved.has(id) ? saved.get(id) : registered.get(id).default;
        },
        async set(namespace, key, value) {
            saved.set(namespace + "." + key, value);
            writes.push([key, value]);
        }
    };
    foundry.utils.duplicate = setting => ({ ...setting }); // preserve the registered Boolean constructor
    foundry.utils.flattenObject = form => form; // these form keys are already flat
    systemSettings();
    return {
        ready: () => hooks.get("ready")?.(),
        choices: () => new Dices().getData().data.system.settings
            .filter(s => s.key.startsWith("usePenaltyDamage")).map(s => [s.key, s.value]),
        writes
    };
}

test("a new world presents two independent unchecked options in Dice Settings", async () => {
    const saved = worldSettings();
    let ui = client(saved);
    await ui.ready();
    assert.deepEqual(ui.choices(), [[melee, false], [ranged, false]]);
    assert.deepEqual(ui.writes, []);
    await new Dices()._updateObject(null, { [system + "." + melee]: true, [system + "." + ranged]: false });
    ui = client(saved);
    await ui.ready();
    assert.deepEqual(ui.choices(), [[melee, true], [ranged, false]]);
});

for (const oldValue of [false, true]) {
    test(`an upgraded world copies the previous value ${oldValue} once, including before a GM joins`, async () => {
        const saved = worldSettings({ [previous]: oldValue });
        const player = client(saved, false);
        await player.ready();
        assert.deepEqual(player.writes, []);
        assert.deepEqual([game.settings.get(system, melee), game.settings.get(system, ranged)], [oldValue, oldValue]);

        let gm = client(saved);
        await gm.ready();
        assert.deepEqual(gm.writes, [[melee, oldValue], [ranged, oldValue]]);
        await new Dices()._updateObject(null, { [system + "." + melee]: true, [system + "." + ranged]: false });
        gm = client(saved);
        await gm.ready();
        assert.deepEqual(gm.choices(), [[melee, true], [ranged, false]]);
        assert.deepEqual(gm.writes, []);
    });
}

test("a partial migration fills only the missing choice and preserves an explicit false", async () => {
    const saved = worldSettings({ [previous]: true });
    let gm = client(saved);
    const write = game.settings.set;
    game.settings.set = async (namespace, key, value) => {
        if (key === ranged) throw new Error("write failed");
        return write(namespace, key, value);
    };
    await assert.rejects(gm.ready(), /write failed/);
    await write(system, melee, false);
    gm = client(saved);
    await gm.ready();
    assert.deepEqual(gm.writes, [[ranged, true]]);
    assert.deepEqual(gm.choices(), [[melee, false], [ranged, true]]);
});
