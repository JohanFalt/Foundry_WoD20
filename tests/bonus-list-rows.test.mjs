import test from "node:test";
import assert from "node:assert/strict";
import { installEnvWithRegister as installFoundryEnv } from "./helpers/advantage-register.mjs";

installFoundryEnv({ config: { attributeSettings: "20th", allSpheres: { prime: "wod.spheres.prime" } } });

const helpers = new Map();
globalThis.Handlebars = { registerHelper: (name, fn) => helpers.set(name, fn) };
const { registerHandlebarsHelpers } = await import("../module/handlebars.js");
registerHandlebarsHelpers();

const section = (type, settingtype, extra = {}) => helpers.get("bonusSectionLabel")(undefined, { type, settingtype, ...extra });
const activation = (item, entry) => helpers.get("bonusActivationLabel")(item, entry);

test("the Section column shows a label for every kind of bonus target", () => {
    assert.equal(section("attribute_dice_buff", "strength"), "wod.attributes.strength");
    assert.equal(section("attribute_buff", "all_physical"), "wod.labels.bonus.allphysical");
    assert.equal(section("attribute_diff", "composure"), "wod.attributes.composure");
    assert.equal(section("ability_buff", "wod.abilities.alertness"), "wod.abilities.alertness");
    assert.equal(section("ability_diff", "alertness"), "wod.abilities.alertness");
    assert.equal(section("attack_buff", "TYPES.Item.Melee Weapon"), "TYPES.Item.Melee Weapon");
    assert.equal(section("soak_buff", "lethal"), "wod.health.lethal");
    assert.equal(section("soak_buff", ""), "wod.health.all");
    assert.equal(section("health_buff", "hurt"), "wod.health.hurt");
    assert.equal(section("movement_buff", "walk"), "wod.combat.movement.walk");
    assert.equal(section("sphere_buff", "prime"), "wod.spheres.prime");
});

test("a weapon's own bonus shows its default in the attack dialog", () => {
    assert.equal(section("attack_buff", "weapon_local", { isactive: true }), "wod.labels.bonus.defaulton");
    assert.equal(section("attack_diff", "weapon_local", { isactive: false }), "wod.labels.bonus.defaultoff");
});

test("a target left over from an earlier type is not shown", () => {
    assert.equal(section("frenzy_buff", "strength"), "");
    assert.equal(section("initiative_buff", ""), "");
});

test("only a non-default activation is named", () => {
    const discipline = { type: "Power", system: { type: "wod.types.discipline" } };
    const feature = { type: "Feature", system: {} };

    assert.equal(activation(discipline, {}), "");
    assert.equal(activation(discipline, { activation: "always" }), "");
    assert.equal(activation(discipline, { activation: "inactive" }), "wod.labels.bonus.inactiveonly");
    assert.equal(activation(discipline, { activation: "item" }), "wod.labels.bonus.activationitem");
    assert.equal(activation(feature, {}), "");
    assert.equal(activation(feature, { activation: "always" }), "wod.labels.bonus.alwaysactive");
    assert.equal(activation(feature, { activation: "inactive" }), "wod.labels.bonus.inactiveonly");
    assert.equal(activation(feature, { settingtype: "weapon_local", activation: "always" }), "");
});
