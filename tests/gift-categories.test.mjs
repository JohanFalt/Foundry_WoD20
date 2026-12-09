import test from "node:test";
import assert from "node:assert/strict";
import { installFoundryEnv } from "./helpers/foundry-env.mjs";

// Gifts on the PC sheet: rank groups stay, and inside each rank Gifts are grouped by the
// optional system.category. Node fixture with plain Gift objects, not a Foundry run.
installFoundryEnv();

const { default: ItemHelper } = await import("../module/scripts/item-helpers.js");

/** Plain Gift as the PC sheet reads it; category omitted means an item saved before the field was used. */
function gift(name, level, category) {
    const system = { type: "wod.types.gift", level };
    if (category !== undefined) system.category = category;
    return { name, type: "Power", system };
}

/** Rank grouping as it was before categories, to compare old sheets against. */
function rankGroupsBeforeCategories(gifts) {
    const groups = {};
    for (const item of gifts) {
        const rank = String(Number(item.system.level || item.system.rank || 0));
        (groups[rank] ??= []).push(item);
    }
    return Object.keys(groups).map(Number).sort((a, b) => a - b)
        .map(rank => ({ rank: String(rank), gifts: groups[String(rank)].sort((a, b) => a.name.localeCompare(b.name)) }));
}

const names = list => list.map(item => item.name);

test("an old sheet with no Gift category keeps rank groups, order and no category heading", () => {
    const gifts = [
        gift("Smell of Man", 1), gift("Persuasion", 1), gift("Sense Wyrm", 1, ""),
        gift("Spirit Speech", 2), gift("Mother's Touch", 1), gift("Staredown", 3, "")
    ];
    const before = rankGroupsBeforeCategories([...gifts]);
    const { giftsByRank, flatGifts } = ItemHelper.GroupGiftsByRank([...gifts]);

    assert.deepEqual(giftsByRank.map(group => group.rank), before.map(group => group.rank));
    for (const [index, group] of giftsByRank.entries()) {
        assert.deepEqual(names(group.gifts), names(before[index].gifts));
        assert.equal(group.categories.length, 1);
        assert.equal(group.categories[0].category, "");
        assert.deepEqual(names(group.categories[0].gifts), names(before[index].gifts));
    }
    assert.deepEqual(names(flatGifts), before.flatMap(group => names(group.gifts)));
});

test("inside a rank, uncategorised Gifts come first and categories follow by name", () => {
    const { giftsByRank } = ItemHelper.GroupGiftsByRank([
        gift("Sense Wyrm", 1, "Theurge"),
        gift("Smell of Man", 1),
        gift("Breath of the Wyld", 1, "Black Furies"),
        gift("Mother's Touch", 1, "Theurge"),
        gift("Persuasion", 1, "")
    ]);

    assert.equal(giftsByRank.length, 1);
    const [rankOne] = giftsByRank;
    assert.deepEqual(rankOne.categories.map(group => group.category), ["", "Black Furies", "Theurge"]);
    assert.deepEqual(names(rankOne.categories[0].gifts), ["Persuasion", "Smell of Man"]);
    assert.deepEqual(names(rankOne.categories[2].gifts), ["Mother's Touch", "Sense Wyrm"]);
    // The flat rank list follows the order shown on the sheet.
    assert.deepEqual(names(rankOne.gifts), ["Persuasion", "Smell of Man", "Breath of the Wyld", "Mother's Touch", "Sense Wyrm"]);
});

test("categories group per rank, so the same category can appear under several ranks", () => {
    const { giftsByRank } = ItemHelper.GroupGiftsByRank([
        gift("Sense Wyrm", 1, "Metis"),
        gift("Curse of Hatred", 2, "Metis"),
        gift("Spirit Speech", 2)
    ]);

    assert.deepEqual(giftsByRank.map(group => group.rank), ["1", "2"]);
    assert.deepEqual(giftsByRank[0].categories.map(group => group.category), ["Metis"]);
    assert.deepEqual(giftsByRank[1].categories.map(group => group.category), ["", "Metis"]);
    assert.deepEqual(names(giftsByRank[0].categories[0].gifts), ["Sense Wyrm"]);
    assert.deepEqual(names(giftsByRank[1].categories[1].gifts), ["Curse of Hatred"]);
});

test("spelling differences in case and surrounding spaces share one group", () => {
    const { giftsByRank } = ItemHelper.GroupGiftsByRank([
        gift("Sense Wyrm", 1, "theurge "),
        gift("Mother's Touch", 1, "Theurge"),
        gift("Spirit Speech", 1, "   ")
    ]);

    const categories = giftsByRank[0].categories;
    assert.deepEqual(categories.map(group => group.category), ["", "Theurge"]);
    assert.deepEqual(names(categories[0].gifts), ["Spirit Speech"]);
    assert.deepEqual(names(categories[1].gifts), ["Mother's Touch", "Sense Wyrm"]);
});

test("a category that is not text counts as no category", () => {
    const { giftsByRank } = ItemHelper.GroupGiftsByRank([
        gift("Sense Wyrm", 1, null),
        gift("Persuasion", 1, 7)
    ]);

    assert.deepEqual(giftsByRank[0].categories.map(group => group.category), [""]);
    assert.deepEqual(names(giftsByRank[0].gifts), ["Persuasion", "Sense Wyrm"]);
});
