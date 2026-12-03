import data from './price-purchase-rule-data.json' with {type:'json'};
import {combinedOdds} from './combined-odds.ts';
import {sameOddsRoster,type RaceOdds} from './race-odds.ts';
import type {Entry,Race} from './bank.ts';
import {mergeReference,type Ticket} from './reference-tickets.ts';
export const PRICE_PURCHASE_EVIDENCE=data;
export function trimLowPayouts(tickets:Ticket[],odds:Record<string,number>){
 const original=mergeReference([{tickets}]);let selected=[...original];
 if(original.some(t=>!Number.isFinite(odds[t.join('-')])||odds[t.join('-')]<1))throw Error('全組番の有効な価格が必要です');
 while(selected.length){
  const lowest=Math.min(...selected.map(t=>odds[t.join('-')]));
  if(lowest>=selected.length)break;
  // Equal prices are treated together; car numbers never break a price tie.
  selected=selected.filter(t=>odds[t.join('-')]>lowest);
 }
 const keep=new Set(selected.map(t=>t.join('-')));
 return {selectedTickets:selected,removedTickets:original.filter(t=>!keep.has(t.join('-')))};
}
export function pricePurchaseDecision(input:{race:Race;entries:Entry[];tickets:Ticket[];market:RaceOdds|null;model:string;start:string;standard:boolean;pending:boolean;unit:number}){
 const {race,entries,tickets,market}=input;
 const known=!!market&&market.status!=='unavailable'&&sameOddsRoster(market,race.id,entries);
 const odds=known?market.odds:{};
 const originalAggregate=combinedOdds(tickets,odds,input.unit);
 const reason=input.pending?'出走表・並びを確認中です。':input.model!==data.rule.model?'この予想版は未照合です。':!input.standard||input.start!==data.rule.start?'標準中心案以外の集合は未照合です。':!tickets.length?'標準中心案の買い目がありません。':!originalAggregate.unitValid?'試算金額を100円単位で指定してください。':originalAggregate.status==='invalid'?'組番を確認できません。':null;
 const pending={aggregate:originalAggregate,originalAggregate,selectedTickets:[] as Ticket[],removedTickets:[] as Ticket[],confirmed:known&&market.confirmed};
 if(reason)return {...pending,status:'unassessed' as const,reason};
 if(!known||originalAggregate.status!=='ready')return {...pending,status:'waiting' as const,reason:'全組番の価格を取得するまで整理を保留します。元の予想を除外しません。'};
 const trimmed=trimLowPayouts(tickets,odds),aggregate=combinedOdds(trimmed.selectedTickets,odds,input.unit);
 return {status:trimmed.selectedTickets.length?'ready' as const:'empty' as const,...trimmed,aggregate,originalAggregate,confirmed:market.confirmed,reason:trimmed.removedTickets.length?'表示価格では購入総額に届かない最安の組番だけを外し、残りの費用を再計算しました。':'元の買い目をすべて残しています。価格帯やオッズ上限では除外しません。'};
}
