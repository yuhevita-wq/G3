import type {Entry,Race} from './bank.ts';
import {purchaseDecision,type SClassDecision} from './s-class-purchase.ts';
import type {Ticket} from './reference-tickets.ts';
import {combinedOdds} from './combined-odds.ts';
import {assessPurchase} from './purchase-assessment.ts';
import {sameOddsRoster,type RaceOdds} from './race-odds.ts';
import {matchingResultTickets,type RaceResult} from './race-result.ts';

export type RaceHitStatus={status:'hit'|'miss'|'pending'|'cancelled'|'unknown';tickets:string[];fetchedAt:string|null};

export function raceHitLabel(value?:RaceHitStatus|null){
 return value?.status==='hit'?'✓ 的中':value?.status==='miss'?'不的中':value?.status==='cancelled'?'中止・不成立':value?.status==='pending'?'結果待ち':'結果未確認';
}

// Result comparison happens after ticket generation and is independent of prices.
export function raceHitStatus(result:RaceResult|null,raceId:string,entries:Entry[],tickets:Ticket[],pending=false):RaceHitStatus{
 const unknown:RaceHitStatus={status:'unknown',tickets:[],fetchedAt:null};
 if(pending)return {...unknown,status:'pending'};
 if(!result||result.raceId!==raceId)return unknown;
 if(result.status!=='confirmed')return {...unknown,status:result.status,fetchedAt:result.fetchedAt};
 const normalize=(name:string)=>name.replace(/\s/g,'').normalize('NFKC');
 const cars=result.finishes.map(f=>f.car);
 if(new Set(cars).size!==cars.length||entries.some(e=>!e.absent&&!cars.includes(e.car))||result.finishes.some(f=>!entries.some(e=>e.car===f.car&&normalize(e.name)===normalize(f.name))))return unknown;
 const places=[1,2,3].map(rank=>result.finishes.filter(f=>f.rank===rank));
 if(!result.trifecta.length&&!places.every(p=>p.length===1))return {...unknown,fetchedAt:result.fetchedAt};
 const hits=matchingResultTickets(result,raceId,tickets);
 return {status:hits.length?'hit':'miss',tickets:hits,fetchedAt:result.fetchedAt};
}

export type RacePurchaseStatus={
 raceId:string;start:string;status:'all-positive'|'mixed'|'nonpositive'|'pending'|'unsupported'|'error';
 synthetic:number|null;points:number;fetchedAt:string|null;confirmed:boolean;
 basis:'primary'|'selection';message:string;
 hit?:RaceHitStatus;
 sClass?:SClassDecision;
};

// Both the panel and selector use this equal-stake set, without a price-band gate.
export function racePurchaseStatus({raceId,start,entries,tickets,market,raceResult=null,pending=false,basis='primary',unit=100,sClass}:{raceId:string;start:string;entries:Entry[];tickets:Ticket[];market:RaceOdds|null;raceResult?:RaceResult|null;pending?:boolean;basis?:RacePurchaseStatus['basis'];unit?:number;sClass?:{race:Race;model:string;standard:boolean;now?:number}}):RacePurchaseStatus{
 const prices=sameOddsRoster(market,raceId,entries)?market:null;
 const aggregate=combinedOdds(tickets,prices?.odds??{},unit);
 const assessment=assessPurchase(entries,tickets,aggregate,pending);
 const status=assessment?.status??'unsupported';
 const message=status==='all-positive'?'的中時は全組プラス':status==='mixed'?assessment!.condition:status==='nonpositive'?'的中しても利益目なし':status==='unsupported'?'対象外':pending?'確認中':prices?.status==='unavailable'?'未公開':!tickets.length?'買い目なし':'情報待ち';
 return {raceId,start,status,synthetic:aggregate.synthetic,points:aggregate.count,fetchedAt:prices?.fetchedAt??null,confirmed:prices?.confirmed??false,basis,message,hit:raceHitStatus(raceResult,raceId,entries,tickets,pending),...(sClass?{sClass:purchaseDecision({...sClass,start,entries,tickets,market:prices,pending,unit})}:{})};
}

export function racePurchaseLabel(value:RacePurchaseStatus|null){
 if(!value)return '確認中';
 return value.status==='all-positive'?'的中時＋':value.status==='mixed'?(value.message.includes('赤字')?'赤字目あり':'収支ゼロ目あり'):value.status==='nonpositive'?'利益目なし':value.status==='error'?'未確認':value.status==='unsupported'?'対象外':value.message;
}
