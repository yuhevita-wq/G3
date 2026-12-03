import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLinkedTickets} from '../lib/wide-dokan/linked-tickets.ts';
import {settleVehicleTickets,ticketKey} from '../lib/seven-markets.ts';
import {trifectaFormation,trifectaProfiles} from '../lib/wide-dokan/trifecta-order.ts';

const race={
 date:'2026-06-01',type:'S級準決勝',grade:'F1',lines:[[1,2,7],[3,4],[5,6]],
 entries:Array.from({length:7},(_,index)=>({car:index+1,class:'S1'})),
};
const past=(rank,role,date='2026-05-01',riderClass='S1')=>[
 date,0,0,1,'F1',riderClass,1,0,0,rank,'S',undefined,role,
];
const records=race.entries.map(entry=>{
 const role=entry.car===7?'tail':entry.car%2?'lead':'second';
 const rank=entry.car<=2?entry.car:entry.car===7?3:5;
 return {entry,history:Array.from({length:25},()=>past(rank,role))};
});
const types=['S級準決勝'];
const wide=['1-2','2-3'];
const keys=formations=>formations.flatMap(group=>group.tickets.map(ticket=>ticket.key));

test('trifecta expands a single widening formation using only selected trios',()=>{
 const profiles=[.05,.20,.15,.10,.06,.04,.02].map((second,index)=>({
  car:index+1,rates:[index===0?.4:.05,second,index===4?.3:.05],
  starts:20,line:index,position:0,
 }));
 const {trio,trifecta}=buildLinkedTickets(race,[],wide,undefined,profiles);
 const trioKeys=keys(trio);
 assert.equal(trifecta.length,1);
 const [[a],secondCars,thirdCars]=trifecta[0].slots;
 assert.equal(a,2,'a head with only disconnected combinations yields to a complete formation');
 assert.equal(secondCars.length,2);
 assert.equal(thirdCars.length,4);
 assert.ok(secondCars.every(car=>thirdCars.includes(car)));
 const actual=keys(trifecta);
 const expanded=secondCars.flatMap(b=>thirdCars.filter(c=>c!==b).map(c=>[a,b,c].join('-')));
 assert.deepEqual(actual,expanded);
 assert.ok(actual.every(key=>trioKeys.includes(ticketKey('trio',key.split('-').map(Number)))));
 assert.equal(new Set(actual).size,actual.length);
 const tickets=trifecta.flatMap(group=>group.tickets);
 const settle=(key)=>settleVehicleTickets(tickets,{raceId:'sample',markets:{
  trifecta:{status:'confirmed',payouts:[{key,yen:1700}],refundCars:[],refundFrames:[],allRefund:false},
 }},'sample');
 const settlement=settle('2-1-7');
 assert.deepEqual(settlement.rows.map(row=>row.key),actual.toSorted());
 assert.deepEqual(settlement.rows.filter(row=>row.status==='hit').map(row=>row.key),['2-1-7']);
 assert.equal(settlement.stake,100*actual.length);
 assert.equal(settlement.profit,1700-settlement.stake);
 assert.equal(settle('1-2-5').paid,0);
});

test('the older trifecta method has no fallback when trio is unavailable',()=>{
 const profiles=trifectaProfiles(race,records,types);
 const markets={trio:{status:'not_offered'}};
 const {trio,trifecta}=buildLinkedTickets(race,[],wide,markets,profiles);
 assert.deepEqual(trio,[]);
 assert.deepEqual(trifecta,[]);
});

test('trio formations share their partners and price does not remove either formation',()=>{
 const card={...race,lines:[[7],[2,3],[5,6],[1],[4]]};
 const roots=['2-7','5-7'];
 const markets={trio:{status:'available',phase:'pre_race',quotes:{'2-5-7':{low:2,high:2}}}};
 const {trio}=buildLinkedTickets(card,[],roots,markets,[]);
 assert.equal(trio.length,2);
 assert.deepEqual(keys(trio).toSorted(),['2-3-7','2-5-7','2-6-7','3-5-7','5-6-7']);
 for(const {slots:[[a],[b],thirds],tickets} of trio){
  assert.deepEqual(thirds.map(c=>ticketKey('trio',[a,b,c])),tickets.map(ticket=>ticket.key));
 }
 const result=settleVehicleTickets(trio.flatMap(group=>group.tickets),{raceId:'shared-axis',markets:{
  trio:{status:'confirmed',payouts:[{key:ticketKey('trio',[5,7,3]),yen:600}],refundCars:[],refundFrames:[],allRefund:false},
 }},'shared-axis');
 assert.deepEqual(result.rows.filter(row=>row.status==='hit').map(row=>row.key),['3-5-7']);
 assert.equal(result.stake,1000);
});

test('exacta keeps the same partners in both directions with low or missing prices',()=>{
 const markets={exacta:{status:'available',phase:'pre_race',quotes:{'2-7':{low:2,high:2}}}};
 const {exacta}=buildLinkedTickets(race,[],['2-7','5-7'],markets,[]);
 assert.deepEqual(exacta.map(ticket=>ticket.key).toSorted(),['2-7','5-7','7-2','7-5']);
 assert.equal(exacta.reduce((sum,ticket)=>sum+ticket.unit,0),1200);
});

test('same-day results and cross-class records cannot influence the order profiles',()=>{
 const baseline=trifectaProfiles(race,records,types);
 const tainted=records.map(({entry,history})=>({entry,history:[
  ...history,past(1,'lead',race.date),past(1,'lead','2026-05-12','A1'),past(1,'lead','2026-06-02'),
 ]}));
 assert.deepEqual(trifectaProfiles(race,tainted,types),baseline);
 assert.deepEqual(trifectaProfiles({...race,lines:[[1,2]]},records,types),[]);
});

