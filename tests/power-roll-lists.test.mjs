import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

installFoundryEnv();
const { getPowerDice1List, getPowerDice2List } = await import("../module/scripts/select/power-roll.js");

const { getInstalledPowers } = await import("../module/scripts/wodsetup.js");

const TYPES = ["othertraits", "gift", "rite", "charm", "hekaupower", "artpower", "power", "treasure", "relic",
    "device", "talisman", "trinket", "shapeform", "disciplinepower", "edgepower", "combination", "other"];
const VAMPIRE_TYPES = ["disciplinepower", "combination", "power"];
// Charms have a fixed list, and Other Traits list every visible Advantage in dice1.
const GENERAL_TYPES = TYPES.filter(type => type !== "charm" && type !== "othertraits");

const ADVANTAGES = "wod.advantages.advantages";
const RENOWN = "wod.advantages.renown";
const VIRTUE = "wod.advantages.virtue.headline";
const ATTRIBUTES = "wod.attributes.attributes";
const NAMES = {
    conscience: ["wod.advantages.virtue.conscience", "wod.advantages.virtue.conviction"],
    selfcontrol: ["wod.advantages.virtue.selfcontrol", "wod.advantages.virtue.instinct"]
};

function advantage(id, { group = "", label = `wod.advantages.${id}`, useroll = true, isvisible = true } = {}) {
    return { _id: `adv-${id}`, type: "Advantage", name: id, system: { id, group, label, permanent: 3, roll: 1,
        settings: { useroll, isvisible } } };
}

const renown = (id, options = {}) => advantage(id, { group: "renown", useroll: false, ...options });

function pc(items, settings = {}) {
    return { type: "PC", items: [advantage("willpower"), ...items], system: { settings, advantages: {} } };
}

function legacy(type, settings, virtues = {}) {
    return { type, items: [], system: { settings, advantages: { virtues } } };
}

/** PC and legacy Vampire whose two Path-dependent Virtues carry the given labels. */
function vampires(conscience, selfcontrol) {
    const virtue = (id, label) => advantage(id, { group: "virtue", label });
    return {
        PC: pc([advantage("path", { label: "wod.advantages.path.humanity" }), virtue("conscience", conscience),
            virtue("selfcontrol", selfcontrol), virtue("courage", "wod.advantages.virtue.courage")],
        { haspath: true, hasvirtue: true }),
        Vampire: legacy("Vampire", { haspath: true, hasvirtue: true },
            { conscience: { label: conscience, roll: 3 }, selfcontrol: { label: selfcontrol, roll: 3 },
                courage: { label: "wod.advantages.virtue.courage", roll: 3 } })
    };
}

const standard = vampires(NAMES.conscience[0], NAMES.selfcontrol[0]);
const alternative = vampires(NAMES.conscience[1], NAMES.selfcontrol[1]);
const werewolf = pc([advantage("rage"), advantage("gnosis"), renown("glory"), renown("honor"), renown("wisdom"),
    renown("rank")]);
const bastet = pc([advantage("rage"), advantage("gnosis"), renown("ferocity"), renown("cunning"), renown("rank")]);

// The Demon compendium has Conviction as a Virtue of its own, next to Conscience.
const demon = pc(["conscience", "conviction", "courage"].map(id =>
    advantage(id, { group: "virtue", label: `wod.advantages.virtue.${id}` })), { hasvirtue: true });

const ACTORS = {
    "no actor": null,
    "Vampire PC": standard.PC,
    "legacy Vampire": standard.Vampire,
    "Werewolf PC": werewolf,
    "Changing Breed PC": bastet,
    "Changeling PC": pc([advantage("glamour"), advantage("banality"), advantage("nightmare")]),
    "Demon PC": demon,
    "Hunter PC": pc(["mercy", "vision", "zeal"].map(id => advantage(id, { group: "huntervirtue", useroll: false }))),
    "legacy Werewolf": legacy("Werewolf", { hasrage: true, hasgnosis: true }),
    "legacy Changing Breed": legacy("Changing Breed", { hasrage: true, hasgnosis: true }),
    "legacy Changeling": legacy("Changeling", { hasglamour: true, hasbanality: true, hasnightmare: true }),
    "legacy Hunter": legacy("Hunter", { hasvirtue: true })
};

function selectors(type, actor, saved = {}, documentType = "Power") {
    const item = { type: documentType, actor, system: { type: "wod.types." + type, ...saved } };
    return { dice1: getPowerDice1List(item), dice2: getPowerDice2List(item) };
}

