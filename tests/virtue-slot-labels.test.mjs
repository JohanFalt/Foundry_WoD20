import test from "node:test";
import assert from "node:assert/strict";
import {installFoundryEnv} from "./helpers/foundry-env.mjs";
import {installScriptedRoll} from "./helpers/scripted-roll.mjs";

installFoundryEnv();
const {getPowerDice1List:first,getPowerDice2List:second} = await import("../module/scripts/select/power-roll.js");
const {virtueLabel} = await import("../module/scripts/select/virtue-labels.js");
const {DialogPower, Power} = await import("../module/dialogs/dialog-power.js");
const {default:API} = await import("../module/actor/api-handler.js");

function subject(model, traits) {
    const actor={_id:"qa",name:model,type:model,items:[],system:{
        settings:{splat:model.toLowerCase(),hasvirtue:true,powers:{}},advantages:{virtues:{}},abilities:{},
        attributes:{wits:{label:"Wits",value:3,total:3}},conditions:{},health:{damage:{woundpenalty:0,woundlevel:""}},listdata:{powerAbilities:[]}
    }};
    for (const [id,label,roll] of traits) {
        const system={id,label,roll,group:"virtue",settings:{isvisible:true,useroll:true}};
        if(model==="PC") actor.items.push({_id:id,type:"Advantage",system});
        else actor.system.advantages.virtues[id]=system;
    }
    actor.items.get=id=>actor.items.find(i=>i._id===id);
    if(model==="PC") actor.api=new API(actor);
    return actor;
}

