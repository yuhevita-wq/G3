import {AXIS_CATALOG,scopeForAxis,type AxisId} from './axis-catalog.ts';
import {withAxisContext} from './axis-context.ts';
import {riderMarks,type MarkInput} from './marks.ts';
import type {Race} from './bank.ts';
import type {EvidenceAxis} from './independent-reference.ts';
import {ticketKey,type BetKind,type SevenMarkets,type VehicleTicket} from './seven-markets.ts';

export const V9_VERSION='LABOQ_V9_SIGNAL_MARKET_RESEARCH_V2';
export const V9_AXES=['length','interval','field','meetingDay','divisions'] as const;
export const V9_MARKS=['◎','○','▲','△'] as const;
export const V9_AXIS_NAMES=Object.fromEntries(V9_AXES.map(id=>[id,AXIS_CATALOG.find(a=>a.id===id)!.name])) as Record<typeof V9_AXES[number],string>;
export type V9Signal={id:number;axis:typeof V9_AXES[number];mark:string;car:number;mask:number;label:string};
export type AbilityCandidate={feature:string;mask:number;signals:V9Signal[];cars:number[];relation:'same_rider'|'different_riders'|'overlap';lineRelation:'same'|'separate'|'unknown';kind:BetKind|null;key:string|null;ability:string;nullProbability:number;field:number};
export type AbilityEstimate={n:number;hits:number;p:number;lower:number;calibrationN:number;calibrationHits:number;calibratedLower:number};
export function v9Evidence(inputs:MarkInput[],race:Race,tracks:string[],types:string[],mask=31):EvidenceAxis[]{
 const contextual=withAxisContext(inputs,race);
 return V9_AXES.filter((_,i)=>mask&(1<<i)).map(axis=>({id:axis,name:V9_AXIS_NAMES[axis],rows:riderMarks(inputs,contextual,tracks,types,'2025-01-01',false,scopeForAxis(axis as AxisId),false).map(r=>({entry:r.entry,mark:r.mark,starts:r.selected?.starts??0,first:r.selected?.first??0,second:r.selected?.second??0,third:r.selected?.third??0,available:r.score!==null}))}));
}
export function signalsFromEvidence(axes:EvidenceAxis[],mask=31):V9Signal[]{
 return V9_AXES.flatMap((axis,i)=>!(mask&(1<<i))?[]:V9_MARKS.flatMap((mark,j)=>{const matches=axes.find(a=>a.id===axis)?.rows.filter(r=>r.mark===mark&&r.available&&r.starts>0&&!r.entry.absent)??[];return matches.length===1?[{id:i*4+j,axis,mark,car:matches[0].entry.car,mask:1<<i,label:V9_AXIS_NAMES[axis]+mark}]:[];}));
}
export function wilsonLower(hits:number,n:number,z=1.96){if(!n)return 0;const p=hits/n,d=1+z*z/n;return Math.max(0,(p+z*z/(2*n)-z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n)))/d);}
function lineRelation(cars:number[],lines:number[][]|null):AbilityCandidate['lineRelation']{
 if(!lines?.length||cars.some(c=>!lines.some(l=>l.includes(c))))return 'unknown';return lines.some(l=>cars.every(c=>l.includes(c)))?'same':'separate';
}
const perms3=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
// This engine starts with item-specific signals and observable finish events.
// No V8 trifecta formation, market price, or result enters candidate generation.
export function abilityCandidates(axes:EvidenceAxis[],entries:{car:number;absent?:boolean}[],lines:number[][]|null,frames:Record<number,number>={},mask=31):AbilityCandidate[]{
 const signals=signalsFromEvidence(axes,mask),n=entries.filter(e=>!e.absent).length,out:AbilityCandidate[]=[],active=entries.filter(e=>!e.absent).map(e=>e.car);
 const emit=(ss:V9Signal[])=>{const cars=[...new Set(ss.map(s=>s.car))],relation=cars.length===1?'same_rider':cars.length===ss.length?'different_riders':'overlap',lr=lineRelation(cars,lines),pattern=ss.map(s=>cars.indexOf(s.car)).join(''),axisMask=ss.reduce((v,s)=>v|s.mask,0),prefix=`${ss.map(s=>s.id).join('.')}/${pattern}/${n}/${lr}`;
  const add=(kind:BetKind|null,indices:number[],ability:string,base:number)=>{const chosen=indices.map(i=>cars[i]),values=kind?.startsWith('frame')?chosen.map(c=>frames[c]):chosen;if(kind?.startsWith('frame')&&values.some(v=>!v))return;const key=kind?ticketKey(kind,values):null;
   if(kind&&!key)return;out.push({feature:`${prefix}/${kind??'rider'}/${indices.join('')}/${ability}`,mask:axisMask,signals:ss,cars:chosen,relation,lineRelation:lr,kind,key,ability,nullProbability:base,field:n});};
  if(cars.length===1){for(const [ability,base]of [['1着',1/n],['2着',1/n],['3着',1/n],['2着以内',2/n],['3着以内',3/n]] as const)add(null,[0],ability,base);}
  else if(cars.length===2){const base=1/(n*(n-1));for(const ij of [[0,1],[1,0]])add('exacta',ij,'1→2着',base);add('quinella',[0,1],'上位2人・順不同',2*base);add('wide',[0,1],'2人とも3着以内',6*base);
   if(cars.every(c=>frames[c])){const frameSizes=cars.map(c=>active.filter(a=>frames[a]===frames[c]).length),same=frames[cars[0]]===frames[cars[1]],fb=(same?frameSizes[0]*(frameSizes[0]-1):frameSizes[0]*frameSizes[1])*base;for(const ij of [[0,1],[1,0]])add('frameExacta',ij,'枠の1→2着',fb);add('frameQuinella',[0,1],'枠の上位2枠・順不同',same?fb:2*fb);}
  }else{const base=1/(n*(n-1)*(n-2));for(const perm of perms3)add('trifecta',perm,'1→2→3着',base);add('trio',[0,1,2],'3人とも3着以内',6*base);}
 };
 // Single signals provide matched marginal controls; pairs and triples are
 // regenerated inside every retained-axis subset. Missing symbols stay absent.
 for(let a=0;a<signals.length;a++){emit([signals[a]]);for(let b=a+1;b<signals.length;b++){emit([signals[a],signals[b]]);for(let c=b+1;c<signals.length;c++)emit([signals[a],signals[b],signals[c]]);}}
 return out;
}
export function candidateWon(c:AbilityCandidate,podium:number[],frames:Record<number,number>={}):boolean{
 if(!c.kind){const rank=podium.indexOf(c.cars[0])+1;return c.ability==='1着'?rank===1:c.ability==='2着'?rank===2:c.ability==='3着'?rank===3:c.ability==='2着以内'?rank>0&&rank<=2:rank>0;}
 if(c.kind==='wide')return c.cars.every(car=>podium.includes(car));
 const values=c.kind.startsWith('frame')?podium.slice(0,2).map(car=>frames[car]):podium.slice(0,c.kind==='trifecta'||c.kind==='trio'?3:2);return !!values.every(Boolean)&&ticketKey(c.kind,values)===c.key;
}
export function priceAbility(c:AbilityCandidate,estimate:AbilityEstimate|undefined,book:SevenMarkets|null){
 const market=c.kind?book?.markets[c.kind]:null,quote=c.key?market?.quotes[c.key]:null;
 const supported=!!estimate&&estimate.n>=200&&estimate.hits>=10&&estimate.calibrationN>=50;
 const lower=supported?Math.min(estimate!.lower,estimate!.calibratedLower):null;
 return {candidate:c,estimate:estimate??null,quote:quote??null,supported,lower,conservativeReturn:lower!==null&&quote?lower*quote.low:null,priceStatus:!quote?'オッズ未取得':market?.phase==='final'?'確定オッズ・事後研究用':market?.phase==='pre_race'?'発走前取得':'取得時刻未確認'};
}
export function v9Decision(axes:EvidenceAxis[],book:SevenMarkets|null){
 const reasons=['全7券種で購入価値が未知期間に再現した採用ルールがまだありません'];
 reasons.push('価格で選別した後の確率に較正の崩れが確認されています');
 if(!book||!Object.values(book.markets).some(m=>Object.keys(m.quotes).length))reasons.push('全券種オッズが未取得です');
 return {version:V9_VERSION,mask:31,axes:axes.map(a=>a.id),status:'skip' as const,reasons,tickets:[] as VehicleTicket[],unit:100,stake:0,validation:'research_only' as const};
}
