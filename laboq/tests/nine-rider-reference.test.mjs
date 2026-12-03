import test from 'node:test';import assert from 'node:assert/strict';
import {summarize} from '../lib/bank.ts';
import {isNineRiderHistory} from '../lib/nine-rider-history.ts';
import {nineRiderReference} from '../lib/nine-rider-reference.ts';
import {unifiedReference} from '../lib/independent-reference.ts';
const entries=Array.from({length:9},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`r${i+1}`,pref:'東京',term:100,class:'S2'}));
const race={id:'2420261106010001',date:'2026-11-06',track:'宇都宮競輪',grade:'G3',type:'S級予選',day:1,no:1,entries,lines:[[1,2,3],[4,5,6],[7,8,9]],source:'test'};
const peers=Array.from({length:8},(_,i)=>[i+100,2,1]);
const history=(date='2026-10-01',ps=peers,rank=1)=>[date,0,0,1,'G3','S2',1,0,0,rank,'S','2420261001010001','lead',1,3,null,[1,2,3],ps];
test('nine-rider history requires exactly eight distinct opponents who all started',()=>{
 assert.equal(isNineRiderHistory(history()),true);
 for(const ps of [peers.slice(0,6),[...peers.slice(0,7),peers[0]],peers.map((p,i)=>i?p:[p[0],null,0])])assert.equal(!!isNineRiderHistory(history('2026-10-01',ps)),false);
 const missing=history();missing[17]=undefined;assert.equal(!!isNineRiderHistory(missing),false);
});
test('9-car aggregation excludes seven-car, missing roster, same-day and future rows; seven-car behavior is preserved',()=>{
 const good=history(),seven=history('2026-09-01',peers.slice(0,6),2),missing=history('2026-09-02');missing[17]=undefined;
 const rows=[good,seven,missing,history(race.date),history('2026-12-01')],scope={track:false,type:false,day:false};
 const s=summarize(rows,race,scope,[race.track],['S級予選']);assert.equal(s.starts,1);assert.equal(s.first,1);
 const old=summarize(rows,{...race,entries:entries.slice(0,7)},scope,[race.track],['S級予選']);assert.equal(old.starts,3);assert.equal(old.second,1);
});
function evidence(){
 const counts=[[20,0,0],[1,15,4],[0,0,0],[18,1,0],[0,0,19],[0,0,0],[0,0,0],[0,0,0],[0,0,0]];
 return [{id:'type',name:'同種別',rows:entries.map((entry,i)=>({entry,starts:40,first:counts[i][0],second:counts[i][1],third:counts[i][2],available:true,mark:'—'}))}];
}
test('line relationships admit supported line pairs and keep cross-interruptions out of the primary',()=>{
 const axes=evidence(),before=JSON.stringify(axes),r=nineRiderReference(axes,entries,race.lines),keys=r.tickets.map(t=>t.join('-'));
 assert.equal(r.lineReady,true);assert.deepEqual(r.nominees.heads,[1,4]);assert.ok(keys.includes('1-2-4'));assert.ok(keys.includes('1-4-5'));
 assert.ok(!keys.includes('1-4-2'));assert.ok(r.allTickets.some(t=>t.join('-')==='1-4-2'));
 assert.ok(r.patterns.some(p=>p.category!=='中心案'));assert.equal(JSON.stringify(axes),before);
 const lineOf=c=>race.lines.findIndex(l=>l.includes(c));
 for(const t of r.tickets)assert.ok((lineOf(t[0])===lineOf(t[1]))||(lineOf(t[1])===lineOf(t[2])));
 for(const t of r.allTickets)assert.ok(new Set(t.map(lineOf)).size<=2);
 assert.equal(new Set(r.tickets.map(t=>t.join('-'))).size,r.tickets.length);
});
test('unverified and inconsistent lines hold all ticket generation; boundary ties remain candidates',()=>{
 for(const lines of [null,[],[[1,2,3],[4,5,6],[7,8,8]],[[1,2,3],[4,5,6],[7,8]]]){
  const r=nineRiderReference(evidence(),entries,lines);assert.equal(r.lineReady,false);assert.equal(r.allTickets.length,0);
 }
 const axes=evidence();axes[0].rows[4].first=18;axes[0].rows[4].second=1;
 assert.ok(nineRiderReference(axes,entries,race.lines).nominees.heads.includes(5));
 assert.equal(nineRiderReference([],entries,race.lines).allTickets.length,0);
});
test('the live entrypoint dispatches only nine active riders, excludes target-date data, and does not use prices or results',()=>{
 const inputs=entries.map((entry,i)=>({entry,matched:true,history:[history('2026-10-01',peers,i%3+1)]}));
 const u=unifiedReference(inputs,race,[race.track],['S級予選'],'2025-01-01');assert.equal(u.version,'NINE_RIDER_REFERENCE_V4_CONTEXT12');
 const poisoned=inputs.map(x=>({...x,history:[...x.history,history(race.date,peers,1),history('2027-01-01',peers,1)]}));
 assert.deepEqual(unifiedReference(poisoned,{...race,market:{odds:{'9-8-7':1000}},result:'9-8-7'},[race.track],['S級予選'],'2025-01-01').tickets,u.tickets);
 for(const n of [7,8])assert.equal(unifiedReference(inputs.slice(0,n),{...race,entries:entries.slice(0,n),lines:[[1,2,3],[4,5],entries.slice(5,n).map(e=>e.car)]},[race.track],['S級予選'],'2025-01-01').version,'CONTEXT_REFERENCE_V2_12_AXES');
});
