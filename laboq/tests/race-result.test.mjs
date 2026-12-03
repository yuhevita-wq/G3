import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseRaceResult} from '../lib/race-result.ts';
const html=fs.readFileSync(new URL('fixtures/kurume-20261103-r1-result.html',import.meta.url),'utf8');
const entries=['工藤政志','山崎駿哉','堀政美','櫻井宏智','橋本勝弘','米嶋賢二','赤井学'].map((name,i)=>({car:i+1,name}));
const parse=(s=html,e=entries)=>parseRaceResult(s,'8320261101030001',e,'https://keirin.kdreams.jp/kurume/racedetail/8320261101030001/','2026-11-03T09:00:00Z');
test('actual confirmed result maps ranks to rider identity, not publisher marks',()=>{
 const r=parse();assert.equal(r.status,'confirmed');assert.deepEqual(r.finishes.map(f=>f.car),[2,4,5,1,7,6,3]);assert.deepEqual(r.finishes.map(f=>f.rank),[1,2,3,4,5,6,7]);assert.equal(r.finishes[0].name,'山崎駿哉');assert.deepEqual(r.trifecta,[{combination:'2-4-5',yen:250}]);assert.equal(r.raceId,'8320261101030001');
});
test('pending does not invent finishes or payouts',()=>{
 const source=fs.readFileSync(new URL('fixtures/kurume-20261101-r7.html',import.meta.url),'utf8');assert.equal(parse(source).status,'pending');assert.deepEqual(parse(source).finishes,[]);
});
test('only explicit cancelled status is accepted; unknown markup fails',()=>{
 assert.equal(parse('<div id="JS_CONTENTS_RESULT">レース中止</div>').status,'cancelled');assert.throws(()=>parse('<div id="JS_CONTENTS_RESULT">不明</div>'));assert.throws(()=>parse('<p>別のページ</p>'));
});
test('mismatched names, missing riders, duplicate cars and unknown statuses fail',()=>{
 assert.throws(()=>parse(html.replace('山崎 駿哉','別の 選手')));
 assert.throws(()=>parse(html,entries.concat({car:8,name:'追加選手'})));
 assert.throws(()=>parse(html.replace('<span class="n4">4</span>','<span class="n2">2</span>')));
 assert.throws(()=>parse(html.replace('<td>1</td>','<td>?</td>')));
});
test('nonfinish and nonstarter statuses retain labels and never become numeric ranks',()=>{
 for(const status of ['落','失','欠','棄','故']){const r=parse(html.replace('<td>7</td>',`<td>${status}</td>`));assert.equal(r.finishes.at(-1).rank,null);assert.equal(r.finishes.at(-1).status,status);}
});
test('dead heats and multiple confirmed trifecta payouts remain separate',()=>{
 const s=html.replace('<td>3</td>','<td>2</td>').replace('<dt>2-4-5</dt>','<dt>2-4-5</dt><dd>250円</dd></dl><dl><dt>2-5-4</dt>');
 const r=parse(s);assert.equal(r.finishes.filter(f=>f.rank===2).length,2);assert.deepEqual(r.trifecta.map(p=>p.combination),['2-4-5','2-5-4']);
});
test('refund commas are parsed and missing payout is not estimated',()=>{
 assert.equal(parse(html.replace('250円','12,250円')).trifecta[0].yen,12250);
 assert.deepEqual(parse(html.replace('2-4-5','未発売')).trifecta,[]);
});

test('only exact ordered winning tickets get highlighted, regardless of other candidates',async()=>{
 const {matchingResultTickets:match}=await import('../lib/race-result.ts');const r=parse();
 assert.deepEqual(match(r,r.raceId,[[2,4,5],[4,2,5],[2,5,4],[2,4,5]]),['2-4-5']);
 assert.deepEqual(match(r,'other-race',[[2,4,5]]),[]);
 assert.deepEqual(match(null,r.raceId,[[2,4,5]]),[]);
 for(const status of ['pending','cancelled'])assert.deepEqual(match({...r,status},r.raceId,[[2,4,5]]),[]);
 assert.deepEqual(match(r,r.raceId,[[2,4,1]]),[]);
});
test('highlight uses all dead heat payouts and unambiguous ranks when payout unavailable',async()=>{
 const {matchingResultTickets:match}=await import('../lib/race-result.ts');const r=parse();
 assert.deepEqual(match({...r,trifecta:[]},r.raceId,[[2,4,5]]),['2-4-5']);
 const tied={...r,finishes:r.finishes.map(f=>f.car===5?{...f,rank:2}:f),trifecta:[{combination:'2-4-5',yen:250},{combination:'2-5-4',yen:300}]};
 assert.deepEqual(match(tied,r.raceId,[[2,4,5],[2,5,4],[4,2,5]]),['2-4-5','2-5-4']);
 assert.deepEqual(match({...tied,trifecta:[]},r.raceId,[[2,4,5]]),[]);
});
