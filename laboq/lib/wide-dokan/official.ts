import {settleVehicleTickets,type SevenResult} from '../seven-markets.ts';
import {parsePair,settleLeg,startSession} from './engine.mjs';

export type WideSession=ReturnType<typeof startSession>;

function officialTicket(result:SevenResult,raceId:string,pair:string,stake:number){
 const key=parsePair(pair);
 if(result.raceId!==raceId||result.status==='pending')throw Error('指定レースの結果は未確定です');
 const market=result.markets.wide;
 const row=settleVehicleTickets([{kind:'wide',key,unit:stake}],result,raceId).rows[0];
 const finishes=result.finishes.filter(f=>f.rank!==null&&f.rank<=3).sort((a,b)=>a.rank!-b.rank!);
 const top3=finishes.map(f=>f.car);
 if(!market.allRefund&&key.split('-').map(Number).some(car=>!result.finishes.some(f=>f.car===car)&&!market.refundCars.includes(car)))throw Error('指定組番の出走車を照合できません');
 if(row.status==='unresolved'||row.paid===null)throw Error('公式ワイド払戻を確認できません');
 if(row.status==='miss'&&!market.specialYen){
  const [a,b]=key.split('-').map(Number);
  if(![1,2,3].every(rank=>finishes.some(f=>f.rank===rank))||top3.includes(a)&&top3.includes(b)){
   throw Error('確定着順と組番別払戻を照合できません');
  }
 }
 return {raceId,pair:key,stake,top3,payout:row.paid,payoutPer100:row.paid*100/stake,
  officialOutcome:row.status==='miss'&&market.specialYen?'special':row.status};
}

export function recordOfficialWide(session:WideSession,result:SevenResult,raceId:string,pair:string,stake:number){
 return settleLeg(session,officialTicket(result,raceId,pair,stake));
}

export function evaluateWideResult(result:SevenResult|null,raceId:string,tickets:{pair:string;stake:number}[]){
 const rows=tickets.map(ticket=>{
  if(!result)return {...ticket,payout:null,outcome:'unresolved'};
  try{
   const settled=officialTicket(result,raceId,ticket.pair,ticket.stake);
   return {...ticket,payout:settled.payout,outcome:settled.officialOutcome};
  }catch{
   return {...ticket,payout:null,outcome:'unresolved'};
  }
 });
 return {rows,...wideResultTotals(rows)};
}

export function wideResultTotals(rows:{stake:number;payout:number|null}[]){
 const stake=rows.reduce((sum,row)=>sum+row.stake,0);
 const payout=rows.some(row=>row.payout===null)?null:rows.reduce((sum,row)=>sum+(row.payout??0),0);
 return {stake,payout,profit:payout===null?null:payout-stake};
}

export function recordOfficialWideStage(session:WideSession,result:SevenResult,raceId:string,tickets:{pair:string;stake:number}[]):WideSession{
 if(tickets.length<1||tickets.length>3)throw Error('1〜3点を指定してください');
 const stake=tickets.reduce((sum,t)=>sum+t.stake,0);
 if(!Number.isSafeInteger(stake)||stake>session.balance)throw Error('合計投資が現在残高を超えています');
 if(new Set(tickets.map(t=>parsePair(t.pair))).size!==tickets.length)throw Error('同じ組番が重複しています');
 const legs=tickets.map(t=>recordOfficialWide(session,result,raceId,t.pair,t.stake).legs.at(-1)!);
 const payout=legs.reduce((sum,l)=>sum+l.payout,0);
 const balance=session.balance-stake+payout;
 if(!Number.isSafeInteger(balance))throw Error('残高が記録可能な上限を超えています');
 const allRefunded=legs.every(l=>l.outcome==='refunded');
 const won=legs.some(l=>l.won);
 const outcome=allRefunded?'refunded':won?'hit':legs.some(l=>l.outcome==='special')?'special':'miss';
 const stages=session.legs.filter(l=>l.outcome!=='refunded').length+Number(!allRefunded);
 const status=allRefunded?'active':payout<=stake?'failed':stages>=session.maxLegs?'complete':'active';
 return {...session,status,balance,legs:[...session.legs,{
  raceId,pair:legs.map(l=>l.pair).join(' / '),stake,top3:legs[0].top3,won,outcome,
  payoutPer100:legs.length===1?legs[0].payoutPer100:0,payout,balance,
  tickets:legs.map(({pair,stake,outcome,payout,payoutPer100})=>({pair,stake,outcome,payout,payoutPer100})),
 }]};
}
