import {referenceEvidence,winInterval,type EvidenceAxis,type EvidenceRow} from './composite-reference.ts';
import {compositeReference} from './reference-v7.ts';
import {referenceConfidence} from './reference-confidence.ts';
import {restorePairThirds} from './reference-third.ts';
import {mergeReference,type ReferencePattern} from './reference-tickets.ts';
import type {MarkInput} from './marks.ts';
import type {Entry,Race} from './bank.ts';
import {calibratePlacement} from './placement-calibration.ts';
import {top3Placement} from './top3-placement.ts';

export const UNIFIED_VERSION='UNIFIED_REFERENCE_V1_2';
// Reuse the existing confidence model's 20-start boundary, not a learned cutoff.
export const CONTEXT_SAMPLE=20;
export const CONDITIONS=[
 {id:'none',label:'限定なし',grade:false,sameClass:false},
 {id:'class',label:'同じ級区分',grade:false,sameClass:true},
 {id:'grade',label:'同じ開催グレード',grade:true,sameClass:false},
 {id:'both',label:'同グレード・同級区分',grade:true,sameClass:true},
] as const;
export type ConditionId=typeof CONDITIONS[number]['id'];
export type ConditionEvidence={id:ConditionId;label:string;axes:EvidenceAxis[]};
const upper=(s:string)=>s==='◎'||s==='○';
const valid=(r:EvidenceRow)=>!r.entry.absent&&r.available&&r.starts>0;
const keys=(a:EvidenceAxis|undefined)=>a?.rows.filter(r=>valid(r)&&upper(r.mark)).map(r=>r.entry.car).sort((a,b)=>a-b)??[];
const minimum=(a:EvidenceAxis|undefined)=>{const rows=a?.rows.filter(r=>valid(r)&&upper(r.mark))??[];return rows.length>=2?Math.min(...rows.map(r=>r.starts)):0;};
const available=(a:EvidenceAxis|undefined)=>!!a?.rows.some(r=>valid(r)&&r.mark!=='—');

// The narrow sample is subtracted from its broad parent. Never compare it
// with an overlapping parent as though they were independent observations.
export function gradeEffects(broad:EvidenceAxis|undefined,narrow:EvidenceAxis|undefined){
 if(!broad||!narrow)return [];
 return narrow.rows.flatMap(row=>{
  const parent=broad.rows.find(r=>r.entry.car===row.entry.car);
  if(!parent||!valid(row)||!valid(parent)||row.starts<CONTEXT_SAMPLE||parent.starts-row.starts<CONTEXT_SAMPLE)return [];
  const otherStarts=parent.starts-row.starts;
  const metrics=[{id:'top2',name:'1・2着率',hits:row.first+row.second,parentHits:parent.first+parent.second},{id:'place',name:'2・3着率',hits:row.second+row.third,parentHits:parent.second+parent.third}];
  return metrics.flatMap(m=>{
   const other=m.parentHits-m.hits;
   if(other<0||other>otherStarts||m.hits<0||m.hits>row.starts)return [];
   const ownInterval=winInterval(m.hits,row.starts),otherInterval=winInterval(other,otherStarts);
   const direction=ownInterval[0]>otherInterval[1]?'上昇':ownInterval[1]<otherInterval[0]?'低下':null;
   return direction?[{car:row.entry.car,metric:m.id,name:m.name,direction,starts:row.starts,otherStarts,ownInterval,otherInterval}]:[];
  });
 });
}

