import test from 'node:test';import assert from 'node:assert/strict';
import {calibratePlacement,ticketForms} from '../lib/placement-calibration.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`r${i+1}`,pref:'東京',term:100,class:'S2'}));
const axis=(id,marks=['◎','○','▲','△','—','—','—'],n=60)=>({id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i],starts:n,first:10,second:8,third:6,available:n>0}))});
const pattern=fields=>({id:'baseline',category:'中心案',title:'base',reason:'base',fields,tickets:expandReference(fields),points:expandReference(fields).length});
const keys=ps=>mergeReference(ps).map(t=>t.join('-'));
test('same-primary lower mark can finish second for an adjacent teammate; no blanket split',()=>{
 const base=[pattern([[1,2],[1,2],[3]])],axes=[axis('type')],lines=[[1,3],[2],[4],[5],[6],[7]];
 const r=calibratePlacement(base,axes,[],entries,lines);assert.ok(keys(r.patterns).includes('1-3-2'));assert.ok(!keys(r.patterns).includes('2-3-1'));assert.ok(!keys(r.patterns).includes('1-4-2'));
 assert.ok(keys(base).every(k=>keys([...base,...r.patterns]).includes(k)));
});
test('unknown and invalid lineups cannot invent line-based second placements',()=>{
 const base=[pattern([[1,2],[1,2],[3]])],axes=[axis('type')];
 for(const lines of [null,[[1,3],[2]],[[1,3],[2],[4],[5],[6],[6]]])assert.equal(calibratePlacement(base,axes,[],entries,lines).counts.lineSplit,0);
});
test('contextual grade pair needs the same ◎ and actual adjacency, with thin evidence capped',()=>{
 const base=[pattern([[1,2],[1,2],[4]])],own=[axis('type')],source=[axis('type',['◎','▲','○','△','—','—','—'],3)];
 const condition={id:'both',label:'同グレード・同級区分',axes:source,reference:{patterns:[pattern([[1,3],[1,3],[4]])]}};
 const r=calibratePlacement(base,own,[condition],entries,[[1,3],[2],[4],[5],[6],[7]]);
 assert.ok(keys(r.patterns).includes('1-3-4'));assert.ok(r.patterns.filter(p=>p.id.startsWith('placement-grade')).every(p=>p.confidence.score<=45));
 assert.equal(calibratePlacement(base,own,[condition],entries,[[1],[3],[2],[4],[5],[6],[7]]).counts.gradeLine,0);
 condition.axes=[axis('type',['○','▲','◎','△','—','—','—'])];assert.equal(calibratePlacement(base,own,[condition],entries,[[1,3],[2],[4],[5],[6],[7]]).counts.gradeLine,0);
});
test('less than 20 starts does not erase a primary-supported third for an existing prefix',()=>{
 const base=[pattern([[1,2],[1,2],[3]])],source=[axis('role',['◎','○','—','▲','△','—','—'],3)];
 const condition={id:'grade',label:'同グレード',axes:source,reference:{patterns:[pattern([[1,2],[1,2],[4]])]}};
 const r=calibratePlacement(base,[axis('type')],[condition],entries,null);
 assert.ok(keys(r.patterns).includes('1-2-4'));assert.ok(r.patterns.every(p=>p.confidence.score<=45));
 assert.ok(r.patterns.flatMap(p=>p.tickets).every(t=>t.slice(0,2).sort().join('-')==='1-2'));
});
test('bank-only contextual marks do not blanket-fill third place',()=>{
 const base=[pattern([[1,2],[1,2],[3]])],condition={id:'grade',label:'同グレード',axes:[axis('track')],reference:{patterns:[pattern([[1,2],[1,2],[4]])]}};
 assert.equal(calibratePlacement(base,[axis('type')],[condition],entries,null).counts.third,0);
});
test('exact ticket grouping never creates unsupported cross-products or reverse orders',()=>{
 const ts=[[1,2,3],[2,1,4],[1,2,5]],forms=ticketForms(ts,'test','test','test');assert.deepEqual(new Set(keys(forms)),new Set(ts.map(t=>t.join('-'))));for(const p of forms)assert.deepEqual(p.tickets,expandReference(p.fields));
});
