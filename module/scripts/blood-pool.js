// The revision receipt lives on the pool, so it travels with the pool on export.
// Keep past receipts: deleting one would allow a delayed batch to reuse its ID.
const scope = "worldofdarkness";
const key = "bloodPool";
const bonusType = "blood_pool_capacity";
const fields = ["temporary", "max", "perturn"];
const flagPath = `flags.${scope}.${key}`;

function isPool(item) {
    return item?.type === "Advantage" && item.system?.id === "bloodpool";
}

function hasCapacityBonus(list) {
    return Object.values(list ?? {}).some(entry => entry?.type === bonusType);
}

function editsCapacityInput(before, after, systemChanges = {}) {
    const standalone = [before, after].some(item => item?.type === "Bonus" && item.system?.type === bonusType);
    const list = [before, after].some(item => hasCapacityBonus(item?.system?.bonuslist));
    if (!after) return standalone || list;
    return (list && "bonuslist" in systemChanges) ||
        (standalone && ["type", "value", "isactive"].some(field => field in systemChanges));
}

export function capacityBonus(item) {
    const value = bonus => bonus?.type === bonusType && bonus.isactive === true
        ? Number(bonus.value) || 0 : 0;
    const entries = Object.values(item?.system?.bonuslist ?? {});
    return entries.reduce((total, entry) => total + value(entry), item?.type === "Bonus" ? value(item.system) : 0);
}

export function poolValues(actor, generation, base, total, current, perturn) {
    if (generation) {
        const effective = Number(generation.value) - Number(generation.mod || 0);
        base = actor._calculteMaxBlood(effective);
        perturn = actor._calculteMaxBloodSpend(effective);
    }
    const max = Math.max(0, base + total);
    return {max, temporary: Math.max(0, Math.min(current, max)), perturn};
}

const generationOf = actor => actor.system.bio?.splatfields?.generation;
const poolOf = actor => actor?.type === "PC" && actor.items.find(isPool);
const totalBonus = actor => actor.items.reduce((sum, item) => sum + capacityBonus(item), 0);
const stateOf = pool => pool._source.flags?.[scope]?.[key] ?? {};
const receiptId = revision => "BloodRev" + revision.toString(36).padStart(8, "0");

function confirmsOperation(operation, result) {
    const ids = operation.ids ?? (operation.updates ?? operation.data).map(document => document._id);
    return Array.isArray(result) && ids.every(id => result.some(document =>
        document?.id === id && document.documentName === operation.documentName));
}

export function initializePool(item, options) {
    const actor = options.parent;
    if (actor?.type !== "PC" || !isPool(item)) return;
    const s = item.system;
    const base = stateOf(item).base ?? s.max;
    const incoming = (options.data ?? []).reduce((sum, doc) => sum + capacityBonus(doc), 0);
    const values = poolValues(actor, generationOf(actor), base, totalBonus(actor) + incoming, s.temporary, s.perturn);
    item.updateSource({system: values, [`${flagPath}.base`]: base});
}

