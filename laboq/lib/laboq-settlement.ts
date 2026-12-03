import {racePurchaseStatus,type RacePurchaseStatus} from './race-purchase-status.ts';
import {settleDayBalance,waitingDayBalance,type DayBalanceRow} from './venue-day-balance.ts';
import {laboqSelectionKey,type LaboqMode,type LaboqPurchaseStatus} from './laboq-reference.ts';
import type {SourceId} from './independent-reference.ts';
import type {ConditionId} from './unified-reference.ts';

// Reuse the existing identity, dead-heat, cancellation and refund checks.
// Public payouts are per 100 yen; scale only after that settlement is valid.
export function laboqPurchaseSnapshot(input:Parameters<typeof racePurchaseStatus>[0]&{sClass:NonNullable<Parameters<typeof racePurchaseStatus>[0]['sClass']>},view:{mode:LaboqMode;conditionId:ConditionId;sourceId:SourceId;unit:string;modelVersion?:string}|{selectionKey:string;unit:string}):LaboqPurchaseStatus{
 const snapshot:RacePurchaseStatus=racePurchaseStatus(input);
 const race=input.sClass.race,unit=Number(view.unit),scale=unit/100;
 let settlement:DayBalanceRow=input.pending?waitingDayBalance(race):settleDayBalance(race,input.entries,input.tickets,input.raceResult??null);
 const valid=Number.isSafeInteger(unit)&&unit>=100&&unit%100===0;
 const money=['stake','payout','refund','net'] as const;
 if(!valid||money.some(key=>settlement[key]!==null&&!Number.isSafeInteger(settlement[key]!*scale))){
  settlement={...settlement,status:'unknown',stake:null,payout:null,refund:null,net:null,hit:false,message:'100円単位の試算金額を確認してください'};
 }else settlement={...settlement,...Object.fromEntries(money.map(key=>[key,settlement[key]===null?null:settlement[key]!*scale]))};
 if(!input.pending&&!input.tickets.length){snapshot.message='0点・見送り';snapshot.hit={status:'unknown',tickets:[],fetchedAt:input.raceResult?.fetchedAt??null};}
 return {...snapshot,selectionKey:'selectionKey'in view?view.selectionKey:laboqSelectionKey(view.mode,view.conditionId,view.sourceId,view.unit,view.modelVersion),settlement};
}
