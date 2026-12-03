import test from 'node:test';import assert from 'node:assert/strict';
import {compositeReference,integrateIndependentEvidence,unifiedReference} from '../lib/independent-reference.ts';
import {CONDITIONS} from '../lib/unified-reference.ts';
import {expandReference,mergeReference,referenceTickets} from '../lib/reference-tickets.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`r${i+1}`,pref:'東京',term:100,class:'S2'}));
const axis=(id,marks=['◎','○','▲','△','—','—','—'],n=50)=>({id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i],starts:n,first:8,second:6,third:4,available:n>0}))});
const cs=()=>CONDITIONS.map(c=>({...c,axes:[axis('track',['—','—','▲','△','◎','○','—']),axis('type'),axis('length'),axis('role')]}));
test('bank-only ◎ can remain a head despite the other axes favoring other riders',()=>{
 const result=compositeReference(cs()[0].axes,entries,null);
 assert.ok(result.heads.includes(5));assert.ok(result.patterns.some(p=>p.tickets.some(t=>t[0]===5)));
 assert.ok(result.coverage.find(c=>c.id==='track').used);
});
test('explicit single-source choice reproduces that source without another source suppressing it',()=>{
 const sources=cs(),lines=[[1,3],[2,4],[5,6],[7]];
 const r=integrateIndependentEvidence(sources,entries,lines,'none','track');
 assert.ok(r.axes.every(a=>a.id==='track'));assert.ok(r.choices.every(c=>c.basis==='none'));
 const original=mergeReference(referenceTickets(sources[0].axes[0].rows,lines).patterns);
 assert.ok(original.every(t=>r.allTickets.some(x=>x.join('-')===t.join('-'))));
 sources.forEach(c=>c.axes.filter(a=>a.id!=='track').forEach(a=>a.rows.reverse()));
 assert.deepEqual(integrateIndependentEvidence(sources,entries,lines,'none','track').tickets,r.tickets);
});
test('default never silently changes to same class or grade, even with thicker narrow evidence',()=>{
 const sources=cs();sources.find(c=>c.id==='class').axes.forEach(a=>{a.rows.forEach(r=>{r.starts=200;});a.rows[0].mark='—';a.rows[4].mark='◎';});
 const before=JSON.stringify(sources),r=integrateIndependentEvidence(sources,entries,null);
 assert.ok(r.choices.every(c=>c.basis==='none'));assert.equal(JSON.stringify(sources),before);
 const narrow=integrateIndependentEvidence(sources,entries,null,'class');assert.ok(narrow.choices.every(c=>c.basis==='class'));
 sources.find(c=>c.id==='class').axes.forEach(a=>a.rows.forEach(r=>{r.available=false;r.starts=0;r.mark='—';}));
 assert.equal(integrateIndependentEvidence(sources,entries,null,'class').tickets.length,0);
});
test('runtime confidence is unassessed and does not attach numerical scores to formations',()=>{
 const result=integrateIndependentEvidence(cs(),entries,[[1,3],[2,4],[5,6],[7]]);
 assert.equal(result.confidence,null);assert.equal(result.reference.confidence,null);
 for(const c of result.conditions){assert.equal(c.reference.confidence,null);for(const p of c.reference.patterns)assert.equal('confidence' in p,false);}
 for(const p of [...result.reference.patterns,...result.top3Support.patterns])assert.equal('confidence' in p,false);
});
test('fields exactly match tickets and selected conditions preserve each original mark',()=>{
 const sources=cs(),before=JSON.stringify(sources),r=integrateIndependentEvidence(sources,entries,[[1,3],[2,4],[5,6],[7]]);
 assert.equal(JSON.stringify(sources),before);assert.deepEqual(r.allTickets,mergeReference(r.reference.patterns));assert.deepEqual(r.tickets,r.scenarios.primaryTickets);
 for(const p of [...r.reference.patterns,...r.top3Support.patterns]){assert.deepEqual(p.tickets,expandReference(p.fields));assert.equal('confidence' in p,false);}
});
test('target-day and future records cannot enter independent evidence or optional supplements',()=>{
 const race={id:'test',date:'2026-03-01',track:'福井競輪',type:'S級予選',grade:'F1',day:1,no:1,entries,lines:entries.map(e=>[e.car]),source:'test'};
 const inputs=entries.map(entry=>({entry,matched:true,history:[]}));const before=unifiedReference(inputs,race,['福井競輪'],['S級予選'],'2025-01-01');
 for(const x of inputs)for(const date of ['2026-03-01','2026-04-01'])x.history.push([date,0,0,1,'F1','S2',1,0,0,1,'S']);
 const after=unifiedReference(inputs,race,['福井競輪'],['S級予選'],'2025-01-01');assert.deepEqual(after.tickets,before.tickets);assert.deepEqual(after.axes,before.axes);assert.deepEqual(after.top3Support,before.top3Support);
});
test('changing odds or result-like metadata cannot change generated marks or tickets',()=>{
 const race={id:'test',date:'2026-03-01',track:'福井競輪',type:'S級予選',grade:'F1',day:1,no:1,entries,lines:entries.map(e=>[e.car]),source:'test'};
 const inputs=entries.map(entry=>({entry,matched:true,history:Array.from({length:5},(_,i)=>['2026-02-01',0,0,1,'F1','S2',1,0,0,entry.car<=3?entry.car:entry.car===4&&i<3?3:7,'S'])}));
 const original=unifiedReference(inputs,race,['福井競輪'],['S級予選'],'2025-01-01');assert.ok(original.tickets.length>0);
 race.market={odds:{'7-6-5':1.1,'1-2-3':99999},result:[7,6,5]};
 const changed=unifiedReference(inputs,race,['福井競輪'],['S級予選'],'2025-01-01');assert.deepEqual(changed,original);
});