const groupsOf = list => [...new Set(list.map(entry => entry.group).filter(Boolean))];
const valuesIn = (list, group) => list.filter(entry => entry.group === group).map(entry => entry.value);
const only = (list, value) => {
    const found = list.filter(entry => entry.value === value);
    assert.equal(found.length, 1, `${value} is listed ${found.length} times`);
    return found[0];
};

for (const edition of ["20th", "5th"]) {
    for (const [name, actor] of Object.entries(ACTORS)) {
        test(`every option has its own value: ${name}, ${edition}`, () => {
            installFoundryEnv({ config: { attributeSettings: edition } });
            for (const documentType of ["Power", "Item", "Trait"]) {
                for (const type of TYPES) {
                    for (const [slot, list] of Object.entries(selectors(type, actor, {}, documentType))) {
                        const values = list.map(entry => entry.value);
                        const duplicates = values.filter((value, index) => values.indexOf(value) !== index);
                        assert.deepEqual(duplicates, [], `${documentType} ${type} ${slot}`);
                    }
                }
            }
        });
    }
}

test("Path is listed under Advantages in both slots, before the Virtues", () => {
    installFoundryEnv({ config: { attributeSettings: "20th" } });
    for (const actor of [null, standard.PC, standard.Vampire]) {
        for (const type of VAMPIRE_TYPES) {
            const { dice1, dice2 } = selectors(type, actor);
            assert.equal(only(dice1, "path").group, ADVANTAGES);
            assert.deepEqual(groupsOf(dice1), [ADVANTAGES, VIRTUE]);
            assert.deepEqual(valuesIn(dice2, ADVANTAGES), actor?.type === "PC" ? ["path", "willpower"] : ["path"]);
            assert.deepEqual(groupsOf(dice2), ["wod.abilities.talents", "wod.abilities.skills",
                "wod.abilities.knowledges", ATTRIBUTES, ADVANTAGES, VIRTUE]);
        }
    }
});

test("the Virtue group holds each Virtue once", () => {
    installFoundryEnv();
    const virtues = ["conscience", "selfcontrol", "courage"];
    for (const actor of [null, standard.PC, standard.Vampire]) {
        for (const type of VAMPIRE_TYPES) {
            const { dice1, dice2 } = selectors(type, actor);
            assert.deepEqual(valuesIn(dice1, VIRTUE), virtues);
            assert.deepEqual(valuesIn(dice2, VIRTUE),
                type === "power" ? ["mercy", "vision", "zeal", ...virtues] : virtues);
        }
    }
    for (const actor of [standard.PC, standard.Vampire]) {
        const { dice1 } = selectors("othertraits", actor);
        assert.deepEqual(valuesIn(dice1, ADVANTAGES), ["willpower", "path"]);
        assert.deepEqual(valuesIn(dice1, VIRTUE), virtues);
    }
});

for (const [index, actors] of [standard, alternative].entries()) {
    for (const [type, actor] of Object.entries(actors)) {
        test(`${type} Virtues are named as on the actor: ${NAMES.conscience[index]}`, () => {
            installFoundryEnv();
            for (const id of ["conscience", "selfcontrol"]) {
                assert.equal(only(selectors("othertraits", actor).dice1, id).label, NAMES[id][index]);
                for (const power of VAMPIRE_TYPES) {
                    const { dice1, dice2 } = selectors(power, actor);
                    assert.equal(only(dice1, id).label, NAMES[id][index]);
                    assert.equal(only(dice2, id).label, NAMES[id][index]);
                }
            }
        });
    }
}

test("Virtues show both names without an actor", () => {
    installFoundryEnv();
    for (const type of VAMPIRE_TYPES) {
        for (const list of Object.values(selectors(type, null))) {
            for (const id of ["conscience", "selfcontrol"]) {
                assert.equal(only(list, id).label, NAMES[id].join(" / "));
            }
        }
    }
});

test("a Virtue the actor lacks is only listed when it is the saved value, and is marked as not set", () => {
    installFoundryEnv();
    for (const actor of [werewolf, ACTORS["legacy Werewolf"]]) {
        for (const type of VAMPIRE_TYPES) {
            for (const list of Object.values(selectors(type, actor))) {
                assert.ok(!list.some(entry => ["conscience", "selfcontrol", "courage"].includes(entry.value)));
            }
            for (const id of ["conscience", "selfcontrol"]) {
                for (const list of Object.values(selectors(type, actor, { dice1: id, dice2: id }))) {
                    assert.equal(only(list, id).label, `${NAMES[id].join(" / ")} (wod.dialog.power.notset)`);
                }
            }
        }
    }
});

