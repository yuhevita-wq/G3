import test from 'node:test';
import assert from 'node:assert/strict';
import {racePurchaseStatus,racePurchaseLabel} from '../lib/race-purchase-status.ts';

const entries=n=>Array.from({length:n},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`rider-${i+1}`,absent:false}));
const input=(n=7,price=8)=>{const es=entries(n);return {raceId:'2420261105010001',start:'2025-01-01',entries:es,tickets:[[1,2,3]],market:{raceId:'2420261105010001',entries:es,odds:{'1-2-3':price},status:'partial',confirmed:false,fetchedAt:'2026-11-05T06:00:00Z'}};};

test('selected ticket union determines the badge: deduplicate, expand and re-evaluate',()=>{
 const x=input(9,2.5);x.market.odds['1-3-2']=1;
 const duplicate=racePurchaseStatus({...x,tickets:[[1,2,3],[1,2,3]]});assert.equal(duplicate.status,'all-positive');assert.equal(duplicate.points,1);assert.equal(duplicate.synthetic,2.5);
 const selected=racePurchaseStatus({...x,tickets:[[1,2,3],[1,3,2]],basis:'selection'});assert.equal(selected.status,'mixed');assert.equal(selected.synthetic,1/(1/2.5+1));assert.equal(selected.basis,'selection');assert.equal(selected.points,2);
});
test('missing prices, wrong race, stale roster and line loading never produce a green badge',()=>{
 const x=input();
 for(const data of [{...x,market:null},{...x,market:{...x.market,odds:{}}},{...x,market:{...x.market,raceId:'another-race'}},{...x,market:{...x.market,entries:x.entries.slice(1)}},{...x,pending:true}])assert.equal(racePurchaseStatus(data).status,'pending');
 const unavailable=racePurchaseStatus({...x,market:{...x.market,odds:{},status:'unavailable'}});assert.equal(racePurchaseLabel(unavailable),'未公開');
 assert.equal(racePurchaseLabel(null),'確認中');assert.equal(racePurchaseLabel({...unavailable,status:'error'}),'未確認');
});
test('all field sizes are assessed without an arbitrary odds band; input and provenance stay intact',()=>{
 const x=input(),before=JSON.stringify(x);const result=racePurchaseStatus(x);assert.equal(JSON.stringify(x),before);
 assert.equal(result.fetchedAt,x.market.fetchedAt);assert.equal(result.raceId,x.raceId);assert.equal(result.start,x.start);assert.equal(result.basis,'primary');assert.equal(racePurchaseLabel(result),'的中時＋');
 assert.equal(racePurchaseStatus(input(6)).status,'all-positive');assert.equal(racePurchaseStatus({...x,tickets:[]}).message,'買い目なし');
});
