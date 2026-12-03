import {AXIS_CATALOG,type AxisId} from './axis-catalog.ts';
import {isNineRiderRace} from './nine-rider-history.ts';
import {nineRiderReference,NINE_RIDER_VERSION} from './nine-rider-reference.ts';
import {gateBankEvidence,type BankLedgerContext,type BankLedgerRegistry} from './bank-ledger-gate.ts';
import {compositeReference as originalReference,referenceEvidence,type EvidenceAxis} from './composite-reference.ts';
import {mergeReference,referenceTickets,expandReference,type ReferencePattern} from './reference-tickets.ts';
import {calibratePlacement} from './placement-calibration.ts';
import {top3Placement} from './top3-placement.ts';
import {referenceEvidenceStatus} from './reference-evidence-status.ts';
import {referenceScenarios} from './reference-scenarios.ts';
import {CONDITIONS,type ConditionEvidence,type ConditionId} from './unified-reference.ts';
import type {Entry,Race} from './bank.ts';
import type {MarkInput} from './marks.ts';

export {referenceEvidence};
export type {EvidenceAxis};
export const INDEPENDENT_REFERENCE_VERSION='INDEPENDENT_REFERENCE_V2_4';
export type SourceId='all'|AxisId;
export const AXIS_PRIORITY:Record<string,string>=Object.fromEntries(AXIS_CATALOG.map(a=>[a.id,'同格の評価項目']));
const upper=(s:string)=>s==='◎'||s==='○',placed=(s:string)=>s==='▲'||s==='△';

export function markPriority(axes:EvidenceAxis[],car:number){
 const marks=axes.flatMap(a=>a.rows.filter(r=>r.entry.car===car&&r.available&&r.starts>0&&!r.entry.absent).map(r=>r.mark));
 if(marks.includes('◎'))return {tier:1,label:'◎を含む上位評価'};
 if(marks.filter(m=>m==='○').length>=2)return {tier:1,label:'○が重なる上位評価'};
 if(marks.includes('○'))return {tier:2,label:'○の単独評価'};
 if(marks.includes('▲'))return {tier:3,label:'▲を含む相手評価'};
 if(marks.includes('△'))return {tier:4,label:'△の単独評価'};
 return {tier:5,label:'資料不足・有効な印なし'};
}

export function compositeReference(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null){
 let base=originalReference(axes,entries,lines);const sourceIds=base.usable;
 if(axes.length===1){
  const source=axes[0],single=referenceTickets(source.rows,lines),heads=source.rows.filter(r=>r.available&&!r.entry.absent&&upper(r.mark)).map(r=>r.entry.car),places=source.rows.filter(r=>r.available&&!r.entry.absent&&placed(r.mark)).map(r=>r.entry.car),used=new Set(mergeReference(single.patterns).flat());
  base={...base,patterns:single.patterns,canCompose:single.patterns.length>0,heads,rivals:heads,places,chosen:[...used],mode:'項目単独の印とライン',decision:`${source.name}だけの◎○・▲△とラインで構成。他項目の印で候補を消しません。`,placeDecision:'この項目の▲△を両方残し、印とラインの別展開を表示。',summaries:base.summaries.map(s=>({...s,selection:heads.includes(s.entry.car)?'頭候補':places.includes(s.entry.car)?'2・3着相手':used.has(s.entry.car)?'ライン補完':'今回は保留'}))};
 }
 // A top-two mark is evidence, not an exclusion from third place.
 // Preserve every existing formation and only widen the existing separate
 // branch. Its original existence/selection conditions are unchanged.
 const patterns=base.patterns.map(p=>{
  if(!p.id.startsWith('separate-'))return p;
  const third=[...new Set([...p.fields[2],...base.heads])].filter(c=>!p.fields[0].includes(c)).sort((a,b)=>a-b);
  const fields:[number[],number[],number[]]=[p.fields[0],p.fields[1],third],tickets=expandReference(fields);
  return {...p,fields,tickets,points:tickets.length,reason:p.reason+' 上位印は今回の1・2着指定ではないため、ほかの頭候補も3着に残します。既存の買い目は削除しません。'};
 });
 const confidence=null;
 return {...base,version:INDEPENDENT_REFERENCE_VERSION,patterns,confidence,evidenceStatus:referenceEvidenceStatus(axes,entries,base.lineReady),sourceIds,headSourceIds:sourceIds,thirdSourceIds:sourceIds,agreement:false,bankOnly:[],coverage:base.coverage.map(c=>({...c,priority:AXIS_PRIORITY[c.id]})),summaries:base.summaries.map(s=>({...s,priority:markPriority(axes,s.entry.car)}))};
}

export function independentEvaluations(conditions:ConditionEvidence[],entries:Entry[],lines:number[][]|null,sourceId:SourceId='all'){
 return conditions.map(c=>({...c,reference:compositeReference(c.axes.filter(a=>sourceId==='all'||a.id===sourceId),entries,lines)}));
}

