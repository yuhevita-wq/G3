import {referenceConfidence} from './reference-confidence.ts';
import {restorePairThirds} from './reference-third.ts';
import {expandReference,mergeReference,type ReferencePattern,type Ticket} from './reference-tickets.ts';
import type {EvidenceAxis} from './composite-reference.ts';
import type {Entry} from './bank.ts';

type Source={id:string;label:string;axes:EvidenceAxis[];reference:{patterns:ReferencePattern[]}};
const upper=(s:string)=>s==='◎'||s==='○',placed=(s:string)=>s==='▲'||s==='△';
export function ticketForms(tickets:Ticket[],id:string,title:string,reason:string):ReferencePattern[]{
 const groups=new Map<string,{first:number;second:number;third:number[]}>();
 for(const [first,second,third] of mergeReference([{tickets}])){
  const key=`${first}-${second}`;if(!groups.has(key))groups.set(key,{first,second,third:[]});groups.get(key)!.third.push(third);
 }
 const result:ReferencePattern[]=[],done=new Set<string>();
 for(const [key,g] of groups){
  if(done.has(key))continue;
  const reverse=`${g.second}-${g.first}`,other=groups.get(reverse),folded=!!other&&g.third.join(',')===other.third.join(',');
  const pair=[g.first,g.second].sort((a,b)=>a-b);
  const fields:[number[],number[],number[]]=folded?[pair,pair,g.third]:[[g.first],[g.second],g.third];
  done.add(key);if(folded)done.add(reverse);
  const expanded=expandReference(fields);
  result.push({id:`${id}-${folded?pair.join('-'):key}`,category:'別展開の補完',title,reason,fields,tickets:expanded,points:expanded.length});
 }
 return result;
}

export function calibratePlacement(original:ReferencePattern[],axes:EvidenceAxis[],conditions:Source[],entries:Entry[],lines:number[][]|null){
 const active=entries.filter(e=>!e.absent).map(e=>e.car),flat=lines?.flat()??[];
 const lineReady=!!lines?.length&&lines.every(l=>l.length>0)&&flat.length===active.length&&new Set(flat).size===flat.length&&flat.every(c=>active.includes(c));
 const rows=(a:EvidenceAxis)=>a.rows.filter(r=>active.includes(r.entry.car)&&r.available&&r.starts>0);
 const primary=axes.filter(a=>a.id==='type'||a.id==='role');
 const patterns:(ReferencePattern&{confidence:ReturnType<typeof referenceConfidence>})[]=[];
 const covered=new Set(mergeReference(original).map(t=>t.join('-')));
 const counts={lineSplit:0,gradeLine:0,third:0};
 function add(p:ReferencePattern,basis:EvidenceAxis[],kind:keyof typeof counts){
  const fresh=p.tickets.filter(t=>!covered.has(t.join('-')));if(!fresh.length)return;
  counts[kind]+=fresh.length;for(const t of p.tickets)covered.add(t.join('-'));
  const ids=basis.filter(a=>rows(a).length>0).map(a=>a.id);
  patterns.push({...p,confidence:referenceConfidence(p,basis,active,lineReady,ids)});
 }
 // ▲/△ already express 2-3 place support. A neighboring line partner can
 // finish second while the other upper nomination drops to third.
 if(lineReady)for(const axis of primary){
  const us=rows(axis).filter(r=>upper(r.mark)).map(r=>r.entry.car);if(us.length!==2)continue;
  for(const lower of rows(axis).filter(r=>placed(r.mark)).map(r=>r.entry.car))for(const first of us){
   const line=lines!.find(l=>l.includes(first))!;
   if(!line.includes(lower)||Math.abs(line.indexOf(first)-line.indexOf(lower))!==1)continue;
   const third=us.find(c=>c!==first)!,fields:[number[],number[],number[]]=[[first],[lower],[third]],tickets=expandReference(fields);
   add({id:`placement-line-${axis.id}-${first}-${lower}-${third}`,category:'ライン連動',title:`${first}→${lower}のライン筋、${third}番が3着`,reason:`${axis.name}で${first}・${third}番が◎・○、${lower}番が▲・△。${first}番と${lower}番は並びで隣接するため、▲・△を2着、もう一方の上位印を3着に置く別展開を補完します。`,fields,tickets,points:tickets.length},axes,'lineSplit');
  }
 }
 // No significant grade difference is not proof of identical race behavior.
 // Preserve a contextual upper pair only with the same ◎ anchor and an
 // actual adjacent line relationship; do not union all contextual pairs.
 if(lineReady)for(const c of conditions.filter(c=>c.id==='grade'||c.id==='both'))for(const axis of c.axes.filter(a=>a.id==='type'||a.id==='role')){
  const us=rows(axis).filter(r=>upper(r.mark));if(us.length!==2)continue;
  const anchor=us.find(r=>r.mark==='◎')?.entry.car,own=primary.find(a=>a.id===axis.id);
  if(anchor===undefined||!own||!rows(own).some(r=>r.entry.car===anchor&&r.mark==='◎'))continue;
  const pair=us.map(r=>r.entry.car),line=lines!.find(l=>l.includes(pair[0]))!;
  if(!line.includes(pair[1])||Math.abs(line.indexOf(pair[0])-line.indexOf(pair[1]))!==1)continue;
  const tickets=mergeReference(c.reference.patterns).filter(t=>pair.includes(t[0])&&pair.includes(t[1]));
  const reason=`${c.label}の${axis.name}で${pair.join('・')}番が◎・○。主判断と◎${anchor}番が一致し、この2人は同ラインで隣接するため、条件によって相手が替わる組を残します。少数標本は自信度で明示し、頭固定や全条件の一括追加にはしません。`;
  for(const p of ticketForms(tickets,`placement-grade-${c.id}-${axis.id}`,`${c.label}の${pair.join('・')}番：ラインの折り返し`,reason))add(p,c.axes,'gradeLine');
 }
 // Condition-specific primary nominations can finish third too. Inherit
 // exact existing prefixes, never introduce a Cartesian cross-product.
 const evidence=conditions.flatMap(c=>c.reference.patterns.map(p=>({...p,reason:`${c.label}：${p.reason}`,tickets:p.tickets.filter(t=>c.axes.filter(a=>a.id==='type'||a.id==='role').some(a=>rows(a).some(r=>r.entry.car===t[2]&&r.mark!=='—')))})));
 for(const p of restorePairThirds([...original,...patterns],evidence)){
  const scores=p.tickets.flatMap(t=>conditions.filter(c=>evidence.some(e=>e.reason.startsWith(c.label+'：')&&e.tickets.some(x=>x.join('-')===t.join('-')))).map(c=>referenceConfidence({...p,tickets:[t]},c.axes,active,lineReady,c.axes.filter(a=>rows(a).length>0).map(a=>a.id))));
  const fresh=p.tickets.filter(t=>!covered.has(t.join('-')));if(!fresh.length)continue;
  counts.third+=fresh.length;for(const t of p.tickets)covered.add(t.join('-'));
  const confidence=scores.sort((a,b)=>a.score-b.score)[0]??referenceConfidence(p,axes,active,lineReady,axes.map(a=>a.id));
  patterns.push({...p,id:`condition-placement-${p.id}`,reason:`条件をまたぐ3着の配置補完。主軸で印が付く選手について、この1・2着の組を支持する条件の買い目だけを引き継ぎます。${p.reason}`,confidence});
 }
 return {patterns,counts,version:'PLACEMENT_CALIBRATION_202602_V1'};
}