test("a Demon PC can pick Conviction once, as a Virtue of its own", () => {
    installFoundryEnv();
    for (const list of Object.values(selectors("power", demon))) {
        assert.equal(only(list, "conviction").group, VIRTUE);
        assert.equal(only(list, "conviction").label, "wod.advantages.virtue.conviction");
        assert.equal(only(list, "conscience").label, "wod.advantages.virtue.conscience");
    }
    const { dice1 } = selectors("othertraits", demon);
    assert.deepEqual(valuesIn(dice1, ADVANTAGES), ["willpower"]);
    assert.deepEqual(valuesIn(dice1, VIRTUE), ["conscience", "conviction", "courage"]);
});

test("Conviction that is a resource stays under Advantages for a PC that also has Virtues", () => {
    installFoundryEnv();
    const actor = pc([advantage("conviction", { useroll: false }), advantage("courage", { group: "virtue" })],
        { hasvirtue: true });
    assert.equal(only(selectors("othertraits", actor).dice1, "conviction").group, ADVANTAGES);
});

test("Glamour and Mana share one option", () => {
    installFoundryEnv();
    const label = "wod.advantages.glamour / wod.advantages.mana";
    for (const actor of [null, ACTORS["Changeling PC"], ACTORS["legacy Changeling"]]) {
        for (const type of ["artpower", "power", "treasure"]) {
            assert.equal(only(selectors(type, actor).dice1, "glamour").label, label);
        }
    }
    assert.equal(only(selectors("othertraits", ACTORS["legacy Changeling"]).dice1, "glamour").label, label);
});

for (const [name, actor, ids] of [["Werewolf", werewolf, ["glory", "honor", "wisdom"]],
    ["Changing Breed", bastet, ["ferocity", "cunning"]]]) {
    test(`${name} PC can pick Renown but not Rank in both slots of every Power`, () => {
        installFoundryEnv();
        for (const type of GENERAL_TYPES) {
            for (const list of Object.values(selectors(type, actor))) {
                assert.deepEqual(valuesIn(list, RENOWN), ids);
                assert.equal(only(list, ids[0]).label, `wod.advantages.${ids[0]}`);
                assert.ok(!list.some(entry => entry.value === "rank"));
            }
        }
    });
}

test("Renown comes after Advantages and before the Virtues", () => {
    installFoundryEnv({ config: { attributeSettings: "20th" } });
    const withVirtue = pc([renown("glory"), advantage("courage", { group: "virtue" })], { hasvirtue: true });
    for (const list of Object.values(selectors("power", withVirtue))) {
        assert.deepEqual(groupsOf(list).slice(-3), [ADVANTAGES, RENOWN, VIRTUE]);
    }
    for (const list of Object.values(selectors("gift", werewolf))) {
        assert.deepEqual(groupsOf(list).slice(-2), [ADVANTAGES, RENOWN]);
    }
});

test("hidden Renown is not offered", () => {
    installFoundryEnv();
    const actor = pc([renown("glory"), renown("honor", { isvisible: false })]);
    for (const list of Object.values(selectors("gift", actor))) {
        assert.deepEqual(valuesIn(list, RENOWN), ["glory"]);
    }
});

test("a saved Renown is kept once, also where Renown is not offered", () => {
    installFoundryEnv();
    const saved = { dice1: "glory", dice2: "glory" };
    for (const actor of [null, ACTORS["legacy Werewolf"]]) {
        for (const list of Object.values(selectors("gift", actor, saved))) only(list, "glory");
    }
    for (const list of Object.values(selectors("gift", werewolf, saved))) {
        assert.equal(only(list, "glory").group, RENOWN);
    }
});

test("compendium Gifts use tracks from the system Advantages pack in both fields", async () => {
    const extra = renown("newtrack", {label: "New track"});
    const systemPack = {collection: "worldofdarkness.advantages", documentName: "Item",
        getDocuments: async () => [renown("glory"), extra, renown("newtrack", {label: "Duplicate"}),
            renown("rank"), advantage("rage"), {...extra, type: "Trait"}, renown("")]};
    for (const edition of ["20th", "5th"]) {
        installFoundryEnv({config: {attributeSettings: edition}});
        game.packs = [systemPack, {...systemPack, collection: "world.extras", getDocuments: async () => [renown("other")]}];
        game.worldofdarkness = {powers: await getInstalledPowers([renown("worldtrack")])};
        for (const type of TYPES) {
            const item = {type: "Power", system: {type: "wod.types." + type}};
            for (const select of [getPowerDice1List, getPowerDice2List]) {
                const catalog = select({...item, pack: "world.powers"});
                if (type !== "gift") {
                    assert.deepEqual(catalog, select(item), type);
                    continue;
                }
                assert.deepEqual(valuesIn(catalog, RENOWN), ["glory", "newtrack"]);
                assert.equal(only(catalog, "newtrack").label, "New track");
                assert.deepEqual(catalog.filter(entry => entry.group !== RENOWN), select(item));

                const actor = pc([extra, extra, renown("hidden", {isvisible: false, useroll: true}), renown("rank")]);
                for (const pack of [null, "world.actors"]) {
                    const owned = select({...item, actor, pack});
                    assert.deepEqual(valuesIn(owned, RENOWN), ["newtrack"]);
                    assert.equal(only(owned, "newtrack").label, "New track");
                    assert.ok(!owned.some(entry => ["hidden", "rank", "glory"].includes(entry.value)));
                }
            }
        }
    }
});

