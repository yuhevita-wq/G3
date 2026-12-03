import type {Race} from '../bank.ts';
import {expand,validateLines,type Block} from '../formation.ts';
import {ticketKey,type VehicleTicket,type SevenMarket} from '../seven-markets.ts';
import type {wideMarkAxes} from './mark-features.ts';
import {connectedTrifectaFormation,type TrifectaProfiles} from './trifecta-order.ts';
import {selectTrifectaScenario,usesTrifectaScenarios} from './trifecta-scenarios.ts';

type MarkAxes=ReturnType<typeof wideMarkAxes>;
const QUINELLA_LIMIT=4;

type Triple=[number,number,number];
type MarkTicket=VehicleTicket&{reasons:string[]};
type MarkFormation={slots:Block['fields'];tickets:MarkTicket[];reason:string};
const markWeight:Readonly<Record<string,number>>={'◎':1,'○':0.8,'▲':0.65,'△':0.5};

const pairKey=(a:number,b:number)=>ticketKey('wide',[a,b])!;
const rankByScore=<T extends {key:string;score:number}>(a:T,b:T)=>b.score-a.score||a.key.localeCompare(b.key);

function linkedTicketContext(race:Race,axes:MarkAxes,wide:readonly string[]){
 const active=race.entries?.filter(entry=>!entry.absent).map(entry=>entry.car)??[];
 const lines=race.lines;
 const verified=validateLines(lines,active);
 const positions=new Map(verified?lines!.flatMap((line,index)=>line.map((car,position)=>[car,{index,position}] as const)):[]);
 const adjacent=(a:number,b:number)=>{
  const first=positions.get(a),second=positions.get(b);
  return !!first&&!!second&&first.index===second.index&&Math.abs(first.position-second.position)===1;
 };
 const sameLine=(a:number,b:number)=>positions.has(a)&&positions.get(a)?.index===positions.get(b)?.index;
 const riders=new Map(active.map(car=>{
  const marks=axes.flatMap(axis=>axis.rows.filter(row=>row.entry.car===car&&row.starts>0&&markWeight[row.mark]).map(row=>({axis:axis.name,row,weight:markWeight[row.mark]*row.starts/(row.starts+10)})));
  const weight=marks.reduce((sum,mark)=>sum+mark.weight,0);
  const placement=[0,1,2].map(rank=>weight?marks.reduce((sum,{row,weight})=>
   sum+weight*([row.first,row.second,row.third][rank]+1)/(row.starts+9),0)/weight:1/9);
  const top=marks.sort((a,b)=>b.weight-a.weight)[0];
  return [car,{placement,reason:top&&top.axis+' '+top.row.mark+car}] as const;
 }));
 const roots=new Set(wide);
 const rootCars=new Set([...roots].flatMap(pair=>pair.split('-').map(Number)));
 const markedPairs=new Map<string,{axisScores:number[];reasons:string[]}>();
 for(const axis of axes){
  const marked=axis.rows.filter(row=>active.includes(row.entry.car)&&row.starts>0&&markWeight[row.mark]);
  for(const [index,first] of marked.entries()){
   for(const second of marked.slice(index+1)){
    if(markWeight[first.mark]<0.8&&markWeight[second.mark]<0.8)continue;
    const key=pairKey(first.entry.car,second.entry.car);
    const record=markedPairs.get(key)??{axisScores:[],reasons:[]};
    const sample=Math.min(first.starts,second.starts);
    record.axisScores.push(markWeight[first.mark]*markWeight[second.mark]*sample/(sample+10));
    record.reasons.push(`${axis.name} ${first.mark}${first.entry.car}・${second.mark}${second.entry.car}`);
    markedPairs.set(key,record);
   }
  }
 }
 const pairsForTickets=(roots.size?active:[]).flatMap((a,i)=>active.slice(i+1).flatMap(b=>{
  const key=pairKey(a,b),mark=markedPairs.get(key),root=roots.has(key);
  const linked=(rootCars.has(a)||rootCars.has(b))&&adjacent(a,b);
  if(!root&&!mark&&!linked)return [];
  const [best=0,...otherScores]=[...(mark?.axisScores??[])].sort((a,b)=>b-a);
  const corroboration=otherScores.reduce((sum,score)=>sum+score,0)/Math.max(1,otherScores.length);
  return [{key,cars:[a,b] as const,root,score:best+0.2*corroboration+(root?0.15:0)+(linked?0.12:0),
   reasons:[...(mark?.reasons??[riders.get(a)?.reason,riders.get(b)?.reason].filter((reason):reason is string=>!!reason)),
    ...(root?['ワイド本線']:[]),...(linked?['ラインで前後に並ぶ']:[])]}];
 })).sort(rankByScore);
 const edges=new Map(pairsForTickets.map(pair=>[pair.key,pair]));
 const triples=active.flatMap((a,i)=>active.slice(i+1).flatMap((b,j)=>active.slice(i+j+2).flatMap(c=>{
  const ab=edges.get(pairKey(a,b)),ac=edges.get(pairKey(a,c)),bc=edges.get(pairKey(b,c));
  const links=[ab,ac,bc].filter(edge=>edge!==undefined);
  if(links.length<2||!links.some(edge=>edge.root))return [];
  const reasons=[...new Set(links.flatMap(edge=>edge.reasons))];
  return [{key:ticketKey('trio',[a,b,c])!,cars:[a,b,c] as Triple,
   score:links.reduce((sum,edge)=>sum+edge.score,0),reasons,
}];
 }))).sort(rankByScore);
 return {riders,edges,pairs:pairsForTickets,triples,verified,sameLine};
}

