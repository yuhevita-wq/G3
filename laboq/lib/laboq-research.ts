import {AXIS_CATALOG,scopeForAxis,type AxisId} from './axis-catalog.ts';
import {withAxisContext} from './axis-context.ts';
import {riderMarks,type MarkInput} from './marks.ts';
import {integrateIndependentEvidence,type EvidenceAxis} from './independent-reference.ts';
import {nineRiderReference} from './nine-rider-reference.ts';
import {referenceScenarios} from './reference-scenarios.ts';
import {applyLaboqMode,laboqSelectionKey,type LaboqMode} from './laboq-reference.ts';
import {laboqPurchaseSnapshot} from './laboq-settlement.ts';
import {mergeReference,type ReferencePattern,type Ticket} from './reference-tickets.ts';
import type {Entry,Race} from './bank.ts';

export const LABOQ_RESEARCH_VERSION='LABOQ_DISCOVERY_V1';
export const LABOQ_RESEARCH_START='2025-01-01';
type Placement={axis:AxisId;mark:'◎'|'○'|'▲'|'△';position:0|1|2};
export const LABOQ_RESEARCH_CONFIGS=[
 {id:'length-interval',label:'同周長＋同出走間隔',number:'①',axisIds:['length','interval'],mode:'split_first',modeLabel:'新A型',placement:[{axis:'interval',mark:'▲',position:1},{axis:'interval',mark:'◎',position:2}],placementLabel:'同出走間隔の▲を2着、◎を3着',historical:{races:7386,hits:93,points:10417,stake:1041700,paid:1606830,profit:565130,roi:154.25}},
 {id:'length-field-day',label:'同周長＋同車立て＋同開催日目',number:'②',axisIds:['length','field','meetingDay'],mode:'split_first',modeLabel:'新A型',placement:[{axis:'field',mark:'△',position:1},{axis:'meetingDay',mark:'◎',position:2}],placementLabel:'同車立ての△を2着、同開催日目の◎を3着',historical:{races:7387,hits:150,points:15688,stake:1568800,paid:2404290,profit:835490,roi:153.26}},
 {id:'divisions',label:'同分戦数',number:'③',axisIds:['divisions'],mode:'combined',modeLabel:'新A+B型',placement:[{axis:'divisions',mark:'▲',position:1},{axis:'divisions',mark:'◎',position:2}],placementLabel:'同分戦数の▲を2着、◎を3着',historical:{races:7257,hits:81,points:7604,stake:760400,paid:1026650,profit:266250,roi:135.01}},
] as const satisfies readonly {id:string;label:string;number:string;axisIds:readonly AxisId[];mode:LaboqMode;modeLabel:string;placement:readonly Placement[];placementLabel:string;historical:{races:number;hits:number;points:number;stake:number;paid:number;profit:number;roi:number}}[];
export type ResearchConfigId=typeof LABOQ_RESEARCH_CONFIGS[number]['id'];
export const LABOQ_RESEARCH_DEFAULT:ResearchConfigId='length-interval';
export function researchConfig(id:ResearchConfigId){const c=LABOQ_RESEARCH_CONFIGS.find(c=>c.id===id);if(!c)throw Error('研究構成を確認してください');return c;}
export const researchModelVersion=(id:ResearchConfigId)=>`${LABOQ_RESEARCH_VERSION}:${id}`;
export const researchSelectionKey=(id:ResearchConfigId,unit:string)=>laboqSelectionKey(researchConfig(id).mode,'none','all',unit,researchModelVersion(id));

// Same selected-scope riderMarks and context as the frozen research. Compute
// only retained axes; no excluded marks, class/grade switches or race gates.
export function researchEvidence(inputs:MarkInput[],race:Race,tracks:string[],types:string[],id:ResearchConfigId):EvidenceAxis[]{
 const contextual=withAxisContext(inputs,race);
 return researchConfig(id).axisIds.map(axisId=>({id:axisId,name:AXIS_CATALOG.find(a=>a.id===axisId)!.name,rows:riderMarks(inputs,contextual,tracks,types,LABOQ_RESEARCH_START,false,scopeForAxis(axisId),false).map(r=>({entry:r.entry,mark:r.mark,starts:r.selected?.starts??0,first:r.selected?.first??0,second:r.selected?.second??0,third:r.selected?.third??0,available:r.score!==null}))}));
}

