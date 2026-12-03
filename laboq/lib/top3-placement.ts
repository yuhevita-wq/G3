import type {Entry} from './bank.ts';
import type {EvidenceAxis,EvidenceRow} from './composite-reference.ts';
import {referenceConfidence} from './reference-confidence.ts';
import {mergeReference,type ReferencePattern,type Ticket} from './reference-tickets.ts';
import {ticketForms} from './placement-calibration.ts';

export const TOP3_PLACEMENT_VERSION='TOP3_PLACEMENT_V1';
const upper=(mark:string)=>mark==='◎'||mark==='○';
const rate=(r:EvidenceRow)=>(r.first+r.second+r.third)/r.starts;
const compare=(a:EvidenceRow,b:EvidenceRow)=>rate(b)-rate(a)||b.starts-a.starts||(b.first+b.second)/b.starts-(a.first+a.second)/a.starts||b.first/b.starts-a.first/a.starts;

export function top3PlacementCandidates(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null){
 const active=entries.filter(e=>!e.absent).map(e=>e.car),flat=lines?.flat()??[];
 const lineReady=!!lines?.length&&lines.every(l=>l.length>0)&&flat.length===active.length&&new Set(flat).size===flat.length&&flat.every(c=>active.includes(c));
 const valid=(r:EvidenceRow)=>active.includes(r.entry.car)&&r.available&&r.starts>0;
 const primary=axes.filter(a=>a.id==='type'||a.id==='role');
 return primary.flatMap(axis=>{
  const rows=axis.rows.filter(valid),pair=rows.filter(r=>upper(r.mark)).map(r=>r.entry.car).sort((a,b)=>a-b);
  if(pair.length!==2)return [];
  const rest=rows.filter(r=>!pair.includes(r.entry.car)).sort(compare);
  // Keep two slots, with the same exact-tie pending policy as ordinary marks.
  const nominees=rest.slice(0,2).filter(r=>rest.filter(other=>compare(r,other)===0).length===1);
  return nominees.filter(r=>r.mark==='—').map(row=>{
   const support=primary.filter(a=>a.id!==axis.id&&a.rows.some(r=>valid(r)&&r.entry.car===row.entry.car&&r.mark!=='—'));
   const neighbors=lineReady?pair.filter(c=>{const line=lines!.find(l=>l.includes(c))!;return line.includes(row.entry.car)&&Math.abs(line.indexOf(c)-line.indexOf(row.entry.car))===1;}):[];
   const eligible=support.length>0&&neighbors.length>0;
   return {car:row.entry.car,name:row.entry.name,axisId:axis.id,axisName:axis.name,pair,starts:row.starts,top3Hits:row.first+row.second+row.third,top3Rate:100*rate(row),supportIds:support.map(a=>a.id),supportNames:support.map(a=>a.name),neighbors,lineReady,eligible,reason:eligible?'別の主軸の印と、上位印とのライン隣接を確認。':!support.length?'別の主軸の印による支持がないため買い目への追加は保留。':!lineReady?'並び未確認のため買い目への追加は保留。':'上位印とのライン隣接がないため買い目への追加は保留。'};
  });
 });
}

function supplementConfidence(pattern:ReferencePattern,axes:EvidenceAxis[],entries:Entry[],candidate:ReturnType<typeof top3PlacementCandidates>[number]){
 const ids=[candidate.axisId,...candidate.supportIds];
 const base=referenceConfidence(pattern,axes,entries.filter(e=>!e.absent).map(e=>e.car),candidate.lineReady,ids);
 const minimumSample=Math.min(base.minimumSample,candidate.starts);
 const parts=base.parts.map(p=>p.label==='標本の厚み'?{...p,points:Math.round(25*minimumSample/(minimumSample+20))}:p);
 const raw=parts.reduce((sum,p)=>sum+p.points,0),sampleCap=minimumSample<5?45:minimumSample<10?60:minimumSample<20?75:100;
 const cap=Math.min(base.cap,sampleCap),limits=[...base.limits];
 if(minimumSample<base.minimumSample&&sampleCap<100)limits.push(`入着補完の根拠は最少${minimumSample}走：上限${sampleCap}点`);
 return {...base,parts,minimumSample,raw,cap,score:Math.max(0,Math.min(raw,cap)),limits,definition:base.definition+' 3着以内率の追加根拠も最少標本と上限へ反映。'};
}

export function top3Placement(original:ReferencePattern[],axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null){
 const candidates=top3PlacementCandidates(axes,entries,lines),covered=new Set(mergeReference(original).map(t=>t.join('-')));
 const patterns:(ReferencePattern&{confidence:ReturnType<typeof referenceConfidence>})[]=[];
 const counts={first:0,second:0,third:0},placements=[{position:0,name:'1着',kind:'first'},{position:1,name:'2着',kind:'second'},{position:2,name:'3着',kind:'third'}] as const;
 for(const c of candidates.filter(c=>c.eligible))for(const placement of placements){
  const [a,b]=c.pair;
  const all:Ticket[]=placement.position===0?[[c.car,a,b],[c.car,b,a]]:placement.position===1?[[a,c.car,b],[b,c.car,a]]:[[a,b,c.car],[b,a,c.car]];
  const fresh=all.filter(t=>!covered.has(t.join('-')));if(!fresh.length)continue;
  const reason=`${c.axisName}では◎・○の${c.pair.join('・')}番を維持し、残る選手の3着以内率で${c.car}番が補完候補（${c.top3Hits}/${c.starts}走）。${c.supportNames.join('・')}の既存印でも支持され、${c.neighbors.join('・')}番と同ラインで隣接するため、${c.car}番を${placement.name}に置く別展開を追加します。元の▲・△は外さず、補完候補を3着だけに固定しません。率は過去実績で、今回の着順確率ではありません。`;
  for(const p of ticketForms(fresh,`top3-${c.axisId}-${c.car}-${placement.kind}`,`入着補完 ${c.car}番が${placement.name}、${c.pair.join('・')}番が残る`,reason)){
   // ticketForms preserves only exact supported tickets, including asymmetric prefixes.
   if(p.tickets.some(t=>!fresh.some(x=>x.join('-')===t.join('-'))))throw Error('入着補完の表示列と組番が一致しません');
   patterns.push({...p,category:'入着候補の配置補完',confidence:supplementConfidence(p,axes,entries,c)});
   counts[placement.kind]+=p.tickets.length;for(const t of p.tickets)covered.add(t.join('-'));
  }
 }
 return {version:TOP3_PLACEMENT_VERSION,candidates,patterns,counts,added:counts.first+counts.second+counts.third};
}
