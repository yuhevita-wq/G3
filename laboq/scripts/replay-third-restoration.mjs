// node --experimental-strip-types scripts/replay-third-restoration.mjs <diagnosis-directory>
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {referenceEvidence} from '../lib/composite-reference.ts';
import {compositeReference} from '../lib/reference-v7.ts';
import {mergeReference,expandReference} from '../lib/reference-tickets.ts';
const directory=process.argv[2];
const cards=JSON.parse(fs.readFileSync(path.join(directory,'cards_results.json')));
const previous=fs.readFileSync(path.join(directory,'diagnosis.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
const catalog=JSON.parse(fs.readFileSync('public/data/catalog.json'));
const cache=new Map(),history=id=>{if(!cache.has(id))cache.set(id,JSON.parse(fs.readFileSync(`public/data/riders/${id}.json`)));return cache.get(id);};
const modes=[{id:'none',grade:false,cls:false},{id:'grade',grade:true,cls:false},{id:'class',grade:false,cls:true},{id:'both',grade:true,cls:true}];
const cases=new Set(['5320261102020004','5320261102020001','5320261102010007','4520261102010003','4520261102020009','6320261031040001']);
const fixtures=[],summary=[];
const sorted=s=>[...s].sort(),prefixes=keys=>new Set(keys.map(k=>k.split('-').slice(0,2).join('-')));
for(const mode of modes){
 let tickets=0,hits=0,pairs=0,oldTickets=0,oldHits=0;
 for(const {race,result} of cards){
  const record=previous.find(r=>r.raceId===race.id&&r.mode===mode.id);assert.ok(record);
  const inputs=race.entries.map(entry=>({entry,matched:entry.id!==undefined,history:entry.id!==undefined?history(entry.id):[]}));
  const axes=referenceEvidence(inputs,race,catalog.tracks,catalog.types,'2025-01-01',mode.grade,mode.cls);
  const generated=compositeReference(axes,race.entries,race.lines),ts=mergeReference(generated.patterns),keys=ts.map(t=>t.join('-'));
  const old=record.diag.v7.keys,priorPairs=prefixes(old);
  const expected=new Set([...old,...record.diag.v6.keys.filter(k=>priorPairs.has(k.split('-').slice(0,2).join('-')))]);
  assert.deepEqual(sorted(new Set(keys)),sorted(expected),`${race.id} ${mode.id}: exact third union`);
  assert.deepEqual(sorted(prefixes(keys)),sorted(priorPairs),`${race.id}: ordered first/second unchanged`);
  for(const p of generated.patterns){assert.deepEqual(p.tickets,expandReference(p.fields));assert.equal(p.points,p.tickets.length);assert.ok(Number.isInteger(p.confidence.score)&&p.confidence.score>=0&&p.confidence.score<=100);}
  const wins=result.trifecta.map(p=>p.combination);
  tickets+=keys.length;hits+=+wins.some(w=>keys.includes(w));pairs+=+wins.some(w=>prefixes(keys).has(w.split('-').slice(0,2).join('-')));
  oldTickets+=old.length;oldHits+=+record.diag.v7.hit;
  if(cases.has(race.id))fixtures.push({raceId:race.id,mode:mode.id,entries:race.entries,lines:race.lines,axes,previous:old,expected:sorted(expected),wins});
 }
 summary.push({mode:mode.id,races:cards.length,previousTickets:oldTickets,tickets,previousMean:oldTickets/cards.length,mean:tickets/cards.length,previousHits:oldHits,hits,pairs,thirdMiss:pairs-hits});
}
fs.writeFileSync('tests/fixtures/third-restoration.json',JSON.stringify(fixtures));
console.log(JSON.stringify({cases:previous.length,summary},null,2));
