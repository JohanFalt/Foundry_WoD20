const fields = {
    description: "wod.labels.description",
    details: "wod.labels.power.system",
    difficulty: "wod.labels.difficulty"
};

function isGift(item) {
    return item?.documentName === "Item" && item.type === "Power" && item.system.type === "wod.types.gift";
}

function warn(key) {
    ui.notifications.warn(game.i18n.localize(key));
    return null;
}

export function canSyncGifts(actor) {
    return game.user.role === CONST.USER_ROLES.GAMEMASTER && actor?.documentName === "Actor"
        && actor.type === "PC" && !actor.pack;
}

function getTarget(actorUuid, itemId) {
    const actor = foundry.utils.fromUuidSync(actorUuid);
    if (!canSyncGifts(actor)) return null;
    const item = actor.items.get(itemId);
    return isGift(item) && item.canUserModify(game.user, "update") ? item : null;
}

async function loadPair(actorUuid, itemId) {
    const target = getTarget(actorUuid, itemId);
    if (!target) return warn("wod.giftSync.unavailable");

    const uuid = target._stats.compendiumSource;
    if (typeof uuid !== "string" || !uuid.startsWith("Compendium.")) return warn("wod.giftSync.noSource");
    const ref = foundry.utils.parseUuid(uuid);
    const pack = ref?.collection;
    if (ref?.type !== "Item" || !ref.id || ref.embedded.length || pack?.documentName !== "Item"
        || !pack.testUserPermission(game.user, "OBSERVER")) return warn("wod.giftSync.noSource");

    let source;
    try {
        // Query this one record so a cached compendium document cannot mask a change.
        [source] = await pack.getDocuments({_id: ref.id});
    } catch {
        return warn("wod.giftSync.noSource");
    }
    if (!isGift(source) || source.invalid || source.parent || source.uuid !== ref.uuid
        || game.packs.get(source.pack) !== pack
        || !pack.testUserPermission(game.user, "OBSERVER")
        || !source.testUserPermission(game.user, "OBSERVER")) return warn("wod.giftSync.noSource");

    // Loading a compendium document may have yielded while the embedded Item changed.
    if (getTarget(actorUuid, itemId) !== target || target._stats.compendiumSource !== uuid) {
        return warn("wod.giftSync.changed");
    }
    return {target, source};
}

function snapshot(item) {
    const system = item.toObject(true).system;
    return {
        uuid: item.uuid,
        provenance: item._stats.compendiumSource,
        modifiedTime: item._stats.modifiedTime,
        values: Object.fromEntries(Object.keys(fields).map(key => [key, system[key]]))
    };
}

function stillMatches(before, item) {
    const now = snapshot(item);
    return before.uuid === now.uuid && before.provenance === now.provenance && before.modifiedTime === now.modifiedTime
        && Object.keys(fields).every(key => before.values[key] === now.values[key]);
}

export async function syncGiftFromCompendium(actorUuid, itemId) {
    const pair = await loadPair(actorUuid, itemId);
    if (!pair) return;
    const local = snapshot(pair.target);
    const remote = snapshot(pair.source);
    const differences = [];
    for (const [key, label] of Object.entries(fields)) {
        const before = local.values[key], after = remote.values[key];
        if (after === undefined || before === after) continue;
        // Older Gifts may store the same difficulty as a string or a number.
        if (key === "difficulty" && String(before) === String(after)) continue;
        differences.push({key, label, local: before, remote: after});
    }
    if (!differences.length) {
        ui.notifications.info(game.i18n.localize("wod.giftSync.noChanges"));
        return;
    }

    const content = await foundry.applications.handlebars.renderTemplate(
        "systems/worldofdarkness/templates/dialogs/gift-sync.hbs",
        {localName: pair.target.name, sourceName: pair.source.name, sourceUuid: remote.uuid, differences}
    );
    const selected = await foundry.applications.api.DialogV2.wait({
        window: {title: "wod.giftSync.title"}, position: {width: 720}, modal: true, content,
        buttons: [
            {action: "cancel", label: "wod.labels.cancel", default: true},
            {action: "apply", label: "wod.giftSync.apply", callback: (_event, button) =>
                Array.from(button.form.querySelectorAll('input[name="field"]:checked'), input => input.value)}
        ]
    });
    if (!Array.isArray(selected)) return;
    const changes = {};
    for (const {key, remote: value} of differences) {
        if (selected.includes(key)) changes["system." + key] = value;
    }
    if (!Object.keys(changes).length) return;

    const current = await loadPair(actorUuid, itemId);
    if (!current) return;
    if (!stillMatches(local, current.target) || !stillMatches(remote, current.source)) {
        return warn("wod.giftSync.changed");
    }
    await current.target.update(changes);
    ui.notifications.info(game.i18n.localize("wod.giftSync.updated"));
}
