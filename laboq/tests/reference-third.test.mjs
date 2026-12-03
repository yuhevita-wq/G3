import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {restorePairThirds} from '../lib/reference-third.ts';
import {compositeReference} from '../lib/reference-v7.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const pattern=fields=>({id:'fixture',category:'中心案',title:'fixture',reason:'印とラインの根拠',fields,tickets:expandReference(fields),points:expandReference(fields).length});
const keys=patterns=>mergeReference(patterns).map(t=>t.join('-')).sort();
test('asymmetric third support never creates reverse or Cartesian tickets',()=>{
 const original=[pattern([[1,2],[1,2],[3]])];
 const evidence=[pattern([[1],[2],[4]]),pattern([[2],[1],[5]]),pattern([[4],[5],[6]])];
 const restored=restorePairThirds(original,evidence);
 assert.deepEqual(keys(restored),['1-2-4','2-1-5']);
 assert.equal(restored.length,2);
 for(const p of restored)assert.deepEqual(p.tickets,expandReference(p.fields));
 assert.deepEqual(restorePairThirds([],evidence),[]);
});
test('symmetric thirds fold together and already-covered tickets are not duplicated',()=>{
 const original=[pattern([[1,2],[1,2],[3]])];
 const evidence=[pattern([[1,2],[1,2],[3,4,5]]),pattern([[1],[2],[4]])];
 const restored=restorePairThirds(original,evidence);
 assert.equal(restored.length,1);assert.deepEqual(restored[0].fields,[[1,2],[1,2],[4,5]]);
 assert.equal(restored[0].points,4);assert.equal(mergeReference([...original,...restored]).length,6);
});
const fixtures=JSON.parse(fs.readFileSync(new URL('./fixtures/third-restoration.json',import.meta.url)));
for(const f of fixtures)test(`real regression ${f.raceId} ${f.mode}: exact pair-specific third recovery`,()=>{
 const result=compositeReference(f.axes,f.entries,f.lines),actual=keys(result.patterns);
 assert.deepEqual(actual,f.expected);
 const prefixes=xs=>[...new Set(xs.map(k=>k.split('-').slice(0,2).join('-')))].sort();
 assert.deepEqual(prefixes(actual),prefixes(f.previous));
 for(const p of result.patterns){assert.deepEqual(p.tickets,expandReference(p.fields));assert.ok(p.confidence.score>=0&&p.confidence.score<=100);}
});
test('cross-axis restoration remains independent of race results and respects withdrawn riders',()=>{
 const f=fixtures.find(f=>f.raceId==='5320261102020004'&&f.mode==='none');
 const result=compositeReference(f.axes,f.entries,f.lines);
 assert.ok(keys(result.patterns).includes('3-1-4'));
 assert.ok(!f.previous.includes('3-1-4'));
 const absent=f.entries.map(e=>({...e,absent:e.car===4}));
 assert.ok(mergeReference(compositeReference(f.axes,absent,f.lines).patterns).every(t=>!t.includes(4)));
 const bank=result.patterns.filter(p=>p.category==='3着の補完');
 assert.ok(bank.every(p=>p.confidence.sourceIds.includes('length')));
});
test('bank-only third support is lower-confidence and cannot promote a new first-second pair',()=>{
 const f=fixtures[0],entries=f.entries;
 const axis=(id,marks,n=60)=>({id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i]??'—',available:true,starts:n,first:10,second:8,third:6}))});
 const primary=[axis('type',['◎','○','▲','△']),axis('role',['◎','○','▲','△'])];
 const axes=[...primary,axis('track',['—','—','—','—','▲'],3)];
 const base=compositeReference(primary,entries,null),result=compositeReference(axes,entries,null);
 const prefixes=r=>[...new Set(mergeReference(r.patterns).map(t=>t.slice(0,2).join('-')))].sort();
 assert.deepEqual(prefixes(result),prefixes(base));
 const supplements=result.patterns.filter(p=>p.category==='3着の補完'&&p.tickets.some(t=>t[2]===5));
 assert.ok(supplements.length);assert.ok(supplements.every(p=>p.confidence.score<=45));
 assert.ok(supplements.every(p=>p.confidence.parts.find(p=>p.label==='相手の支持').points===4));
 assert.ok(mergeReference(result.patterns).every(t=>t[0]!==5&&t[1]!==5));
});
