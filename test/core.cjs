const fs=require('node:fs'),assert=require('node:assert/strict');
const core=fs.readFileSync(__dirname+'/../src/core.js','utf8');
eval(core+`
const p=newPilot();
assert(!buy(p,0));assert(!launch(p,2,0));assert(!launch(p,0,0,true));
function run(i,r=0){
 const f=launch(p,i,r),keys=new Set();
 for(let n=0;n<18000&&!f.done;n++){if(f.hint)keys.add('KeyE');tick(f,keys,1/60)}
 console.log(i,f.index,f.z.toFixed(),f.x.toFixed(),f.reason,Math.round(f.time));assert(f.ok);
 let copy=structuredClone(f);let receipt=settle(p,f);assert(receipt.fee>0);assert(!settle(p,f));assert(!settle(p,copy))
}
run(0);run(0);run(0);run(0);
assert.equal(p.credits,15000);assert(buy(p,-1));assert(buy(p,0));assert.equal(p.credits,1000);assert(!buy(p,0));
let before=JSON.stringify(p);let free=launch(p,0,0,true);finish(free,true,'');settle(p,free);assert.equal(before,JSON.stringify(p));
run(1,6);run(2);run(3);run(4);for(let k=0;k<7;k++)run(5);
assert(!launch(p,3,6));assert(buy(p,1));assert(buy(p,2));assert(!buy(p,3));
let fail=launch(p,0,0);finish(fail,false,'');assert.equal(settle(p,fail).fee,0);
assert(sell(p,1));assert(!sell(p,1));assert(buy(p,3));
assert(!able({...p,xp:0},3));assert(!able({...p,rep:0},3));
let ownFlight=launch(p,0,1);finish(ownFlight,true,"");assert.equal(settle(p,ownFlight).fee,3500);
console.log("OK")
`)
