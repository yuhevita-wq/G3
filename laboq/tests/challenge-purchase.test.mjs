import test from 'node:test';
import assert from 'node:assert/strict';
import {challengePurchaseDecision,purchaseDecision,currentSClassDecision,CHALLENGE_PURCHASE_RULE} from '../lib/s-class-purchase.ts';
import {racePurchaseStatus} from '../lib/race-purchase-status.ts';
const now=Date.parse('2026-11-06T03:00:00Z');
function input(price=3){
 const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,class:'A3',key:`a-${i+1}`,pref:'東京',term:100,absent:false}));
 const race={id:'2420261106010001',date:'2026-11-06',track:'宇都宮競輪',grade:'F2',type:'チャレンジ準決勝',day:2,no:1,source:'test',entries,lines:[[1,2,3],[4,5],[6,7]]};
 const market={raceId:race.id,entries,odds:{'1-2-3':price},status:'partial',confirmed:false,fetchedAt:new Date(now).toISOString(),deadline:new Date(now+3600000).toISOString()};
 return {race,entries,market,tickets:[[1,2,3]],model:CHALLENGE_PURCHASE_RULE.model,start:CHALLENGE_PURCHASE_RULE.start,standard:true,now};
}
test('Challenge floor is inclusive at raw 3 with no upper cap; integrated status uses it',()=>{
 for(const [price,status] of [[2.999999,'skip'],[3,'candidate'],[1000,'candidate']])assert.equal(purchaseDecision(input(price)).status,status);
 const x=input(6);x.tickets.push([1,3,2]);x.market.odds['1-3-2']=6;assert.equal(challengePurchaseDecision(x).status,'candidate');
 const before=JSON.stringify(x),base={raceId:x.race.id,start:x.start,entries:x.entries,tickets:x.tickets,market:x.market};
 const integrated=racePurchaseStatus({...base,sClass:{race:x.race,model:x.model,standard:true,now}}),{sClass,...rest}=integrated;
 assert.equal(sClass.ruleId,CHALLENGE_PURCHASE_RULE.id);assert.equal(sClass.status,'candidate');assert.deepEqual(rest,racePurchaseStatus(base));assert.equal(JSON.stringify(x),before);
});
test('requires seven A3 riders, semifinal and exact complete 3-2-2 lineup',()=>{
 for(const type of ['予選','チャレンジ決勝','チャレンジ一般','S級準決勝']){const x=input();x.race.type=type;assert.equal(challengePurchaseDecision(x).status,'out-of-scope');}
 for(const type of ['準決勝','A級チャレンジ準決勝']){const x=input();x.race.type=type;assert.equal(challengePurchaseDecision(x).status,'candidate');}
 for(const cls of ['A1','A2','S2','']){const x=input();x.entries[0].class=cls;assert.equal(challengePurchaseDecision(x).status,'out-of-scope');}
 const absent=input();absent.entries[0].absent=true;assert.equal(challengePurchaseDecision(absent).status,'out-of-scope');
 const other=input();other.race.lines=[[1,2,3],[4,5,6],[7]];assert.equal(challengePurchaseDecision(other).status,'out-of-scope');
 for(const lines of [null,[[1,2,3],[4,5],[6,6]],[[1,2,3],[4,5],[6,8]],[[1,2,3],[4,5],[6]]]){const x=input();x.race.lines=lines;assert.equal(challengePurchaseDecision(x).status,'waiting');}
 const reordered=input();reordered.race.lines=[[7,6],[5,4],[3,2,1]];assert.equal(challengePurchaseDecision(reordered).status,'candidate');
});
test('Challenge shares standard-ticket, price and lifecycle checks',()=>{
 for(const patch of [{standard:false},{start:'2026-01-01'},{model:'other'},{tickets:[]},{unit:150}])assert.equal(challengePurchaseDecision({...input(),...patch}).status,'unassessed');
 const x=input();assert.equal(challengePurchaseDecision({...x,market:null}).status,'waiting');assert.equal(challengePurchaseDecision({...x,pending:true}).status,'waiting');
 assert.equal(challengePurchaseDecision({...x,market:{...x.market,confirmed:true}}).status,'reference-in');
 assert.equal(challengePurchaseDecision({...x,market:{...x.market,deadline:null}}).status,'waiting');
 assert.equal(challengePurchaseDecision({...x,now:now+180000}).status,'waiting');
 assert.equal(currentSClassDecision(challengePurchaseDecision(x),now+3600000).status,'reference-in');
});
