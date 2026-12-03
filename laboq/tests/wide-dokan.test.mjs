import test from 'node:test';
import assert from 'node:assert/strict';
import {pairKey,wideHit,evaluateWide,normalizeEntry,normalizeRace,startSession,settleLeg,cashOut,undoLast,racesFromCSV,backtestRaces} from '../lib/wide-dokan/engine.mjs';
test('組番は順不同で正規化',()=>assert.equal(pairKey(7,2),'2-7'));
test('ワイドは1〜3着に2車が入れば的中',()=>{assert.equal(wideHit('1-7',[7,3,1]),true);assert.equal(wideHit('1-2',[7,3,1]),false)});
test('独立確率なしなら候補と断定しない',()=>{assert.equal(evaluateWide(normalizeEntry({pair:'1-2',minOdds:5,maxOdds:6})).status,'確率未入力')});
test('下限オッズで評価し上限だけで合格させない',()=>{assert.equal(evaluateWide(normalizeEntry({pair:'1-2',minOdds:3,maxOdds:8,modelProbability:.2})).status,'基準未達')});
test('確定払戻で残高を更新する',()=>{let s=startSession(1000,3);s=settleLeg(s,{raceId:'r1',pair:'1-3',stake:1000,top3:[3,4,1],payoutPer100:350});assert.equal(s.balance,3500);assert.equal(s.status,'active');});
test('はずれたら勝手に次段階へ進まない',()=>{let s=startSession(1000,3);s=settleLeg(s,{raceId:'r1',pair:'1-3',stake:1000,top3:[2,3,4]});assert.equal(s.balance,0);assert.equal(s.status,'failed');assert.throws(()=>settleLeg(s,{pair:'1-2',stake:100,top3:[1,2,3],payoutPer100:150}));});
test('最大段数で完了',()=>{let s=startSession(1000,2);s=settleLeg(s,{raceId:'r1',pair:'1-3',stake:1000,top3:[1,2,3],payoutPer100:300});s=settleLeg(s,{raceId:'r2',pair:'1-3',stake:3000,top3:[1,2,3],payoutPer100:200});assert.equal(s.balance,6000);assert.equal(s.status,'complete');});
test('同一セッションは直前記録を取り消せる',()=>{let s=startSession(1000,2);s=settleLeg(s,{raceId:'r1',pair:'1-3',stake:1000,top3:[1,2,3],payoutPer100:300});s=undoLast(s);assert.equal(s.balance,1000);assert.equal(s.legs.length,0)});
test('見逃しデータのないCSVを扱う',()=>{const csv='race_id,date,venue,race_no,a,b,min_odds,max_odds,model_probability,result_1,result_2,result_3,payout_per_100,odds_captured_at\nR1,2026-01-01,X,1,1,3,2.5,3.1,0.45,1,3,6,260,2026-01-01T10:00:00';let r=racesFromCSV(csv);assert.equal(r[0].entries[0].pair,'1-3');assert.deepEqual(r[0].top3,[1,3,6])});
test('欠落した時刻情報をバックテストで除外',()=>{const r=normalizeRace({id:'R',date:'2026-01-01',top3:[1,2,3],entries:[{pair:'1-2',minOdds:3,maxOdds:4,modelProbability:.5,payoutPer100:350}]});let x=backtestRaces([r]);assert.equal(x.selectedRaces,0);assert.equal(x.skipped,1)});
test('キャッシュアウトは以後の続行を防ぐ',()=>{let s=cashOut(startSession());assert.equal(s.status,'cashed_out')});
test('締切前に保存した独立推定と前段の確定時刻で検証する',()=>{
 const race=(id,hour,captured,settledAt)=>normalizeRace({
  id,date:'2026-01-01',deadline:`2026-01-01T${hour}:00:00+09:00`,
  oddsCapturedAt:captured,oddsObservedAt:captured,settledAt,
  modelId:'test',modelSource:'independent',trainingEnd:'2025-12-31T23:00:00+09:00',
  predictedAt:'2026-01-01T08:00:00+09:00',top3:[1,2,3],
  entries:[{pair:'1-2',minOdds:3,maxOdds:4,modelProbability:.5,payoutPer100:350}]
 });
 const first=race('r1','10','2026-01-01T09:55:00+09:00','2026-01-01T10:10:00+09:00');
 const overlap=race('r2','11','2026-01-01T10:05:00+09:00','2026-01-01T11:10:00+09:00');
 const after=race('r3','12','2026-01-01T11:55:00+09:00','2026-01-01T12:10:00+09:00');
 const final={...after,id:'r4',oddsCapturedAt:after.settledAt};
 const r=backtestRaces([final,after,overlap,first]);
 assert.equal(r.selectedRaces,2);
 assert.equal(r.missing,1);
 assert.equal(r.decisions.find(d=>d.raceId==='r2').status,'前段の払戻未確定');
 assert.equal(r.decisions.find(d=>d.raceId==='r3').stake,3500);
 assert.equal(r.sessions[0].balance,12250);
});
test('公式の返還は元金を戻し段数を消費しない',()=>{
 const s=startSession(1000,1);
 const refunded=settleLeg(s,{raceId:'r1',pair:'1-2',stake:1000,top3:[],officialOutcome:'refunded'});
 assert.equal(refunded.balance,1000);
 assert.equal(refunded.status,'active');
 assert.throws(()=>settleLeg(refunded,{raceId:'r1',pair:'1-2',stake:1000,top3:[],officialOutcome:'refunded'}));
 const hit=settleLeg(refunded,{raceId:'r2',pair:'1-2',stake:1000,top3:[1,2,3],officialOutcome:'hit',payoutPer100:320});
 assert.equal(hit.status,'complete');
 assert.equal(hit.balance,3200);
});