// Only the revision of the commanded input invalidates an intent. A simultaneous
// spend must rebase a capacity change, while disable -> enable must supersede it.
async function transact(actor, pool, inputs, plan, options) {
    const initialInputs = {...stateOf(pool).inputs};
    const nonce = foundry.utils.randomID();
    for (let attempt = 0; attempt < 8; attempt++) {
        const state = stateOf(pool);
        if (inputs.some(lane => state.inputs?.[lane] !== initialInputs[lane])) return [];
        const revision = (state.revision ?? 0) + 1;
        const id = receiptId(revision);
        const {operations, update, resultIds, resultType} = plan(state);
        update[`${flagPath}.revision`] = revision;
        for (const lane of inputs) update[`${flagPath}.inputs.${lane}`] = revision;
        operations.push({action:"update", documentName:"Item", parent:actor, updates:[update]});
        operations.push({action:"create", documentName:"ActiveEffect", parent:pool, keepId:true,
            data:[{_id:id, name:"Blood Pool revision " + revision, disabled:true, transfer:false,
                flags:{[scope]:{bloodReceipt:nonce}}}]});
        let results;
        try {
            results = await foundry.documents.modifyBatch(operations.map(op => ({...options, ...op, bloodPoolOperation:true})));
        } catch (error) {
            if (!pool.effects.has(id)) throw error;
        }
        const receipt = results?.[operations.length - 1];
        if (Array.isArray(receipt) && receipt.some(doc => doc?.id === id && doc.documentName === "ActiveEffect" &&
            doc.parent?.uuid === pool.uuid && doc.getFlag(scope, "bloodReceipt") === nonce)) {
            // A refused batch can report proposed documents beside the failed operation.
            if (!operations.every((operation, index) => confirmsOperation(operation, results[index]))) {
                throw new Error("Blood Pool update was not fully confirmed. Reopen the sheet and try again.");
            }
            const confirmed = results.flat().filter(doc => doc?.documentName === resultType);
            return resultIds.map(id => confirmed.find(doc => doc.id === id)).filter(Boolean);
        }
        // Remote batch notifications can finish applying after our response.
        for (let i = 0; i < 100 && !pool.effects.has(id); i++) {
            await new Promise(resolve => setTimeout(resolve, 25));
        }
        if (!pool.effects.has(id) || (stateOf(pool).revision ?? 0) < revision) {
            throw new Error("Blood Pool update was not confirmed. Reopen the sheet and try again.");
        }
    }
    throw new Error("Blood Pool kept changing. Try again.");
}

function editedData(item, change) {
    return foundry.utils.mergeObject(item.toObject(), foundry.utils.expandObject(change), {inplace:false});
}

export function writeItems(action, data, options) {
    const actor = options.parent;
    if (options.bloodPoolOperation || !data.length) return;
    if (actor?.type !== "PC") return;
    if (!data.some(input => {
        const old = action !== "create" && actor.items.get(input._id ?? input);
        const sys = input?.system;
        return isPool(old) || old?.system?.type === bonusType ||
            sys?.type === bonusType || input["system.type"] === bonusType ||
            [sys?.bonuslist, input["system.bonuslist"], old?.system?.bonuslist].some(hasCapacityBonus);
    })) return;
    const pool = poolOf(actor);
    if (!pool) return;
    const changes = [];
    const inputs = [];
    let delta = 0;
    let poolEdit;
    for (const input of data) {
        const id = typeof input === "string" ? input : input._id;
        const doc = actor.items.get(id);
        if (action === "delete" && doc === pool) return;
        const before = action === "create" ? null : doc;
        const after = action === "create" ? (input.toObject?.() ?? input) :
            action === "delete" || !doc ? null : editedData(doc, input);
        const diff = before && after ? foundry.utils.diffObject(before.toObject(), after) : {};
        const difference = capacityBonus(after) - capacityBonus(before);
        delta += difference;
        if (action !== "create" && (difference || editsCapacityInput(before, after, diff.system))) {
            inputs.push("item" + id);
        }
        if (action === "update" && doc === pool) {
            poolEdit = Object.fromEntries(fields.filter(f => after.system[f] !== pool._source.system[f])
                .map(f => [f, after.system[f]]));
            if ("temporary" in poolEdit) inputs.push("current");
            if ("max" in poolEdit || "perturn" in poolEdit) inputs.push("capacity");
        }
        changes.push({id, before, after, diff});
    }
    if (!inputs.length && !delta) return;
    if (options.dryRun) throw new Error("Blood Pool changes require a revisioned operation.");
    // Freeze only the caller's edits, never replay a full Item snapshot on retry.
    const entries = changes.flatMap(({id, before, after, diff}) => {
        if (action === "create") return [{...after, _id: options.keepId && id ? id : foundry.utils.randomID()}];
        if (action === "delete") return [id];
        if (!Object.keys(diff).length && before !== pool) return [];
        if (before === pool && diff.system) for (const f of fields) delete diff.system[f];
        return [{...diff, _id:id}];
    });
    const resultIds = entries.map(e => e._id ?? e);
    return transact(actor, pool, inputs, state => {
        const s = pool._source.system;
        const total = totalBonus(actor);
        const base = poolEdit?.max !== undefined ? poolEdit.max - total : (state.base ?? s.max - total);
        const values = poolValues(actor, generationOf(actor), base, total + delta,
            poolEdit?.temporary ?? s.temporary, poolEdit?.perturn ?? s.perturn);
        const update = {_id:pool.id, system:values, [`${flagPath}.base`]:base};
        const operations = [];
        const rest = action === "update" ? entries.filter(e => e._id !== pool.id) : entries;
        if (rest.length) {
            const field = {update:"updates", create:"data", delete:"ids"}[action];
            operations.push({action, documentName:"Item", parent:actor, [field]:foundry.utils.deepClone(rest),
                ...(action === "create" ? {keepId:true} : {})});
        }
        const other = action === "update" && entries.find(e => e._id === pool.id);
        if (other) foundry.utils.mergeObject(update, other);
        return {operations, update, resultIds, resultType:"Item"};
    }, options).then(documents => {
        if (action === "update" && !documents.length && resultIds.some(id => !actor.items.get(id))) {
            throw new Error("An Item in the Blood Pool update was removed. Reopen the sheet and try again.");
        }
        return documents;
    });
}

