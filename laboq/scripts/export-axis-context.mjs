// Usage: node --experimental-strip-types scripts/export-axis-context.mjs <sessions.json>
// Adds only pre-race context at tuple index 18. Original history fields stay intact.
import fs from 'node:fs';
import crypto from 'node:crypto';
import {withAxisContext} from '../lib/axis-context.ts';
const root=new URL('../public/data/',import.meta.url),sessionInput=process.argv[2];
const sessions=sessionInput?JSON.parse(fs.readFileSync(sessionInput)).sessions:{};
const cat=JSON.parse(fs.readFileSync(new URL('catalog.json',root))),byKey=new Map(cat.riders.map(r=>[r.rider_key,r.id]));
const histories=new Map(cat.riders.map(r=>[r.id,JSON.parse(fs.readFileSync(new URL(`riders/${r.id}.json`,root)))]));
const indexes=new Map([...histories].map(([id,rows])=>[id,new Map(rows.map((h,i)=>[h[11],i]))]));
const audit={version:'AXIS_CONTEXT_V1',asOf:'2026-10-31',profileWindowDays:90,minimumStarts:5,races:0,appearances:0,sessionRaces:0,known:{},sourceSessionsSHA256:sessionInput?crypto.createHash('sha256').update(fs.readFileSync(sessionInput)).digest('hex'):null};
for(const file of fs.readdirSync(new URL('days/',root)).sort()){
 if(!file.endsWith('.json'))continue;
 const url=new URL('days/'+file,root),races=JSON.parse(fs.readFileSync(url));
 for(const race of races){
  const session=sessions[race.id]??race.session;if(session){race.session=session;audit.sessionRaces++;}
  const inputs=(race.entries??[]).map(entry=>{const id=entry.id??byKey.get(entry.key);return {entry:{...entry,id},history:histories.get(id)??[],matched:histories.has(id)};});
  const context=withAxisContext(inputs,race).axisContext;
  for(const input of inputs){
   const i=indexes.get(input.entry.id)?.get(race.id);if(i===undefined)continue;
   const h=input.history[i],c=context[input.entry.car];
   // Direct fields (line size/day/grade/field) and verified geometry are derived
   // at query time. Persist only contexts unavailable from one old tuple.
   h[18]=Object.fromEntries(['formation','divisions','opponent','linePower','leaderType','interval','session'].flatMap(key=>c[key]===null||c[key]===undefined?[]:[[key,c[key]]]));
   audit.appearances++;for(const [key,value] of Object.entries(c))if(value!==null)audit.known[key]=(audit.known[key]??0)+1;
  }
  audit.races++;
 }
 fs.writeFileSync(url,JSON.stringify(races));
 if(audit.races%500<120)console.log('races',audit.races);
}
for(const [id,rows] of histories)fs.writeFileSync(new URL(`riders/${id}.json`,root),JSON.stringify(rows));
fs.writeFileSync(new URL('axis-context-audit.json',root),JSON.stringify(audit,null,2));
console.log(JSON.stringify(audit,null,2));
