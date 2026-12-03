import test from 'node:test';import assert from 'node:assert/strict';
import {compositeReference,markPriority} from '../lib/reference-v7.ts';
import {referenceConfidence} from '../lib/reference-confidence.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`${i}`,pref:'東京',term:100,class:'S2'}));
const solo=entries.map(e=>[e.car]);
function axis(id,marks=['◎','○','▲','△','—','—','—'],n=60){return {id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i],starts:n,first:10,second:8,third:6,available:n>0}))};}
const standard=()=>[axis('track',['—','—','—','—','◎','○','▲']),axis('type'),axis('length',['◎','—','▲','—','○','△','—']),axis('role',['○','◎','△','▲','—','—','—'])];
const pattern=fields=>({id:'p',title:'p',category:'中心案',reason:'test',fields,tickets:expandReference(fields),points:expandReference(fields).length});
test('agreement keeps the primary fold and never promotes bank-only riders to first or second',()=>{
 const r=compositeReference(standard(),entries,solo),p=r.patterns.find(p=>p.id==='primary-agreement-pair');
 assert.equal(r.version,'COMPOSITE_REFERENCE_V7_1');assert.ok(r.agreement);assert.deepEqual(p.fields,[[1,2],[1,2],[3,4]]);assert.deepEqual(r.headSourceIds,['type','role']);assert.ok(mergeReference(r.patterns).every(t=>![5,6,7].includes(t[0])&&![5,6,7].includes(t[1])));assert.equal(r.fixed,null);
});
test('bank marks cannot change viable primary first-second pairs',()=>{
 const a=standard(),b=standard();b[0]=axis('track',['◎','—','—','—','○','▲','△'],999);
 const prefixes=r=>[...new Set(mergeReference(r.patterns).map(t=>t.slice(0,2).join('-')))].sort();assert.deepEqual(prefixes(compositeReference(a,entries,solo)),prefixes(compositeReference(b,entries,solo))); 
});
test('circumference supports evaluation without promoting its standalone upper rider over primary riders',()=>{
 const r=compositeReference(standard(),entries,solo);
 assert.equal(r.summaries.find(r=>r.entry.car===5).priority.label,'周長の補助上位');assert.ok(!r.heads.includes(5));assert.ok(markPriority(standard(),1).tier<markPriority(standard(),5).tier);
});
test('different primary pairs retain multiple branches, not only the first main pattern',()=>{
 const a=[axis('type',['◎','○','▲','△','—','—','—']),axis('role',['▲','△','◎','○','—','—','—']),axis('track')];const r=compositeReference(a,entries,solo);
 assert.equal(r.agreement,false);assert.ok(r.patterns.filter(p=>p.category==='中心案').length>=2);assert.ok(r.heads.includes(1)&&r.heads.includes(3));
});
test('a missing bank does not block and partial primary plus circumference still composes',()=>{
 const a=standard().filter(a=>a.id!=='track');assert.ok(compositeReference(a,entries,solo).canCompose);
 const sparse=[axis('type',['◎','—','▲','—','—','—','—']),axis('role',Array(7).fill('—'),0),axis('length',['—','○','—','△','—','—','—'])];
 const r=compositeReference(sparse,entries,solo);assert.ok(r.canCompose);assert.ok(r.sourceIds.includes('length'));assert.ok(r.notices.some(n=>n.includes('補助評価')));
});
test('bank fallback is explicit and never gets a high confidence score',()=>{
 const r=compositeReference([axis('track')],entries,solo);assert.ok(r.canCompose);assert.ok(r.patterns.every(p=>p.confidence.score<=35));assert.ok(r.notices.some(n=>n.includes('低自信度')));
});
test('no history never fabricates a mark, formation, or score',()=>{
 const r=compositeReference([axis('type',Array(7).fill('—'),0)],entries,solo);assert.equal(r.canCompose,false);assert.equal(r.confidence,null);assert.deepEqual(r.patterns,[]);
});
test('confidence caps small samples and does not turn agreement into certainty',()=>{
 const p=pattern([[1,2],[1,2],[3,4]]),a=[axis('type'),axis('role')];const high=referenceConfidence(p,a,[1,2,3,4,5,6,7],true,['type','role']);
 assert.equal(high.parts.reduce((s,p)=>s+p.points,0),high.raw);assert.ok(high.score>=75&&high.score<100);
 const low=referenceConfidence(p,[axis('type',undefined,1),axis('role',undefined,1)],[1,2,3,4,5,6,7],true,['type','role']);assert.ok(low.score<=45);assert.ok(high.score>low.score);
 const unlined=referenceConfidence(p,a,[1,2,3,4,5,6,7],false,['type','role']);assert.ok(unlined.score<=70);
});
test('confidence changes with primary disagreement and is not increased by bank counts',()=>{
 const p=pattern([[1,2],[1,2],[3,4]]);const a=[axis('type'),axis('role')],b=[axis('type'),axis('role',['◎','▲','○','△','—','—','—'])];
 assert.ok(referenceConfidence(p,a,[1,2,3,4,5,6,7],true,['type','role']).score>referenceConfidence(p,b,[1,2,3,4,5,6,7],true,['type','role']).score);
 assert.deepEqual(referenceConfidence(p,a,[1,2,3,4,5,6,7],true,['type','role']),referenceConfidence(p,[...a,axis('track',undefined,9999)],[1,2,3,4,5,6,7],true,['type','role']));
});
test('scores are finite 0-100 for partial evidence and invalid lineups; withdrawn riders are excluded',()=>{
 const removed=entries.map(e=>({...e,absent:e.car===7}));const r=compositeReference(standard(),removed,[[1,2],[3,4],[5,6],[7]]);
 assert.equal(r.lineReady,false);for(const p of r.patterns){assert.ok(Number.isInteger(p.confidence.score));assert.ok(p.confidence.score>=0&&p.confidence.score<=100);assert.ok(p.tickets.every(t=>!t.includes(7)));}
});
