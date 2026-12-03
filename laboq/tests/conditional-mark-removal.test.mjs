import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
import {selectReferenceScenarios} from '../lib/reference-scenarios.ts';
import {racePurchaseStatus} from '../lib/race-purchase-status.ts';

const {cases}=JSON.parse(fs.readFileSync(new URL('./fixtures/conditional-mark-removal.json',import.meta.url)));
const keys=ts=>ts.map(t=>t.join('-')).sort();
for(const c of cases)test(`withdrawn ${c.case}: original ticket union restored for ${c.raceId}`,()=>{
 const axes=Object.entries(c.axes).map(([id,rows])=>({id,name:id,rows:rows.map(([car,starts,first,second,third,mark])=>({entry:c.entries.find(e=>e.car===car),starts,first,second,third,mark,available:starts>0}))}));
 const conditions=[{id:'none',label:'限定なし',axes}],before=JSON.stringify(conditions);
 const result=integrateIndependentEvidence(conditions,c.entries,c.lines);
 assert.deepEqual(keys(result.tickets),c.expectedPrimary.slice().sort());
 assert.deepEqual(keys(result.allTickets),c.expectedAll.slice().sort());
 assert.ok(!keys(result.tickets).includes(c.formerAddition));
 assert.ok(result.reference.patterns.every(p=>!p.id.startsWith('conditional-')));
 assert.equal('conditionalMarks' in result,false);
 assert.deepEqual(selectReferenceScenarios(result.reference.patterns,[]).tickets,result.tickets);
 assert.deepEqual(selectReferenceScenarios(result.reference.patterns,result.scenarios.additionalIds).tickets,result.allTickets);
 assert.equal(JSON.stringify(conditions),before);
 // The selector/whole-ticket purchase verdict now uses the restored ticket union.
 const odds=Object.fromEntries(result.tickets.map(t=>[t.join('-'),100]));
 const status=racePurchaseStatus({raceId:c.raceId,start:'2025-01-01',entries:c.entries,tickets:result.tickets,market:{raceId:c.raceId,entries:c.entries,odds,status:'partial',confirmed:false,fetchedAt:'2026-11-05T06:30:00Z'}});
 assert.equal(status.points,c.expectedPrimary.length);
});
