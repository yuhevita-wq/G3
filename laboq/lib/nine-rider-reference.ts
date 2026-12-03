import type {Entry} from './bank.ts';
import type {EvidenceAxis} from './composite-reference.ts';
import {expandReference,mergeReference,type ReferencePattern} from './reference-tickets.ts';
export const NINE_RIDER_VERSION='NINE_RIDER_REFERENCE_V2';
type Metric='win'|'top2'|'top3';
// These are smoothed historical indices, not calibrated target-race probabilities.
// Equal axis weights do not count overlapping histories as independent trials.
export function nineRiderRanking(axes:EvidenceAxis[],entries:Entry[],metric:Metric){
 const active=new Set(entries.filter(e=>!e.absent).map(e=>e.car));
 const scores=new Map<number,number[]>();
 const count=(r:EvidenceAxis['rows'][number])=>r.first+(metric==='win'?0:r.second)+(metric==='top3'?r.third:0);
 for(const axis of axes){
  const valid=axis.rows.filter(r=>active.has(r.entry.car)&&r.available&&r.starts>0),starts=valid.reduce((s,r)=>s+r.starts,0);
  if(!starts)continue;
  const prior=valid.reduce((s,r)=>s+count(r),0)/starts;
  for(const r of valid){const own=scores.get(r.entry.car)??[];own.push((count(r)+5*prior)/(r.starts+5));scores.set(r.entry.car,own);}
 }
 return [...scores].map(([car,values])=>({car,index:values.reduce((s,v)=>s+v,0)/values.length,axes:values.length})).sort((a,b)=>b.index-a.index||a.car-b.car);
}
export function nineRiderReference(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null=null){
 const rankings={win:nineRiderRanking(axes,entries,'win'),top2:nineRiderRanking(axes,entries,'top2'),top3:nineRiderRanking(axes,entries,'top3')};
 const take=(metric:Metric,n:number)=>{const r=rankings[metric],cut=r[n-1]?.index;return cut===undefined?r.map(x=>x.car):r.filter(x=>x.index>=cut).map(x=>x.car);};
 const nominees={heads:take('win',2),seconds:take('top2',3),thirds:take('top3',4)};
 const active=new Set(entries.filter(e=>!e.absent).map(e=>e.car)),flat=lines?.flat()??[];
 const lineReady=active.size===9&&!!lines?.length&&lines.every(l=>l.length>0)&&flat.length===9&&new Set(flat).size===9&&flat.every(c=>active.has(c));
 const groups=new Map<string,{kind:'AAA'|'AAB'|'ABB'|'ABA';first:number;second:number;thirds:Set<number>}>();
 if(lineReady){
  const lineOf=(c:number)=>lines!.findIndex(l=>l.includes(c));
  const record=(kind:'AAA'|'AAB'|'ABB'|'ABA',a:number,b:number,c:number)=>{
   if(new Set([a,b,c]).size!==3)return;
   const key=`${kind}-${a}-${b}`,group=groups.get(key)??{kind,first:a,second:b,thirds:new Set<number>()};group.thirds.add(c);groups.set(key,group);
  };
  // Enumerate adjacent teammates first. Every combination needs an explicit
  // line relationship and the historical evidence for its actual position.
  for(let li=0;li<lines!.length;li++){
   const line=lines![li];
   for(let i=0;i<line.length-1;i++)for(const [a,b] of [[line[i],line[i+1]],[line[i+1],line[i]]]){
    if(nominees.heads.includes(a)&&nominees.seconds.includes(b))
     for(const c of nominees.thirds)record(lineOf(c)===li?'AAA':'AAB',a,b,c);
    if(nominees.seconds.includes(a)&&nominees.thirds.includes(b))
     for(const h of nominees.heads)record(lineOf(h)===li?'AAA':'ABB',h,a,b);
    if(nominees.heads.includes(a)&&nominees.thirds.includes(b))
     for(const s of nominees.seconds.filter(c=>lineOf(c)!==li))record('ABA',a,s,b);
   }
  }
 }
 const order={AAA:0,AAB:1,ABB:2,ABA:3};
 const rawPatterns:ReferencePattern[]=[...groups.values()].sort((a,b)=>order[a.kind]-order[b.kind]||a.first-b.first||a.second-b.second).map(g=>{
  const third=[...g.thirds].sort((a,b)=>a-b),fields:[number[],number[],number[]]=[[g.first],[g.second],third];
  const tickets=third.map(c=>[g.first,g.second,c] as [number,number,number]);
  const titles={AAA:`同ライン内の決着：${g.first}→${g.second}`,AAB:`${g.first}→${g.second}のライン筋＋別線3着`,ABB:`別線${g.first}番の頭＋${g.second}番のライン連対`,ABA:`${g.first}番のラインが1・3着、別線${g.second}番が割り込む形`};
  const reasons={AAA:'同ライン内で隣接する2人を含む決着。',AAB:'並びで隣接する2人を1・2着に置き、別線の入着候補を3着へ。',ABB:'別線の勝ち切り候補を頭、同ラインで隣接する2人を2・3着へ。',ABA:'同ラインの隣接する2人が1・3着、別線の連対候補が2着へ入るクロス。中心案とは別に確認・合算する形です。'};
  return {id:`nine-${g.kind.toLowerCase()}-${g.first}-${g.second}`,category:g.kind==='ABA'?'追加展開（クロス）':'中心案',title:titles[g.kind],reason:reasons[g.kind]+' 各車は9車の過去実績による着順別候補にも該当しています。並びの隣接は決着を保証するものではありません。',fields,tickets,points:tickets.length};
 });
 // Compress only when the resulting formation is exactly the same ticket set.
 // No union of fields is allowed to invent a new cross-line combination.
 const patterns:ReferencePattern[]=[],used=new Set<string>();
 for(const p of rawPatterns){
  if(used.has(p.id))continue;
  let combined=p;
  for(const q of rawPatterns){
   if(q.id===p.id||used.has(q.id)||q.category!==p.category||q.id.split('-')[1]!==p.id.split('-')[1])continue;
   const fields=combined.fields.map((f,i)=>[...new Set([...f,...q.fields[i]])].sort((a,b)=>a-b)) as [number[],number[],number[]];
   const expanded=expandReference(fields),union=mergeReference([combined,q]);
   if(expanded.length!==union.length||expanded.some((t,i)=>t.join('-')!==union[i].join('-')))continue;
   const kind=p.id.split('-')[1],titles:Record<string,string>={aaa:'同ライン内の決着',aab:'同ライン1・2着＋別線3着',abb:'別線頭＋同ライン2・3着',aba:'同ライン1・3着に別線が割り込む形'};
   combined={...combined,fields,tickets:union,points:union.length,title:titles[kind]};used.add(q.id);
  }
  used.add(p.id);patterns.push(combined);
 }
 const primary=patterns.filter(p=>p.category==='中心案'),tickets=mergeReference(primary),allTickets=mergeReference(patterns);
 const reason=!lineReady?'並びが9車の出走表と一致するまで買い目を保留します。':!tickets.length?'着順別の実績候補とラインの形が揃わないため、中心案は保留します。':'ライン筋・別線頭の形を中心案にし、割り込みのクロスは追加展開へ分けています。';
 return {version:NINE_RIDER_VERSION,rankings,nominees,lineReady,reason,heads:[...new Set(tickets.map(t=>t[0]))],seconds:[...new Set(tickets.map(t=>t[1]))],thirds:[...new Set(tickets.map(t=>t[2]))],patterns,tickets,allTickets};
}
