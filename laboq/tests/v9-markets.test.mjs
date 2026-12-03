import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import zlib from'node:zlib';
import{parseSevenMarkets,parseSevenResult,ticketKey,dedupeVehicleTickets,settleVehicleTickets,exclusiveSynthetic,unavailableSevenMarkets,BET_KINDS}from'../lib/seven-markets.ts';import{parseEntries}from'../lib/bank.ts';
const html=zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/v9-nine-car.html.gz',import.meta.url))).toString(),id='2820260104020008',entries=parseEntries(html,id),race={id,date:'2026-01-05',track:'立川競輪',no:8,day:2,type:'S級二次予選',grade:'G3'},book=parseSevenMarkets(html,race,entries,'fixture'),result=parseSevenResult(html,id,entries,'fixture');
test('all seven official matrices, ordered columns, frame rowspans and diagonals',()=>{
 assert.deepEqual(BET_KINDS.map(k=>Object.keys(book.markets[k].quotes).length),[504,84,72,36,36,33,18]);assert(BET_KINDS.every(k=>book.markets[k].status==='available'));
 assert.equal(book.markets.exacta.quotes['5-1'].low,9.8);assert.equal(book.markets.exacta.quotes['1-5'].low,1.7);assert.equal(book.markets.frameExacta.quotes['4-1'].low,11.3);assert(book.markets.frameExacta.quotes['4-4']);assert.deepEqual(book.frameByCar,{1:1,2:2,3:3,4:4,5:4,6:5,7:5,8:6,9:6});assert.deepEqual(book.markets.wide.quotes['1-2'],{low:3.2,high:4.2});assert.equal(book.markets.trio.quotes['1-5-6'].low,47.8);
 assert(BET_KINDS.every(k=>book.markets[k].phase==='final'));
});
test('all seven payouts use official amounts, with multiple winning wide pairs',()=>{
 const expected={trifecta:[['5-1-6',21500]],trio:[['1-5-6',4780]],exacta:[['5-1',980]],quinella:[['1-5',140]],wide:[['1-5',140],['1-6',1880],['5-6',3250]],frameExacta:[['4-1',1130]],frameQuinella:[['1-4',130]]};
 for(const kind of BET_KINDS)assert.deepEqual(result.markets[kind].payouts.map(p=>[p.key,p.yen]),expected[kind]);
 const tickets=BET_KINDS.flatMap(kind=>expected[kind].map(([key])=>({kind,key,unit:100}))),settled=settleVehicleTickets([...tickets,tickets[0]],result,id);assert.equal(settled.rows.length,9);assert.equal(settled.stake,900);assert.equal(settled.paid,33930);assert.equal(settled.profit,33030);
});
test('invalid odds, unavailable markets and missing outcomes are not manufactured losses',()=>{
 const empty=parseSevenMarkets('<title>立川競輪 8R</title>',race,entries,'test');assert(BET_KINDS.every(k=>empty.markets[k].status==='not_acquired'));assert(Object.values(empty.markets).every(m=>Object.keys(m.quotes).length===0));
 const failed=unavailableSevenMarkets(race,entries,'network failure');assert(BET_KINDS.every(k=>failed.markets[k].status==='failed'));assert.equal(failed.deadline,null);assert(Object.values(failed.markets).every(m=>!Object.keys(m.quotes).length&&m.observedAt===null));
 const unavailable=settleVehicleTickets([{kind:'wide',key:'1-2',unit:100}],null,id);assert.equal(unavailable.paid,null);assert.equal(unavailable.profit,null);assert.equal(unavailable.rows[0].status,'unresolved');
 const notOffered=parseSevenMarkets('<title>立川競輪 8R</title><div id="JS_ODDSSTATUS_2wakutan">未発売</div>',race,entries,'test');assert.equal(notOffered.markets.frameExacta.status,'not_offered');
 assert.throws(()=>parseSevenMarkets(html,{...race,id:'0000000000000000'},entries,'test'));
});
test('canonical keys deduplicate inside each market, never across markets',()=>{
 assert.equal(ticketKey('trio',[5,1,6]),'1-5-6');assert.equal(ticketKey('frameQuinella',[4,4]),'4-4');assert.equal(ticketKey('exacta',[1,1]),null);
 const xs=dedupeVehicleTickets([{kind:'wide',key:'2-1',unit:100,signals:['a']},{kind:'wide',key:'1-2',unit:100,signals:['b']},{kind:'quinella',key:'1-2',unit:100}]);assert.equal(xs.length,2);assert.deepEqual(xs.find(t=>t.kind==='wide').signals,['a','b']);assert.throws(()=>dedupeVehicleTickets([{kind:'wide',key:'1-2',unit:100},{kind:'wide',key:'2-1',unit:200}]));
});
test('refunds, cancelled races and pending/dead-heat payouts remain explicit',()=>{
 const dead=structuredClone(result);dead.markets.exacta.payouts.push({key:'1-5',yen:400});let s=settleVehicleTickets([{kind:'exacta',key:'1-5',unit:200}],dead,id);assert.equal(s.paid,800);
 dead.markets.exacta.refundCars=[2];s=settleVehicleTickets([{kind:'exacta',key:'1-2',unit:100}],dead,id);assert.equal(s.paid,100);assert.equal(s.rows[0].status,'refunded');
 dead.markets.frameExacta.refundCars=[4];s=settleVehicleTickets([{kind:'frameExacta',key:'4-1',unit:100}],dead,id);assert.equal(s.paid,1130,'a withdrawn car is not a whole withdrawn frame');
 dead.markets.wide.status='pending';s=settleVehicleTickets([{kind:'wide',key:'2-3',unit:100}],dead,id);assert.equal(s.paid,null);
 dead.markets.wide.allRefund=true;s=settleVehicleTickets([{kind:'wide',key:'2-3',unit:100}],dead,id);assert.equal(s.paid,100);
});
test('synthetic odds do not assume overlapping wide outcomes are exclusive',()=>{assert.equal(exclusiveSynthetic('wide',[{low:2,high:3}]),null);assert.equal(exclusiveSynthetic('trifecta',[{low:20,high:20},{low:20,high:20}]).low,10);});
