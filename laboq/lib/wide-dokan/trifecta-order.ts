import {ticketKey} from '../seven-markets.ts';
import type {Entry,History,Race} from '../bank.ts';
import {validateLines} from '../formation.ts';
import {classBucket,raceTypeKey} from '../race-type.ts';
import {roleOfCar,ROLE_NAMES} from '../rider-context.ts';

type RiderRecord={entry:Entry;history:History[]};
type Counts=[number,number,number,number];

export function trifectaProfiles(race:Race,records:RiderRecord[],types:readonly string[]){
 const active=records.filter(({entry})=>!entry.absent);
 if(!validateLines(race.lines,active.map(({entry})=>entry.car)))return [];
 const start=new Date(Date.parse(race.date)-365*86400000).toISOString().slice(0,10);
 const prior=1/active.length;
 return active.map(({entry,history})=>{
  const bucket=classBucket(entry.class);
  const stage=raceTypeKey(race.type,bucket);
  const role=roleOfCar(race.lines,entry.car)!;
  const overall:Counts=[0,0,0,0],context:Counts=[0,0,0,0];
  for(const row of history){
   if(row[0]<start||row[0]>=race.date||row[6]!==1||!bucket||classBucket(row[5])!==bucket||row[9]===null)continue;
   const rank=row[9]>=1&&row[9]<=3?row[9]:0;
   overall[0]++;
   if(rank)overall[rank]++;
   const relevance=Number(row[12]===role)+Number(!!stage&&raceTypeKey(types[row[2]],row[10]??bucket)===stage)
    +Number(!!race.grade&&row[4]===race.grade)*0.5;
   context[0]+=relevance;
   if(rank)context[rank]+=relevance;
  }
  const rates=[1,2,3].map(rank=>{
   const base=(overall[rank]+12*prior)/(overall[0]+12);
   return (context[rank]+28*base)/(context[0]+28);
  });
  const line=race.lines!.findIndex(line=>line.includes(entry.car));
  return {car:entry.car,rates,starts:overall[0],role,roleName:ROLE_NAMES[role],line,position:race.lines![line].indexOf(entry.car)};
 });
}

export type TrifectaProfiles=ReturnType<typeof trifectaProfiles>;

type TrifectaRider=TrifectaProfiles[number];

function secondScore(first:TrifectaRider,rider:TrifectaRider){
 return rider.rates[1]*(rider.line===first.line&&Math.abs(rider.position-first.position)===1?1.65:1);
}

export type TrifectaThirdCount=4|5|6|7|'all';

export function trifectaFormation(profiles:TrifectaProfiles,wide:readonly string[],thirdCount:TrifectaThirdCount,trioKeys:readonly string[]=[]){
 const nominated=new Set(wide.flatMap(pair=>pair.split('-').map(Number)));
 if(profiles.length<5||profiles.filter(profile=>profile.starts>0).length<3)return null;
 const first=profiles.filter(rider=>nominated.has(rider.car)).sort((a,b)=>b.rates[0]-a.rates[0]||a.car-b.car)[0];
 if(!first)return null;
 const others=profiles.filter(rider=>rider.car!==first.car);
 const rankedSeconds=others.toSorted((a,b)=>secondScore(first,b)-secondScore(first,a)||a.car-b.car);
 const seconds=rankedSeconds.slice(0,3);
 const rankThird=(a:TrifectaProfiles[number],b:TrifectaProfiles[number])=>b.rates[2]-a.rates[2]||a.car-b.car;
 const extraThirds=others.filter(rider=>!seconds.includes(rider)).sort(rankThird);
 const standardThird=extraThirds[0];
 const trioPairs=trioKeys.map(key=>key.split('-').map(Number)).filter(cars=>cars.includes(first.car))
  .map(cars=>cars.filter(car=>car!==first.car));
 const connects=(riders:TrifectaProfiles)=>trioPairs.some(pair=>pair.every(car=>riders.some(rider=>rider.car===car)));
 const last=seconds[2];
 if(trioPairs.length&&!connects([...seconds,standardThird])){
  const kept=[seconds[0],seconds[1],standardThird];
  const alternative=rankedSeconds.find(rider=>!kept.includes(rider)&&rider!==last
   &&secondScore(first,rider)>=secondScore(first,last)*0.95&&connects([...kept,rider]));
  if(alternative){
   seconds[2]=alternative;
   const remaining=extraThirds.slice(1).filter(rider=>rider!==alternative);
   extraThirds.splice(1,extraThirds.length-1,...[...remaining,last].sort(rankThird));
  }
 }
 const thirdPool=[...seconds,...extraThirds];
 const thirds=thirdCount==='all'?thirdPool:thirdPool.slice(0,thirdCount);
 return {first,seconds,thirds};
}

export function connectedTrifectaFormation(profiles:TrifectaProfiles,wide:readonly string[],trioKeys:readonly string[]){
 if(!trioKeys.length||profiles.length<5||profiles.filter(rider=>rider.starts>0).length<3)return null;
 const nominated=new Set(wide.flatMap(pair=>pair.split('-').map(Number)));
 const firsts=profiles.filter(rider=>nominated.has(rider.car)).sort((a,b)=>b.rates[0]-a.rates[0]||a.car-b.car);
 const selectedTrios=new Set(trioKeys);
 for(const first of firsts){
  const others=profiles.filter(rider=>rider.car!==first.car);
  const ranked=others.toSorted((a,b)=>secondScore(first,b)-secondScore(first,a)||a.car-b.car);
  const secondGroups=ranked.flatMap((a,i)=>ranked.slice(i+1).flatMap((b,j)=>[
   [a,b],...ranked.slice(i+j+2).map(c=>[a,b,c]),
  ]));
  const linked=(a:TrifectaRider,b:TrifectaRider)=>a===b||selectedTrios.has(ticketKey('trio',[first.car,a.car,b.car])!);
  const formations=secondGroups.flatMap(seconds=>{
   if(!seconds.every(a=>seconds.every(b=>linked(a,b))))return [];
   const additionalThirds=others.filter(rider=>!seconds.includes(rider)&&seconds.every(second=>linked(second,rider)))
    .sort((a,b)=>b.rates[2]-a.rates[2]||a.car-b.car);
   if(!additionalThirds.length)return [];
   return [{first,seconds,thirds:[...seconds,...additionalThirds]}];
  });
  const best=formations.sort((a,b)=>b.seconds.length-a.seconds.length||b.thirds.length-a.thirds.length)[0];
  if(best)return best;
 }
 return null;
}