import {calibratedTopThreeRates,podiumModel,widePortfolio} from '../lib/wide-dokan/portfolio.ts';

test('3着内確率の補正は評価順と同率の車番順を保ち、合計を3にする',()=>{
 const rates=calibratedTopThreeRates([
  {cars:[1,2,3],probability:.6},
  {cars:[1,2,4],probability:.4},
 ]);
 assert.deepEqual(rates.map(row=>row.car),[1,2,3,4]);
 assert.ok(Math.abs(rates[2].probability-9/13)<1e-12);
 assert.ok(Math.abs(rates.reduce((sum,row)=>sum+row.probability,0)-3)<1e-12);
 assert.deepEqual(calibratedTopThreeRates([]),[]);
});
import {evaluateWideResult,recordOfficialWideStage} from '../lib/wide-dokan/official.ts';

test('実績のモデルは未来の結果を使わず、決着確率を正規化する',()=>{
 const records=Array.from({length:7},(_,i)=>({entry:{car:i+1,class:'A1'},history:[
  ['2026-01-01',0,0,1,'F1','A1',1,0,0,i+1],
  ['2026-02-01',0,0,1,'F1','A1',1,0,0,1],
 ]}));
 const model=podiumModel({date:'2026-02-01'},records);
 assert.equal(model.length,35);
 assert(Math.abs(model.reduce((s,x)=>s+x.probability,0)-1)<1e-12);
 assert.deepEqual(model,podiumModel({date:'2026-02-01'},records.map(r=>({...r,history:r.history.slice(0,1)}))));
});

test('複数点の同時的中を1決着として数え、1〜3点へ配分する',()=>{
 const podiums=[{cars:[1,2,3],probability:.6},{cars:[1,4,5],probability:.4}];
 const book={entries:[1,2,3,4,5].map(car=>({car})),markets:{wide:{status:'available',quotes:{
  '1-2':{low:4,high:5},'2-3':{low:4,high:5},'4-5':{low:4,high:5},
 }}}};
 const {plan}=widePortfolio(book,podiums,300,1.08,1);
 assert.equal(plan.tickets.length,2);
 assert.equal(plan.grow,1);
 assert.equal(plan.hit,1);
 assert.equal(plan.tickets.reduce((s,t)=>s+t.stake,0),300);
 assert.equal(widePortfolio(book,podiums,100,1.08,1).plan.tickets.length,1);
 assert.equal(widePortfolio(book,podiums,300,10,1).plan,null);
});