function item(actor, dice1="", dice2="", type="power") {
    return {name:"Test",type:"Power",actor,system:{type:"wod.types."+type,dice1,dice2,bonus:0,difficulty:6}};
}
async function check(actor,d1,d2,n,title) {
    const env=installFoundryEnv({actors:[actor]});
    const power=new Power(item(actor,d1,d2));
    const dialog=new DialogPower(actor,power);
    await dialog.getData();
    installScriptedRoll(Array(n).fill(6));
    await dialog._rollPower();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(env.chatMessages.length,1);
    const dice=env.chatMessages[0].rolls;
    assert.equal(dice.length,n);
    assert.ok(dice.every(r=>r.formula==="1d10" && r.terms[0].results.length===1));
    assert.equal(env.renderedTemplates.at(-1).data.data.title,title);
}
test("unowned vampire powers have one option per slot in either edition",()=>{
    for(const edition of ["5th","20th"]) {
        installFoundryEnv({config:{attributeSettings:edition}});
        for(const type of ["power","disciplinepower"]) for(const select of [first,second]) {
            const rows=select(item(null,"","",type));
            for(const [key,alias] of [["conscience","conviction"],["selfcontrol","instinct"]])
                assert.deepEqual(rows.filter(i=>i.value===key).map(i=>i.label),
                    ["wod.advantages.virtue."+key+" / wod.advantages.virtue."+alias]);
        }
    }
});
test("existing slots roll and display the recipient's virtues",async()=>{
    for(const model of ["PC","Vampire"]) for(const [one,n,two,m] of [["Conscience",2,"Self-Control",3],["Conviction",4,"Instinct",1]]) {
        const a=subject(model,[["conscience",one,n],["selfcontrol",two,m]]);
        for(const [key,label] of [["conscience",one],["selfcontrol",two]]) {
            for(const select of [first,second]) assert.equal(select(item(a)).find(e=>e.value===key).label,label);
            assert.equal(virtueLabel(a,key,"dice1","wod.types.power"),label);
            assert.equal(virtueLabel(a,key,"dice2","wod.types.power"),label);
        }
        await check(a,"conscience","selfcontrol",5,one+" ("+n+") + "+two+" ("+m+")");
        await check(a,"selfcontrol","conscience",5,two+" ("+m+") + "+one+" ("+n+")");
    }
});
test("two different Demon virtues are selectable and roll their own values",async()=>{
    for (const model of ["PC","Demon"]) {
        const key=model==="PC"?"conviction":"selfcontrol";
        const a=subject(model,[["conscience","Conscience",1],[key,"Conviction",5]]);
        for(const [trait,label,n] of [["conscience","Conscience",1],[key,"Conviction",5]]) {
            for(const select of [first,second]) assert.deepEqual(select(item(a)).filter(o=>o.label===label).map(o=>o.value),[trait]);
            await check(a,trait,"",n,label+" ("+n+")");
            await check(a,"wits",trait,3+n,"Wits (3) + "+label+" ("+n+")");
        }
    }
});
test("zero and absent slots retain the same pool but have different captions",async()=>{
    for(const model of ["PC","Vampire"]) {
        const present=subject(model,[["conscience","Conscience",0]]);
        await check(present,"wits","conscience",3,"Wits (3) + Conscience (0)");
        const absent=subject(model,[]);
        const missing=virtueLabel(absent,"conscience","dice2","wod.types.power");
        assert.ok(missing.includes("wod.dialog.power.notset"));
        await check(absent,"wits","conscience",3,"Wits (3) + "+missing+" (0)");
    }
});
test("Hunter Conviction retains the PC resource and the legacy slot asymmetry",async()=>{
    const pc=subject("PC",[["conviction","Resource",2]]);
    Object.assign(pc.items[0].system,{group:"",settings:{isvisible:true,useroll:false}});
    assert.ok(!second(item(pc)).some(o=>o.value==="conviction"));
    await check(pc,"wits","conviction",5,"Wits (3) + Resource (2)");
    const a=subject("Hunter",[]);
    a.system.advantages.conviction={label:"Resource",roll:2};
    await check(a,"conviction","",2,"Resource (2)");
    const missing=virtueLabel(a,"conviction","dice2","wod.types.power");
    await check(a,"wits","conviction",3,"Wits (3) + "+missing+" (0)");
});
test("both form selectors retain an unoffered key and an explicit empty option",()=>{
    for(const [select,slot] of [[first,"dice1"],[second,"dice2"]]) {
        const power=item(null);
        for(const key of ["conviction","imported-trait",""]) {
            power.system[slot]=key;
            const options=select(power);
            assert.equal(options.filter(o=>o.value===key).length,1);
            assert.equal(options[0].value,"");
        }
    }
});
test("Other Trait's primary selector retains one copy of each actual virtue",()=>{
    for(const model of ["PC","Demon"]) {
        const a=subject(model,[["conscience","Conscience",1],[model==="PC"?"conviction":"selfcontrol","Conviction",5]]);
        for(const l of ["Conscience","Conviction"])
            assert.equal(first(item(a,"","","othertraits")).filter(e=>e.label===l).length,1);
    }
});

const canonical = key => "wod.advantages.virtue." + key;

async function strictCast(actor, slot, key, {
    other = "wits", bonus = 2, strict = true, change, count, label, wp = false, type = "power"
}) {
    const env = installFoundryEnv({actors: [actor]});
    const power = item(actor, slot === "dice1" ? key : other, slot === "dice2" ? key : other, type);
    power.flags = {worldofdarkness: {strictVirtue: {[slot]: strict}}};
    power.system.bonus = bonus;
    power.system.secondaryabilityid = "custom-item";

    const writes = [];
    actor.update = update => writes.push(update);
    const willpower = {id: "willpower", temporary: 3, roll: 3, settings: {useroll: true}};
    actor.system.advantages.willpower = willpower;
    actor.items.push({type: "Advantage", system: willpower});
    for (const document of actor.items) document.update = update => writes.push(update);
    power.update = update => writes.push(update);
    actor.getEmbeddedDocument = (_, id) => id === "custom-item" ? {system: {value: 3, label: "Secondary"}} : power;

    const dialog = new DialogPower(actor, new Power(power));
    await dialog.getData();
    dialog.object.useWillpower = wp;
    change?.();
    const dice = installScriptedRoll(Array(24).fill(7));
    await dialog._rollPower();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(writes, []);
    assert.equal(willpower.temporary, 3);
    if (count === undefined) {
        assert.equal(env.warnings.length, 1);
        assert.ok(env.warnings[0].includes(canonical(key)));
        assert.equal(env.chatMessages.length, 0);
        assert.equal(env.renderedTemplates.length, 0);
        assert.equal(dice.rolls.length, 0);
    } else {
        assert.deepEqual(env.warnings, []);
        assert.equal(env.chatMessages.length, 1);
        assert.equal(dice.rolls.length, count);
        const rolls = env.chatMessages[0].rolls;
        assert.equal(rolls.length, count);
        assert.ok(rolls.every(r => r.formula === "1d10" && r.terms[0].results.length === 1));
        assert.ok(env.renderedTemplates.at(-1).data.data.title.includes(label));
    }
}

