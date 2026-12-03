import {BET_KINDS,BET_LABELS,settleVehicleTickets,type BetKind,type SevenResult} from './seven-markets.ts';
import type {TheoreticalRow} from './theoretical-offers.ts';
export type TicketOutcome={status:'hit'|'miss'|'refunded'|'special'|'pending'|'not_offered'|'unavailable';label:string;paid:number|null};
export function vehicleOutcome(kind:BetKind,key:string,result:SevenResult|null,raceId:string):TicketOutcome{
 if(!result||result.raceId!==raceId)return {status:'pending',label:'結果未確認',paid:null};
 const market=result.markets[kind];
 if(market.status==='not_offered')return {status:'not_offered',label:'未発売',paid:null};
 const row=settleVehicleTickets([{kind,key,unit:100}],result,raceId).rows[0];
 if(row.status==='refunded')return {status:'refunded',label:'返還',paid:row.paid};
 if(row.status==='hit')return {status:'hit',label:'的中',paid:row.paid};
 if(row.status==='unresolved')return {status:market.status==='pending'?'pending':'unavailable',label:market.status==='pending'?'未確定':'払戻未取得',paid:null};
 if(market.specialYen)return {status:'special',label:'特払',paid:row.paid};
 return {status:'miss',label:'不的中',paid:0};
}
export function summarizeVehicleOutcomes(rows:readonly Pick<TheoreticalRow,'kind'|'key'|'selected'>[],result:SevenResult|null,raceId:string){
 return BET_KINDS.map(kind=>{const candidates=rows.filter(r=>r.kind===kind),selected=candidates.filter(r=>r.selected),count=(rs:typeof candidates)=>{const outcomes=rs.map(r=>vehicleOutcome(kind,r.key,result,raceId));return {points:rs.length,hits:outcomes.filter(o=>o.status==='hit').length,misses:outcomes.filter(o=>o.status==='miss').length,refunds:outcomes.filter(o=>o.status==='refunded').length,specials:outcomes.filter(o=>o.status==='special').length,unresolved:outcomes.filter(o=>o.paid===null).length};};return {kind,label:BET_LABELS[kind],market:result?.raceId===raceId?result.markets[kind]:null,candidates:count(candidates),selected:count(selected)};});
}
