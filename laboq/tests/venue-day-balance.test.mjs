import test from 'node:test';import assert from 'node:assert/strict';
import {settleDayBalance,aggregateDayBalance} from '../lib/venue-day-balance.ts';
const entries=[1,2,3,4].map(car=>({car,name:`選手${car}`,absent:false}));
const race=(id='2320261105010001',date='2026-11-05',track='取手競輪')=>({id,date,track,no:Number(id.slice(-2)),entries});
const result=(r,changes={})=>({raceId:r.id,status:'confirmed',finishes:entries.map((e,i)=>({car:e.car,name:e.name,rank:i+1,status:String(i+1)})),trifecta:[{combination:'1-2-3',yen:1000}],source:'test',fetchedAt:'2026-11-05T10:00:00Z',...changes});
test('deduplicated fixed-stake tickets are settled from actual payout without odds',()=>{
 const r=race(),s=settleDayBalance(r,entries,[[1,2,3],[1,2,3],[2,1,3]],result(r));
 assert.equal(s.status,'settled');assert.equal(s.points,2);assert.equal(s.stake,200);assert.equal(s.payout,1000);assert.equal(s.net,800);assert.equal(s.hit,true);
});
test('missing winning payout stays unresolved; a known losing combination needs no payout amount',()=>{
 const r=race(),p=result(r,{trifecta:[]});
 const won=settleDayBalance(r,entries,[[1,2,3]],p),lost=settleDayBalance(r,entries,[[2,1,3]],p);
 assert.equal(won.status,'payout-missing');assert.equal(won.hit,true);assert.equal(won.net,null);
 assert.equal(lost.status,'settled');assert.equal(lost.net,-100);
});
test('dead heats add every purchased winning payout, and never settle a partial winning payout list',()=>{
 const r=race(),finishes=result(r).finishes.map(f=>f.car===3?{...f,rank:2,status:'2'}:f),tickets=[[1,2,3],[1,3,2],[1,2,4]],pay=[{combination:'1-2-3',yen:600},{combination:'1-3-2',yen:900}];
 const s=settleDayBalance(r,entries,tickets,result(r,{finishes,trifecta:pay}));assert.equal(s.payout,1500);assert.equal(s.net,1200);
 const partial=settleDayBalance(r,entries,tickets,result(r,{finishes,trifecta:pay.slice(0,1)}));assert.equal(partial.net,null);
});
test('cancelled races and withdrawn riders return their affected stake',()=>{
 const r=race(),cancel=settleDayBalance(r,entries,[[1,2,3],[2,1,3]],result(r,{status:'cancelled',finishes:[],trifecta:[]}));assert.equal(cancel.status,'cancelled');assert.equal(cancel.refund,200);assert.equal(cancel.net,0);
 const finishes=result(r).finishes.map(f=>f.car===4?{...f,rank:null,status:'欠'}:f);
 const s=settleDayBalance(r,entries,[[1,2,3],[1,2,4],[2,1,4]],result(r,{finishes}));assert.equal(s.refund,200);assert.equal(s.net,900);
});
test('wrong identity, contradictory payouts and invalid tickets do not create a loss or a payout',()=>{
 const r=race();for(const p of [result(r,{raceId:'other'}),result(r,{finishes:result(r).finishes.map(f=>f.car===1?{...f,name:'別人'}:f)}),result(r,{trifecta:[{combination:'2-1-3',yen:99999}]})])assert.equal(settleDayBalance(r,entries,[[1,2,3]],p).net,null);
 assert.equal(settleDayBalance(r,entries,[[1,1,3]],result(r)).net,null);
});
test('only the selected day and venue are summed, with pending stakes excluded from settled net',()=>{
 const a=race(),b=race('2320261105010002'),c=race('2320261105010003'),other=race('5120261105010001','2026-11-05','福井競輪');
 const rows={};rows[a.id]=settleDayBalance(a,entries,[[1,2,3],[2,1,3]],result(a));rows[b.id]=settleDayBalance(b,entries,[[2,1,3]],result(b));rows[c.id]=settleDayBalance(c,entries,[[1,2,3]],result(c,{status:'pending',finishes:[],trifecta:[]}));rows[other.id]=settleDayBalance(other,entries,[[1,2,3]],result(other));
 const s=aggregateDayBalance([a,b,c,other],rows,a.date,a.track);assert.equal(s.total,3);assert.equal(s.stake,300);assert.equal(s.returned,1000);assert.equal(s.net,700);assert.ok(Math.abs(s.roi-1000/300*100)<1e-10);assert.equal(s.pendingStake,100);assert.equal(s.pending,1);assert.equal(s.hits,1);assert.equal(s.complete,false);
 const changed=aggregateDayBalance([other],rows,other.date,other.track);assert.equal(changed.total,1);assert.equal(changed.net,900);assert.equal(changed.complete,true);
});
test('missing rows and no-bet races are distinguished from losses',()=>{
 const r=race(),missing=aggregateDayBalance([r],{},r.date,r.track);assert.equal(missing.settled,0);assert.equal(missing.loading,1);assert.equal(missing.roi,null);
 const row=settleDayBalance(r,entries,[],null),s=aggregateDayBalance([r],{[r.id]:row},r.date,r.track);assert.equal(s.skipped,1);assert.equal(s.net,0);assert.equal(s.complete,true);assert.equal(s.roi,null);
});
