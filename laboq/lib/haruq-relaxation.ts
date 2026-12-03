import {BET_LABELS,ticketKey,exclusiveSynthetic,type BetKind,type SevenMarkets,type Quote,type VehicleTicket} from './seven-markets.ts';
import type {Entry} from './bank.ts';
import type {Ticket} from './reference-tickets.ts';
export const RELAXATION_VERSION='HARUQ_RACE_RELAXATION_V2';
export const RELAXATIONS=[
 {id:'trifecta-original',kind:'trifecta',label:'元の3連単',rule:'original',meaning:'ハルQの元買い目をそのまま維持'},
 {id:'trifecta-top2-reverse',kind:'trifecta',label:'3連単・1、2着を折り返し',rule:'reverse3',meaning:'3着を維持し、1、2着を両方向にする'},
 {id:'trifecta-permutations',kind:'trifecta',label:'3連単・3人の全順序',rule:'permute',meaning:'同じ3人の着順指定をすべて緩める'},
 {id:'trio',kind:'trio',label:'3連複',rule:'trio',meaning:'同じ3人を残し、着順指定を外す'},
 {id:'exacta-12',kind:'exacta',label:'2車単・1、2着',rule:'12',meaning:'元の1、2着を残し、3着指定を外す'},
 {id:'exacta-fold',kind:'exacta',label:'2車単・両方向',rule:'fold',meaning:'元の上位2人を残し、前後を折り返す'},
 {id:'quinella-12',kind:'quinella',label:'2車複・上位2人',rule:'12',meaning:'元の上位2人を残し、3着と前後の指定を外す'},
 {id:'quinella-all-pairs',kind:'quinella',label:'2車複・3人の全ペア',rule:'pairs',meaning:'元の3人から上位2人の組を広げる'},
 {id:'wide-12',kind:'wide',label:'ワイド・元の1、2着',rule:'12',meaning:'元の1、2着候補がともに3着以内'},
 {id:'wide-13',kind:'wide',label:'ワイド・元の1、3着',rule:'13',meaning:'元の1、3着候補がともに3着以内'},
 {id:'wide-23',kind:'wide',label:'ワイド・元の2、3着',rule:'23',meaning:'元の2、3着候補がともに3着以内'},
 {id:'wide-all-pairs',kind:'wide',label:'ワイド・3人の全ペア',rule:'pairs',meaning:'元の3人から3着以内の組を広げる'},
 {id:'frame-exacta',kind:'frameExacta',label:'2枠単',rule:'12',meaning:'元の1、2着を枠へ変換し、選手の指定を緩める'},
 {id:'frame-exacta-fold',kind:'frameExacta',label:'2枠単・両方向',rule:'fold',meaning:'元の上位2人の枠を両方向にする'},
 {id:'frame-quinella',kind:'frameQuinella',label:'2枠複',rule:'12',meaning:'元の上位2人の枠を順不同にする'},
] as const satisfies readonly {id:string;kind:BetKind;label:string;rule:string;meaning:string}[];
export type RelaxationId=typeof RELAXATIONS[number]['id'];
export type RelaxedCandidate={id:RelaxationId;kind:BetKind;label:string;meaning:string;keys:string[];points:number;stake:number;available:boolean;reason:string;quotes:Record<string,Quote>;priceFloor:number|null;synthetic:Quote|null;contexts:string[];coverageHex:string;coverageCount:number;possibleFinishes:number;sourcePoints:number};
const permutations=(t:readonly number[])=>[[t[0],t[1],t[2]],[t[0],t[2],t[1]],[t[1],t[0],t[2]],[t[1],t[2],t[0]],[t[2],t[0],t[1]],[t[2],t[1],t[0]]];
export const pointBand=(n:number)=>n<=1?'1':n===2?'2':n<=4?'3-4':n<=8?'5-8':n<=16?'9-16':'17+';
const sourceBand=(n:number)=>n<=4?'1-4':n<=8?'5-8':n<=16?'9-16':'17+';
export const coveragePriceBand=(n:number)=>n<.5?'0-.5':n<1?'.5-1':n<2?'1-2':n<4?'2-4':n<8?'4-8':'8+';
function projected(base:readonly Ticket[],rule:string){return base.flatMap(t=>rule==='original'?[t]:rule==='reverse3'?[t,[t[1],t[0],t[2]]]:rule==='permute'?permutations(t):rule==='trio'?[t]:rule==='fold'?[[t[0],t[1]],[t[1],t[0]]]:rule==='pairs'?[[t[0],t[1]],[t[0],t[2]],[t[1],t[2]]]:rule==='13'?[[t[0],t[2]]]:rule==='23'?[[t[1],t[2]]]:[[t[0],t[1]]]);}
function podiumKeys(kind:BetKind,p:number[],frames:Record<number,number>){
 if(kind==='wide')return [[p[0],p[1]],[p[0],p[2]],[p[1],p[2]]].map(t=>ticketKey(kind,t)!);
 if(kind.startsWith('frame')){const pair=p.slice(0,2).map(c=>frames[c]);return pair.every(Boolean)?[ticketKey(kind,pair)!]:[];}
 return [ticketKey(kind,p.slice(0,kind==='trifecta'||kind==='trio'?3:2))!];
}
// All POSSIBLE podiums from the roster: only a logical event-containment test.
// No observed result or payout is an input to this conversion.
export function relaxHaruqTickets(baseInput:readonly Ticket[],entries:Entry[],book:SevenMarkets,sourceId?:string):RelaxedCandidate[]{
 if(baseInput.some(t=>t.length!==3||new Set(t).size!==3||t.some(c=>!entries.some(e=>e.car===c&&!e.absent))))throw Error('元買い目と出走車番が一致しません');
 const cars=entries.filter(e=>!e.absent).map(e=>e.car),active=new Set(cars),base=[...new Map(baseInput.filter(t=>t.length===3&&new Set(t).size===3&&t.every(c=>active.has(c))).map(t=>[t.join('-'),t])).values()],podiums:number[][]=[];
 for(const a of cars)for(const b of cars)for(const c of cars)if(a!==b&&b!==c&&a!==c)podiums.push([a,b,c]);
 return RELAXATIONS.map(def=>{
  const market=book.markets[def.kind],frame=def.kind.startsWith('frame'),rows=projected(base,def.rule),missingFrame=frame&&rows.some(t=>t.some(c=>!book.frameByCar[c]));
  const keys=missingFrame?[]:[...new Set(rows.map(t=>ticketKey(def.kind,frame?t.map(c=>book.frameByCar[c]):t)).filter((x):x is string=>!!x))].sort(),points=keys.length,quotes=Object.fromEntries(keys.flatMap(k=>market?.quotes[k]?[[k,market.quotes[k]]]:[]));
  const available=!!points&&!missingFrame&&market?.status!=='not_offered'&&Object.keys(quotes).length===points,reason=!base.length?'元買い目を生成できません':market?.status==='not_offered'?'未発売':missingFrame?'枠番未取得':!points?'組番を生成できません':!available?'候補全点のオッズ未取得':'比較可能';
  const priceFloor=available?Math.min(...Object.values(quotes).map(q=>q.low))/points:null,n=cars.length;
  const prefix=`${def.id}/${n}`,price=priceFloor===null?'missing':coveragePriceBand(priceFloor),contexts=[`${prefix}/${sourceBand(base.length)}/${pointBand(points)}/${price}`,`${prefix}/${pointBand(points)}/${price}`,`${prefix}/${price}`];
  const wanted=new Set(keys);let mask=BigInt(0),count=0;for(let i=0;i<podiums.length;i++)if(podiumKeys(def.kind,podiums[i],book.frameByCar).some(k=>wanted.has(k))){mask|=BigInt(1)<<BigInt(i);count++;}
  return {id:def.id,kind:def.kind,label:def.label,meaning:def.meaning,keys,points,stake:points*100,available,reason,quotes,priceFloor,synthetic:available?exclusiveSynthetic(def.kind,Object.values(quotes)):null,contexts:sourceId?contexts.map(k=>sourceId+'|'+k):contexts,coverageHex:mask.toString(16),coverageCount:count,possibleFinishes:podiums.length,sourcePoints:base.length};
 });
}
export function relaxedVehicleTickets(c:RelaxedCandidate):VehicleTicket[]{return c.available?c.keys.map(key=>({kind:c.kind,key,unit:100,signals:[c.label]})):[];}
export function relaxationContains(broader:RelaxedCandidate,narrower:RelaxedCandidate){const a=BigInt('0x'+broader.coverageHex),b=BigInt('0x'+narrower.coverageHex);return (a&b)===b;}
