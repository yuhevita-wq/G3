import statistics from './laboq-expansion-statistics.json' with {type:'json'};
import {LABOQ_RESEARCH_CONFIGS,generateResearchReference,researchConfig,researchReferenceFromEvidence,type ResearchConfigId,type ResearchReference} from './laboq-research.ts';
import {mergeReference,type ReferencePattern,type Ticket} from './reference-tickets.ts';
import {referenceScenarios} from './reference-scenarios.ts';
import {referenceEvidenceStatus} from './reference-evidence-status.ts';
import {laboqPurchaseSnapshot} from './laboq-settlement.ts';
import type {EvidenceAxis} from './composite-reference.ts';
import type {Entry,Race} from './bank.ts';
import type {MarkInput} from './marks.ts';

export const LABOQ_VIEW_VERSION='LABOQ_DISCOVERY_ANCHOR_EXPANSION_V1';
export type ResearchViewId=ResearchConfigId|'all';
export const LABOQ_RESEARCH_VIEWS:readonly {id:ResearchViewId;label:string;number:string;modeLabel:string}[]=[
 ...LABOQ_RESEARCH_CONFIGS.map(c=>({id:c.id,label:c.label,number:c.number,modeLabel:`${c.modeLabel}・1点拡張`})),
 {id:'all',label:'全て',number:'④',modeLabel:'①〜③を重複除外して合算'},
];
export function researchView(id:ResearchViewId){const c=LABOQ_RESEARCH_VIEWS.find(c=>c.id===id);if(!c)throw Error('研究構成を確認してください');return {...c,historical:statistics.results.expanded[id],originalHistorical:statistics.results.original[id]};}
export const researchViewSelectionKey=(id:ResearchViewId,unit:string)=>JSON.stringify([LABOQ_VIEW_VERSION,id,unit]);
const key=(t:Ticket)=>t.join('-');
export function expandSingleResearchTicket(base:ResearchReference){
 const original=base.tickets,seed=original.length===1?[...original[0]] as Ticket:null;
 // Interpretation, not a point quota: preserve the seed's first/third riders
 // and include EVERY already-supported same-config A/AB ticket with both.
 const supported=seed?base.research.sourceTickets.filter(t=>t.includes(seed[0])&&t.includes(seed[2])):[];
 const tickets=seed?mergeReference([{tickets:original},{tickets:supported}]):original;
 const old=new Set(original.map(key)),added=tickets.filter(t=>!old.has(key(t)));
 return {id:base.research.configId,base,seed,anchors:seed?[seed[0],seed[2]]:[],tickets,added,expanded:added.length>0};
}
export type ExpandedResearch=ReturnType<typeof expandSingleResearchTicket>;
type Support={configId:ResearchConfigId;kind:'original'|'expanded';reason:string;basis:string[]};

export function researchViewFromReferences(references:ResearchReference[],entries:Entry[],lines:number[][]|null,id:ResearchViewId){
 if(!LABOQ_RESEARCH_VIEWS.some(v=>v.id===id))throw Error('研究構成を確認してください');
 const selectedIds=id==='all'?LABOQ_RESEARCH_CONFIGS.map(c=>c.id):[id];
 const children=selectedIds.map(cid=>{const b=references.find(r=>r.research.configId===cid);if(!b)throw Error(`${cid}の予測がありません`);return expandSingleResearchTicket(b);});
 const axes:EvidenceAxis[]=[],axisSources:Record<string,string[]>={};
 for(const child of children)for(const axis of child.base.axes){if(!axes.some(a=>a.id===axis.id))axes.push(axis);(axisSources[axis.id]??=[]).push(researchConfig(child.id).number);}
 const tickets=mergeReference(children.map(c=>({tickets:c.tickets}))),originalTickets=mergeReference(children.map(c=>({tickets:c.base.tickets}))),ticketSources:Record<string,Support[]>={};
 for(const child of children){
  const originals=new Set(child.base.tickets.map(key));
  for(const t of child.tickets){const k=key(t),isOriginal=originals.has(k),seed=child.seed;
   let reason=isOriginal?'研究原型の買い目':seed&&t[0]===seed[2]&&t[2]===seed[0]?'元の1着・3着を折り返す':seed&&t[0]===seed[0]&&t[2]===seed[2]?'軸の2人を残して2着の相手候補を替える':'軸の2人を含む、元の方式で支持された別着順';
   if(!isOriginal)reason+='。この構成の配置絞り込み前の買い目に存在する形';
   const basis=child.base.research.sourcePatterns.filter(p=>p.tickets.some(x=>key(x)===k)).map(p=>p.reason);
   (ticketSources[k]??=[]).push({configId:child.id,kind:isOriginal?'original':'expanded',reason,basis});
  }
 }
 const groups=new Map<string,Ticket[]>();for(const t of tickets){const k=t.slice(0,2).join('-');groups.set(k,[...(groups.get(k)??[]),t]);}
 const patterns:ReferencePattern[]=[...groups].map(([k,ts])=>({id:`expanded-${id}-${k}`,category:'中心案',title:`${ts[0][0]}→${ts[0][1]}→${ts.map(t=>t[2]).join('・')}`,reason:[...new Set(ts.flatMap(t=>ticketSources[key(t)].map(s=>`${researchConfig(s.configId).number} ${s.reason}`)))].join(' ／ '),fields:[[ts[0][0]],[ts[0][1]],ts.map(t=>t[2])],tickets:ts,points:ts.length}));
 const active=entries.filter(e=>!e.absent),flat=lines?.flat()??[],lineReady=!!lines?.length&&lines.every(l=>l.length>0)&&flat.length===active.length&&new Set(flat).size===flat.length&&flat.every(c=>active.some(e=>e.car===c));
 return {version:`${LABOQ_VIEW_VERSION}:${id}`,viewId:id,axes,axisSources,children,tickets,originalTickets,ticketSources,
  componentPoints:children.reduce((s,c)=>s+c.tickets.length,0),
  reference:{patterns,canCompose:tickets.length>0,evidenceStatus:referenceEvidenceStatus(axes,entries,lineReady)},
  scenarios:referenceScenarios(patterns)};
}
export function generateResearchView(inputs:MarkInput[],race:Race,tracks:string[],types:string[],id:ResearchViewId){
 const selected=id==='all'?LABOQ_RESEARCH_CONFIGS.map(c=>c.id):[id];
 return researchViewFromReferences(selected.map(cid=>generateResearchReference(inputs,race,tracks,types,cid)),inputs.map(x=>x.entry),race.lines??null,id);
}
export function researchViewFromEvidence(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null,id:ResearchViewId){
 const selected=id==='all'?LABOQ_RESEARCH_CONFIGS.map(c=>c.id):[id];
 return researchViewFromReferences(selected.map(cid=>researchReferenceFromEvidence(axes,entries,lines,cid)),entries,lines,id);
}
export type ResearchViewReference=ReturnType<typeof generateResearchView>;
export function researchViewSnapshot(input:Parameters<typeof laboqPurchaseSnapshot>[0],id:ResearchViewId,unit:string){
 const snapshot=laboqPurchaseSnapshot({...input,unit:Number(unit),sClass:{...input.sClass,model:`${LABOQ_VIEW_VERSION}:${id}`,standard:false}},{selectionKey:researchViewSelectionKey(id,unit),unit});
 return !input.pending&&!input.tickets.length?{...snapshot,message:'生成不可（0点）'}:snapshot;
}
