import test from 'node:test';import assert from 'node:assert/strict';
import {pricePurchaseDecision,trimLowPayouts,PRICE_PURCHASE_EVIDENCE as evidence} from '../lib/price-purchase-decision.ts';
import {ticketForms} from '../lib/placement-calibration.ts';import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`r${i+1}`,pref:'東京',term:100,class:'A1'}));
const race={id:'2420261105010001',date:'2026-11-05',track:'宇都宮競輪',no:1,type:'A級予選',grade:'F1',day:1,source:'fixture',entries};
const base=(s)=>({race,entries,tickets:[[1,2,3],[2,1,3]],market:{raceId:race.id,entries,odds:{'1-2-3':s*2,'2-1-3':s*2},status:'partial',confirmed:false,fetchedAt:'2026-11-05T12:00:00Z'},model:evidence.rule.model,start:evidence.rule.start,standard:true,pending:false,unit:100});
test('no aggregate price ceiling, excluded middle or seven-rider field gate can discard the forecast',()=>{
 for(const s of [3.4,3.5,4,7.9,8,20,100,1000]){const b=base(s),d=pricePurchaseDecision(b);assert.equal(d.status,'ready');assert.deepEqual(d.selectedTickets,b.tickets);}
 const b=base(100);const six=entries.slice(0,6);assert.equal(pricePurchaseDecision({...b,entries:six,market:{...b.market,entries:six}}).status,'ready');
});
test('cheap tickets are removed individually and the total cost is recalculated; expensive branches survive',()=>{
 const tickets=[[1,2,3],[1,2,4],[1,2,5]],odds={'1-2-3':2,'1-2-4':3,'1-2-5':1000},before=JSON.stringify(tickets);const a=trimLowPayouts(tickets,odds);
 assert.deepEqual(a.selectedTickets,[[1,2,4],[1,2,5]]);assert.deepEqual(a.removedTickets,[[1,2,3]]);assert.equal(JSON.stringify(tickets),before);
 for(const t of tickets.filter(t=>odds[t.join('-')]>=tickets.length))assert.ok(a.selectedTickets.some(x=>x.join('-')===t.join('-')));
 assert.ok(a.selectedTickets.every(t=>odds[t.join('-')]>=a.selectedTickets.length));
 const forms=ticketForms(a.selectedTickets,'test','test','test');for(const p of forms)assert.deepEqual(p.tickets,expandReference(p.fields));assert.deepEqual(mergeReference(forms),a.selectedTickets);
 const tied=trimLowPayouts(tickets,{'1-2-3':2,'1-2-4':2,'1-2-5':1000});assert.deepEqual(tied.selectedTickets,[[1,2,5]]);
});
test('missing quotes and changed contexts hold the whole forecast instead of falsely excluding it',()=>{
 const b=base(10);
 for(const market of [null,{...b.market,raceId:'OTHER'},{...b.market,entries:entries.slice(1)},{...b.market,status:'unavailable'},{...b.market,odds:{'1-2-3':20}}])assert.equal(pricePurchaseDecision({...b,market}).status,'waiting');
 assert.equal(pricePurchaseDecision({...b,market:{...b.market,raceId:'OTHER'}}).aggregate.synthetic,null);
 for(const x of [{standard:false},{start:'2026-01-01'},{model:'OTHER'},{unit:150},{tickets:[]},{pending:true}])assert.equal(pricePurchaseDecision({...b,...x}).status,'unassessed');
});
test('post-race data and track labels cannot alter selection, and losing research results stay visible',()=>{
 const b=base(10),before=JSON.stringify(b),d=pricePurchaseDecision(b);assert.equal(JSON.stringify(b),before);
 assert.deepEqual(pricePurchaseDecision({...b,race:{...race,track:'OTHER',result:[7,6,5]}}),d);
 const f=pricePurchaseDecision({...b,market:{...b.market,confirmed:true}});assert.equal(f.status,'ready');assert.equal(f.confirmed,true);
 assert.deepEqual(pricePurchaseDecision({...b,unit:200}).selectedTickets,d.selectedTickets);
 assert.equal(evidence.baseline.highHits,149);assert.equal(evidence.selected.highHits,149);assert.equal(evidence.selected.net,-661650);assert.equal(evidence.highMisses.length,0);
});
