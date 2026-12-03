// Run from repository root with the JSON produced by research/wide_racecard_tactics.py.
import fs from 'node:fs';
import {podiumModel} from '../lib/wide-dokan/portfolio.ts';
import {streakPairs} from '../lib/wide-dokan/streak.ts';
import {markedWidePair,wideMarkAxes,wideMarkFeatures} from '../lib/wide-dokan/mark-features.ts';

const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const tactics=read(process.argv[2]);
const catalog=read('public/data/catalog.json');
const riders=new Map(catalog.riders.map(row=>[row.rider_key,row.id]));
const histories=new Map();
function getHistory(id){
 if(id===undefined)return [];
 if(!histories.has(id))histories.set(id,read(`public/data/riders/${id}.json`));
 return histories.get(id);
}
const markPolicies=new Map();
const periods=[[],[],[]], onePoint=[[],[],[]], atoms=new Set(), ticketAtoms=new Set();
for(const file of fs.readdirSync('public/data/wide-streak').sort()){
 const archive=read('public/data/wide-streak/'+file);
 for(const race of read('public/data/days/'+file)){
  const result=archive[race.id];
  if(!result||!race.entries)continue;
  const records=race.entries.map(entry=>({entry,history:getHistory(entry.id??riders.get(entry.key))}));
  const period=race.date<'2026-01-01'?0:race.date<'2026-04-01'?1:2;
  const axes=wideMarkAxes(race,records,catalog);
  for(const axis of axes){
   for(const symbols of ['◎○','◎▲','◎△','○▲','○△','▲△']){
    const pair=markedWidePair(axes,axis.id,symbols);
    if(!pair)continue;
    const cars=pair.split('-').map(Number);
    const relation=race.lines?.length?(race.lines.some(line=>cars.every(car=>line.includes(car)))?'same':'cross'):null;
    const field=records.filter(row=>!row.entry.absent).length;
    const gates=['all',relation,field===7?'seven':field===9?'nine':null].filter(Boolean);
    for(const gate of gates){
     const key=[axis.id,symbols,gate].join('/');
     if(!markPolicies.has(key))markPolicies.set(key,[[],[],[]]);
     markPolicies.get(key)[period].push({day:race.date+' '+race.track,paid:result.payout[pair]??0,stake:100});
    }
   }
  }
  const profiles=new Map(Object.entries(tactics[race.id]??{}).map(([car,profile])=>[Number(car),profile]));
  const pairs=streakPairs(podiumModel(race,records),'mix2',profiles);
  if(pairs.length!==2)continue;
  const features=wideMarkFeatures(race,records,pairs,catalog);
  if(!features)continue;
  const paid=pairs.reduce((sum,pair)=>sum+(result.payout[pair]??0),0);
  if(period===0)for(const feature of features.race)atoms.add(feature);
  periods[period].push({id:race.id,day:race.date+' '+race.track,features:features.race,paid,stake:200});
  pairs.forEach((pair,i)=>{
   const marks=features.tickets[i];
   if(period===0)for(const mark of marks)ticketAtoms.add(mark);
   onePoint[period].push({id:race.id,day:race.date+' '+race.track,features:marks,paid:result.payout[pair]??0,stake:100});
  });
 }
}
function summary(rows){
 let paid=0,biggest=0,stake=0;
 const days=new Map();
 for(const row of rows){
  stake+=row.stake;paid+=row.paid;biggest=Math.max(biggest,row.paid);
  days.set(row.day,(days.get(row.day)??0)+row.paid-row.stake);
 }
 const n=rows.length;
 return {n,stake,paid,roi:stake?paid/stake:null,withoutTop:stake?(paid-biggest)/stake:null,
  days:days.size,positive:[...days.values()].filter(value=>value>0).length};
}
function search(samples,source){
const candidates=[];
const features=[...source].sort();
for(let i=0;i<features.length;i++){
 const clauses=[[features[i]],...features.slice(i+1).map(other=>[features[i],other])];
 for(const conditions of clauses){
  if(!conditions.some(condition=>/印|◎|○|▲|△/.test(condition)))continue;
  const pick=rows=>rows.filter(row=>conditions.every(condition=>row.features.has(condition)));
  const train=summary(pick(samples[0]));
  if(train.n<80)continue;
  const validation=summary(pick(samples[1]));
  if(validation.n<40)continue;
  candidates.push({conditions,train,validation});
 }
}
candidates.sort((a,b)=>Math.min(b.train.withoutTop,b.validation.withoutTop)-Math.min(a.train.withoutTop,a.validation.withoutTop)||b.train.n-a.train.n);
const leader=candidates[0]??null;
const test=leader?summary(samples[2].filter(row=>leader.conditions.every(condition=>row.features.has(condition)))):null;
const deploy=!!leader&&test.n>=40&&Math.min(leader.train.withoutTop,leader.validation.withoutTop,test.withoutTop)>1;
return {candidates:candidates.length,leader,test,deploy};
}
const two=search(periods,atoms),one=search(onePoint,ticketAtoms);
const evaluated=[...markPolicies].map(([policy,groups])=>({policy,train:summary(groups[0]),validation:summary(groups[1])}))
 .filter(row=>row.train.n>=80&&row.validation.n>=40)
 .sort((a,b)=>Math.min(b.train.withoutTop,b.validation.withoutTop)-Math.min(a.train.withoutTop,a.validation.withoutTop)||b.train.n-a.train.n);
const markLeader=evaluated[0];
const markTest=summary(markPolicies.get(markLeader.policy)[2]);
const direct={candidates:evaluated.length,leader:markLeader,test:markTest,
 deploy:markTest.n>=40&&Math.min(markLeader.train.withoutTop,markLeader.validation.withoutTop,markTest.withoutTop)>1};
console.log(JSON.stringify({periods:['2025年','2026年1〜3月','2026年4〜6月'],baseline:periods.map(summary),two,one,direct},null,2));