// Some sheet actions submit a whole Actor snapshot after calculating totals.
// Remove unchanged embedded records before handing it to Foundry; a stale copy
// must never restore old blood, bonus state or receipts via a parent update.
export function sheetChanges(actor, data, options) {
    if (actor.type !== "PC" || options.diff === false || data._id !== actor.id ||
        data.type !== "PC" || !Array.isArray(data.items)) return data;
    const pool = poolOf(actor);
    if (!pool) return data;
    const stored = data.items.find(item => item._id === pool.id);
    if (stored && stored.flags?.[scope]?.[key]?.revision !== stateOf(pool).revision) {
        throw new Error("Blood Pool changed while the sheet was saving. Try the action again.");
    }
    const items = data.items.flatMap(source => {
        const item = actor.items.get(source._id);
        if (!item) return [source];
        const diff = foundry.utils.diffObject(item.toObject(), source);
        if (!Object.keys(diff).length) return [];
        if (editsCapacityInput(item, source, diff.system) || capacityBonus(item) !== capacityBonus(source) ||
            (item === pool && fields.some(f => f in (diff.system ?? {})))) {
            throw new Error("Update the Blood Pool or its Bonus using the embedded Item.");
        }
        return [{...diff, _id:source._id}];
    });
    return {...data, items};
}

export function writeGeneration(actor, data, options) {
    if (actor.type !== "PC" || options.diff === false || options.bloodPoolOperation) return;
    const pool = poolOf(actor);
    if (!pool) return;
    const generation = generationOf(actor);
    const change = foundry.utils.expandObject(data).system?.bio?.splatfields?.generation;
    if (!change || !["value","mod"].some(k => k in change && change[k] !== generation?.[k])) return;
    const diff = foundry.utils.diffObject(actor.toObject(), foundry.utils.expandObject(data));
    const next = {...generation, ...change};
    return transact(actor, pool, ["generation"], () => {
        const s = pool._source.system;
        const system = poolValues(actor, next, s.max, totalBonus(actor), s.temporary, s.perturn);
        return {operations:[{action:"update", documentName:"Actor", pack:actor.pack, parent:actor.parent, updates:[{...diff,_id:actor.id}]}],
            update:{_id:pool.id,system}, resultIds:[actor.id], resultType:"Actor"};
    }, options).then(docs => docs[0]);
}
