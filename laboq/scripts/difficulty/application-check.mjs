// Production wrapper and policy versus the frozen research inputs/ledger.
import fs from'node:fs';import readline from'node:readline';import zlib from'node:zlib';import assert from'node:assert/strict';import{haruqSourceChoice}from'../../lib/haruq-source-choice.ts';import{relaxHaruqTickets}from'../../lib/haruq-relaxation.ts';import{chooseHaruqRelaxation}from'../../lib/haruq-policy.ts';
const root='../laboq-difficulty-20261107',policy=JSON.parse(fs.readFileSync('public/research/difficulty/policy.json')),report=JSON.parse(fs.readFileSync(root+'/research-hqr2/report.json')),catalog=JSON.parse(fs.readFileSync('public/data/catalog.json')),lookup=new Map(catalog.riders.map(r=>[r.rider_key,r.id])),expected=new Map(),histories=new Map(),days=new Map(),choices=new Map();
async function* rows(file){for await(const l of readline.createInterface({input:fs.createReadStream(file).pipe(zlib.createGunzip()),crlfDelay:Infinity}))yield JSON.parse(l);}
for await(const r of rows(root+'/sources.jsonl.gz'))if(r.sourceId===policy.sourceId)expected.set(r.id,r.baseKeys.slice().sort());
for await(const r of rows(root+'/research-hqr2/ledger.jsonl.gz'))if(r.policy===report.selectedId)choices.set(r.id,r);
let n=0,choiceChecks=0,leakageChecks=0;
for await(const r of rows('../laboq-v9/study.jsonl.gz')){
 if(!days.has(r.date))days.set(r.date,JSON.parse(fs.readFileSync(`public/data/days/${r.date}.json`)));const race=days.get(r.date).find(x=>x.id===r.id),inputs=race.entries.map(entry=>{const id=entry.id??lookup.get(entry.key);if(!histories.has(id))histories.set(id,JSON.parse(fs.readFileSync(`public/data/riders/${id}.json`)));return{entry:{...entry,id},history:histories.get(id),matched:true};});
 const seed=haruqSourceChoice(inputs,race,catalog.tracks,catalog.types,policy.sourceId);assert.deepEqual(seed.tickets.map(t=>t.join('-')).sort(),expected.get(r.id),r.id+' seed');
 if(n%250===0){const pre=haruqSourceChoice(inputs.map(i=>({...i,history:i.history.filter(h=>h[0]<race.date)})),race,catalog.tracks,catalog.types,policy.sourceId);assert.deepEqual(pre.tickets,seed.tickets);assert.deepEqual(pre.axes,seed.axes);leakageChecks++;}
 if(choices.has(r.id)){
  const book={raceId:r.id,entries:inputs.map(x=>x.entry),frameByCar:r.frameByCar,markets:Object.fromEntries(['trifecta','trio','exacta','quinella','wide','frameExacta','frameQuinella'].map(k=>[k,r.markets[k]??{status:r.payouts[k]?.status==='not_offered'?'not_offered':'not_acquired',quotes:{}}]))},cs=relaxHaruqTickets(seed.tickets,inputs.map(x=>x.entry),book,seed.sourceId),choice=chooseHaruqRelaxation(cs,policy),e=choices.get(r.id);
  assert.equal(choice.familyId,e.family);assert.deepEqual(choice.tickets.map(t=>t.key),e.keys);assert.equal(choice.stake,e.stake);assert.equal(choice.kind,e.kind);choiceChecks++;
 }
 if(++n%1000===0)console.log(n);
}
const result={success:true,sourceId:policy.sourceId,seedRaces:n,perRaceChosenTicketChecks:choiceChecks,historyRemovalChecks:leakageChecks,mismatches:0};fs.writeFileSync(root+'/checks/application-match.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
