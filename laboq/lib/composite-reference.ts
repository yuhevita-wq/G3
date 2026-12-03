import {EXTRA_AXES,REMOVED_AXES} from './axis-catalog.ts';
import {withAxisContext} from './axis-context.ts';
import {riderMarks, type MarkInput} from './marks.ts';
import type {Entry, Race, Scope} from './bank.ts';
import {expandReference, type ReferencePattern} from './reference-tickets.ts';

export const REFERENCE_VERSION='COMPOSITE_REFERENCE_V6_1';
export const REFERENCE_AXES=[
 {id:'track',name:'同バンク',scope:{track:true,type:false,day:false}},
 {id:'type',name:'同レース種別',scope:{track:false,type:true,day:false}},
 {id:'length',name:'同周長',scope:{track:false,type:false,day:false,length:true}},
 {id:'role',name:'同ライン役割',scope:{track:false,type:false,day:false,role:true}},
] satisfies {id:string;name:string;scope:Scope}[];
export type EvidenceRow={entry:Entry;mark:string;starts:number;first:number;second:number;third:number;available:boolean};
export type EvidenceAxis={id:string;name:string;rows:EvidenceRow[]};
export function referenceEvidence(inputs:MarkInput[],race:Race,tracks:string[],types:string[],start:string,grade:boolean,sameClass=false,includeAdditional=false):EvidenceAxis[]{
 const selectedRace=includeAdditional?withAxisContext(inputs,race):race;
 const selectedAxes=includeAdditional?[...REFERENCE_AXES,...EXTRA_AXES.map(a=>({...a,scope:{track:false,type:false,day:false,extra:a.id} satisfies Scope}))]:REFERENCE_AXES;
 return selectedAxes.filter(axis=>!includeAdditional||!REMOVED_AXES.has(axis.id)).map(axis=>({...axis,rows:riderMarks(inputs,selectedRace,tracks,types,start,grade,axis.scope,sameClass).map(r=>({entry:r.entry,mark:r.mark,starts:r.selected?.starts??0,first:r.selected?.first??0,second:r.selected?.second??0,third:r.selected?.third??0,available:r.score!==null}))}));
}
const unique=(xs:number[])=>[...new Set(xs)].sort((a,b)=>a-b);
const upper=(mark:string)=>mark==='◎'||mark==='○';
const placed=(mark:string)=>mark==='▲'||mark==='△';
type QualityGroup='core'|'support'|'none';
export function markQuality(symbols:string[]){
 const has=(symbol:string)=>symbols.includes(symbol),repeated=(symbol:string)=>symbols.filter(s=>s===symbol).length>1;
 // Qualitative cohorts, not additive scores. More copies within a cohort
 // never promote a rider above another member of that cohort.
 const upperGroup:QualityGroup=has('◎')||repeated('○')?'core':has('○')?'support':'none';
 const placeGroup:QualityGroup=has('▲')||repeated('△')?'core':has('△')?'support':'none';
 return {upperGroup,placeGroup,
  upperProfile:has('◎')?'◎を含む上位評価':repeated('○')?'○が重なる上位評価':has('○')?'○の単独評価':'上位印なし',
  placeProfile:has('▲')?'▲を含む相手評価':repeated('△')?'△が重なる相手評価':has('△')?'△の単独評価':'相手印なし'};
}
function qualityCohort<T>(rows:T[],group:(r:T)=>QualityGroup,minimum:number):T[]{
 const picked:T[]=[];
 for(const level of ['core','support'] as const){picked.push(...rows.filter(r=>group(r)===level));if(picked.length>=minimum)break;}
 return picked;
}
// Uncertainty of the historical win rate, not the probability of the target race.
export function winInterval(first:number,starts:number):[number,number]{
 if(!starts)return [0,1];
 const z=1.959963984540054,p=first/starts,d=1+z*z/starts;
 const center=(p+z*z/(2*starts))/d,half=z*Math.sqrt(p*(1-p)/starts+z*z/(4*starts*starts))/d;
 return [center-half,center+half];
}
export function compositeReference(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null){
 const activeEntries=entries.filter(e=>!e.absent),active=new Set(activeEntries.map(e=>e.car));
 // Every axis contributes its available rider evidence. Missing one rider
 // or an entire axis never vetoes combinations supported by the others.
 const complete=(a:EvidenceAxis)=>activeEntries.every(e=>a.rows.some(r=>r.entry.car===e.car&&r.available&&r.starts>0));
 const hasEvidence=(a:EvidenceAxis)=>a.rows.some(r=>active.has(r.entry.car)&&r.available&&r.starts>0);
 const usable=axes.filter(hasEvidence);
 const coverage=axes.map(a=>({id:a.id,name:a.name,known:activeEntries.filter(e=>a.rows.some(r=>r.entry.car===e.car&&r.available&&r.starts>0)).length,total:activeEntries.length,used:usable.includes(a)}));
 const get=(a:EvidenceAxis,car:number)=>a.rows.find(r=>r.entry.car===car);
 const symbol=(a:EvidenceAxis,car:number)=>{const row=get(a,car);return row?.available&&row.starts>0?row.mark:'—';};
 const leaders=(a:EvidenceAxis)=>{
  const rows=a.rows.filter(r=>active.has(r.entry.car)&&r.available&&r.starts>0);
  const best=Math.max(0,...rows.map(r=>r.first/r.starts));
  return best>0?rows.filter(r=>r.first/r.starts===best).map(r=>r.entry.car):[];
 };
 const summaries=activeEntries.map(entry=>({entry,
  marks:axes.map(a=>({id:a.id,name:a.name,...get(a,entry.car),mark:symbol(a,entry.car),used:usable.includes(a)&&!!get(a,entry.car)?.available&&(get(a,entry.car)?.starts??0)>0})),
  upper:usable.filter(a=>upper(symbol(a,entry.car))).length,
  primary:usable.filter(a=>symbol(a,entry.car)==='◎').length,
  secondary:usable.filter(a=>symbol(a,entry.car)==='○').length,
  ...markQuality(usable.map(a=>symbol(a,entry.car))),
  place:usable.filter(a=>placed(symbol(a,entry.car))).length,
  winLead:usable.filter(a=>leaders(a).includes(entry.car)).length,
 }));
 const notices:string[]=[];
 for(const a of axes.filter(a=>!usable.includes(a)))notices.push(`${a.name}：全選手が実績なしです。${usable.length?'ほかの項目で確認できる印を組み合わせます。':'ほかの項目にも集計条件に合う印がありません。'}`);
 for(const a of usable.filter(a=>!complete(a))){const missing=activeEntries.filter(e=>{const r=get(a,e.car);return !r?.available||!r.starts;}).map(e=>`${e.car}番`);notices.push(`${a.name}は総合判断に使用しています。実績のある選手の印を採用し、${missing.join('・')}のこの項目だけ未評価とします。`);}
 const flat=lines?.flat()??[];
 const lineReady=!!lines?.length&&lines.every(l=>l.length>0)&&flat.length===active.size&&new Set(flat).size===flat.length&&flat.every(c=>active.has(c));
 const lineFor=(car:number)=>lineReady?lines!.find(l=>l.includes(car)):undefined;
 const required=REFERENCE_AXES.map(a=>a.id);
 const allAxesReady=required.every(id=>usable.some(a=>a.id===id&&complete(a)));
 // A first-place lock needs agreement AND sample-size-aware win evidence in
 // race type and current role. Track/circumference are overlapping observations.
 const fixed=allAxesReady&&lineReady?summaries.find(s=>usable.every(a=>get(a,s.entry.car)?.mark==='◎'&&leaders(a).length===1&&leaders(a)[0]===s.entry.car)&&['type','role'].every(id=>{
  const a=usable.find(a=>a.id===id)!,own=get(a,s.entry.car)!;
  return activeEntries.filter(e=>e.car!==s.entry.car).every(e=>{const rival=get(a,e.car)!;return winInterval(own.first,own.starts)[0]>winInterval(rival.first,rival.starts)[1];});
 }))?.entry.car:null;
 // Keep the entire qualitative cohort. Two and three supporting marks do
 // not become a ranking or an automatic first-place lock.
 let heads=fixed?[fixed]:qualityCohort(summaries,s=>s.upperGroup,2).map(s=>s.entry.car);
 if(!fixed&&heads.length===1)heads=[];
 const marked=unique(summaries.filter(s=>s.upper+s.place>0).map(s=>s.entry.car));
 const rivals=fixed?qualityCohort(summaries.filter(s=>s.entry.car!==fixed),s=>s.upperGroup,1).map(s=>s.entry.car):heads;
 const cores=unique([...heads,...rivals]);
 const remaining=summaries.filter(s=>!cores.includes(s.entry.car));
 const placeRows=qualityCohort(remaining,s=>s.placeGroup,1);
 // If no separate ▲/△ candidate exists, use the strongest remaining upper
 // candidate as a finishing partner. Never fill from unmarked riders.
 const places=(placeRows.length?placeRows:qualityCohort(remaining,s=>s.upperGroup,1)).map(s=>s.entry.car);
 const chosen=unique([...cores,...places]);
 const qualityText=(cars:number[])=>cars.map(c=>{const s=summaries.find(s=>s.entry.car===c)!;return `${c}番（${s.upperProfile}）`;}).join('、');
 const patterns:ReferencePattern[]=[],covered=new Set<string>();
 const add=(id:string,category:string,title:string,reason:string,fields:[number[],number[],number[]])=>{
  const clean=fields.map(f=>unique(f.filter(c=>active.has(c)))) as [number[],number[],number[]];
  const tickets=expandReference(clean);
  if(!tickets.length||tickets.every(t=>covered.has(t.join('-'))))return;
  patterns.push({id,category,title,reason,fields:clean,tickets,points:tickets.length});
  tickets.forEach(t=>covered.add(t.join('-')));
 };
 const splitSupport=(head:number,second:number,third:number)=>usable.filter(a=>upper(symbol(a,head))&&upper(symbol(a,second))&&placed(symbol(a,third)));
 const conditionalSplit=(id:string,category:string,head:number,third:number,seconds:number[])=>{
  const supported=seconds.filter(second=>splitSupport(head,second,third).length>0);
  if(!supported.length)return;
  const basis=unique(supported.flatMap(second=>splitSupport(head,second,third).map(a=>usable.indexOf(a)))).map(i=>usable[i].name).join('・');
  add(id,category,`${head}番が勝ち、${third}番が3着へ回る形`,`${basis}で${head}番と2着候補が◎・○、${third}番が▲・△となる組み合わせだけを補完。`,[[head],supported,[third]]);
 };
 const centralPair=(a:number,b:number,id:string)=>{
  const pair=[a,b],shared=lineFor(a),support=usable.filter(axis=>upper(symbol(axis,a))&&upper(symbol(axis,b)));
  const contextThird=heads.filter(c=>!pair.includes(c)&&support.some(axis=>placed(symbol(axis,c))));
  const tail=shared?.includes(b)&&pair.every(c=>shared.indexOf(c)<2)?shared.slice(2).filter(c=>chosen.includes(c)):[];
  const third=unique([...places,...contextThird,...tail]).filter(c=>!pair.includes(c));
  add(id,'中心案',`${pair.join('・')}番の1・2着折り返し`,`${support.length?`${support.map(axis=>axis.name).join('・')}で◎・○となる組`:'別項目で上位評価となる2人の組'}。${!lineReady?'並び未確認の暫定案。':shared?.includes(b)?'同ラインの2人。':'別線の2人。'}3着は選んだ相手と、この組に対する2・3着評価のある候補だけ。`,[pair,pair,third]);
  for(const [head,last] of [[a,b],[b,a]])conditionalSplit(`${id}-split-${head}`,'別展開の補完',head,last,chosen.filter(c=>!pair.includes(c)));
 };
 const mode=fixed?'頭固定':heads.length===2?'2人の折り返し':heads.length>2?'頭分散':'判断保留';
 const decision=fixed?`${fixed}番は採用項目すべて◎かつ勝率単独首位。同種別・同役割では、過去勝率の95%区間も全相手と分かれるため、頭固定の参考形にします。`:heads.length===2?`${qualityText(heads)}の折り返しを中心にします。相手を挟む別案は、その順序を支える印がある場合だけ追加します。`:heads.length>2?`${qualityText(heads)}の評価は残し、まず同じ項目で◎・○となる組を使います。組が揃わない候補も、別項目の上位印と相手印から複合で組めるか確認します。`:!usable.length?'集計条件に合う出走実績から印を算出できません。':'頭候補を複数立てられず、頭固定の裏付けも不足しているため保留します。';
 const placeDecision=places.length?`2・3着の相手：${places.map(c=>{const s=summaries.find(s=>s.entry.car===c)!;return `${c}番（${placeRows.length?s.placeProfile:s.upperProfile+'から補完'}）`;}).join('、')}。同じ評価の傾向なら、2個と3個の差だけでは候補を切り捨てません。`:'独立した2・3着相手の候補はありません。同じ項目で2・3着評価のある別候補や、成立するラインの関係から組める形だけを出します。';
 if(!lineReady)notices.push('並び未確認：印の比較による暫定案です。ライン連動・頭固定は保留しています。');
 if(fixed){
  add('fixed-main','中心案',`${fixed}番の頭固定`,`${decision}相手も上位評価の候補層へ絞り、3着は上位相手と相手評価の候補層。`,[[fixed],rivals,chosen.filter(c=>c!==fixed)]);
  for(const rival of rivals)conditionalSplit(`fixed-place-${rival}`,'別展開の補完',fixed,rival,places);
 }else if(heads.length===2){
  centralPair(heads[0],heads[1],'pair-main');
 }else if(heads.length>2){
  const pairs=new Map<string,[number,number]>(),represented=new Set<number>();
  for(const axis of usable){const upperCars=heads.filter(c=>upper(symbol(axis,c)));for(let i=0;i<upperCars.length;i++)for(let j=i+1;j<upperCars.length;j++){const pair=unique([upperCars[i],upperCars[j]]) as [number,number];pairs.set(pair.join('-'),pair);}}
  for(const [key,[a,b]] of [...pairs].sort(([a],[b])=>a.localeCompare(b))){centralPair(a,b,`pair-${key}`);represented.add(a);represented.add(b);}
  // A lone upper nomination keeps its own branch with its actual co-upper
  // partner, rather than crossing it with every other head candidate.
  for(const head of heads.filter(c=>!represented.has(c))){
   const partners=unique(usable.filter(a=>upper(symbol(a,head))).flatMap(a=>a.rows.filter(r=>r.entry.car!==head&&active.has(r.entry.car)&&upper(symbol(a,r.entry.car))).map(r=>r.entry.car)));
   if(expandReference([[head],partners,places.filter(c=>c!==head)]).length){
    add(`separate-${head}`,'中心案',`${head}番が勝つ別案`,'同じ項目で◎・○となる相手を2着に置く分岐。',[[head],partners,places.filter(c=>c!==head)]);
   }else if(places.length){
    const peers=heads.filter(c=>c!==head);
    const sources=[head,...peers].map(car=>`${car}番：${usable.filter(a=>upper(symbol(a,car))).map(a=>`${a.name}${symbol(a,car)}`).join('・')}`).join(' ／ ');
    add(`combined-${head}`,'中心案',`${head}番が勝つ項目をまたぐ複合案`,`${sources}。同じ項目の組が揃わないため、別項目の上位印を1・2着側、選んだ相手印を3着側として組み合わせます。`,[[head],peers,places.filter(c=>c!==head)]);
   }
  }
 }
 if(lineReady&&heads.length){
  for(const head of heads){
   const line=lineFor(head)!,position=line.indexOf(head),partner=line[position===0?1:position-1];
   if(partner===undefined||!chosen.includes(partner))continue;
   const outside=chosen.filter(c=>!line.includes(c));
   const tail=position<=1?line.slice(2).filter(c=>chosen.includes(c)):[];
   const third=unique([...outside,...tail]).filter(c=>c!==head&&c!==partner);
   add(`line-pair-${head}`,'ライン連動',`${head}―${partner}の順で連係`,`${line.join('―')}の隣接2人が、どちらも印の質から選んだ候補。無印の相手や3番手は一律に足しません。`,[[head],[partner],third]);
   conditionalSplit(`line-split-${head}`,'ライン連動',head,partner,outside);
   if(!fixed&&heads.includes(partner)){
    add(`reverse-${head}`,'逆転の補完',`${partner}番が先着、${head}番が残る`,`${partner}番自身も同じ中心評価の頭候補のため、隣接2人の逆順を補完。`,[[partner],[head],third]);
    conditionalSplit(`reverse-split-${head}`,'逆転の補完',partner,head,outside);
   }
  }
 }
 const usedCars=unique(patterns.flatMap(p=>p.tickets.flat()));
 const pairAdded=usedCars.filter(c=>!chosen.includes(c));
 const lineAdded:number[]=[];
 const canCompose=patterns.length>0;
 const failureReason=!marked.length?'集計条件に合う印がなく、複合からも買い目を組めません。':'各項目の使える印とラインを複合しましたが、1・2着側と相手側の候補が揃わず、重複しない3人の買い目を組めません。';
 const rankedSummaries=summaries.map(s=>({...s,selection:!heads.length?'判断保留':heads.includes(s.entry.car)?'頭候補':rivals.includes(s.entry.car)?'上位相手':places.includes(s.entry.car)?'2・3着相手':pairAdded.includes(s.entry.car)?'同項目の上位相手':'今回は保留'}));
 return {version:REFERENCE_VERSION,axes,coverage,canCompose,summaries:rankedSummaries,usable:usable.map(a=>a.id),singleAxisName:usable.length===1?usable[0].name:null,heads:unique(heads),rivals:unique(rivals),places:unique(places),chosen,lineAdded,pairAdded,fixed:fixed??null,mode:canCompose?mode:'組み立て不可',decision:canCompose?decision:failureReason,placeDecision,marked,lineReady,patterns,notices};
}
