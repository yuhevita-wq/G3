import type {Race} from '../bank.ts';
import {BET_KINDS,type MarketPayout,type SevenResult} from '../seven-markets.ts';
import {evaluateWideResult} from './official.ts';
import type {VenueRace} from './streak.ts';

export const WIDE_VIRTUAL_STAKE=1000;

export function evaluateWideVenue(races:Race[],plans:Record<string,string[]>|null,venue:VenueRace[]){
 const officials=new Map(venue.map(row=>[row.race.id,row.result]));
 let stake=0,payout=0,settled=0,pending=0,graded=0,hits=0;
 const rows=[...races].sort((a,b)=>a.no-b.no).map(race=>{
  const pairs=plans?.[race.id]??[];
  const tickets=pairs.map(pair=>({pair,stake:WIDE_VIRTUAL_STAKE}));
  const result=tickets.length?evaluateWideResult(officials.get(race.id)??null,race.id,tickets):null;
  if(result?.payout!=null){
   stake+=result.stake;payout+=result.payout;settled++;
   if(result.rows.some(ticket=>ticket.outcome!=='refunded')){
    graded++;
    if(result.rows.some(ticket=>ticket.outcome==='hit'))hits++;
   }
  }else if(result){
   pending++;
  }
  const missed=!!result&&result.rows.some(ticket=>ticket.outcome==='miss')&&
   result.rows.every(ticket=>ticket.outcome==='miss'||ticket.outcome==='refunded');
  return {id:race.id,pairs,result,missed};
 });
 return {rows,stake,payout,settled,pending,graded,hits};
}

export type ArchivedWide=Record<string,{payout:Record<string,number>;ranks:Record<number,number>}>;

export function archivedWideResult(race:Race,archive:ArchivedWide):SevenResult|null{
 const row=archive[race.id];
 if(!row||!race.entries?.length)return null;
 const unavailable:MarketPayout={status:'unavailable',payouts:[],refundCars:[],refundFrames:[],allRefund:false};
 const markets=Object.fromEntries(BET_KINDS.map(kind=>[kind,unavailable])) as SevenResult['markets'];
 markets.wide={...unavailable,status:'confirmed',payouts:Object.entries(row.payout).map(([key,yen])=>({key,yen}))};
 return {raceId:race.id,status:'confirmed',source:'保存済みワイド払戻',fetchedAt:'',
  finishes:race.entries.map(entry=>({car:entry.car,name:entry.name,rank:row.ranks[entry.car]??null,status:''})),markets};
}