type LinkedTicketContext=ReturnType<typeof linkedTicketContext>;

function markedQuinella(context:LinkedTicketContext):MarkTicket[]{
 const roots=context.pairs.filter(pair=>pair.root);
 if(!roots.length)return [];
 const core=new Set(roots.flatMap(pair=>pair.cars));
 const extensions=context.pairs.filter(pair=>!pair.root&&pair.cars.some(car=>core.has(car)));
 return [...roots,...extensions].slice(0,QUINELLA_LIMIT)
  .map(({key,reasons})=>({kind:'quinella',key,unit:100,reasons}));
}

function markedExactaAxis(context:LinkedTicketContext){
 const rootScores=new Map<number,number[]>();
 for(const {cars,score,root} of context.pairs){
  if(!root)continue;
  for(const car of cars){
   const scores=rootScores.get(car)??[];
   if(scores.length<2)scores.push(score);
   rootScores.set(car,scores);
  }
 }
 const strength=[...rootScores].map(([car,scores])=>({
  car,total:scores.reduce((sum,score)=>sum+score,0),best:scores[0],
 })).sort((a,b)=>b.total-a.total||b.best-a.best||a.car-b.car);
 return strength[0]?.car;
}

function markedExacta(context:LinkedTicketContext):MarkTicket[]{
 if(!context.verified)return [];
 const axis=markedExactaAxis(context);
 if(axis===undefined)return [];
 const eligible=context.pairs.flatMap(({cars,reasons,root})=>{
  if(!cars.includes(axis))return [];
  const other=cars[0]===axis?cars[1]:cars[0];
  const keys=[axis+'-'+other,other+'-'+axis];
  const sameLine=context.sameLine(axis,other);
  const note='軸'+axis+'番・'+(sameLine?'同ライン':'別ライン')+'の'+other+'番と折り返し';
  return [{root,sameLine,keys,reasons:[note,...reasons]}];
 });
 const roots=eligible.filter(pair=>pair.root);
 const extensions=eligible.filter(pair=>!pair.root);
 const first=roots[0]??extensions[0];
 if(!first)return [];
 const remainingRoots=roots.filter(pair=>pair!==first);
 const remainingExtensions=extensions.filter(pair=>pair!==first);
 const second=remainingRoots[0]??remainingExtensions.find(pair=>pair.sameLine!==first.sameLine)??remainingExtensions[0];
 const selected=second?[first,second]:[first];
 const ranked=selected.flatMap(({keys,reasons})=>keys.map(key=>({key,reasons})));
 const unitsPerPick=Math.floor(12/ranked.length);
 const remainder=12%ranked.length;
 return ranked.map(({key,reasons},index)=>({kind:'exacta',key,reasons,unit:100*(unitsPerPick+Number(index<remainder))}));
}

