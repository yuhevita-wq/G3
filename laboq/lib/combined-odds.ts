import type {Ticket} from './reference-tickets.ts';

export function combinedOdds(tickets:Ticket[],odds:Record<string,number>,unit=100){
 const keys=[...new Set(tickets.map(t=>t.join('-')))];
 const invalid=keys.filter(k=>!/^([1-9])-([1-9])-([1-9])$/.test(k)||new Set(k.split('-')).size!==3);
 const missing=keys.filter(k=>!Number.isFinite(odds[k])||odds[k]<1);
 const count=keys.length;
 const status=!count?'empty':invalid.length?'invalid':missing.length?'incomplete':'ready';
 const values=status==='ready'?keys.map(k=>odds[k]):[];
 const synthetic=values.length?1/values.reduce((sum,value)=>sum+1/value,0):null;
 const unitValid=Number.isSafeInteger(unit)&&unit>=100&&unit%100===0&&Number.isSafeInteger(unit*count)&&values.every(value=>Number.isSafeInteger(Math.round(value*unit)));
 const total=unitValid&&count?unit*count:null;
 const equal=values.length&&total!==null?{
  unit,total,
  minPayout:Math.round(unit*Math.min(...values)),maxPayout:Math.round(unit*Math.max(...values)),
  minMultiple:Math.min(...values)/count,maxMultiple:Math.max(...values)/count,
  minNet:Math.round(unit*Math.min(...values))-total,maxNet:Math.round(unit*Math.max(...values))-total,
 }:null;
 return {status,count,priced:count-missing.length,missing,invalid,synthetic,unitValid,total,equal};
}
