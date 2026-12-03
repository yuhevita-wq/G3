import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {referenceScenarios,selectReferenceScenarios} from '../lib/reference-scenarios.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
const cases=JSON.parse(fs.readFileSync(new URL('./fixtures/formation-expansion.json',import.meta.url)));
const pattern=(id,category,fields)=>({id,category,title:id,reason:id,fields,tickets:expandReference(fields),points:expandReference(fields).length});
test('a whole central formation above 12 remains intact, without a fixed cap',()=>{
 const center=pattern('center','中心案',[[1,2,3],[1,2,3],[4,5,6,7]]),extra=pattern('line','ライン連動',[[4],[1],[2,3,5,6,7]]);
 const groups=referenceScenarios([center,extra]);assert.equal(groups.primaryTickets.length,24);assert.deepEqual(groups.primaryTickets,center.tickets);
 assert.deepEqual(selectReferenceScenarios([center,extra],['line']).tickets,mergeReference([center,extra]));
});
test('additional formations are opt-in; unknown and repeated IDs cannot expand the output',()=>{
 const a=pattern('a','中心',[[1,2],[1,2],[3]]),b=pattern('b','別展開の補完',[[1],[3],[2,4]]);
 assert.deepEqual(selectReferenceScenarios([a,b],[]).tickets,a.tickets);
 assert.deepEqual(selectReferenceScenarios([a,b],['b','b','unknown']).tickets,mergeReference([a,b]));
 assert.deepEqual(selectReferenceScenarios([a,b],[]).tickets,a.tickets);
});
test('additional-only evidence is shown separately and never silently promoted to the center',()=>{
 const p=pattern('line','ライン連動',[[1],[2],[3]]);assert.deepEqual(referenceScenarios([p]).primaryTickets,[]);
 assert.deepEqual(selectReferenceScenarios([p],['line']).tickets,p.tickets);
});
for(const c of cases)test(`observed ${c.raceId}: all candidates survive and extras reconstruct the adopted union`,()=>{
 const {conditions,race}=c.input,before=JSON.stringify(conditions),r=integrateIndependentEvidence(conditions,race.entries,race.lines);
 assert.equal(JSON.stringify(conditions),before);assert.equal(r.allTickets.length,c.allPoints);
 assert.deepEqual(r.tickets,mergeReference(r.reference.patterns.filter(p=>p.category==='中心案'||p.category==='中心')));
 assert.deepEqual(selectReferenceScenarios(r.reference.patterns,r.scenarios.additionalIds).tickets,r.allTickets);
 if(c.raceId==='2420260101010004')assert.ok(r.tickets.some(t=>t.join('-')==='1-6-3'));
 if(c.raceId==='2420260101010007')assert.ok(r.allTickets.some(t=>t.join('-')==='4-7-2'));
 for(const source of ['all','track','type','length','role'])for(const condition of ['none','class','grade','both']){
  const s=integrateIndependentEvidence(conditions,race.entries,race.lines,condition,source);
  assert.deepEqual(selectReferenceScenarios(s.reference.patterns,[]).tickets,s.tickets);
  assert.deepEqual(selectReferenceScenarios(s.reference.patterns,s.scenarios.additionalIds).tickets,s.allTickets);
 }
});
