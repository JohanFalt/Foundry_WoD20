import test from "node:test";
import assert from "node:assert/strict";
import { capacityBonus, poolValues, sheetChanges, writeItems } from "../module/scripts/blood-pool.js";

const bonus = (value, isactive = true) => ({type:"blood_pool_capacity", isactive, value});

test("only active capacity entries contribute, independently of other bonuses", () => {
    assert.equal(capacityBonus({type:"Bonus", system:bonus(2)}), 2);
    const list = [bonus(2), bonus(1), bonus(5, false), {...bonus(4), type:"health_buff"}];
    assert.equal(capacityBonus({type:"Item", system:{bonuslist:list}}), 3);
    assert.equal(capacityBonus({type:"Bonus", system:bonus(2,false)}), 0);
});

test("capacity clamps current blood only on overflow and never increases spending per turn", () => {
    const actor = {_calculteMaxBlood:g => g === 13 ? 10 : 15, _calculteMaxBloodSpend:g => g === 13 ? 1 : 3};
    for (const [generation,total,current,max,temporary,perturn] of [
        [13,2,3,12,3,1], [13,0,11,10,10,1], [13,0,8,10,8,1], [13,2,10,12,10,1], [8,2,11,17,11,3]
    ]) assert.deepEqual(poolValues(actor,{value:generation,mod:0},10,total,current,1), {max,temporary,perturn});
    assert.deepEqual(poolValues(actor,null,5,2,4,0), {max:7,temporary:4,perturn:0});
});

function itemWriteFixture(type = "Bonus", system = bonus(2)) {
    const pool = {
        id:"pool", uuid:"Actor.test.Item.pool", type:"Advantage", system:{id:"bloodpool",temporary:11,max:12,perturn:1},
        _source:{flags:{}, system:{temporary:11,max:12,perturn:1}}, effects:new Map()
    };
    const source = {id:"bonus", type, system};
    source.toObject = () => ({_id:source.id, type:source.type, system:structuredClone(source.system)});
    const actor = {type:"PC", system:{}, items:[pool,source]};
    actor.items.get = id => actor.items.find(x=>x.id===id);
    globalThis.foundry = {utils:{
        expandObject:x=>x, deepClone:structuredClone, randomID:()=>"own",
        mergeObject:(a,b)=>({...a,...b,system:{...a.system,...b.system}}),
        diffObject:(before, after) => ({system:Object.fromEntries(Object.entries(after.system).filter(
            ([key, value]) => JSON.stringify(before.system[key]) !== JSON.stringify(value)))})
    }, documents:{}};
    const document = id => ({id, documentName:"Item"});
    const receipt = ops => ops.at(-1).data.map(data => ({id:data._id, documentName:"ActiveEffect", parent:pool,
        getFlag:(scope, key) => data.flags[scope][key]}));
    return {actor, pool, source, document, receipt};
}

test("a conflicting receipt is never an acknowledgement of our write", async () => {
    const {actor, pool, receipt} = itemWriteFixture();
    let sent = 0;
    foundry.documents.modifyBatch = async ops => {
        sent++;
        const marker = ops.at(-1).data.at(-1);
        assert.equal(marker.flags.worldofdarkness.bloodToken, "own");
        // Another client disabled, then re-enabled the same Bonus before our reply.
        pool._source.flags.worldofdarkness = {bloodPool:{serial:2,inputs:{itembonus:2}}};
        pool.effects.set("foreign", {id:"foreign", getFlag:(scope, key) => key === "bloodToken" && "foreign"});
        // The server names the conflict, but still reports our own token as proposed.
        return [[], [], receipt(ops)];
    };
    const result = await writeItems("update",[{_id:"bonus",system:{isactive:false}}],{parent:actor});
    assert.deepEqual(result,[]);
    assert.equal(sent,1);
});

test("a proposed own receipt cannot acknowledge a failed Bonus operation", async () => {
    const {actor, document, receipt} = itemWriteFixture();
    foundry.documents.modifyBatch = async ops => [[], [document("pool")], receipt(ops)];

    await assert.rejects(writeItems("update", [{_id:"bonus",system:{isactive:false}}], {parent:actor}),
        /not fully confirmed/);
});