export function integrateIndependentEvaluations(evaluations:ReturnType<typeof independentEvaluations>,entries:Entry[],lines:number[][]|null,conditionId:ConditionId='none',sourceId:SourceId='all'){
 const selected=evaluations.find(c=>c.id===conditionId);
 if(!selected)throw Error('指定した集計条件がありません');
 const axes=selected.axes.filter(a=>sourceId==='all'||a.id===sourceId),base=selected.reference;
 // A different grade/class can be inspected, but cannot silently overwrite or fill this choice.
 const choices=axes.map(axis=>({id:axis.id,name:axis.name,basis:selected.id,broadId:selected.id,label:selected.label,effects:[] as {car:number;metric:string;name:string;direction:string;starts:number;otherStarts:number;ownInterval:[number,number];otherInterval:[number,number]}[],reason:`利用者が指定した「${selected.label}」の実績を使用。項目名による優先順位や、別の級区分・グレードへの自動切替は行いません。`,axis,checks:evaluations.map(c=>{const a=c.axes.find(x=>x.id===axis.id),us=a?.rows.filter(r=>!r.entry.absent&&r.available&&r.starts>0&&upper(r.mark))??[];return {id:c.id,label:c.label,upperCars:us.map(r=>r.entry.car).sort((a,b)=>a-b),minimumUpperStarts:us.length>=2?Math.min(...us.map(r=>r.starts)):0,known:a?.rows.filter(r=>r.available&&r.starts>0&&!r.entry.absent).length??0,used:c.id===selected.id};})}));
 const calibration=calibratePlacement(base.patterns,axes,[selected],entries,lines);
 const calibrated=calibration.patterns.map(({confidence,...p})=>({...p,reason:p.reason.replace('少数標本は自信度で明示','少数標本は実出走数で確認')}));
 const patterns=[...base.patterns,...calibrated],tickets=mergeReference(patterns),extra=top3Placement(patterns,axes,entries,lines);
 const top3Support={...extra,patterns:extra.patterns.map(({confidence,...p})=>p)};
 const confidence=null,scenarios=referenceScenarios(patterns);
 return {version:INDEPENDENT_REFERENCE_VERSION,conditionId:selected.id,sourceId,conditions:evaluations,choices,axes,reference:{...base,patterns,canCompose:patterns.length>0},tickets:scenarios.primaryTickets,allTickets:tickets,scenarios,confidence,notes:choices.map(c=>`${c.name}：${c.reason}`),top3Support,calibration:{version:calibration.version,counts:calibration.counts},definition:'従来の印の質と構造を維持し、選択した項目を同格に使用。項目間の複合を維持し、中心案と追加展開を分ける。追加展開は自動合算せず、固定の点数上限を設けない。'};
}

export function integrateIndependentEvidence(conditions:ConditionEvidence[],entries:Entry[],lines:number[][]|null,conditionId:ConditionId='none',sourceId:SourceId='all'){
 return integrateIndependentEvaluations(independentEvaluations(conditions,entries,lines,sourceId),entries,lines,conditionId,sourceId);
}

// Retained for comparisons only; the restored prediction path does not call this gate.
export function integrateLedgerEvidence(conditions:ConditionEvidence[],entries:Entry[],lines:number[][]|null,race:BankLedgerContext,conditionId:ConditionId='none',sourceId:SourceId='all',registry?:BankLedgerRegistry){
 const gated=conditions.map(c=>({...c,axes:gateBankEvidence(c.axes,entries,race,registry).axes}));
 const result=integrateIndependentEvidence(gated,entries,lines,conditionId,sourceId);
 const raw=conditions.find(c=>c.id===conditionId);if(!raw)throw Error('指定した集計条件がありません');
 return {...result,observedConditions:conditions,bankGate:gateBankEvidence(raw.axes,entries,race,registry).status,definition:result.definition+' 同バンクの印は、同じ選手×バンクの前日までの台帳記録がある場合だけ予想に使用。元の印は観測用に保持。'};
}


export function unifiedReference(inputs:MarkInput[],race:Race,tracks:string[],types:string[],start:string,conditionId:ConditionId='none',sourceId:SourceId='all'){
 const conditions=CONDITIONS.map(c=>({...c,axes:referenceEvidence(inputs,race,tracks,types,start,c.grade,c.sameClass,true)}));
 const result=integrateIndependentEvidence(conditions,inputs.map(x=>x.entry),race.lines??null,conditionId,sourceId);
 if(!isNineRiderRace(race))return {...result,version:'CONTEXT_REFERENCE_V2_12_AXES'};
 const nine=nineRiderReference(result.axes,inputs.map(x=>x.entry),race.lines??null),patterns=nine.patterns;
 return {...result,version:'NINE_RIDER_REFERENCE_V4_CONTEXT12',nine,reference:{...result.reference,version:NINE_RIDER_VERSION,patterns,heads:nine.heads,rivals:nine.seconds,places:nine.thirds,chosen:[...new Set(nine.tickets.flat())],canCompose:patterns.length>0,mode:'9車専用',decision:nine.reason,placeDecision:'3着もライン内の位置と別線との組み合わせを照合。',lineReady:nine.lineReady,notices:[...result.reference.notices,nine.reason]},tickets:nine.tickets,allTickets:nine.allTickets,scenarios:referenceScenarios(patterns),top3Support:{...result.top3Support,patterns:[],candidates:[],counts:{first:0,second:0,third:0},added:0},calibration:{...result.calibration,counts:{lineSplit:0,gradeLine:0,third:0}},definition:'9車専用の暫定参考予想。9車実績の着順別候補と、隣接する同ライン2人の関係が揃う形だけを出します。同ライン内・ライン筋・別線頭を中心案にし、1・3着の間へ別線が割り込むクロスは追加展開として分けます。並び不明は保留。購入条件は未設定。'};

}
export type UnifiedReference=ReturnType<typeof unifiedReference>;
