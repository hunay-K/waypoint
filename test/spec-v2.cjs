// Checks the documents and legacy balance, not the future app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const b = JSON.parse(read('spec/balance.json'));
const old = JSON.parse(read('spec/legacy-save.json'));
const cases = JSON.parse(read('spec/scenarios.json'));
const data = vm.runInNewContext(read('src/core.js')+'\nJSON.stringify({jets,jobs,regions,p:newPilot()})');
const {jets,jobs,regions,p} = JSON.parse(data);
assert.equal(b.startCR,p.credits);
assert.equal(b.aircraft.length,jets.length);
assert.equal(b.regionsInLegacyOrder.length,regions.length);
assert.equal(new Set(b.jobs.map(j=>j.id)).size,6);
assert.equal(new Set(b.aircraft.map(a=>a.id)).size,6);
const economy=read('docs/ECONOMY_SYSTEM.md'), air=read('docs/AIRCRAFT_SYSTEM.md');
for(const a of b.aircraft) {
 const i=a.legacy, j=b.jobs.find(j=>j.spec===a.id);
 assert.equal(a.name,jets[i][0]);assert.equal(a.price,jets[i][2]);
 assert.deepEqual([j.name,j.minXP,j.minRep,j.fee,j.xp,j.rep],jobs[i].slice(0,6));
 assert(air.includes('|'+a.name+'|'+a.price.toLocaleString('en-US')+'|'));
 assert(economy.includes('|'+[j.name,j.minXP,j.minRep,j.fee.toLocaleString('en-US'),j.xp,j.rep].join('|')+'|'));
}
const [shop,dup,choice,world,tile,replay,free,cancel]=cases;
const [pax,freight]=b.jobs;
const good = j=>j.fee+b.qualityCR;
assert.equal(shop.credits,b.startCR+good(pax)*4-b.hangarCR-b.aircraft[0].price);
assert.equal(shop.xp,4*pax.xp); assert.equal(shop.rep,4*pax.rep);
assert.equal(shop.credits,old.credits);assert.equal(b.aircraft[old.owned[0]].id,shop.aircraft);
assert.equal(choice.rentalCR,good(pax));assert.equal(choice.ownedCR,good(pax)+b.ownedCR);
assert.equal(dup.deltaCR,dup.expectedReceipts*good(pax));
assert.deepEqual(world.allowedEarth,b.jobs.filter(j=>j.world==='earth').map(j=>j.id));
assert.deepEqual(world.allowedAurora,b.jobs.filter(j=>j.world==='aurora').map(j=>j.id));
assert.equal(good(freight),cancel.deltaCR);assert.equal(freight.xp,cancel.deltaXP);assert.equal(freight.rep,cancel.deltaRep);
assert.equal(replay.logicHz*replay.durationSec,3600);assert.equal(free.deltaCR,0);assert.equal(tile.tickDeltaWhileBlocked,0);
for(const s of cases)assert(read('docs/BUILD_PLAN.md').includes('|'+s.id+'|'));
for(const file of fs.readdirSync(path.join(root,'docs'))){
 const doc=read('docs/'+file);
 for(const m of doc.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)){
  if(!m[1].startsWith('https://')) assert(fs.existsSync(path.resolve(root,'docs',m[1])),m[1]);
 }
}
console.log('PASS: V1↔V2 catalog, economy examples, test fixtures, document references. No V2 runtime was tested.');
