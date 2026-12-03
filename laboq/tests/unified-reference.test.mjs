import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {integrateConditionEvidence,unifiedReference,gradeEffects,CONDITIONS} from '../lib/unified-reference.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`r${i+1}`,pref:'東京',term:100,class:'S2'}));
const axis=(id,marks=['◎','○','▲','△','—','—','—'],n=100)=>({id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i],starts:n,first:Math.round(n/5),second:Math.round(n/5),third:Math.round(n/5),available:n>0}))});
const conditions=()=>CONDITIONS.map(c=>({...c,axes:['track','type','length','role'].map(id=>axis(id))}));
const solo=entries.map(e=>[e.car]);
test('same-class is the main comparison; overlapping views are never counted as extra starts',()=>{
 const cs=conditions(),r=integrateConditionEvidence(cs,entries,solo);
 assert.ok(r.choices.every(c=>c.basis==='class'));assert.ok(r.axes.every(a=>a.rows.every(row=>row.starts===100)));
 assert.equal(r.version,'UNIFIED_REFERENCE_V1_2');assert.deepEqual(r.tickets,mergeReference(r.reference.patterns));
 const repeated=integrateConditionEvidence([...cs,{...cs[0]}],entries,solo);
 assert.deepEqual(repeated.tickets,r.tickets);assert.equal(repeated.confidence,r.confidence);
});
test('three starts in a narrow condition do not override enough broad class history',()=>{
 const cs=conditions();cs.find(c=>c.id==='both').axes=['track','type','length','role'].map(id=>axis(id,['▲','△','◎','○','—','—','—'],3));
 const r=integrateConditionEvidence(cs,entries,solo);assert.ok(r.choices.every(c=>c.basis==='class'));
 assert.ok(r.reference.heads.includes(1)&&r.reference.heads.includes(2));assert.ok(!r.reference.heads.includes(3));
});
test('thin same-class nominations use broad evidence without deleting the condition detail',()=>{
 const cs=conditions();cs.find(c=>c.id==='class').axes=['track','type','length','role'].map(id=>axis(id,['▲','△','◎','○','—','—','—'],3));
 const r=integrateConditionEvidence(cs,entries,solo);assert.ok(r.choices.every(c=>c.basis==='none'));
 assert.equal(r.conditions.find(c=>c.id==='class').axes[0].rows[2].mark,'◎');assert.equal(r.conditions.find(c=>c.id==='class').axes[0].rows[2].starts,3);
});
test('grade-specific adjustment uses disjoint counts and a supported change in mark quality',()=>{
 const cs=conditions(),cls=cs.find(c=>c.id==='class'),both=cs.find(c=>c.id==='both');
 for(const id of ['type','role']){
  const a=cls.axes.find(a=>a.id===id),b=both.axes.find(a=>a.id===id);
  a.rows[0]={...a.rows[0],starts:400,first:100,second:100,third:50};
  b.rows[0]={...b.rows[0],starts:100,first:5,second:5,third:10,mark:'▲'};
  b.rows[2]={...b.rows[2],mark:'◎'};
  const e=gradeEffects(a,b).find(e=>e.car===1&&e.metric==='top2');assert.equal(e.otherStarts,300);assert.equal(e.direction,'低下');
 }
 const r=integrateConditionEvidence(cs,entries,solo);assert.equal(r.choices.find(c=>c.id==='type').basis,'both');assert.equal(r.choices.find(c=>c.id==='role').basis,'both');
 assert.equal(r.choices.find(c=>c.id==='length').basis,'class');
});
test('unknown and empty evidence does not fabricate marks or block the other axes',()=>{
 const cs=conditions();cs.forEach(c=>{c.axes[0]=axis('track',Array(7).fill('—'),0);});
 assert.ok(integrateConditionEvidence(cs,entries,solo).reference.canCompose);
 cs.forEach(c=>{c.axes=c.axes.map(a=>axis(a.id,Array(7).fill('—'),0));});
 const r=integrateConditionEvidence(cs,entries,solo);assert.deepEqual(r.tickets,[]);assert.equal(r.confidence,null);
});
test('missing third evidence can fall back to a composable broad context',()=>{
 const cs=conditions();for(const id of ['class','both'])cs.find(c=>c.id===id).axes.forEach(a=>{a.rows.forEach((r,i)=>{if(i>1){r.available=false;r.starts=0;r.mark='—';}});});
 const r=integrateConditionEvidence(cs,entries,solo);assert.ok(r.reference.canCompose);assert.ok(r.choices.every(c=>c.basis==='none'));assert.ok(r.notes.some(n=>n.includes('3着まで構成できない')));
});
const fixtures=JSON.parse(fs.readFileSync(new URL('./fixtures/third-restoration.json',import.meta.url)));
for(const id of new Set(fixtures.map(f=>f.raceId)))test(`real condition integration ${id}: exact fields, valid confidence, traceable sources`,()=>{
 const fs=fixtures.filter(f=>f.raceId===id),first=fs[0];
 const cs=CONDITIONS.map(c=>({...c,axes:fs.find(f=>f.mode===c.id).axes}));
 const r=integrateConditionEvidence(cs,first.entries,first.lines);
 assert.equal(new Set(r.tickets.map(t=>t.join('-'))).size,r.tickets.length);
 for(const p of r.reference.patterns){assert.deepEqual(p.tickets,expandReference(p.fields));assert.ok(p.confidence.score>=0&&p.confidence.score<=100);}
 for(const choice of r.choices){assert.ok(choice.reason);assert.equal(choice.checks.length,4);assert.deepEqual(choice.axis,cs.find(c=>c.id===choice.basis).axes.find(a=>a.id===choice.id));}
 const prefixes=ps=>new Set(mergeReference(ps).map(t=>t.slice(0,2).join('-')));
 const native=r.reference.patterns.filter(p=>!p.id.startsWith('condition-'));
 assert.deepEqual(prefixes(r.reference.patterns),prefixes(native));
});
test('future and target-day results cannot influence unified judgment',()=>{
 const race={id:'2420261030030011',date:'2026-11-01',track:'宇都宮競輪',type:'S級決勝',day:3,grade:'F1',no:11,entries,lines:solo,source:'test'};
 const inputs=entries.map(entry=>({entry,matched:true,history:[]}));
 const baseline=unifiedReference(inputs,race,['宇都宮競輪'],['S級決勝'],'2025-01-01');
 inputs[0].history.push(['2026-11-01',0,0,3,'F1','S2',1,0,0,1,'S']);
 inputs[0].history.push(['2026-12-01',0,0,3,'F1','S2',1,0,0,1,'S']);
 inputs[0].history.push(['2024-12-01',0,0,3,'F1','S2',1,0,0,1,'S']);
 const after=unifiedReference(inputs,race,['宇都宮競輪'],['S級決勝'],'2025-01-01');
 assert.deepEqual(after.tickets,baseline.tickets);assert.deepEqual(after.conditions.map(c=>c.axes),baseline.conditions.map(c=>c.axes));
});
