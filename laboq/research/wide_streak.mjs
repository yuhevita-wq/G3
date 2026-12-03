// Usage: python research/wide_payout_sources.py F1_archive.zip > /tmp/paid.json
// node research/wide_streak.mjs /tmp/paid.json > research/wide_streak_results.json
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';
import {podiumModel} from '../lib/wide-dokan/portfolio.ts';
import {METHODS,streakPairs,allocateWide,STREAK_SEED} from '../lib/wide-dokan/streak.ts';

const direct=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const history=new Map();
for(const file of fs.readdirSync('public/data/riders')){
 if(file.endsWith('.json'))history.set(Number(file.slice(0,-5)),JSON.parse(fs.readFileSync('public/data/riders/'+file)));
}
const cards=new Map();
for(const file of fs.readdirSync('public/data/days').sort()){
 for(const race of JSON.parse(fs.readFileSync('public/data/days/'+file))){
  const records=race.entries?.map(entry=>({entry,history:history.get(entry.id)??[]}))??[];
  const positions=records.flatMap(({entry,history:rows})=>rows.filter(r=>r[11]===race.id&&r[9]>=1&&r[9]<=3).map(r=>[entry.car,r[9]]));
  const cars=positions.map(([car])=>car).sort((a,b)=>a-b);
  const wins=positions.map(([,rank])=>rank).sort().join(',')==='1,2,3'&&new Set(cars).size===3
   ?[cars.slice(0,2),[cars[0],cars[2]],cars.slice(1)].map(p=>p.join('-')):[];
  cards.set(race.id,{race,records,wins});
 }
}
const equations=new Map();
const stream=fs.createReadStream('public/research/difficulty/ledger.jsonl.gz').pipe(zlib.createGunzip());
for await(const line of readline.createInterface({input:stream,crlfDelay:Infinity})){
 if(!line.includes('"kind":"wide"'))continue;
 const r=JSON.parse(line),card=cards.get(r.id);
 if(!card?.wins.length||direct[r.id]||r.stake!==100*r.keys.length||!Number.isSafeInteger(r.paid))continue;
 const mask=card.wins.reduce((n,k,i)=>n+(r.keys.includes(k)?1<<i:0),0);
 const eq=equations.get(r.id)??new Map();
 if(eq.has(mask)&&eq.get(mask)!==r.paid)eq.set(-1,1);
 eq.set(mask,r.paid);equations.set(r.id,eq);
}
function solve(eq,wins){
 if(eq.has(-1)||eq.get(0)>0)return null;
 // Linear combinations of the recorded ticket totals uniquely identify each winning payout.
 const matrix=[...eq].filter(([mask])=>mask>0).map(([mask,paid])=>[...wins.map((_,i)=>Number(!!(mask&(1<<i)))),paid]);
 let rank=0;
 for(let col=0;col<3;col++){
  const index=matrix.findIndex((row,i)=>i>=rank&&Math.abs(row[col])>1e-9);
  if(index<0)return null;
  [matrix[rank],matrix[index]]=[matrix[index],matrix[rank]];
  const pivot=matrix[rank][col];matrix[rank]=matrix[rank].map(v=>v/pivot);
  for(let i=0;i<matrix.length;i++)if(i!==rank){
   const scale=matrix[i][col];matrix[i]=matrix[i].map((v,j)=>v-scale*matrix[rank][j]);
  }
  rank++;
 }
 const paid=matrix.slice(0,3).map(r=>Math.round(r[3]));
 if(paid.some(v=>v<100||v%10)||[...eq].some(([mask,total])=>paid.reduce((s,v,i)=>s+((mask&(1<<i))?v:0),0)!==total))return null;
 return Object.fromEntries(wins.map((k,i)=>[k,paid[i]]));
}
const groups=new Map();
const archives=new Map();
const coverage={direct:0,reconstructed:0,comparable:0,byGrade:{}};
for(const {race,records,wins} of cards.values()){
 const payout=direct[race.id]??(equations.has(race.id)?solve(equations.get(race.id),wins):null);
 if(payout&&wins.length===3&&wins.every(pair=>Object.hasOwn(payout,pair))){
  const finishes=records.flatMap(({entry,history:rows})=>rows.filter(r=>r[11]===race.id&&r[9]!==null).map(r=>[entry.car,r[9]]));
  // Include all entrants so that official settlement can distinguish a loss from a missing car.
  const ranks=Object.fromEntries(finishes);
  const archive=archives.get(race.date)??{};
  archive[race.id]={payout,ranks};archives.set(race.date,archive);
 }
 if(payout){coverage[direct[race.id]?'direct':'reconstructed']++;}
 const model=payout?podiumModel(race,records):[];
 if(model.length){coverage.comparable++;const grade=race.grade||'不明';coverage.byGrade[grade]=(coverage.byGrade[grade]??0)+1;}
 const key=race.date+' '+race.track;
 const group=groups.get(key)??[];
 group.push({race,payout,model});groups.set(key,group);
}
const bands=[['2025','2025-01-01','2026-01-01'],['2026年1〜6月','2026-01-01','2026-07-01']];
function evaluate(method,start,end){
 let longest=0,example=[],races=0,gains=0,net=0,invested=0;
 for(const group of groups.values()){
  const date=group[0].race.date;if(date<start||date>=end)continue;
  let cash=STREAK_SEED,chain=[];
  for(const {race,payout,model} of group.sort((a,b)=>a.race.no-b.race.no)){
   const tickets=allocateWide(streakPairs(model,method),cash);
   if(!payout||!tickets.length){cash=STREAK_SEED;chain=[];continue;}
   const stake=tickets.reduce((s,t)=>s+t.stake,0);
   const returned=tickets.reduce((s,t)=>s+t.stake/100*(payout[t.pair]??0),0);
   races++;invested+=stake;net+=returned-stake;
   if(returned<=stake){cash=STREAK_SEED;chain=[];continue;}
   cash+=returned-stake;gains++;
   chain.push({id:race.id,date,track:race.track,no:race.no,tickets,returned,balance:cash});
   if(chain.length>longest){longest=chain.length;example=[...chain];}
  }
 }
 return {longest,example,races,gains,net,invested};
}
if(process.argv[3]){
 fs.mkdirSync(process.argv[3],{recursive:true});
 for(const [date,archive] of archives)fs.writeFileSync(process.argv[3]+'/'+date+'.json',JSON.stringify(archive));
}
const methods=Object.fromEntries(Object.keys(METHODS).map(method=>[method,bands.map(([,start,end])=>evaluate(method,start,end))]));
const winner=Object.keys(methods).sort((a,b)=>Math.max(...methods[b].map(r=>r.longest))-Math.max(...methods[a].map(r=>r.longest))||methods[b].reduce((n,r)=>n+r.gains,0)-methods[a].reduce((n,r)=>n+r.gains,0))[0];
console.log(JSON.stringify({winner,coverage,periods:bands.map(([label])=>label),methods},null,2));