export function integrateConditionEvidence(conditions:ConditionEvidence[],entries:Entry[],lines:number[][]|null,options:{includeTop3?:boolean}={}){
 const source=(id:ConditionId,axisId:string)=>conditions.find(c=>c.id===id)?.axes.find(a=>a.id===axisId);
 const axisIds=[...new Set(conditions.flatMap(c=>c.axes.map(a=>a.id)))];
 const choices=axisIds.map(id=>{
  const cls=source('class',id),all=source('none',id);
  // Favor comparable class evidence. A thin class-only nomination cannot
  // displace a broad nomination with enough starts simply because of its rate.
  let basis:ConditionId=minimum(cls)>=CONTEXT_SAMPLE?'class':minimum(all)>=CONTEXT_SAMPLE?'none':available(cls)?'class':available(all)?'none':available(source('grade',id))?'grade':'both';
  const broadId=basis,narrowId:ConditionId=basis==='class'?'both':'grade';
  const broad=source(basis,id),narrow=source(narrowId,id);
  const effects=gradeEffects(broad,narrow);
  const markChanged=effects.some(e=>broad?.rows.find(r=>r.entry.car===e.car)?.mark!==narrow?.rows.find(r=>r.entry.car===e.car)?.mark);
  const adjusted=narrowId!==basis&&minimum(narrow)>=CONTEXT_SAMPLE&&markChanged;
  if(adjusted)basis=narrowId;
  const chosen=source(basis,id)??conditions.flatMap(c=>c.axes).find(a=>a.id===id)!;
  const label=conditions.find(c=>c.id===basis)?.label??basis;
  const reason=adjusted?`${label}を採用。同グレードとそれ以外の重複しない実績で率の95%区間が分かれ、印の評価も変わるため開催適性を反映。`:basis==='class'?minimum(cls)>=CONTEXT_SAMPLE?'同級区分の上位候補に各20走以上の実績。開催グレードによる印の変更を裏付ける差は未確認のため、同級区分を主判断に維持。':'同級区分を主判断に使用。広い条件にも十分な資料がないため少数標本の暫定判断。':basis==='none'?'同級区分の上位候補は資料不足。限定なしを主判断に使用し、少数標本の条件で上書きしない。':`${label}の資料で補完。使えない条件は低評価とせず未評価。`;
  return {id,name:chosen.name,basis,broadId,label,reason,effects,axis:chosen,checks:CONDITIONS.map(c=>{const a=source(c.id,id);return {id:c.id,label:c.label,upperCars:keys(a),minimumUpperStarts:minimum(a),known:a?.rows.filter(valid).length??0,used:c.id===basis};})};
 });
 const evaluations=conditions.map(c=>({...c,reference:compositeReference(c.axes,entries,lines)}));
 let axes=choices.map(c=>c.axis),base=compositeReference(axes,entries,lines);
 if(!base.canCompose){
  const fallback=(['class','none','both','grade'] as const).map(id=>evaluations.find(c=>c.id===id)).find(c=>c?.reference.canCompose);
  if(fallback){
   axes=fallback.axes;base=fallback.reference;
   for(const choice of choices){
    choice.axis=axes.find(a=>a.id===choice.id)!;choice.basis=fallback.id;choice.label=fallback.label;choice.effects=[];
    choice.reason=`項目ごとに選んだ資料だけでは3着まで構成できないため、組める${fallback.label}の資料へ切り替えて補完。`;
    choice.checks=choice.checks.map(c=>({...c,used:c.id===fallback.id}));
   }
  }
 }
 // Keep the integrated 1-2 prefixes; condition-specific evidence may only
 // restore a third that its own formation already supported for that prefix.
 const evidence:ReferencePattern[]=evaluations.flatMap(c=>c.reference.patterns.map(p=>{
  const tickets=p.tickets.filter(t=>c.axes.some(a=>{
   const row=a.rows.find(r=>r.entry.car===t[2]);
   if(!row||!valid(row)||row.mark==='—'||row.starts<CONTEXT_SAMPLE)return false;
   if(c.id==='class'||c.id==='both')return true;
   return choices.some(choice=>(choice.id==='type'||choice.id==='role')&&choice.basis===c.id);
  }));
  return {...p,tickets,reason:`${c.label}：${p.reason}`};
 }));
 const additions=restorePairThirds(base.patterns,evidence).map(p=>{
  const scores=p.tickets.flatMap(t=>evaluations.filter(c=>evidence.some(e=>e.reason.startsWith(c.label+'：')&&e.tickets.some(x=>x.join('-')===t.join('-')))).map(c=>referenceConfidence({...p,tickets:[t]},c.axes,entries.filter(e=>!e.absent).map(e=>e.car),base.lineReady,c.reference.sourceIds)));
  const confidence=scores.sort((a,b)=>a.score-b.score)[0]??referenceConfidence(p,axes,entries.map(e=>e.car),base.lineReady,base.sourceIds);
  return {...p,id:`condition-${p.id}`,confidence,reason:`条件をまたぐ3着補完。${p.reason}`};
 });
 const foundation=[...base.patterns,...additions];
 const calibration=calibratePlacement(foundation,axes,evaluations,entries,lines);
 const basicPatterns=[...foundation,...calibration.patterns];
 const top3Support=top3Placement(basicPatterns,axes,entries,lines);
 // Basic output remains the existing set. The UI explicitly opts into supplements.
 const patterns=options.includeTop3?[...basicPatterns,...top3Support.patterns]:basicPatterns,tickets=mergeReference(patterns);
 const confidence=patterns.length?Math.min(...patterns.map(p=>p.confidence.score)):null;
 const notes=choices.map(c=>`${c.name}：${c.reason}`);
 return {version:UNIFIED_VERSION,conditions:evaluations,choices,axes,reference:{...base,patterns,canCompose:patterns.length>0},tickets,confidence,notes,top3Support,calibration:{version:calibration.version,counts:calibration.counts},definition:'条件ごとの集計・印を保持し、項目ごとに主判断の条件を選択。印の個数や重複する出走数は加算しない。入着候補の配置補完は基本買い目と分けて提示。'};
}

export function unifiedReference(inputs:MarkInput[],race:Race,tracks:string[],types:string[],start:string){
 const conditions=CONDITIONS.map(c=>({...c,axes:referenceEvidence(inputs,race,tracks,types,start,c.grade,c.sameClass)}));
 return integrateConditionEvidence(conditions,inputs.map(x=>x.entry),race.lines??null);
}
export type UnifiedReference=ReturnType<typeof unifiedReference>;