test("an unreadable Advantages pack preserves saved Gift choices in both fields", async () => {
    installFoundryEnv();
    game.packs = [{documentName: "Item", collection: "worldofdarkness.advantages",
        getDocuments: async () => { throw Error("unavailable"); }}];
    game.worldofdarkness = {powers: await getInstalledPowers([])};
    const item = {type: "Power", pack: "world.gifts", system: {type: "wod.types.gift", dice1: "track1", dice2: "track2"}};
    for (const [select, key] of [[getPowerDice1List, "track1"], [getPowerDice2List, "track2"]]) {
        const list = select(item);
        assert.deepEqual(valuesIn(list, RENOWN), []);
        assert.equal(only(list, key).value, key);
    }
});

test("Renown is not offered to legacy actors or to unowned world items", () => {
    installFoundryEnv();
    // Even a legacy actor that carries Renown items is left alone.
    const withItems = { ...ACTORS["legacy Werewolf"], items: werewolf.items };
    for (const actor of [null, withItems, ACTORS["legacy Werewolf"], ACTORS["legacy Changing Breed"]]) {
        for (const type of TYPES) {
            for (const list of Object.values(selectors(type, actor))) {
                assert.ok(!list.some(entry => entry.group === RENOWN || entry.value === "glory"), type);
            }
        }
    }
});

test("a PC can pick every rollable Advantage in both slots of every Power", () => {
    installFoundryEnv({ config: { attributeSettings: "20th" } });
    const actor = pc([advantage("rage"), advantage("gnosis"), advantage("chi", { label: "My own Chi" }),
        advantage("bloodpool", { useroll: false }), advantage("courage", { group: "virtue" })]);
    for (const type of GENERAL_TYPES) {
        for (const [slot, list] of Object.entries(selectors(type, actor))) {
            for (const id of ["willpower", "rage", "gnosis", "chi"]) {
                assert.equal(only(list, id).group, ADVANTAGES, `${type} ${slot}`);
            }
            assert.equal(only(list, "chi").label, "My own Chi");
            assert.equal(only(list, "courage").group, VIRTUE);
            assert.ok(!list.some(entry => entry.value === "bloodpool"), `${type} ${slot}`);
        }
    }
});

test("a Hunter PC can pick the Hunter Virtues in both slots of every Power", () => {
    installFoundryEnv();
    for (const type of GENERAL_TYPES) {
        for (const list of Object.values(selectors(type, ACTORS["Hunter PC"]))) {
            assert.deepEqual(valuesIn(list, VIRTUE), ["mercy", "vision", "zeal"], type);
        }
    }
});

test("Charms keep their fixed lists", () => {
    installFoundryEnv();
    for (const actor of Object.values(ACTORS)) {
        const { dice1, dice2 } = selectors("charm", actor);
        assert.deepEqual(dice1.map(entry => entry.value), ["", "rage", "gnosis", "willpower"]);
        assert.deepEqual(dice2.map(entry => entry.value), [""]);
    }
});

test("dice2 of Item and Trait documents stays the same for a PC as without an actor", () => {
    installFoundryEnv();
    // Their dialogs read only Abilities from dice2, so an Advantage there would add no dice.
    for (const [documentType, types] of [["Item", ["treasure", "relic", "device", "talisman", "trinket"]],
        ["Trait", ["othertraits"]]]) {
        for (const type of types) {
            for (const actor of [werewolf, standard.PC, ACTORS["Hunter PC"]]) {
                assert.deepEqual(selectors(type, actor, {}, documentType).dice2,
                    selectors(type, null, {}, documentType).dice2);
                assert.deepEqual(valuesIn(selectors(type, actor, {}, documentType).dice1, RENOWN), []);
            }
        }
    }
});