for (const slot of ["dice1", "dice2"]) {
    test(slot + ": four exact Virtues resolve by identity on PC and legacy", async () => {
        for (const model of ["PC", "Vampire"]) {
            for (const [id, key, value] of [
                ["conscience", "conscience", 0], ["conscience", "conviction", 4],
                ["selfcontrol", "selfcontrol", 2], ["selfcontrol", "instinct", 1]
            ]) {
                const actor = subject(model, [[id, canonical(key), value]]);
                await strictCast(actor, slot, key, {count: 5 + value, label: canonical(key) + " (" + value + ")"});
            }
            const road = subject(model, [["conscience", canonical("conviction"), 4]]);
            await strictCast(road, slot, "conscience", {wp: true});
            await strictCast(road, slot, "conscience", {strict: false, count: 9, label: canonical("conviction") + " (4)"});
        }
    });
    test(slot + ": named Demon Virtue and legacy Demon storage", async () => {
        for (const bonus of [0, 2]) {
            await strictCast(subject("PC", [["conviction", "Wiara", 5]]), slot, "conviction",
                {bonus, count: 8 + bonus, label: "Wiara (5)", type: "combination"});
            await strictCast(subject("Demon", [["selfcontrol", canonical("conviction"), 5]]), slot, "conviction",
                {bonus, count: 8 + bonus, label: canonical("conviction") + " (5)", type: "disciplinepower"});
        }
    });
    test(slot + ": Hunter resource cannot spend Willpower or save a secondary choice", async () => {
        for (const other of ["wits", "custom"]) for (const model of ["PC", "Hunter"]) {
            const hunter = subject(model, []);
            const resource = {id: "conviction", label: canonical("conviction"), roll: 2, group: "", settings: {isvisible: true}};
            if (model === "PC") hunter.items.push({type: "Advantage", system: resource});
            else hunter.system.advantages.conviction = resource;
            await strictCast(hunter, slot, "conviction", {other, wp: true});
        }
    });
    test(slot + ": reread a changed virtue at confirmation, reject hidden or ambiguous matches", async () => {
        const actor = subject("PC", [["conscience", canonical("conscience"), 2]]);
        const virtue = actor.items[0].system;
        await strictCast(actor, slot, "conscience", {change: () => { virtue.roll = 4; }, count: 9, label: canonical("conscience") + " (4)"});
        await strictCast(actor, slot, "conscience", {change: () => { virtue.label = canonical("conviction"); }, wp: true});
        virtue.settings.isvisible = false;
        await strictCast(actor, slot, "conviction", {});
        virtue.settings.isvisible = true;
        actor.items.push({type: "Advantage", system: {...virtue, id: "conviction"}});
        await strictCast(actor, slot, "conviction", {});
        virtue.label = "My oath";
        await strictCast(actor, slot, "conscience", {});
    });
    test(slot + ": stale flags leave custom IDs and ordinary attributes alone", async () => {
        const actor = subject("PC", [["virtue:conviction", "Oath", 6]]);
        await strictCast(actor, slot, "virtue:conviction", {count: 11, label: "Oath (6)"});
        await strictCast(actor, slot, "wits", {other: "", count: 5, label: "Wits (3)"});
    });
}
