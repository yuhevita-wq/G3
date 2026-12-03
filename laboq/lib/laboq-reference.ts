import {buildLaboqTickets,type LaboqMode,type SourceForm} from './laboq_pair_separation.mjs';
import {expandReference,mergeReference,type ReferencePattern,type Ticket} from './reference-tickets.ts';
import {referenceScenarios} from './reference-scenarios.ts';
import type {UnifiedReference,SourceId} from './independent-reference.ts';
import type {ConditionId} from './unified-reference.ts';
import type {DayBalanceRow} from './venue-day-balance.ts';
import type {RacePurchaseStatus} from './race-purchase-status.ts';

export type {LaboqMode};
export const LABOQ_DEFAULT_MODE:LaboqMode='combined';
export const LABOQ_MODES=[
 {id:'baseline',label:'従来型',description:'元の買い目をそのまま使用'},
 {id:'combined',label:'新A+B型',description:'新A型と新B型の和集合・重複除外'},
] as const;
export const laboqModeLabel=(mode:LaboqMode)=>mode==='split_first'?'新A型':LABOQ_MODES.find(m=>m.id===mode)?.label??'過去方式';
export const laboqSelectionKey=(mode:LaboqMode,condition:ConditionId,source:SourceId,unit:string,modelVersion?:string)=>JSON.stringify(modelVersion?[modelVersion,mode,condition,source,unit]:[mode,condition,source,unit]);
export type LaboqPurchaseStatus=RacePurchaseStatus&{selectionKey:string;settlement:DayBalanceRow};
const pairKey=(a:number,b:number)=>[a,b].sort((x,y)=>x-y).join('|');
const equalTickets=(a:Ticket[],b:Ticket[])=>a.length===b.length&&a.every((t,i)=>t.join('-')===b[i].join('-'));

// Only an exact, existing two-rider 1/2 reversal can be a source. Fixed-head,
// asymmetric, and nine-rider line shapes are never guessed into new pairs.
export function laboqSourceForms(patterns:ReferencePattern[]):SourceForm[]{
 const primary=new Set(referenceScenarios(patterns).primaryIds);
 return patterns.flatMap(p=>{
  const a=[...new Set(p.fields[0])].sort((x,y)=>x-y),b=[...new Set(p.fields[1])].sort((x,y)=>x-y);
  if(!primary.has(p.id)||a.length!==2||a.join(',')!==b.join(','))return [];
  if(!equalTickets(mergeReference([p]),expandReference(p.fields)))return [];
  return [{id:p.id,pair:a as [number,number],thirdCandidates:[...new Set(p.fields[2])].filter(c=>!a.includes(c))}];
 });
}

// Compress actual final tickets only. A displayed rectangle must expand to
// exactly its supported set, including exclusions caused by another axis.
function exactForms(source:ReferencePattern,tickets:Ticket[],id:string,title:string,reason:string):ReferencePattern[]{
 const groups=new Map<string,Ticket[]>();
 for(const t of mergeReference([{tickets}])){const k=t.slice(0,2).join('-');groups.set(k,[...(groups.get(k)??[]),t]);}
 const parts=[...groups.values()].map(ts=>({tickets:ts,fields:[[ts[0][0]],[ts[0][1]],ts.map(t=>t[2])] as ReferencePattern['fields']}));
 for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;){
  const fields=parts[i].fields.map((f,k)=>[...new Set([...f,...parts[j].fields[k]])].sort((a,b)=>a-b)) as ReferencePattern['fields'];
  const union=mergeReference([parts[i],parts[j]]);
  if(equalTickets(expandReference(fields),union)){parts[i]={fields,tickets:union};parts.splice(j,1);j=i+1;}else j++;
 }
 return parts.map((p,i)=>({...source,id:`${id}-${i}`,title,reason,...p,points:p.tickets.length}));
}

