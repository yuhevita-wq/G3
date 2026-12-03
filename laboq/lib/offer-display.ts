import {BET_KINDS,type BetKind} from './seven-markets.ts';
import type {TheoreticalRow} from './theoretical-offers.ts';
export function groupOfferRows(rows:readonly TheoreticalRow[]){
 return BET_KINDS.flatMap(kind=>{const matches=rows.filter(row=>row.kind===kind).slice().sort((a,b)=>(a.profitLow===null&&b.profitLow!==null?1:a.profitLow!==null&&b.profitLow===null?-1:(b.profitLow??0)-(a.profitLow??0))||a.key.localeCompare(b.key,undefined,{numeric:true}));
  if(!matches.length)return [];return [{kind:kind as BetKind,rows:matches,points:matches.length,stake:matches.length*100,profit:matches.every(r=>r.profitLow!==null)?matches.reduce((s,r)=>s+r.profitLow!,0):null}];});
}
