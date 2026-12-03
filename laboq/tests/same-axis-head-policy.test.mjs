import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
import {selectReferenceScenarios} from '../lib/reference-scenarios.ts';
import {settleDayBalance} from '../lib/venue-day-balance.ts';
const f=JSON.parse(fs.readFileSync(new URL('./fixtures/kokura4-20261105.json',import.meta.url)));
const run=()=>integrateIndependentEvidence([{id:'none',label:'限定なし',axes:f.axes}],f.race.entries,f.race.lines);
test('Kokura repair adds 7-5-1 while preserving the old default folds',()=>{
 const r=run(),keys=ts=>ts.map(t=>t.join('-'));
 const old=['1-6-3','1-6-4','1-6-5','6-1-3','6-1-4','6-1-5','7-5-3','7-5-4'];
 for(const key of old)assert.ok(keys(r.tickets).includes(key));
 assert.ok(keys(r.tickets).includes('7-5-1'));assert.ok(keys(r.tickets).includes('7-5-6'));assert.equal(r.tickets.length,10);
 assert.equal(r.reference.patterns.find(p=>p.id==='pair-1-6').category,'中心案');
 const settled=settleDayBalance(f.race,f.race.entries,r.tickets,f.result);assert.equal(settled.payout,243590);assert.equal(settled.stake,1000);
 for(const p of r.reference.patterns)assert.deepEqual(p.tickets,expandReference(p.fields));
 assert.deepEqual(r.allTickets,mergeReference(r.reference.patterns));
 assert.deepEqual(selectReferenceScenarios(r.reference.patterns,[]).tickets,r.tickets);
});
test('repair does not mutate evidence, use results, or add unselected riders',()=>{
 const before=JSON.stringify(f),r=run();assert.equal(JSON.stringify(f),before);
 const changed=structuredClone(f);changed.result.trifecta=[];
 assert.deepEqual(run().tickets,r.tickets);
 const separate=r.reference.patterns.filter(p=>p.id.startsWith('separate-'));
 assert.ok(separate.every(p=>p.fields[2].every(c=>r.reference.chosen.includes(c))));
});
