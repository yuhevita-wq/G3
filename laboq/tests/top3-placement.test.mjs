import test from 'node:test';import assert from 'node:assert/strict';
import {top3Placement,top3PlacementCandidates} from '../lib/top3-placement.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`r${i+1}`,pref:'東京',term:100,class:'S2'}));
function axes(n=60){
 const make=(id,marks)=>({id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i],starts:n,first:i===4?Math.round(n/3):1,second:i===2?Math.round(n/10):0,third:i===2||i===3?Math.round(n/10):0,available:true}))});
 const type=make('type',['◎','○','▲','△','—','—','—']),role=make('role',['◎','○','—','△','▲','—','—']);
 role.rows[2].third=0;role.rows[2].second=0;
 return [type,role];
}
const lines=[[5,1],[2],[3],[4],[6],[7]];
const base=()=>{const fields=[[1,2],[1,2],[3,4]];return [{id:'base',title:'base',reason:'base',category:'中心案',fields,tickets:expandReference(fields),points:4}];};
const keys=patterns=>mergeReference(patterns).map(t=>t.join('-'));
test('top3 candidates supplement positions without changing ordinary marks or deleting old tickets',()=>{
 const as=axes(),before=JSON.stringify(as),original=base(),result=top3Placement(original,as,entries,lines);
 assert.equal(JSON.stringify(as),before);assert.ok(result.candidates.some(c=>c.car===5&&c.axisId==='type'&&c.eligible));
 assert.deepEqual(new Set(keys(result.patterns)),new Set(['5-1-2','5-2-1','1-5-2','2-5-1','1-2-5','2-1-5']));
 assert.deepEqual(result.counts,{first:2,second:2,third:2});assert.equal(result.added,6);
 for(const p of result.patterns)assert.deepEqual(p.tickets,expandReference(p.fields));
 assert.ok(keys(original).every(k=>keys([...original,...result.patterns]).includes(k)));
});
test('require both another primary mark and actual lineup adjacency; bank support alone cannot qualify',()=>{
 const as=axes();as[1].rows[4].mark='—';as.push({...as[1],id:'track'});as[2].rows=as[2].rows.map(r=>({...r,mark:r.entry.car===5?'◎':r.mark}));
 assert.equal(top3Placement(base(),as,entries,lines).added,0);
 assert.equal(top3Placement(base(),axes(),entries,[[1],[2],[3],[4],[5],[6],[7]]).added,0);
 for(const bad of [null,[[5,1],[2]],[[5,1],[2],[3],[4],[6],[6]]])assert.equal(top3Placement(base(),axes(),entries,bad).added,0);
});
test('zero-start and absent nominees never qualify; exact top3 ties remain pending',()=>{
 let as=axes();as[0].rows[4].starts=0;assert.ok(!top3PlacementCandidates(as,entries,lines).some(c=>c.car===5));
 const absent=entries.map(e=>({...e,absent:e.car===5}));assert.ok(!top3PlacementCandidates(axes(),absent,lines).some(c=>c.car===5));
 as=axes();Object.assign(as[0].rows[5],{first:as[0].rows[4].first,second:0,third:0});
 assert.ok(!top3PlacementCandidates(as,entries,lines).some(c=>c.car===5&&c.axisId==='type'));
});
test('deduplication keeps only fresh exact tickets even when a reverse order is already covered',()=>{
 const original=base();original.push({id:'existing',fields:[[5],[1],[2]],tickets:[[5,1,2]],points:1});
 const result=top3Placement(original,axes(),entries,lines);assert.equal(result.added,5);assert.ok(!keys(result.patterns).includes('5-1-2'));
 for(const p of result.patterns)assert.deepEqual(p.tickets,expandReference(p.fields));
 const again=top3Placement([...original,...result.patterns],axes(),entries,lines);assert.equal(again.added,0);
});
test('thin top3 evidence caps confidence and is never converted into an extra printed mark',()=>{
 const as=axes(3);as[0].rows[4].first=2;as[1].rows[4].first=2;const result=top3Placement(base(),as,entries,lines);
 assert.ok(result.patterns.length>0);for(const p of result.patterns){assert.ok(p.confidence.score<=45);assert.ok(p.confidence.minimumSample<=3);}
});