test("editing another entry guards the complete list that contains a capacity Bonus", async () => {
    const list = [bonus(2), {type:"health_buff", value:1, isactive:true}];
    const {actor, document, receipt} = itemWriteFixture("Item", {bonuslist:list});
    foundry.documents.modifyBatch = async ops => {
        assert.equal(ops[1].updates[0]["flags.worldofdarkness.bloodPool.inputs.itembonus"], 1);
        assert.deepEqual(ops[1].updates[0].system, {max:12, temporary:11, perturn:1});
        return [[document("bonus")], [document("pool")], receipt(ops)];
    };

    const updatedList = [list[0], {...list[1], value:2}];
    const result = await writeItems("update", [{_id:"bonus",system:{bonuslist:updatedList}}], {parent:actor});
    assert.deepEqual(result, [document("bonus")]);
});

test("switching off a Power with a linked capacity Bonus clamps the pool in the same revision", async () => {
    const power = {
        type: "wod.types.discipline", isactive: true,
        bonuslist: [{...bonus(2, false), activation: "item"}]
    };
    const {actor, source, document, receipt} = itemWriteFixture("Power", power);
    assert.equal(capacityBonus(source), 2);
    foundry.documents.modifyBatch = async ops => {
        assert.deepEqual(ops[0].updates, [{_id: "bonus", system: {isactive: false}}]);
        assert.equal(ops[1].updates[0]["flags.worldofdarkness.bloodPool.inputs.itembonus"], 1);
        assert.deepEqual(ops[1].updates[0].system, {max: 10, temporary: 10, perturn: 1});
        return [[document("bonus")], [document("pool")], receipt(ops)];
    };

    const result = await writeItems("update", [{_id: "bonus", system: {isactive: false}}], {parent: actor});
    assert.deepEqual(result, [document("bonus")]);
});

test("deleting an inactive capacity Bonus shares the revision lane with activation", async () => {
    const {actor, document, receipt} = itemWriteFixture("Bonus", bonus(2, false));
    foundry.documents.modifyBatch = async ops => {
        assert.deepEqual(ops[0].ids, ["bonus"]);
        assert.equal(ops[1].updates[0]["flags.worldofdarkness.bloodPool.inputs.itembonus"], 1);
        return [[document("bonus")], [document("pool")], receipt(ops)];
    };

    assert.deepEqual(await writeItems("delete", ["bonus"], {parent:actor}), [document("bonus")]);
});

test("an ordinary actor sheet save cannot echo an obsolete embedded pool", () => {
    const pool = {id:"p", type:"Advantage", system:{id:"bloodpool"}, _source:{flags:{worldofdarkness:{bloodPool:{revision:2}}}}};
    const actor = {type:"PC", id:"a", items:[pool]};
    const snapshot = {_id:"a", type:"PC", items:[{_id:"p",flags:{worldofdarkness:{bloodPool:{revision:1}}}}]};
    assert.throws(() => sheetChanges(actor,snapshot,{}), /changed while/);
});

test("each write replaces the token, and the first one also creates the lock", async () => {
    const {actor, pool, document, receipt} = itemWriteFixture();
    let sent;
    let next = 0;
    foundry.utils.randomID = () => "random" + ++next;
    foundry.documents.modifyBatch = async ops => {
        sent = ops;
        const results = ops.map(op => op.ids?.map(id => ({id, documentName:"ActiveEffect"})) ??
            (op.updates ? op.updates.map(update => document(update._id)) : receipt(ops)));
        for (const id of ops.find(op => op.action === "delete")?.ids ?? []) pool.effects.delete(id);
        for (const doc of results.at(-1)) pool.effects.set(doc.id, doc);
        // History written by the earlier protocol: revision stays frozen, only serial counts.
        pool._source.flags.worldofdarkness = {bloodPool:{revision:3, serial:4 + pool.effects.size}};
        return results;
    };
    pool._source.flags.worldofdarkness = {bloodPool:{revision:3}};
    const write = () => writeItems("update", [{_id:"bonus",system:{isactive:false}}], {parent:actor});

    await write();
    const [lock, token] = sent.at(-1).data.map(data => data._id);
    assert.equal(lock, "BloodRev00000004", "takes the only ID a batch of the earlier protocol can create");
    assert.equal(sent.some(op => op.action === "delete"), false);
    assert.equal(sent.at(-2).updates[0]["flags.worldofdarkness.bloodPool.serial"], 4);
    assert.equal("flags.worldofdarkness.bloodPool.revision" in sent.at(-2).updates[0], false);

    await write();
    assert.deepEqual(sent[0].ids, [token]);
    assert.equal(sent.at(-1).data.length, 1);
    assert.equal(pool.effects.size, 2);
    assert.ok(pool.effects.has(lock));
});
