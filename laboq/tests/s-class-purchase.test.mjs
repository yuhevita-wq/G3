import test from 'node:test';
import assert from 'node:assert/strict';
import {sClassPurchaseDecision,currentSClassDecision,S_CLASS_PURCHASE_RULE} from '../lib/s-class-purchase.ts';
import {racePurchaseStatus} from '../lib/race-purchase-status.ts';
const now=Date.parse('2026-11-06T03:00:00Z');
function input(price=15.6){
 const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,class:i?'S2':'S1',key:`s-${i+1}`,pref:'東京',term:100,absent:false}));
 const race={id:'2420261106010001',date:'2026-11-06',track:'宇都宮競輪',grade:'F1',type:'S級予選',day:1,no:1,source:'test',entries};
 const market={raceId:race.id,entries,odds:{'1-2-3':price},status:'partial',confirmed:false,fetchedAt:new Date(now).toISOString(),deadline:new Date(now+3600000).toISOString()};
 return {race,entries,market,tickets:[[1,2,3]],model:S_CLASS_PURCHASE_RULE.model,start:S_CLASS_PURCHASE_RULE.start,standard:true,now};
}
test('15.6 is inclusive, raw values are used, and there is no upper price gate',()=>{
 assert.equal(sClassPurchaseDecision(input(15.599999)).status,'skip');
 assert.equal(sClassPurchaseDecision(input()).status,'candidate');
 assert.equal(sClassPurchaseDecision(input(2000)).status,'candidate');
 const x=input(31.2);x.tickets.push([1,3,2],[1,2,3]);x.market.odds['1-3-2']=31.2;const result=sClassPurchaseDecision(x);assert.equal(result.points,2);assert.ok(Math.abs(result.synthetic-15.6)<1e-12);assert.equal(result.status,'candidate');
});
test('only F1 and exactly seven active S-class riders are eligible',()=>{
 for(const grade of ['F2','G3','G1','G2','']){const x=input();x.race.grade=grade;assert.equal(sClassPurchaseDecision(x).status,'out-of-scope');}
 for(const cls of ['A1','A2','A3','L1','']){const x=input();x.entries[0].class=cls;assert.equal(sClassPurchaseDecision(x).status,'out-of-scope');}
 const x=input();x.entries[0].absent=true;assert.equal(sClassPurchaseDecision(x).status,'out-of-scope');
 const nine=input();nine.entries.push({...nine.entries[0],car:8},{...nine.entries[0],car:9});assert.equal(sClassPurchaseDecision(nine).status,'out-of-scope');
});
test('optional tickets, alternate filters, models and starts stay unassessed',()=>{
 for(const patch of [{standard:false},{start:'2026-01-01'},{model:'other'},{tickets:[]},{unit:150}])assert.equal(sClassPurchaseDecision({...input(),...patch}).status,'unassessed');
});
test('missing prices and mismatched race or names cannot produce a candidate',()=>{
 const x=input();
 for(const market of [null,{...x.market,odds:{}},{...x.market,raceId:'another'},{...x.market,entries:x.entries.map((e,i)=>i?e:{...e,name:'別選手'})}])assert.equal(sClassPurchaseDecision({...x,market}).status,'waiting');
 assert.equal(sClassPurchaseDecision({...x,pending:true}).status,'waiting');
});
test('confirmed and closed odds are reference only; missing deadline and stale quotes wait',()=>{
 const x=input();assert.equal(sClassPurchaseDecision({...x,market:{...x.market,confirmed:true}}).status,'reference-in');
 assert.equal(sClassPurchaseDecision({...input(10),market:{...input(10).market,confirmed:true}}).status,'reference-out');
 assert.equal(sClassPurchaseDecision({...x,now:now+3600000}).status,'reference-in');
 assert.equal(sClassPurchaseDecision({...x,market:{...x.market,deadline:null}}).status,'waiting');
 assert.equal(sClassPurchaseDecision({...x,now:now+180000}).status,'waiting');
 const d=sClassPurchaseDecision(x);assert.equal(currentSClassDecision(d,now+180000).status,'waiting');assert.equal(currentSClassDecision(d,now+3600000).status,'reference-in');
});
test('purchase eligibility never alters tickets, hit comparison, or the existing arithmetic status',()=>{
 const x=input(),before=JSON.stringify(x),base={raceId:x.race.id,start:x.start,entries:x.entries,tickets:x.tickets,market:x.market};
 const old=racePurchaseStatus(base);const withRule=racePurchaseStatus({...base,sClass:{race:x.race,model:x.model,standard:true,now}});
 assert.equal(withRule.sClass.status,'candidate');const {sClass,...rest}=withRule;assert.deepEqual(rest,old);assert.equal(JSON.stringify(x),before);
});
