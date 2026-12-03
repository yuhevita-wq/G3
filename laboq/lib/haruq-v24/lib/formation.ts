import {summarize,type Race,type History,type Entry} from './bank.ts';
import type {Market} from './race-details';
export type Axis='track'|'type'|'day';
export type Weights=Record<Axis,number>;
export type RiderInput={entry:Entry;history:History[];matched:boolean};
export type RiderBalance={entry:Entry;axes:Record<Axis,ReturnType<typeof summarize>>;rates:[number,number,number]|null;available:Axis[];top3:number|null;enabledAxes:Axis[]};
export type Block={fields:[number[],number[],number[]];reason:string};
export type MembershipEvidence={axis:Axis;threshold:number;members:number[];riders:{car:number;starts:number;hits:number;rate:number|null;lower:number;upper:number}[]};
export type Shape={family:string;origin:string;blocks:Block[];tickets:number[][];points:number;budgetLimit:number;evidence:MembershipEvidence[];contenders:number[];prices:{complete:boolean;composite:number|null;minReturn:number|null}};
export const VERSION='BALANCE_FORMATION_V2';
const axes:Axis[]=['track','type','day'];
const scopes={track:{track:true,type:false,day:false},type:{track:false,type:true,day:false},day:{track:false,type:false,day:true}};
export function balanceRiders(inputs:RiderInput[],race:Race,tracks:string[],types:string[],weights:Weights,start='2025-01-01',grade=false):RiderBalance[]{
 return inputs.map(({entry,history})=>{const a=Object.fromEntries(axes.map(k=>[k,summarize(history,race,scopes[k],tracks,types,start,grade)])) as RiderBalance['axes'];
 const available=axes.filter(k=>a[k].starts>0&&Number.isFinite(weights[k])&&weights[k]>0);const total=available.reduce((s,k)=>s+weights[k],0);
 const rates=total?[0,1,2].map(slot=>available.reduce((s,k)=>s+weights[k]*[a[k].first,a[k].second,a[k].third][slot]/a[k].starts,0)/total) as [number,number,number]:null;
 return {entry,axes:a,rates,available,top3:rates?rates.reduce((s,x)=>s+x,0):null,enabledAxes:axes.filter(k=>Number.isFinite(weights[k])&&weights[k]>0)};});
}
export function expand(fields:Block['fields']):number[][]{const out:number[][]=[];for(const a of fields[0])for(const b of fields[1])for(const c of fields[2])if(new Set([a,b,c]).size===3)out.push([a,b,c]);return out;}
export function validateLines(lines:number[][]|null|undefined,active:number[]){if(!lines?.length)return false;const flat=lines.flat();return lines.every(l=>l.length>0)&&flat.length===active.length&&new Set(flat).size===active.length&&active.every(a=>flat.includes(a));}
// A sample-comparison interval, NOT a forecast interval for the next race.
// Wilson formula: https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm
export function sampleInterval(hits:number,starts:number):[number,number]{
 if(starts<=0)return [0,1];
 if(hits<0||hits>starts||!Number.isFinite(hits)||!Number.isFinite(starts))throw Error('Invalid historical counts');
 const z=1.96,p=hits/starts,d=1+z*z/starts;
 const center=(p+z*z/(2*starts))/d;
 const half=z*Math.sqrt(p*(1-p)/starts+z*z/(4*starts*starts))/d;
 return [Math.max(0,center-half),Math.min(1,center+half)];
}
export function candidateShapes(riders:RiderBalance[],_lines:number[][]|null|undefined,maxPoints:number,market?:Market):Shape[]{
 const active=riders.filter(r=>!r.entry.absent);if(active.length<3)return [];
 const evidence:MembershipEvidence[]=[];
 for(const axis of axes){
  if(!active.some(r=>r.enabledAxes.includes(axis)))continue;
  const values=active.map(r=>{const a=r.axes[axis];const [lower,upper]=sampleInterval(a.first+a.second+a.third,a.starts);return {car:r.entry.car,starts:a.starts,hits:a.first+a.second+a.third,rate:a.starts?(a.first+a.second+a.third)/a.starts:null,lower,upper};});
  // Membership in the first three, never a destination of 1st / 2nd / 3rd.
  const threshold=[...values].sort((a,b)=>b.lower-a.lower)[2].lower;
  const members=values.filter(v=>v.upper+1e-12>=threshold).map(v=>v.car).sort((a,b)=>a-b);
  evidence.push({axis,threshold,members,riders:values});
 }
 if(!evidence.length)return [];
 // Preserve disagreement between axes instead of selecting whichever produces fewer tickets.
 const contenders=[...new Set(evidence.flatMap(e=>e.members))].sort((a,b)=>a-b);
 const fields:Block['fields']=[contenders,contenders,contenders];
 const tickets=expand(fields).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);
 if(!tickets.length)return [];
 const values=tickets.map(t=>market?.odds[t.join('-')]);const complete=values.every(v=>Number.isFinite(v)&&v!>1);
 const prices={complete,composite:complete?1/(values as number[]).reduce((s,v)=>s+1/v,0):null,minReturn:complete?Math.min(...values as number[])/tickets.length:null};
 return [{family:'候補内の全着順を残す',origin:'3軸の不確実性を統合',blocks:[{fields,reason:'入着候補と着順の確定を分け、候補のすべての順序を残す'}],tickets,points:tickets.length,budgetLimit:maxPoints,evidence,contenders,prices}];
}
export function purchaseDecision(candidates:Shape[],race:Race,now=Date.now(),minComposite=3,avoidLoss=false){
 const market=race.market;const primary=candidates[0]||null;
 if(!primary)return {decision:'見送り',reason:'候補を構成できる実績がありません',selected:null as Shape|null};
 if(primary.points>primary.budgetLimit)return {decision:'見送り',reason:`順序を残すには${primary.points}点必要で、上限${primary.budgetLimit}点を超えます。固定や点の削除で縮めません`,selected:primary};
 if(!market?.deadline||!market.observedAt||!Number.isFinite(Date.parse(market.deadline))||!Number.isFinite(Date.parse(market.observedAt)))return {decision:'見送り',reason:'購入前オッズ・締切時刻を確認できないため、候補のみ表示',selected:primary};
 if(Date.parse(market.deadline)<=now)return {decision:'見送り',reason:'締切後です。過去レースの候補として表示',selected:primary};
 if(Date.parse(market.observedAt)>=Date.parse(market.deadline)||Date.parse(market.observedAt)>Date.parse(market.fetchedAt)||Date.parse(market.fetchedAt)>now)return {decision:'見送り',reason:'購入前オッズの観測日時が不整合です',selected:primary};
 const active=(race.entries||[]).filter(e=>!e.absent).map(e=>e.car);
 if(active.length<3||active.some(a=>active.some(b=>b!==a&&active.some(c=>c!==a&&c!==b&&!(market.odds[`${a}-${b}-${c}`]>1)))))return {decision:'見送り',reason:'全3連単の購入前価格を確認できないため、候補のみ表示',selected:primary};
 const eligible=candidates.filter(c=>c.prices.complete&&c.prices.composite!>=minComposite&&(!avoidLoss||c.prices.minReturn!>=1));
 if(!eligible.length)return {decision:'見送り',reason:`全点価格が確認でき、合成${minComposite}倍以上${avoidLoss?'・均等購入のトリガミなし':''}を満たす形がありません`,selected:primary};
 return {decision:'採用',reason:'候補の全順序を残した形が、点数・価格条件を通過',selected:eligible[0]};
}
export function notation(block:Block){return block.fields.map(f=>f.join('')).join(' → ');}
