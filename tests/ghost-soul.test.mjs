import test from "node:test";
import assert from "node:assert/strict";
import { ghostSoulPool, setGhostSoul } from "../module/ui/ghost-soul.js";

function fixture() {
    const writes = [], warnings = [];
    let active = false;
    const pool = {
        type: "Advantage", system: {id: "chi", temporary: 4, max: 10},
        getFlag: () => active,
        async update(changes) {
            writes.push(changes);
            active = changes["flags.worldofdarkness.ghostSoul"];
            if ("system.temporary" in changes) this.system.temporary = changes["system.temporary"];
        }
    };
    const actor = {type: "PC", isOwner: true, system: {settings: {splat: "vampire", variant: "relentlessage"}}, items: [pool]};
    globalThis.ui = {notifications: {warn: key => warnings.push(key)}};
    globalThis.game = {i18n: {localize: key => key}};
    const dialog = {confirm: async () => true};
    globalThis.foundry = {applications: {api: {DialogV2: dialog}}};
    return {actor, pool, writes, warnings, dialog};
}

test("one confirmation pays once, ending the scene does not spend or refund Chi", async () => {
    const {actor, pool, writes, dialog} = fixture();
    let confirm;
    const confirmation = new Promise(resolve => { confirm = resolve; });
    let prompts = 0;
    dialog.confirm = () => { prompts++; return confirmation; };
    const first = setGhostSoul(actor, true);
    await setGhostSoul(actor, true);
    confirm(true);
    await first;
    await setGhostSoul(actor, true);
    assert.equal(prompts, 1);
    assert.deepEqual(writes, [{"system.temporary": 3, "flags.worldofdarkness.ghostSoul": true}]);
    await setGhostSoul(actor, false);
    assert.equal(pool.getFlag(), false);
    assert.deepEqual([pool.system.temporary, pool.system.max], [3, 10]);
});

test("cancel, empty Chi and a change of Chi or ownership during confirmation never charge", async () => {
    const {actor, pool, writes, warnings, dialog} = fixture();
    dialog.confirm = async () => false;
    await setGhostSoul(actor, true);
    dialog.confirm = async () => { pool.system.temporary = 0; return true; };
    await setGhostSoul(actor, true);
    await setGhostSoul(actor, true);
    assert.deepEqual(warnings, ["wod.ghostSoul.noChi", "wod.ghostSoul.noChi"]);
    pool.system.temporary = 4;
    dialog.confirm = async () => { actor.isOwner = false; return true; };
    await setGhostSoul(actor, true);
    await setGhostSoul(actor, true);
    assert.deepEqual(writes, []);
    assert.equal(pool.getFlag(), false);
});

test("only the unambiguous Chi track on a Relentless Age PC can pay", () => {
    const {actor, pool} = fixture();
    actor.items.push(...["yinchi", "yangchi", "demonchi"].map(id => ({type:"Advantage",system:{id}})));
    assert.equal(ghostSoulPool(actor),pool);
    actor.system.settings.variant = "kindredeast";
    assert.equal(ghostSoulPool(actor),undefined);
    actor.system.settings.variant = "relentlessage";
    actor.type = "Vampire";
    assert.equal(ghostSoulPool(actor),undefined);
    actor.type = "PC";
    actor.items.push({...pool});
    assert.equal(ghostSoulPool(actor),undefined);
    actor.items = actor.items.filter(i => i.system.id !== "chi");
    assert.equal(ghostSoulPool(actor),undefined);
});
