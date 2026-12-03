import test from 'node:test';import assert from 'node:assert/strict';
import {summarize} from '../lib/bank.ts';
import {classBucket,matchesHistoryClass} from '../lib/race-type.ts';
import {referenceEvidence,compositeReference} from '../lib/composite-reference.ts';
import {riderMarks} from '../lib/marks.ts';
import {relationshipStats} from '../lib/relationships.ts';
import {compareResultFilters} from '../lib/filter-comparison.ts';
import {resultFilterLabel,classScopeLabel} from '../lib/result-filters.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`検証${i+1}`,key:String(i),pref:'東京',term:100,class:'S2'}));
const race={id:'class-filter',date:'2026-11-03',track:'宇都宮競輪',type:'S級予選',day:1,grade:'F1',entries,lines:entries.map(e=>[e.car])};
const tracks=[race.track],types=['S級予選','A級予選'];
const none={track:false,type:false,day:false},track={...none,track:true};
function record(grade,cls,rank,id,date='2026-01-01'){return [date,0,cls.startsWith('S')?0:1,1,grade,cls,1,0,0,rank,classBucket(cls),id,'solo',1,1,null,[1],[[99,2,1]]];}
const distributions=[
 {grade:'F1',cls:'S1',date:'2026-01-01',ranks:[[5,3,0,2],[4,4,0,2],[0,0,5,5],[0,0,4,6],[0,0,0,10],[0,0,0,10],[0,0,0,10]]},
 {grade:'F1',cls:'A1',date:'2026-02-01',ranks:[[0,0,0,100],[0,0,0,100],[0,0,0,100],[0,0,0,100],[0,0,0,100],[50,40,0,10],[45,45,0,10]]},
 {grade:'G3',cls:'S2',date:'2026-06-01',ranks:[[0,0,0,100],[0,0,0,100],[50,40,0,10],[45,45,0,10],[0,0,0,100],[0,0,0,100],[0,0,0,100]]},
];
const inputs=entries.map((entry,index)=>({entry,matched:true,history:distributions.flatMap(group=>group.ranks[index].flatMap((count,rank)=>Array.from({length:count},(_,n)=>record(group.grade,group.cls,rank+1,`${group.grade}-${group.cls}-${index}-${rank}-${n}`,group.date))))}));
test('grade alone, class alone, both, and neither select different intended history',()=>{
 const h=inputs[0].history;
 const get=(grade,sameClass)=>summarize(h,race,track,tracks,types,'2025-01-01',grade,1,sameClass?'S2':undefined);
 assert.equal(get(false,false).starts,210);assert.equal(get(true,false).starts,110);assert.equal(get(false,true).starts,110);assert.equal(get(true,true).starts,10);
});
test('S1 S2 SS share S; A1 A2 share A12; A3 and unknown remain distinct',()=>{
 const h=['S1','S2','SS','A1','A2','A3',''].map((cls,i)=>record('F1',cls,1,String(i)));
 const get=cls=>summarize(h,race,none,tracks,types,'2025-01-01',false,1,cls).starts;
 assert.equal(get('S2'),3);assert.equal(get('SS'),3);assert.equal(get('A1'),2);assert.equal(get('A2'),2);assert.equal(get('A3'),1);assert.equal(get(''),0);
 assert.equal(matchesHistoryClass('','S2'),false);assert.equal(matchesHistoryClass('A1',undefined),true);
});
test('all four reference axes and selected marks use the same current-class and grade filter',()=>{
 const allClass=referenceEvidence(inputs,race,tracks,types,'2025-01-01',true,false);
 const selected=referenceEvidence(inputs,race,tracks,types,'2025-01-01',true,true);
 assert.ok(selected.every(a=>a.rows.every(r=>r.starts===10)));
 assert.ok(allClass.find(a=>a.id==='track').rows.every(r=>r.starts===110));
 for(const axis of selected){const m=riderMarks(inputs,race,tracks,types,'2025-01-01',true,axis.scope,true);assert.deepEqual(axis.rows.map(r=>r.mark),m.map(r=>r.mark));assert.deepEqual(axis.rows.map(r=>r.starts),m.map(r=>r.selected.starts));}
 assert.deepEqual(compositeReference(selected,entries,race.lines).heads,[1,2]);
});
test('class-only filtering includes S history from different grades and keeps A history out',()=>{
 const selected=referenceEvidence(inputs,race,tracks,types,'2025-01-01',false,true);
 assert.ok(selected.every(a=>a.rows.every(r=>r.starts===110)));
 const currentS=inputs.map(x=>({...x,history:x.history.filter(h=>classBucket(h[5])==='S')}));
 assert.deepEqual(selected,referenceEvidence(currentS,race,tracks,types,'2025-01-01',false,false));
});
test('unknown target class and missing same-class history do not borrow other classes',()=>{
 const changed=inputs.map((x,i)=>i===6?{...x,entry:{...x.entry,class:''}}:x),changedRace={...race,entries:changed.map(x=>x.entry)};
 const e=referenceEvidence(changed,changedRace,tracks,types,'2025-01-01',true,true),r=compositeReference(e,changedRace.entries,race.lines);
 assert.ok(e.every(a=>a.rows.find(row=>row.entry.car===7).starts===0));assert.ok(r.canCompose);assert.ok(r.coverage.every(c=>c.known===6));
 const withoutS=inputs.map(x=>({...x,history:x.history.filter(h=>classBucket(h[5])!=='S')}));
 assert.equal(compositeReference(referenceEvidence(withoutS,race,tracks,types,'2025-01-01',true,true),entries,race.lines).canCompose,false);
});
test('class filtering still excludes target-day, future results, and out-of-period records',()=>{
 const h=[...inputs[0].history,record('F1','S1',1,'today','2026-11-03'),record('F1','S1',1,'future','2026-11-04'),record('F1','S1',1,'early','2024-12-31')];
 assert.equal(summarize(h,race,track,tracks,types,'2025-01-01',true,1,'S2').starts,10);
});
test('relationship history and known-unknown counts respect both filters',()=>{
 const stats=relationshipStats(inputs[0].history,race,99,'opponent',tracks,types,'2025-01-01',true,'S2');
 assert.equal(stats.starts,10);assert.equal(stats.relationshipKnownStarts,10);assert.ok(stats.history.every(h=>h[4]==='F1'&&classBucket(h[5])==='S'));
});
test('comparison exposes count, marks, center changes, and their actual axis evidence',()=>{
 const result=compareResultFilters(inputs,race,tracks,types,'2025-01-01',track,{grade:true,sameClass:false},{grade:true,sameClass:true});
 assert.ok(result.rows.every(r=>r.beforeStarts===110&&r.afterStarts===10));assert.equal(result.rows.find(r=>r.entry.car===1).afterMark,'◎');assert.ok(result.rows.some(r=>r.beforeMark!==r.afterMark));
 assert.deepEqual(result.afterHeads,[1,2]);assert.ok(result.changedCenters.some(c=>c.car===6&&!c.entered));assert.ok(result.changedCenters.every(c=>c.reason.includes('→')));assert.ok(result.beforePoints>0&&result.afterPoints>0);
 assert.equal(result.beforeLabel,'F1限定 ／ 全級区分');assert.equal(result.afterLabel,'F1限定 ／ S級限定');
});
test('labels show grade and class as independent dimensions including mixed or unknown rosters',()=>{
 assert.equal(classScopeLabel(entries),'S級');assert.equal(classScopeLabel([{...entries[0],class:'A1'},{...entries[1],class:'A2'}]),'A級1・2班');assert.equal(classScopeLabel([{...entries[0],class:''}]),'級区分不明');
 assert.equal(resultFilterLabel({grade:false,sameClass:true},race),'全グレード ／ S級限定');assert.equal(resultFilterLabel({grade:true,sameClass:false},race),'F1限定 ／ 全級区分');
});
