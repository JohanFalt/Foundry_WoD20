import test from "node:test";
import assert from "node:assert/strict";
import {installEnvWithRegister as installFoundryEnv} from "./helpers/advantage-register.mjs";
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

const GAMES={disciplinepower:"vampire",combination:"vampire",lorepower:"demon"};
function item(actor, dice1="", dice2="", type="power") {
    return {name:"Test",type:"Power",actor,system:{type:"wod.types."+type,game:GAMES[type]??"",dice1,dice2,bonus:0,difficulty:6}};
}
async function check(actor,d1,d2,n,title,type="power") {
    const env=installFoundryEnv({actors:[actor]});
    const power=new Power(item(actor,d1,d2,type));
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

test("an unowned Discipline offers the Vampire slots and an unowned Lore the Demon Virtues", () => {
    installFoundryEnv();
    for (const select of [first, second]) {
        const labels = type => select(item(null, "", "", type)).filter(entry => entry.group === canonical("headline"))
            .map(entry => entry.label);
        assert.deepEqual(labels("disciplinepower"), [canonical("conscience") + " / " + canonical("conviction"),
            canonical("selfcontrol") + " / " + canonical("instinct"), canonical("courage")]);
        assert.deepEqual(labels("lorepower"), ["conscience", "conviction", "courage"].map(canonical));
    }
});

test("a Lore with Conviction rolls a Demon's own Conviction and is not set on a Vampire", async () => {
    const demon = subject("PC", [["conscience", "Conscience", 1], ["conviction", "Conviction", 5]]);
    // On a Path the Vampire's own slot is called Conviction, but it is not the Demon's Virtue.
    const vampire = subject("PC", [["conscience", canonical("conviction"), 4], ["selfcontrol", "Self-Control", 2]]);
    const missing = canonical("conviction") + " (wod.dialog.power.notset)";
    installFoundryEnv();
    for (const [select, slot] of [[first, "dice1"], [second, "dice2"]]) {
        const lore = item(vampire, "", "", "lorepower");
        lore.system[slot] = "conviction";
        assert.deepEqual(select(lore).filter(entry => entry.value === "conviction").map(entry => entry.label), [missing]);
    }
    for (const type of ["lorepower", "disciplinepower"]) {
        await check(demon, "wits", "conviction", 8, "Wits (3) + Conviction (5)", type);
        await check(demon, "conviction", "wits", 8, "Conviction (5) + Wits (3)", type);
        await check(vampire, "wits", "conviction", 3, "Wits (3) + " + missing + " (0)", type);
        await check(vampire, "conviction", "wits", 3, missing + " (0) + Wits (3)", type);
        await check(vampire, "wits", "conscience", 7, "Wits (3) + " + canonical("conviction") + " (4)", type);
    }
});
