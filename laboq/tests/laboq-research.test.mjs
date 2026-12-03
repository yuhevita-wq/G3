import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {LABOQ_RESEARCH_CONFIGS,researchReferenceFromEvidence,researchConfig,researchSelectionKey,researchPurchaseSnapshot}from'../lib/laboq-research.ts';
import{expandReference,mergeReference}from'../lib/reference-tickets.ts';import{selectReferenceScenarios}from'../lib/reference-scenarios.ts';import{laboqSelectionKey}from'../lib/laboq-reference.ts';
const{cases}=JSON.parse(fs.readFileSync(new URL('./fixtures/laboq-research.json',import.meta.url)));const keys=ts=>ts.map(t=>t.join('-')).sort();
for(const r of cases)for(const c of LABOQ_RESEARCH_CONFIGS)test(`frozen study tickets ${r.id} / ${c.id}`,()=>{
 const before=JSON.stringify(r),out=researchReferenceFromEvidence(r.axes,r.entries,r.lines,c.id),e=r.expected[c.id];assert.deepEqual(keys(out.tickets),e.keys.slice().sort());assert.equal(out.research.placementApplied,e.applied);assert.deepEqual(out.axes.map(a=>a.id),[...c.axisIds]);
 assert.deepEqual(out.allTickets,out.tickets);assert.deepEqual(selectReferenceScenarios(out.reference.patterns,[]).tickets,out.tickets);assert.deepEqual(mergeReference(out.reference.patterns),out.tickets);assert.deepEqual(out.scenarios.additionalIds,[]);assert.equal(out.top3Support.added,0);assert.equal(out.top3Support.patterns.length,0);
 for(const p of out.reference.patterns)assert.deepEqual(expandReference(p.fields),p.tickets);
 const poisoned=r.axes.map(a=>c.axisIds.includes(a.id)?a:{...a,rows:a.rows.map(x=>({...x,mark:'◎',starts:99999,first:99999,available:true}))});assert.deepEqual(researchReferenceFromEvidence(poisoned,r.entries,r.lines,c.id).tickets,out.tickets);assert.equal(JSON.stringify(r),before);
});
test('same-mode configs, units, and legacy balances never share selection identity',()=>{
 const ks=LABOQ_RESEARCH_CONFIGS.map(c=>researchSelectionKey(c.id,'100'));assert.equal(new Set(ks).size,3);
 for(const c of LABOQ_RESEARCH_CONFIGS){assert.notEqual(researchSelectionKey(c.id,'100'),researchSelectionKey(c.id,'300'));assert.notEqual(researchSelectionKey(c.id,'100'),laboqSelectionKey(c.mode,'none','all','100'));}
 assert.throws(()=>researchConfig('unknown'));assert.throws(()=>researchReferenceFromEvidence([],cases[0].entries,cases[0].lines,'length-interval'));
});
const race=r=>({id:r.id,date:r.date,track:'検証場',no:1,type:'A級予選',grade:'F2',day:1,entries:r.entries,lines:r.lines});
function result(r){const finish=r.win.split('-').map(Number),order=[...finish,...r.entries.map(e=>e.car).filter(c=>!finish.includes(c))];return{raceId:r.id,status:'confirmed',finishes:order.map((car,i)=>({car,name:r.entries.find(e=>e.car===car).name,rank:i+1,status:String(i+1)})),trifecta:[{combination:r.win,yen:r.payout}],source:'study',fetchedAt:'2026-07-01T00:00:00Z'};}
for(const c of LABOQ_RESEARCH_CONFIGS)test(`prices/hit/payout use exactly selected tickets ${c.id}`,()=>{
 const r=cases.find(r=>r.expected[c.id].keys.includes(r.win)),out=researchReferenceFromEvidence(r.axes,r.entries,r.lines,c.id),odds=Object.fromEntries(out.tickets.map(t=>[t.join('-'),130]));
 const input={raceId:r.id,start:'2025-01-01',entries:r.entries,tickets:out.tickets,market:{raceId:r.id,entries:r.entries,odds,status:'partial',confirmed:false,fetchedAt:'2026-07-01T00:00:00Z'},raceResult:result(r),unit:100,sClass:{race:race(r),model:out.version,standard:false}};
 const s=researchPurchaseSnapshot(input,c.id,'100');assert.equal(s.points,out.tickets.length);assert.equal(s.settlement.stake,out.tickets.length*100);assert.equal(s.hit.status,'hit');assert.equal(s.settlement.payout,r.payout);assert.equal(s.settlement.net,r.payout-out.tickets.length*100);assert.equal(s.selectionKey,researchSelectionKey(c.id,'100'));assert(Math.abs(s.synthetic-130/out.tickets.length)<1e-10);
 const scaled=researchPurchaseSnapshot({...input,unit:300},c.id,'300');assert.equal(scaled.settlement.payout,r.payout*3);assert.equal(scaled.settlement.stake,out.tickets.length*300);
 delete odds[out.tickets[0].join('-')];assert.equal(researchPurchaseSnapshot(input,c.id,'100').synthetic,null);
 assert.equal(researchPurchaseSnapshot({...input,raceResult:null},c.id,'100').settlement.net,null);assert.equal(researchPurchaseSnapshot({...input,raceResult:{...result(r),raceId:'other'}},c.id,'100').settlement.net,null);
});
test('no-source is generation impossible, never a legacy or other-config fallback',()=>{
 const r=cases.find(r=>r.n===9),out=researchReferenceFromEvidence(r.axes,r.entries,r.lines,'length-interval');assert.deepEqual(out.tickets,[]);assert.equal(out.reference.canCompose,false);
 const input={raceId:r.id,start:'2025-01-01',entries:r.entries,tickets:out.tickets,market:null,raceResult:result(r),sClass:{race:race(r),model:out.version,standard:false}};
 const s=researchPurchaseSnapshot(input,'length-interval','100');assert.equal(s.message,'生成不可（0点）');assert.equal(s.hit.status,'unknown');assert.equal(s.settlement.stake,0);assert.equal(s.settlement.net,0);assert.equal(s.settlement.status,'skip');assert.equal(researchPurchaseSnapshot({...input,pending:true},'length-interval','100').settlement.net,null);
});