test('確定した複数点を一段に集計し、低い払戻の的中では続行しない',()=>{
 const raceId='1234567890123456';
 const result={raceId,status:'confirmed',finishes:[1,2,3,4,5].map(car=>({car,rank:car})),markets:{
  wide:{status:'confirmed',payouts:[{key:'1-2',yen:120},{key:'1-3',yen:200},{key:'2-3',yen:300}],refundCars:[]},
 }};
 const session=startSession(500,3);
 const stage=recordOfficialWideStage(session,result,raceId,[{pair:'1-2',stake:100},{pair:'1-3',stake:200},{pair:'1-4',stake:100}]);
 assert.equal(stage.legs.length,1);
 assert.equal(stage.legs[0].payout,520);
 assert.equal(stage.balance,620);
 assert.equal(stage.status,'active');
 const loss=recordOfficialWideStage(session,result,raceId,[{pair:'1-2',stake:100},{pair:'1-4',stake:100}]);
 assert.equal(loss.status,'failed');
 assert.equal(loss.balance,420);
});

test('レース収支は全組番の公式払戻から計算し、未確定なら空欄を維持する',()=>{
 const raceId='1234567890123456';
 const result={raceId,status:'confirmed',finishes:[1,2,3,4,5].map(car=>({car,rank:car})),markets:{
  wide:{status:'confirmed',payouts:[{key:'1-2',yen:120},{key:'1-3',yen:200},{key:'2-3',yen:300}],refundCars:[5]},
 }};
 const tickets=[{pair:'1-2',stake:200},{pair:'1-4',stake:100},{pair:'1-5',stake:100}];
 const settled=evaluateWideResult(result,raceId,tickets);
 assert.deepEqual(settled.rows.map(r=>r.outcome),['hit','miss','refunded']);
 assert.equal(settled.stake,400);
 assert.equal(settled.payout,340);
 assert.equal(settled.profit,-60);
 assert.equal(evaluateWideResult({...result,status:'pending'},raceId,tickets).profit,null);
 assert.equal(evaluateWideResult(result,'other',tickets).payout,null);
});

import {fixedWidePair} from '../lib/wide-dokan/fixed.ts';
test('固定ワイドは得点上位が同ラインのS級F1・7車で上位ライン先頭同士を選ぶ',()=>{
 const entries=[100,110,104,103,102,99,98].map((score,i)=>({car:i+1,score}));
 const card={race:{grade:'F1',type:'Ｓ級予選'},entries,lines:[[1,2,3],[4,5],[6,7]]};
 assert.equal(fixedWidePair(card),'1-4');
 assert.equal(fixedWidePair({...card,lines:[[1,2],[3,4,5],[6,7]]}),null);
 assert.equal(fixedWidePair({...card,race:{grade:'G3',type:'Ｓ級予選'}}),null);
 assert.equal(fixedWidePair({...card,lines:[[1,2,3],[4,5,6]]}),null);
 assert.equal(fixedWidePair({...card,entries:entries.map((e,i)=>i===0?{...e,absent:true}:e)}),null);
});

