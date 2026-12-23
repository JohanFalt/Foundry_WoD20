import test from "node:test";
import assert from "node:assert/strict";
import { visibleSpheres, effectiveSphereRating } from "../module/scripts/sphere-rating.js";

const sphere = (id, value, order) => ({
    _id: id, type: "Sphere", system: {id, value, max: 5, settings: {isvisible: true, order}}
});
const bonus = (settingtype, value, isactive = true) => ({type: "sphere_buff", settingtype, value, isactive});

test("a relic changes the effective rating of its selected Sphere without editing the character", () => {
    const prime = sphere("prime", 2, 1);
    const forces = sphere("forces", 0, 0);
    const relic = {type: "Item", system: {bonuslist: [bonus("prime", 1), bonus("forces", 2, false)]}};
    const actor = {type: "PC", system: {settings: {splat: "mage"}}, items: [prime, forces, relic]};
    const before = structuredClone(actor);
    assert.deepEqual(visibleSpheres(actor).map(s => [s._id, s.rating]), [["forces", 0], ["prime", 3]]);
    assert.deepEqual(actor, before);
    relic.system.bonuslist[0].isactive = false;
    assert.equal(effectiveSphereRating(actor, prime), 2);
});

test("standalone and item bonuses stack within the Sphere track and only apply to PC Mages", () => {
    const prime = sphere("prime", 0, 0);
    const standalone = {type: "Bonus", system: bonus("prime", 2)};
    const relic = {type: "Item", system: {bonuslist: [bonus("prime", 1)]}};
    const actor = {type: "PC", system: {settings: {splat: "mage"}}, items: [prime, standalone, relic]};
    assert.equal(effectiveSphereRating(actor, prime), 3);
    for (const [value, expected] of [[6, 5], [-2, 0]]) {
        standalone.system.value = value;
        assert.equal(effectiveSphereRating(actor, prime), expected);
    }
    standalone.system.value = 2;
    assert.equal(effectiveSphereRating({...actor, type: "Mage"}, prime), 0);
    actor.system.settings.splat = "mortal";
    assert.equal(effectiveSphereRating(actor, prime), 0);
});
