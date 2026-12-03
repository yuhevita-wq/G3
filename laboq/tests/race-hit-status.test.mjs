import test from 'node:test';
import assert from 'node:assert/strict';
import {raceHitStatus,raceHitLabel,racePurchaseStatus} from '../lib/race-purchase-status.ts';

const raceId='2420261105010001';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`rider-${i+1}`,absent:false}));
const confirmed={raceId,status:'confirmed',finishes:entries.map((e,i)=>({car:e.car,name:e.name,rank:i+1,status:String(i+1)})),trifecta:[{combination:'1-2-3',yen:800}],source:'fixture',fetchedAt:'2026-11-05T06:30:00Z'};
const input={raceId,start:'2025-01-01',entries,tickets:[[1,2,3]],market:null,raceResult:confirmed};

test('confirmed ordered hit is deduplicated; another order is not a hit',()=>{
 const hit=raceHitStatus(confirmed,raceId,entries,[[1,2,3],[1,2,3]]);
 assert.equal(hit.status,'hit');assert.deepEqual(hit.tickets,['1-2-3']);assert.equal(hit.fetchedAt,confirmed.fetchedAt);
 assert.equal(raceHitStatus(confirmed,raceId,entries,[[1,3,2]]).status,'miss');
});
test('a hit is independent of quoted financial outcome',()=>{
 const absentOdds=racePurchaseStatus(input);assert.equal(absentOdds.status,'pending');assert.equal(absentOdds.hit.status,'hit');
 const outside=racePurchaseStatus({...input,market:{raceId,entries,odds:{'1-2-3':1},status:'partial',confirmed:false,fetchedAt:confirmed.fetchedAt}});
 assert.equal(outside.status,'nonpositive');assert.equal(outside.hit.status,'hit');
 const recommended=racePurchaseStatus({...input,market:{raceId,entries,odds:{'1-2-3':8},status:'partial',confirmed:false,fetchedAt:confirmed.fetchedAt}});
 assert.equal(recommended.status,'all-positive');assert.equal(recommended.hit.status,'hit');
});
test('unconfirmed, cancelled, wrong-race and mismatched-roster results never show hit',()=>{
 for(const result of [null,{...confirmed,raceId:'another-race'},{...confirmed,status:'pending'},{...confirmed,status:'cancelled'},{...confirmed,finishes:confirmed.finishes.slice(0,-1)},{...confirmed,finishes:confirmed.finishes.map((f,i)=>i?f:{...f,name:'別の選手'})}])assert.notEqual(raceHitStatus(result,raceId,entries,[[1,2,3]]).status,'hit');
 assert.equal(raceHitStatus(confirmed,raceId,entries,[[1,2,3]],true).status,'pending');
});
test('unambiguous finish can match without payout; unresolved dead heats need published combinations',()=>{
 assert.equal(raceHitStatus({...confirmed,trifecta:[]},raceId,entries,[[1,2,3]]).status,'hit');
 const tied={...confirmed,finishes:confirmed.finishes.map((f,i)=>i===1?{...f,rank:1,status:'1'}:f),trifecta:[]};
 assert.equal(raceHitStatus(tied,raceId,entries,[[1,2,3],[2,1,3]]).status,'unknown');
 tied.trifecta=[{combination:'1-2-3',yen:500},{combination:'2-1-3',yen:400}];
 assert.deepEqual(raceHitStatus(tied,raceId,entries,[[1,2,3],[2,1,3]]).tickets,['1-2-3','2-1-3']);
});
test('changing selected ticket union updates hit and results cannot change purchase decision',()=>{
 const x={...input,market:{raceId,entries,odds:{'1-2-3':8},status:'partial',confirmed:false,fetchedAt:confirmed.fetchedAt}};
 const before=JSON.stringify(x),hit=racePurchaseStatus(x),unknown=racePurchaseStatus({...x,raceResult:null});
 const {hit:hitPart,...purchase}=hit,{hit:unknownPart,...withoutResult}=unknown;
 assert.deepEqual(purchase,withoutResult);assert.equal(JSON.stringify(x),before);
 assert.equal(racePurchaseStatus({...x,tickets:[[1,3,2]],basis:'selection'}).hit.status,'miss');
 assert.equal(racePurchaseStatus({...x,tickets:[],basis:'selection'}).hit.status,'miss');
 assert.equal(racePurchaseStatus({...x,tickets:[[1,3,2],[1,2,3]],basis:'selection'}).hit.status,'hit');
});

// Labels must report the confirmed match even if prices are missing or unprofitable.
test('visible result labels distinguish hits, misses and unavailable results independently of odds',()=>{
 for(const price of [null,1,8]){
  const snapshot=racePurchaseStatus({...input,market:price===null?null:{raceId,entries,odds:{'1-2-3':price},status:'partial',confirmed:false,fetchedAt:confirmed.fetchedAt}});
  assert.equal(raceHitLabel(snapshot.hit),'✓ 的中');
 }
 assert.equal(raceHitLabel(racePurchaseStatus({...input,tickets:[[1,3,2]]}).hit),'不的中');
 assert.equal(raceHitLabel(racePurchaseStatus({...input,raceResult:{...confirmed,status:'pending'}}).hit),'結果待ち');
 assert.equal(raceHitLabel(racePurchaseStatus({...input,raceResult:null}).hit),'結果未確認');
 assert.equal(raceHitLabel(racePurchaseStatus({...input,raceResult:{...confirmed,status:'cancelled'}}).hit),'中止・不成立');
});