import {evaluateWideVenue} from '../lib/wide-dokan/replay.ts';
import {allocateWide,streakPairs} from '../lib/wide-dokan/streak.ts';
test('仮想収支は前段の結果にかかわらず各点1,000円で精算する',()=>{
 assert.deepEqual(streakPairs([{cars:[1,2,3],probability:.6},{cars:[1,2,4],probability:.4}],'mix2'),['1-3','2-3']);
 assert.deepEqual(allocateWide(['1-3','2-3'],2160).map(t=>t.stake),[1100,1000]);
 const races=[{id:'a',no:1},{id:'b',no:2},{id:'c',no:3}];
 const plans=Object.fromEntries(races.map(r=>[r.id,['1-3','2-3']]));
 const result={raceId:'b',status:'confirmed',finishes:[1,2,3,4,5].map(car=>({car,rank:car})),markets:{
  wide:{status:'confirmed',payouts:[{key:'1-2',yen:100},{key:'1-3',yen:150},{key:'2-3',yen:200}],refundCars:[]},
 }};
 const replay=evaluateWideVenue(races,plans,[{race:races[1],result}]);
 assert.equal(replay.payout,3500);
 assert.equal(replay.stake,2000);
 assert.equal(replay.hits,1);
 assert.equal(replay.graded,1);
 const refunded={...result,raceId:'c',status:'cancelled',markets:{wide:{...result.markets.wide,allRefund:true}}};
 const withRefund=evaluateWideVenue(races,plans,[{race:races[1],result},{race:races[2],result:refunded}]);
 assert.equal(withRefund.settled,2);
 assert.equal(withRefund.hits,1);
 assert.equal(withRefund.graded,1);
 assert.deepEqual(replay.rows[1].result.rows.map(t=>t.stake),[1000,1000]);
 assert.equal(replay.rows[2].result.payout,null);
 assert.equal(replay.pending,2);
});

test('レース番号の不的中は決着したワイドが全て外れたときだけ表示する',()=>{
 const race={id:'race',no:1};
 const wide={status:'confirmed',payouts:[{key:'1-2',yen:100},{key:'1-3',yen:150},{key:'2-3',yen:200}],refundCars:[]};
 const result={raceId:race.id,status:'confirmed',finishes:[1,2,3,4,5].map(car=>({car,rank:car})),markets:{wide}};
 const missed=(pairs,official=result)=>evaluateWideVenue([race],{[race.id]:pairs},[{race,result:official}]).rows[0].missed;
 assert.equal(missed(['1-4','4-5']),true);
 assert.equal(missed(['1-4','4-5'],{...result,markets:{wide:{...wide,refundCars:[5]}}}),true);
 assert.equal(missed(['1-2','4-5']),false);
 assert.equal(missed(['1-4'],null),false);
 assert.equal(missed(['1-4'],{...result,status:'pending'}),false);
 assert.equal(missed(['1-4'],{...result,status:'cancelled',markets:{wide:{...wide,allRefund:true}}}),false);
 assert.equal(missed(['1-4'],{...result,markets:{wide:{...wide,payouts:[],specialYen:70}}}),false);
 assert.equal(missed([]),false);
});

test('B率と決まり手構成比の一致で軸の相手を除き、評価順で補う',()=>{
 const podiums=[
  {cars:[1,2,3],probability:.6},{cars:[1,4,5],probability:.23},
  {cars:[2,4,6],probability:.1},{cars:[1,2,6],probability:.07}
 ];
 const tactics=new Map([
  [1,{starts:40,back:8,finishes:[4,2,0,0]}],
  [2,{starts:20,back:4,finishes:[2,1,0,0]}],
  [3,{starts:30,back:6,finishes:[6,3,0,0]}],
  [4,{starts:20,back:4,finishes:[0,0,2,1]}],
  [5,{starts:20,back:5,finishes:[2,1,0,0]}],
 ]);
 assert.deepEqual(streakPairs(podiums,'mix2',tactics),['3-4','3-5']);
 assert.deepEqual(streakPairs(podiums,'mix2',tactics,[[1,2],[3,6],[4,5]]),['3-4','3-5','4-5']);
 assert.deepEqual(streakPairs(podiums,'mix2',tactics,[[1,2],[3,4],[5,6]]),['3-4','3-5']);
 tactics.delete(2);
 assert.deepEqual(streakPairs(podiums,'mix2',tactics),['2-3','3-4']);
});
