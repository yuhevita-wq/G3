import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {podiumModel} from '../../lib/wide-dokan/portfolio.ts';
import {streakPairs} from '../../lib/wide-dokan/streak.ts';
import {wideMarkAxes} from '../../lib/wide-dokan/mark-features.ts';
import {trifectaProfiles} from '../../lib/wide-dokan/trifecta-order.ts';
import {buildLinkedTickets} from '../../lib/wide-dokan/linked-tickets.ts';
import {exclusiveSynthetic,settleVehicleTickets} from '../../lib/seven-markets.ts';

import {vetoFeatures} from '../../lib/wide-dokan/veto-features.ts';
const input=process.argv[2];
const json = file=>JSON.parse(readFileSync(file,'utf8'));
const catalog = json('public/data/catalog.json');
const method = json('research/wide_streak_results.json').winner;
const ids = new Map(catalog.riders.map(r=>[r.rider_key,r.id]));
const histories = new Map();
const metadata = new Map(readFileSync(input+'/historical-2car-metadata.jsonl','utf8').trim().split('\n')
  .map(line=>{const row=JSON.parse(line);return [row.id,row];}));
const dir=input+'/.haruq-result/daily';
const statistics = {completeArchive:0,archiveAndPayouts:0,storedCards:0,tacticsAny:0,tacticsAll:0,restoredLine:0,settled:{exacta:0,quinella:0}};
function completeLine(lines,cars) {
 if(!lines?.length) return false;
 return lines.flat().sort((a,b)=>a-b).join() === cars.join();
}
for(const file of readdirSync(dir).filter(file=>file.endsWith('.csv.gz')).sort()){
 const day=file.slice(0,10);
 const dayPath='public/data/days/'+day+'.json';
 if(!existsSync(dayPath)) continue;
 const odds = new Map();
 for(const line of gunzipSync(readFileSync(dir+'/'+file)).toString().trim().split('\n').slice(1)){
  const fields=line.trim().split(',');
  const id=fields[0];
  const [kind,key,lo,hi]=fields.slice(-7);
  if(!odds.has(id)) odds.set(id,{});
  const raceOdds=odds.get(id);
  const market=kind==='2shatan'?'exacta':'quinella';
  (raceOdds[market]??={})[key]={low:Number(lo),high:Number(hi)};
 }
 statistics.completeArchive+=odds.size;
 statistics.archiveAndPayouts += [...odds.keys()].filter(id=>metadata.has(id)).length;
 for(const card of json(dayPath)){
  const books=odds.get(card.id);
  const meta=metadata.get(card.id);
  if(!card.entries?.length || !books || !meta) continue;
  const cars=card.entries.filter(e=>!e.absent).map(e=>e.car).sort((a,b)=>a-b);
  if(cars.join()!==[...new Set(Object.keys(books.quinella).flatMap(key=>key.split('-').map(Number)))].sort((a,b)=>a-b).join()) continue;
  statistics.storedCards++;
  const race={...card};
  if(!completeLine(race.lines,cars) && meta.line){
   const lines=meta.line.split('/').map(group=>group.split('-').map(Number));
   if(completeLine(lines,cars)){race.lines=lines;statistics.restoredLine++;}
  }
  const records=card.entries.map(entry=>{
   const id=entry.id??ids.get(entry.key);
   if(!histories.has(id)){
    const path='public/data/riders/'+id+'.json';
    histories.set(id,existsSync(path)?json(path):[]);
   }
   return {entry,history:histories.get(id)};
  });
  const tactics=new Map();
  for(const entry of card.entries){
   if(entry.absent) continue;
   const profile=meta.profiles[entry.car];
   if(profile?.[0]===entry.key){
    const [,starts,back,...finishes]=profile;
    tactics.set(entry.car,{starts,back,finishes});
   }else if(entry.tactics)tactics.set(entry.car,entry.tactics);
  }
  statistics.tacticsAny+=Number(tactics.size>0);
  statistics.tacticsAll+=Number(tactics.size===cars.length);
  const wide=streakPairs(podiumModel(race,records),method,tactics);
  if(!wide.length)continue;
  const axes=wideMarkAxes(race,records,catalog);
  const linked=buildLinkedTickets(race,axes,wide,undefined,trifectaProfiles(race,records,catalog.types),wide);
  for(const kind of ['exacta','quinella']){
   const winners=meta.payouts[kind];
   const book=books[kind];
   const tickets=linked[kind];
   if(!winners || !tickets.length || !Object.keys(winners).every(key=>book[key])) continue;
   const result={raceId:race.id,markets:{[kind]:{status:'confirmed',refundCars:[],refundFrames:[],payouts:Object.entries(winners).map(([key,yen])=>({key,yen}))}}};
   const settlement=settleVehicleTickets(tickets,result,race.id);
   const quotes=settlement.rows.map(ticket=>book[ticket.key]);
   if(!quotes.every(q=>q?.low>=1)) continue;
   const features=vetoFeatures(race,settlement.rows,quotes);
   if(!features) continue;
   const synthetic=exclusiveSynthetic(kind,quotes).low;
   console.log(JSON.stringify({id:race.id,date:race.date,grade:race.grade,cars:cars.length,kind,price:synthetic,stake:settlement.stake,paid:settlement.paid,hit:settlement.rows.some(row=>row.status==='hit'),tactics:tactics.size,points:settlement.rows.length,features}));
   statistics.settled[kind]++;
  }
 }
}
console.error(JSON.stringify(statistics));
