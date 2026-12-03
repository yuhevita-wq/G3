import type {Race,Entry} from './bank.ts';
import type {Ticket} from './reference-tickets.ts';
import type {RaceResult} from './race-result.ts';
import {raceHitStatus} from './race-purchase-status.ts';

export type DayBalanceRow={raceId:string;date:string;track:string;status:'loading'|'pending'|'unknown'|'payout-missing'|'settled'|'cancelled'|'skip';points:number|null;stake:number|null;payout:number|null;refund:number|null;net:number|null;hit:boolean;message:string;fetchedAt:string|null};
export function waitingDayBalance(race:Race,message='確認中'):DayBalanceRow{return {raceId:race.id,date:race.date,track:race.track,status:'loading',points:null,stake:null,payout:null,refund:null,net:null,hit:false,message,fetchedAt:null};}

// The ticket set is generated before this function. All amounts are a fixed
// 100-yen-per-combination simulation, with duplicate combinations removed.
export function settleDayBalance(race:Race,entries:Entry[],tickets:Ticket[],result:RaceResult|null):DayBalanceRow{
 const cars=new Set(entries.map(e=>e.car)),keys=[...new Set(tickets.map(t=>t.join('-')))];
 const base={...waitingDayBalance(race),status:'unknown' as DayBalanceRow['status'],points:keys.length,stake:keys.length*100,fetchedAt:result?.fetchedAt??null};
 const unknown=(message:string)=>({...base,message});
 if(keys.some(k=>!/^([1-9])-([1-9])-([1-9])$/.test(k)||new Set(k.split('-')).size!==3||k.split('-').some(c=>!cars.has(Number(c)))))return unknown('買い目を確認できません');
 if(!keys.length)return {...base,status:'skip',payout:0,refund:0,net:0,message:'買い目なし'};
 if(!result||result.raceId!==race.id)return unknown('結果未確認');
 const hit=raceHitStatus(result,race.id,entries,tickets);
 if(hit.status==='cancelled')return {...base,status:'cancelled',payout:0,refund:base.stake,net:0,message:'中止・不成立（全額返還）'};
 if(hit.status==='pending')return {...base,status:'pending',message:'結果待ち'};
 if(hit.status==='unknown')return unknown('結果・出走選手を確認できません');
 const podium=result.finishes.filter(f=>f.rank!==null&&f.rank>=1&&f.rank<=3),winners=new Set<string>();
 for(const a of podium)for(const b of podium)for(const c of podium){
  if(new Set([a.car,b.car,c.car]).size!==3)continue;
  const ranks=[a.rank!,b.rank!,c.rank!];
  if(ranks[0]===1&&ranks[1]>=ranks[0]&&ranks[2]>=ranks[1]&&ranks.every((r,i)=>r===i+1||(i>0&&r===ranks[i-1])))winners.add(`${a.car}-${b.car}-${c.car}`);
 }
 if(!winners.size)return unknown('成立決着を確認できません');
 const payouts=new Map<string,number>();
 for(const p of result.trifecta){
  if(!winners.has(p.combination)||!Number.isSafeInteger(p.yen)||p.yen<=0||(payouts.has(p.combination)&&payouts.get(p.combination)!==p.yen))return unknown('払戻と決着が一致しません');
  payouts.set(p.combination,p.yen);
 }
 const withdrawn=new Set(result.finishes.filter(f=>/^(欠|欠場|欠車)$/.test(f.status)).map(f=>f.car));
 const refunded=keys.filter(k=>k.split('-').some(car=>withdrawn.has(Number(car)))),refund=refunded.length*100;
 const winning=keys.filter(k=>winners.has(k)&&!refunded.includes(k));
 if(winning.some(k=>!payouts.has(k)))return {...base,status:'payout-missing',refund,hit:true,message:'的中・払戻額待ち'};
 const payout=winning.reduce((sum,k)=>sum+payouts.get(k)!,0);
 if(!Number.isSafeInteger(payout+refund))return unknown('払戻額を確認できません');
 return {...base,status:'settled',payout,refund,net:payout+refund-base.stake,hit:winning.length>0,message:winning.length?'的中':refund===base.stake?'全組返還':refund?'不的中・一部返還':'不的中'};
}

export function aggregateDayBalance(races:Race[],rows:Record<string,DayBalanceRow>,date:string,track:string){
 const unique=[...new Map(races.filter(r=>r.date===date&&r.track===track).map(r=>[r.id,r])).values()];
 const selected=unique.map(r=>{const row=rows[r.id];return row?.date===date&&row.track===track&&row.raceId===r.id?row:waitingDayBalance(r);});
 const settled=selected.filter(r=>r.status==='settled'||r.status==='cancelled');
 const stake=settled.reduce((n,r)=>n+r.stake!,0),payout=settled.reduce((n,r)=>n+r.payout!,0),refund=settled.reduce((n,r)=>n+r.refund!,0);
 const pending=selected.filter(r=>!['settled','cancelled','skip'].includes(r.status));
 return {rows:selected,total:unique.length,settled:settled.length,played:settled.filter(r=>r.status==='settled').length,cancelled:settled.filter(r=>r.status==='cancelled').length,skipped:selected.filter(r=>r.status==='skip').length,pending:pending.length,unresolved:pending.filter(r=>r.status==='unknown'||r.status==='payout-missing').length,loading:pending.filter(r=>r.status==='loading').length,stake,payout,refund,returned:payout+refund,net:payout+refund-stake,roi:stake>0?100*(payout+refund)/stake:null,hits:selected.filter(r=>r.hit).length,pendingStake:pending.reduce((n,r)=>n+(r.stake??0),0),complete:pending.length===0&&unique.length>0};
}