function markedTrio(context:LinkedTicketContext):MarkFormation[]{
 if(!context.verified)return [];
 const anchors=context.pairs.filter(pair=>pair.root).slice(0,2);
 const core=new Set(anchors.flatMap(anchor=>anchor.cars));
 const byKey=new Map(context.triples.map(row=>[row.key,row]));
 const nominated=new Set<string>();
 const plans=anchors.map(({key,cars:[a,b]})=>{
  const thirds=context.triples.filter(row=>!nominated.has(row.key)&&row.cars.includes(a)&&row.cars.includes(b)).map(row=>{
   const third=row.cars.find(car=>car!==a&&car!==b)!;
   const firstLink=context.edges.get(pairKey(a,third))?.score??0;
   const secondLink=context.edges.get(pairKey(b,third))?.score??0;
   const score=(firstLink+secondLink)/2+(context.riders.get(third)?.placement[2]??0);
   return {...row,third,score,core:core.has(third)};
  }).sort((a,b)=>Number(b.core)-Number(a.core)||rankByScore(a,b)).slice(0,3);
  for(const row of thirds)nominated.add(row.key);
  return {key,a,b,thirds:thirds.map(row=>row.third)};
 });
 const sharedThirds=[...new Set(plans.flatMap(plan=>plan.thirds))];
 return plans.flatMap(({key,a,b,thirds},index)=>{
  const candidates=[...new Set([...thirds,...sharedThirds])].flatMap(third=>{
   const key=ticketKey('trio',[a,b,third]);
   if(!key||nominated.has(key)&&!thirds.includes(third))return [];
   nominated.add(key);
   const reasons=byKey.get(key)?.reasons??['別のフォーメーションで選んだ紐'];
   return [{key,third,reasons}];
  });
  if(!candidates.length)return [];
  return [{
   slots:[[a],[b],candidates.map(row=>row.third)] as Block['fields'],
   reason:'ワイド軸'+(index+1)+' '+key,
   tickets:candidates.map(({key,reasons})=>({kind:'trio' as const,key,reasons,unit:200})),
  }];
 });
}

type TrifectaLinkedTickets=Readonly<Record<'exacta'|'quinella',readonly {key:string}[]>>;

function linkedTrifecta(plan:ReturnType<typeof connectedTrifectaFormation>,linked:TrifectaLinkedTickets):MarkFormation[]{
 if(!plan)return [];
 const {first,seconds,thirds}=plan;
 const a=first.car;
 const exacta=new Set(linked.exacta.map(ticket=>ticket.key));
 const quinella=new Set(linked.quinella.map(ticket=>ticket.key));
 const tickets=seconds.flatMap(({car:b})=>{
  const matches=[
   exacta.has(a+'-'+b)?'2車単':null,
   quinella.has(pairKey(a,b))?'2車複':null,
   '3連複',
  ].filter(Boolean);
  return thirds.filter(({car:c})=>c!==b).map(({car:c})=>({
   kind:'trifecta' as const,key:[a,b,c].join('-'),unit:100,reasons:[matches.join('・')+'と連動'],
  }));
 });
 return [{
  slots:[[a],seconds.map(rider=>rider.car),thirds.map(rider=>rider.car)],
  tickets,reason:'末広がり・3連複と同じ3人',
 }];
}

function scenarioTrifecta(plan:ReturnType<typeof selectTrifectaScenario>,trioKeys:readonly string[]):MarkFormation[]{
 if(!plan)return [];
 const trio=new Set(trioKeys);
 const {anchor,others,positions}=plan;
 return positions.map(position=>{
  const slots:Block['fields']=[others,others,others];
  slots[position]=[anchor];
  const tickets=expand(slots).map(cars=>({
   kind:'trifecta' as const,key:cars.join('-'),unit:100,
   reasons:trio.has(ticketKey('trio',cars)!)?['3連複と同じ3人']:[],
  }));
  return {slots,tickets,reason:'ワイド軸'+anchor+'番を'+(position+1)+'着'};
 });
}

export const LINKED_MARKETS=['quinella','trio','exacta','trifecta'] as const;
export type LinkedMarket=typeof LINKED_MARKETS[number];

export function buildLinkedTickets(race:Race,axes:MarkAxes,wide:readonly string[],
 markets:Partial<Record<LinkedMarket,SevenMarket>>|undefined,profiles:TrifectaProfiles,baseWide:readonly string[]=wide){
 const context=linkedTicketContext(race,axes,wide);
 const quinella=markets?.quinella?.status==='not_offered'?[]:markedQuinella(context);
 const trio=markets?.trio?.status==='not_offered'?[]:markedTrio(context);
 const exacta=markets?.exacta?.status==='not_offered'?[]:markedExacta(context);
 const trioKeys=trio.flatMap(group=>group.tickets.map(ticket=>ticket.key));
 const trifecta=markets?.trifecta?.status==='not_offered'?[]:usesTrifectaScenarios(race.date,profiles.length)?
  scenarioTrifecta(selectTrifectaScenario(profiles,baseWide),trioKeys):
  linkedTrifecta(connectedTrifectaFormation(profiles,wide,trioKeys),{quinella,exacta});
 return {quinella,trio,exacta,trifecta};
}
