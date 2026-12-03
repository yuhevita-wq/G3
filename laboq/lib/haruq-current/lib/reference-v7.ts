import {compositeReference as legacy,referenceEvidence,type EvidenceAxis} from './composite-reference.ts';
import {expandReference,type ReferencePattern} from './reference-tickets.ts';
import type {Entry} from './bank.ts';
import {AXIS_PRIORITY,markPriority,referenceConfidence} from './reference-confidence.ts';
import {restorePairThirds} from './reference-third.ts';
export {referenceEvidence,AXIS_PRIORITY,markPriority};
export type {EvidenceAxis} from './composite-reference.ts';
export const REFERENCE_VERSION='COMPOSITE_REFERENCE_V7_1';
const upper=(s:string)=>s==='◎'||s==='○',placed=(s:string)=>s==='▲'||s==='△';
export function compositeReference(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null){
 const active=entries.filter(e=>!e.absent).map(e=>e.car),isValid=(a:EvidenceAxis)=>a.rows.some(r=>active.includes(r.entry.car)&&r.available&&r.starts>0);
 const primary=axes.filter(a=>(a.id==='type'||a.id==='role')&&isValid(a));
 let generation=primary,base=legacy(generation,entries,lines),fallback='';
 if(!base.canCompose){generation=axes.filter(a=>a.id!=='track'&&isValid(a));base=legacy(generation,entries,lines);if(base.canCompose)fallback='種別・役割だけでは組めないため、同周長の補助評価を組み合わせています。';}
 if(!base.canCompose){generation=axes.filter(isValid);base=legacy(generation,entries,lines);if(base.canCompose)fallback='主軸・周長の資料だけでは組めないため、同バンクも使った低自信度の暫定案です。';}
 const headSourceIds=generation.map(a=>a.id);
 const primarySymbols=(id:string,symbols:(s:string)=>boolean)=>axes.find(a=>a.id===id)?.rows.filter(r=>active.includes(r.entry.car)&&r.available&&r.starts>0&&symbols(r.mark)).map(r=>r.entry.car)??[];
 const typePair=primarySymbols('type',upper),rolePair=primarySymbols('role',upper);
 const agreement=typePair.length===2&&rolePair.length===2&&typePair.every(c=>rolePair.includes(c));
 const proposed:ReferencePattern[]=[];
 if(agreement){
  const third=[...new Set([...primarySymbols('type',placed),...primarySymbols('role',placed)])].filter(c=>!typePair.includes(c)).sort((a,b)=>a-b);
  const fields:[number[],number[],number[]]=[[...typePair].sort((a,b)=>a-b),[...typePair].sort((a,b)=>a-b),third],tickets=expandReference(fields);
  if(tickets.length)proposed.push({id:'primary-agreement-pair',category:'中心案',title:`種別・役割が一致する${fields[0].join('・')}番の折り返し`,fields,tickets,points:tickets.length,reason:'同レース種別と今回のライン役割で、◎・○の2人が一致。順位を固定せず1・2着を折り返し、両項目の▲・△を3着候補にします。1月の観測から採用した形で、将来の的中や利益を保証するものではありません。'});
 }
 if(!agreement&&typePair.length===2&&rolePair.length===2){
  for(const id of ['type','role']){
   const pair=primarySymbols(id,upper).sort((a,b)=>a-b),third=primarySymbols(id,placed).filter(c=>!pair.includes(c)).sort((a,b)=>a-b);
   const fields:[number[],number[],number[]]=[pair,pair,third],tickets=expandReference(fields);if(!tickets.length)continue;
   const name=id==='type'?'同レース種別':'同ライン役割';
   proposed.push({id:`primary-${id}-pair`,category:'中心案',title:`${name}が支持する${pair.join('・')}番の折り返し`,fields,tickets,points:tickets.length,reason:`種別と役割で上位の組が異なるため、${name}の◎・○を1・2着で折り返し、この項目の▲・△を3着とする別案です。両案をまとめて買う指示ではありません。`});
  }
 }
 const replaceMain=proposed.length>0;
 for(const p of base.patterns){if(replaceMain&&p.category==='中心案')continue;proposed.push(p);}
 const covered=new Set<string>();const original=proposed.filter(p=>{if(p.tickets.every(t=>covered.has(t.join('-'))))return false;p.tickets.forEach(t=>covered.add(t.join('-')));return true;});
 const primaryBase=legacy(axes,entries,lines);
 const restored=restorePairThirds(original,primaryBase.patterns);
 const thirdSourceIds=restored.length?axes.filter(isValid).map(a=>a.id):[];
 const sourceIds=[...new Set([...headSourceIds,...thirdSourceIds])];
 const patterns=[...original.map(p=>({...p,confidence:referenceConfidence(p,axes,active,base.lineReady,headSourceIds)})),...restored.map(p=>({...p,confidence:referenceConfidence(p,axes,active,base.lineReady,thirdSourceIds)}))];
 const heads=replaceMain?[...new Set(patterns.filter(p=>p.category==='中心案').flatMap(p=>p.fields[0]))].sort((a,b)=>a-b):base.heads;
 const originalPlaces=replaceMain?patterns.filter(p=>p.category==='中心案').flatMap(p=>p.fields[2]):base.places;
 const places=[...new Set([...originalPlaces,...restored.flatMap(p=>p.fields[2])])].sort((a,b)=>a-b);
 const summaries=primaryBase.summaries.map(s=>{const current=base.summaries.find(x=>x.entry.car===s.entry.car);const priority=markPriority(axes,s.entry.car);return {...s,upperGroup:current?.upperGroup??'none',placeGroup:current?.placeGroup??'none',upperProfile:priority.label,placeProfile:current?.placeProfile??s.placeProfile,selection:heads.includes(s.entry.car)?'頭候補':places.includes(s.entry.car)?'2・3着相手':current?.selection??'今回は保留',priority};});
 const confidence=patterns.filter(p=>p.category==='中心案').map(p=>p.confidence).sort((a,b)=>b.score-a.score)[0]??null;
 const notices=axes.filter(a=>!isValid(a)).map(a=>`${a.name}は実績不足です。使えるほかの項目から組める場合は買い目を表示します。`);
 if(fallback)notices.push(fallback);
 const bankOnly=summaries.filter(s=>s.priority.tier===7).map(s=>s.entry.car);
 if(bankOnly.length&&!headSourceIds.includes('track'))notices.push(`同バンクだけに印がある${bankOnly.join('・')}番は参考評価です。1・2着の組を増やす根拠にはせず、既存の組への3着補完が成立する場合だけ採用します。`);
 const hasAgreement=patterns.some(p=>p.id==='primary-agreement-pair');
 return {...base,heads,places,rivals:heads,chosen:[...new Set([...heads,...places])],version:REFERENCE_VERSION,axes,coverage:primaryBase.coverage.map(c=>({...c,used:sourceIds.includes(c.id),priority:AXIS_PRIORITY[c.id]??'補助'})),summaries,patterns,canCompose:patterns.length>0,confidence,agreement:hasAgreement,bankOnly,sourceIds,headSourceIds,thirdSourceIds,notices,usable:sourceIds,singleAxisName:sourceIds.length===1?generation[0]?.name:null,decision:hasAgreement?'種別・役割が同じ上位2人を支持するため、その2人の折り返しを中心にします。頭固定にはしません。':replaceMain?'種別と役割が異なる組を支持しているため、各項目の折り返しを別案として比較します。':base.decision,mode:hasAgreement?'種別・役割の一致折り返し':replaceMain?'主軸別の折り返し':base.mode,placeDecision:'3着は主軸の相手印に加え、項目をまたぐ印の質・ラインで同じ1・2着の組に根拠がある候補を補完します。補完は別案に表示し、1・2着の組は増やしません。'};
}