function baselineFor(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null){
 const b=integrateIndependentEvidence([{id:'none',label:'限定なし',axes}],entries,lines);
 if(entries.filter(e=>!e.absent).length!==9)return b;
 // Frozen research baseFor: retain the nine-rider primary generator and its
 // exact formation compression; never invent symmetric source pairs.
 const n=nineRiderReference(axes,entries,lines);
 return {...b,nine:n,reference:{...b.reference,patterns:n.patterns},tickets:n.tickets,allTickets:n.allTickets,scenarios:referenceScenarios(n.patterns),top3Support:{...b.top3Support,patterns:[],counts:{first:0,second:0,third:0},added:0}};
}

export function researchReferenceFromEvidence(evidence:EvidenceAxis[],entries:Entry[],lines:number[][]|null,id:ResearchConfigId){
 const config=researchConfig(id),axes=config.axisIds.map(axisId=>{const a=evidence.find(a=>a.id===axisId);if(!a)throw Error(`${axisId}の評価資料がありません`);return a;});
 const base=baselineFor(axes,entries,lines),converted=applyLaboqMode(base,config.mode);
 const signals=config.placement.map(p=>({...p,car:axes.find(a=>a.id===p.axis)?.rows.find(r=>r.available&&r.starts>0&&!r.entry.absent&&r.mark===p.mark)?.entry.car??null}));
 // Direct port of I12 selected-ledger.mjs: intersect existing tickets with
 // the fixed signal positions. If none survive, keep THIS config's original
 // A/AB tickets. This is not a fallback to legacy axes or another mode.
 const filtered=converted.tickets.filter(t=>signals.every(p=>p.car!==null&&t[p.position]===p.car));
 const placementApplied=filtered.length>0,tickets=mergeReference([{tickets:placementApplied?filtered:converted.tickets}]);
 const groups=new Map<string,Ticket[]>();for(const t of tickets){const k=t.slice(0,2).join('-');groups.set(k,[...(groups.get(k)??[]),t]);}
 const reason=placementApplied?`${config.placementLabel}の配置に一致する、元の${config.modeLabel}の組番です。`:`指定配置の組番がないため、この構成の${config.modeLabel}の元買い目を維持しています。`;
 const patterns:ReferencePattern[]=[...groups].map(([key,ts])=>({id:`research-${id}-${key}`,category:'中心案',title:`${ts[0][0]}→${ts[0][1]}→${ts.map(t=>t[2]).join('・')}`,reason,fields:[[ts[0][0]],[ts[0][1]],ts.map(t=>t[2])],tickets:ts,points:ts.length}));
 const scenarios=referenceScenarios(patterns),unique=(xs:number[])=>[...new Set(xs)].sort((a,b)=>a-b);
 return {...converted,version:researchModelVersion(id),axes,tickets,allTickets:tickets,scenarios,
  reference:{...converted.reference,patterns,canCompose:tickets.length>0,heads:unique(tickets.map(t=>t[0])),rivals:unique(tickets.map(t=>t[1])),places:unique(tickets.map(t=>t[2])),chosen:unique(tickets.flat()),mode:config.modeLabel,decision:reason},
  top3Support:{...converted.top3Support,patterns:[],candidates:[],counts:{first:0,second:0,third:0},added:0},
  calibration:{...converted.calibration,counts:{lineSplit:0,gradeLine:0,third:0}},
  research:{configId:id,mode:config.mode,placementApplied,sourcePoints:converted.tickets.length,sourceTickets:converted.tickets,sourcePatterns:converted.reference.patterns.filter(p=>converted.scenarios.primaryIds.includes(p.id)),signals},
  definition:`${config.label}／${config.modeLabel}。${config.placementLabel}。${reason}`};
}
export function generateResearchReference(inputs:MarkInput[],race:Race,tracks:string[],types:string[],id:ResearchConfigId){
 return researchReferenceFromEvidence(researchEvidence(inputs,race,tracks,types,id),inputs.map(x=>x.entry),race.lines??null,id);
}
export type ResearchReference=ReturnType<typeof generateResearchReference>;
export function researchPurchaseSnapshot(input:Parameters<typeof laboqPurchaseSnapshot>[0],id:ResearchConfigId,unit:string){
 const c=researchConfig(id),snapshot=laboqPurchaseSnapshot({...input,sClass:{...input.sClass,model:researchModelVersion(id),standard:false}},{mode:c.mode,conditionId:'none',sourceId:'all',unit,modelVersion:researchModelVersion(id)});
 return !input.pending&&!input.tickets.length?{...snapshot,message:'生成不可（0点）'}:snapshot;
}