export function applyLaboqMode<T extends UnifiedReference>(base:T,mode:LaboqMode=LABOQ_DEFAULT_MODE){
 const sourceForms=laboqSourceForms(base.reference.patterns);
 const prohibited=new Set(sourceForms.map(f=>pairKey(...f.pair)));
 // Include every actual ◎○ pair on the selected axes, even if its own
 // center formation was absent. Other conditions/sources do not leak in.
 for(const axis of base.axes){
  const rows=axis.rows.filter(r=>r.available&&r.starts>0&&!r.entry.absent);
  const a=rows.filter(r=>r.mark==='◎'),b=rows.filter(r=>r.mark==='○');
  if(a.length===1&&b.length===1)prohibited.add(pairKey(a[0].entry.car,b[0].entry.car));
 }
 const laboq={mode,sourceForms,excludedTopTwoPairs:[...prohibited].sort(),baselinePoints:base.tickets.length,
  candidatePoints:base.tickets.length,skippedAxes:[] as string[],unconvertedPrimary:base.scenarios.primaryIds.filter(id=>!sourceForms.some(f=>f.id===id))};
 // Exact legacy path: no filtering, reordering, category edits or regeneration.
 if(mode==='baseline')return {...base,laboq};
 const allowed=(t:Ticket)=>!prohibited.has(pairKey(t[0],t[1]));
 const generated=buildLaboqTickets(sourceForms,{mode,strictTopTwoPairs:true});
 const primary=generated.byForm.flatMap(form=>{
  const original=base.reference.patterns.find(p=>p.id===form.id)!;
  const source=sourceForms.find(f=>f.id===form.id)!;
  const marks=base.axes.flatMap(a=>{const rs=a.rows.filter(r=>source.pair.includes(r.entry.car));return rs.some(r=>r.mark==='◎'||r.mark==='○')?[`${a.name}：${rs.map(r=>`${r.mark}${r.entry.car}番`).join('・')}`]:[];}).join(' ／ ');
  const reason=`${laboqModeLabel(mode)}。元の組は${source.pair.join('・')}番、元の3着候補は${source.thirdCandidates.join('・')}番だけ。${LABOQ_MODES.find(m=>m.id===mode)?.description??'分離処理の内部検証'}。${marks}。選択中の評価軸の◎○ペアが1・2着となる組番は、形をまたいで除外。元の理由：${original.reason}`;
  return exactForms(original,form.ticketKeys.map(k=>k.split('-').map(Number) as Ticket).filter(allowed),`laboq-${mode}-${original.id}`,`${laboqModeLabel(mode)}：${source.pair.join('・')}番の分離`,reason);
 });
 const filterExtras=(patterns:ReferencePattern[])=>patterns.flatMap(p=>{
  const tickets=p.tickets.filter(allowed);
  // Keep IDs when unchanged so existing optional-selection behavior survives.
  if(tickets.length===p.tickets.length)return [p];
  return exactForms(p,tickets,`laboq-filter-${p.id}`,p.title,p.reason+' 選択方式の◎○ペア1・2着除外を適用。');
 });
 const additional=filterExtras(base.reference.patterns.filter(p=>base.scenarios.additionalIds.includes(p.id)));
 const patterns=[...primary,...additional],scenarios=referenceScenarios(patterns);
 const allTickets=mergeReference(patterns),covered=new Set(allTickets.map(t=>t.join('-')));
 const supplement=filterExtras(base.top3Support.patterns).flatMap(p=>exactForms(p,p.tickets.filter(t=>!covered.has(t.join('-'))),p.id,p.title,p.reason));
 const counts={first:0,second:0,third:0};
 for(const p of supplement){const kind=(['first','second','third'] as const).find(k=>p.id.includes(`-${k}-`));if(kind)counts[kind]+=p.points;}
 return {...base,laboq,reference:{...base.reference,patterns,canCompose:patterns.length>0},tickets:scenarios.primaryTickets,allTickets,scenarios,
  top3Support:{...base.top3Support,patterns:supplement,counts,added:mergeReference(supplement).length},
  definition:`${laboqModeLabel(mode)}：既存の折り返しと元の3着候補だけを配置変更。◎○の1・2着ペアは最終集合から除外。`};
}
export type LaboqReference=ReturnType<typeof applyLaboqMode>;
