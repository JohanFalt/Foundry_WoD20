import assert from "node:assert/strict";

/** An in-memory receipt ledger for the document and its embedded effects. */
export function mockPowerBalance(actor, resource, onWrite = () => {}) {
    const onActor = actor.type !== "PC";
    const document = onActor ? actor : actor.items.find(item => item.type === "Advantage" && item.system.id === resource);
    const pool = onActor ? actor.system.advantages[resource] : document.system;
    const path = onActor ? `system.advantages.${resource}.temporary` : "system.temporary";
    const flag = `flags.worldofdarkness.${resource}CostReceipt`;
    const effects = new Set();
    let receipt, next = 0;
    Object.defineProperties(document, {
        id: {value: document._id, configurable: true},
        uuid: {value: onActor ? actor.uuid : `${actor.uuid}.Item.${document._id}`, configurable: true},
        _source: {value: {system: document.system}, configurable: true},
        getFlag: {value: () => receipt, configurable: true},
        ...(!onActor && {parent: {value: actor, configurable: true}})
    });
    foundry.utils.randomID = () => "Receipt" + String(++next).padStart(9, "0");
    foundry.documents = {modifyBatch: async operations => {
        const update = operations.find(op => op.action === "update");
        const create = operations.find(op => op.action === "create");
        const discard = operations.find(op => op.action === "delete");
        assert.equal(create.parent, document);
        assert.equal(update.updates[0]._id, document.id);
        if (discard?.ids.some(id => !effects.has(id)) || create.data.some(effect => effects.has(effect._id))) {
            return operations.map(() => []);
        }
        const [patch] = update.updates;
        pool.temporary = patch[path];
        receipt = patch[flag];
        for (const id of discard?.ids ?? []) effects.delete(id);
        for (const effect of create.data) effects.add(effect._id);
        onWrite(patch);
        const asEffect = id => ({id, parent: document, documentName: "ActiveEffect", getFlag: () => receipt});
        return operations.map(op => op === update ? [document] :
            (op.ids ?? op.data.map(effect => effect._id)).map(asEffect));
    }};
    return {document, pool, effects};
}