test('an eight-rider third-place pool is available in a nine-car race',()=>{
 const starters=Array.from({length:9},(_,i)=>({car:i+1,rates:[.15,.15,.15],starts:12,line:i%3,position:Math.floor(i/3)}));
 const plan=trifectaFormation(starters,wide,'all');
 assert.equal(plan.thirds.length,8);
 assert.ok(!plan.thirds.some(rider=>rider.car===plan.first.car));
});

test('trio connects to the standard trifecta through one closely rated second-place rider',()=>{
 const riders=[.05,.20,.15,.10,.08,.096,.02].map((second,index)=>({
  car:index+1,rates:[index===0?.4:.05,second,index===4?.3:.05],
  starts:20,line:index,position:0,
 }));
 const original=trifectaFormation(riders,wide,4);
 const connected=trifectaFormation(riders,wide,4,['1-2-6']);
 assert.equal(connected.first.car,original.first.car);
 assert.deepEqual(connected.seconds.map(r=>r.car),[2,3,6]);
 assert.deepEqual(connected.thirds.map(r=>r.car),[2,3,6,5]);
 const widened=trifectaFormation(riders,wide,7,['1-2-6']);
 assert.deepEqual(widened.seconds,connected.seconds);
 assert.deepEqual(widened.thirds.slice(0,4),connected.thirds);
 assert.deepEqual(trifectaFormation(riders,wide,4,['1-2-5','1-2-6']),original);
 assert.deepEqual(trifectaFormation(riders,wide,4,['1-2-7']),original);
 assert.deepEqual(trifectaFormation(riders,wide,4,['2-3-6']),original);
});

test('scenario mode keeps the same partners in each chosen axis position and settles the full formation',()=>{
 const upcoming={...race,date:'2026-07-01'};
 const rates=[[.264,.364,.252],[.116,.36,.068],[.18,.468,.432],[.24,.268,.092],
  [.072,.292,.464],[.068,.352,.076],[.16,.488,.248]];
 const profiles=rates.map((rates,i)=>({
  car:i+1,rates,starts:20,line:Math.floor(i/2),position:i%2,role:i%2?'second':'lead',
 }));
 const expandedWide=[...wide,'1-3'];
 const emptyTrio={trio:{status:'not_offered'}};
 const plan=buildLinkedTickets(upcoming,[],wide,undefined,profiles).trifecta;
 const extraWidePlan=buildLinkedTickets(upcoming,[],expandedWide,emptyTrio,profiles,wide).trifecta;
 const picks=keys(plan);
 assert.equal(plan.length,2);
 assert.equal(picks.length,12);
 assert.equal(new Set(picks).size,picks.length);
 assert.deepEqual(keys(extraWidePlan),picks);
 assert.match(plan[0].reason,/ワイド軸2番を[123・]+着/);
 assert.ok(picks.every(key=>key.split('-').includes('2')));
 assert.deepEqual(plan.map(group=>group.slots[2]),[[1,3,7],[1,3,7]]);
 for(const {slots:[firsts,seconds,thirds],tickets} of plan){
  const expanded=firsts.flatMap(a=>seconds.flatMap(b=>thirds.flatMap(c=>
    new Set([a,b,c]).size===3?[[a,b,c].join('-')]:[])));
  assert.deepEqual(expanded.toSorted(),tickets.map(ticket=>ticket.key).toSorted());
 }
 const [key]=picks;
 const settlement=settleVehicleTickets(plan.flatMap(g=>g.tickets),{raceId:'scenario',markets:{
  trifecta:{status:'confirmed',payouts:[{key,yen:1700}],refundCars:[],refundFrames:[],allRefund:false},
 }},'scenario');
 assert.equal(settlement.stake,100*picks.length);
 assert.equal(settlement.profit,1700-100*picks.length);
 assert.deepEqual(settlement.rows.filter(row=>row.status==='hit').map(row=>row.key),[key]);
 const closed=buildLinkedTickets(upcoming,[],wide,{trifecta:{status:'not_offered'}},profiles);
 assert.deepEqual(closed.trifecta,[]);
});

test('a nine-car card uses the same scenario formation, including after a withdrawal',()=>{
 const entries=[...race.entries,{car:8,class:'S1'},{car:9,class:'S1'}];
 const rates=[.10,.13,.11,.09,.12,.16,.17,.14,.24];
 const roots=['2-7','7-8'];
 for(const withdrawn of [false,true]){
  const lines=[...race.lines,withdrawn?[8]:[8,9]];
  const card={...race,date:'2026-10-31',lines,entries:entries.map(entry=>({...entry,absent:withdrawn&&entry.car===9}))};
  const profiles=card.entries.filter(entry=>!entry.absent).map(({car})=>({
   car,rates:[rates[car-1],rates[car-1],rates[car-1]],starts:20,
   line:lines.findIndex(line=>line.includes(car)),position:0,role:'lead',
  }));
  const {trifecta}=buildLinkedTickets(card,[],roots,{trio:{status:'not_offered'}},profiles);
  assert.ok(trifecta.length===1||trifecta.length===2);
  const partners=[2,8,withdrawn?6:9];
  for(const {slots,tickets,reason} of trifecta){
   assert.match(reason,/ワイド軸7番を[1-3]着/);
   assert.equal(slots.filter(slot=>slot.length===1&&slot[0]===7).length,1);
   for(const slot of slots.filter(slot=>slot.length>1))assert.deepEqual(slot,partners);
   assert.equal(tickets.length,6);
  }
  assert.equal(new Set(keys(trifecta)).size,6*trifecta.length);
 }
});
