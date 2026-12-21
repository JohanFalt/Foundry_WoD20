import { SYNC_GROUPS, buildPowerChanges, diffPower, getPowerSourceUuid, groupValues, isPower }
    from "../scripts/power-sync-helpers.js";

const TEMPLATE = "systems/worldofdarkness/templates/dialogs/power-sync.hbs";

function warn(key) {
    ui.notifications.warn(game.i18n.localize(key));
    return null;
}

/** A GM or Assistant GM may sync Powers on an editable PC. */
export function canSyncPowers(actor) {
    return game.user.isGM === true && actor?.documentName === "Actor" && actor.type === "PC" && !actor.pack;
}

function getTarget(actorUuid, itemId) {
    const actor = foundry.utils.fromUuidSync(actorUuid);
    if (!canSyncPowers(actor)) return null;
    const item = actor.items.get(itemId);
    return isPower(item) && item.canUserModify(game.user, "update") ? item : null;
}

async function loadPair(actorUuid, itemId) {
    const target = getTarget(actorUuid, itemId);
    if (!target) return warn("wod.powerSync.unavailable");

    const uuid = getPowerSourceUuid(target);
    if (!uuid) return warn("wod.powerSync.noSource");
    const ref = foundry.utils.parseUuid(uuid);
    const pack = ref?.collection;
    if (ref?.type !== "Item" || !ref.id || ref.embedded?.length || pack?.documentName !== "Item"
        || !pack.testUserPermission(game.user, "OBSERVER")) return warn("wod.powerSync.noSource");

    let source;
    try {
        // Query this one record so a cached compendium document cannot mask a change.
        [source] = await pack.getDocuments({_id: ref.id});
    } catch {
        return warn("wod.powerSync.noSource");
    }
    if (!isPower(source) || source.invalid || source.parent || source.uuid !== ref.uuid
        || source.system?.type !== target.system?.type
        || game.packs.get(source.pack) !== pack
        || !pack.testUserPermission(game.user, "OBSERVER")
        || !source.testUserPermission(game.user, "OBSERVER")) return warn("wod.powerSync.noSource");

    // Loading a compendium document may have yielded while the embedded Item changed.
    if (getTarget(actorUuid, itemId) !== target || getPowerSourceUuid(target) !== uuid) {
        return warn("wod.powerSync.changed");
    }
    return {target, source, uuid};
}

async function enrich(value) {
    return foundry.applications.ux.TextEditor.implementation.enrichHTML(value ?? "", {async: true, secrets: true});
}

/** Label for one pool slot, with the same lookups as the power rows on the PC sheet. */
function traitLabel(actor, system, slot) {
    const value = system[slot];
    if (!value) return "";
    const helpers = Handlebars.helpers;
    if (value === "path") {
        const path = actor.system?.advantages?.path;
        return path?.label === "custom" ? path.custom : game.i18n.localize(path?.label ?? "");
    }
    if (value === "custom") {
        return helpers.getSecondaryAbility(value, actor, system.secondaryabilityid ?? "");
    }
    const fallback = slot === "dice1" ? helpers.getAttributes(value) : helpers.getAbility(value, actor);
    return helpers.powerTraitLabel({system: {type: system.type, dice1: system.dice1, dice2: system.dice2}},
        actor, slot, fallback);
}

function poolText(actor, system) {
    const parts = ["dice1", "dice2"].map(slot => traitLabel(actor, system, slot)).filter(Boolean);
    const bonus = parseInt(system.bonus);
    if (bonus) parts.push(String(bonus));
    return {
        pool: parts.join(" + "),
        rollable: game.i18n.localize(system.isrollable ? "wod.labels.power.rollable" : "wod.powerSync.notRollable")
    };
}

async function describeSide(diff, actor, values, system) {
    if (diff.group.html) {
        const raw = values.description;
        // The template escapes raw with {{raw}} and inserts the enriched HTML with {{{html}}}.
        return {html: await enrich(raw), raw: raw ?? ""};
    }
    if (diff.key === "pool") {
        // Use the side's own pool fields with the local secondary ability, which only the target has.
        return poolText(actor, {...values, type: system.type, secondaryabilityid: system.secondaryabilityid});
    }
    return {text: Object.values(values)[0]};
}

async function buildRows(diffs, actor, localSystem, sourceSystem) {
    const rows = [];
    for (const diff of diffs) {
        rows.push({
            key: diff.key,
            label: diff.label,
            isDescription: !!diff.group.html,
            isPool: diff.key === "pool",
            local: await describeSide(diff, actor, diff.local, localSystem),
            source: await describeSide(diff, actor, diff.source, {...sourceSystem, secondaryabilityid: ""})
        });
    }
    return rows;
}

function selectedValues(keys, system) {
    return SYNC_GROUPS.filter(group => keys.includes(group.key)).map(group => groupValues(group, system));
}

function sameJson(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

export async function syncPowerFromCompendium(actorUuid, itemId) {
    const pair = await loadPair(actorUuid, itemId);
    if (!pair) return;
    const localSystem = pair.target.toObject(true).system;
    const sourceSystem = pair.source.toObject(true).system;
    const diffs = diffPower(localSystem, sourceSystem);
    if (!diffs.length) {
        ui.notifications.info(game.i18n.localize("wod.powerSync.noChanges"));
        return;
    }

    const modifiedTime = pair.target._stats?.modifiedTime;
    const differences = await buildRows(diffs, foundry.utils.fromUuidSync(actorUuid), localSystem, sourceSystem);
    const content = await foundry.applications.handlebars.renderTemplate(TEMPLATE, {
        localName: pair.target.name, sourceName: pair.source.name, sourceUuid: pair.uuid, differences
    });
    const selected = await foundry.applications.api.DialogV2.wait({
        window: {title: "wod.powerSync.title"}, position: {width: 760}, modal: true, content,
        buttons: [
            {action: "cancel", label: "wod.labels.cancel", default: true},
            {action: "apply", label: "wod.powerSync.apply", callback: (_event, button) =>
                Array.from(button.form.querySelectorAll('input[name="group"]:checked'), input => input.value)}
        ]
    });
    if (!Array.isArray(selected)) return;
    const changes = buildPowerChanges(diffs, selected, localSystem);
    if (!Object.keys(changes).length) return;
    const keys = diffs.map(diff => diff.key).filter(key => selected.includes(key));

    // Read the target and the source again, and stop if anything shown has changed.
    const current = await loadPair(actorUuid, itemId);
    if (!current) return;
    if (current.target !== pair.target || current.uuid !== pair.uuid
        || current.target._stats?.modifiedTime !== modifiedTime
        || !sameJson(selectedValues(keys, current.target.toObject(true).system), selectedValues(keys, localSystem))
        || !sameJson(selectedValues(keys, current.source.toObject(true).system), selectedValues(keys, sourceSystem))) {
        return warn("wod.powerSync.changed");
    }
    await current.target.update(changes);
    ui.notifications.info(game.i18n.localize("wod.powerSync.updated"));
}
