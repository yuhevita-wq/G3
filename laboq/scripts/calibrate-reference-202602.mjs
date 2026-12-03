// Run from the Site checkout. The engine root and output directory are explicit.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const engineRoot=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);fs.mkdirSync(out,{recursive:true});
const {referenceEvidence}=await import(path.join(engineRoot,'lib/composite-reference.ts'));
const {integrateConditionEvidence,CONDITIONS}=await import(path.join(engineRoot,'lib/unified-reference.ts'));
const {mergeReference,expandReference}=await import(path.join(engineRoot,'lib/reference-tickets.ts'));
const catalog=JSON.parse(fs.readFileSync('public/data/catalog.json')),cache=new Map();
const history=id=>{if(!cache.has(id))cache.set(id,JSON.parse(fs.readFileSync(`public/data/riders/${id}.json`)));return cache.get(id);};
const lookup=new Map(catalog.riders.map(r=>[r.rider_key,r.id]));
const all=fs.readdirSync('public/data/days').filter(f=>/^2026-02-\d\d.json$/.test(f)).sort().flatMap(f=>JSON.parse(fs.readFileSync('public/data/days/'+f)));
const audit={listed:all.length,dates:[...new Set(all.map(r=>r.date))],graded:0,unknownGrade:[],unknownLines:[],missingEntries:[],resultMissing:[],cancelled:[],ties:[],gradeDisagreement:[],rankConflicts:[],evaluated:0};
const inputHash=crypto.createHash('sha256'),records=[];
function winsFrom(rows){
 const candidates=rows.filter(r=>r.starts&&Number.isInteger(r.rank)&&r.rank<=3&&r.rank>=1),wins=[];
 for(const a of candidates)for(const b of candidates)for(const c of candidates){
  if(new Set([a.car,b.car,c.car]).size!==3)continue;
  const ranks=[a.rank,b.rank,c.rank];
  if(ranks[0]!==1||ranks[1]<ranks[0]||ranks[2]<ranks[1])continue;
  if(!ranks.every((r,i)=>r===i+1||(i>0&&r===ranks[i-1])))continue;
  wins.push([a.car,b.car,c.car].join('-'));
 }
 return [...new Set(wins)];
}
function evaluate(tickets,wins){const keys=tickets.map(t=>t.join('-')),set=new Set(keys),prefixes=new Set(tickets.map(t=>t.slice(0,2).join('-')));const hit=wins.some(w=>set.has(w)),pair=wins.some(w=>prefixes.has(w.split('-').slice(0,2).join('-')));return {points:keys.length,hit,pair,thirdMiss:pair&&!hit,keys};}
for(const race of all){
 const inputs=(race.entries??[]).map(entry=>{const id=entry.id??lookup.get(entry.key);return {entry:{...entry,id},matched:id!==undefined,history:id!==undefined?history(id):[]};});
 if(inputs.some(x=>!x.matched))audit.missingEntries.push(race.id);
 const results=inputs.map(x=>{const rows=x.history.filter(h=>h[11]===race.id);if(rows.length>1)audit.rankConflicts.push({raceId:race.id,car:x.entry.car,count:rows.length});const h=rows[0];return {car:x.entry.car,starts:h?.[6]??0,rank:h?.[9]??null,grade:h?.[4]??null,found:!!h};});
 const wins=winsFrom(results);
 if(!race.grade)audit.unknownGrade.push(race.id);else audit.graded++;
 if(!race.lines)audit.unknownLines.push(race.id);
 const grades=[...new Set(results.map(r=>r.grade).filter(Boolean))];if(grades.some(g=>g!==race.grade))audit.gradeDisagreement.push({raceId:race.id,card:race.grade,history:grades});
 if(!wins.length){if(results.every(r=>r.found&&!r.starts))audit.cancelled.push(race.id);else audit.resultMissing.push({raceId:race.id,results});continue;}
 if(wins.length>1)audit.ties.push({raceId:race.id,wins});
 const conditions=CONDITIONS.map(c=>({...c,axes:referenceEvidence(inputs,race,catalog.tracks,catalog.types,'2025-01-01',c.grade,c.sameClass)}));
 const integrated=integrateConditionEvidence(conditions,inputs.map(x=>x.entry),race.lines??null);
 const engines={unified:integrated.reference,...Object.fromEntries(integrated.conditions.map(c=>[c.id,c.reference]))};
 const evaluation=Object.fromEntries(Object.entries(engines).map(([id,e])=>[id,{...evaluate(mergeReference(e.patterns),wins),heads:e.heads,patterns:e.patterns.map(p=>({id:p.id,category:p.category,fields:p.fields,keys:p.tickets.map(t=>t.join('-'))}))}]));
 for(const e of Object.values(engines))for(const p of e.patterns)assert.deepEqual(p.tickets,expandReference(p.fields),race.id+' formation mismatch');
 const union=mergeReference(Object.values(engines).slice(1).flatMap(e=>e.patterns));evaluation.conditionUnion=evaluate(union,wins);
 const input={race:{...race,entries:inputs.map(x=>x.entry)},conditions};inputHash.update(JSON.stringify(input));
 const record={raceId:race.id,date:race.date,partition:race.date<='2026-02-14'?'development':'holdout',wins,results,input,evaluation,choices:integrated.choices.map(({id,basis,reason,checks})=>({id,basis,reason,checks})),confidence:integrated.confidence};
 records.push(record);audit.evaluated++;
 if(audit.evaluated%200===0)console.log('processed '+audit.evaluated+'/'+all.length);
}
const summarize=rs=>Object.fromEntries(['unified','none','class','grade','both','conditionUnion'].map(id=>{const es=rs.map(r=>r.evaluation[id]);return [id,{races:es.length,generated:es.filter(e=>e.points).length,tickets:es.reduce((n,e)=>n+e.points,0),meanPoints:es.reduce((n,e)=>n+e.points,0)/(es.length||1),hits:es.filter(e=>e.hit).length,pairs:es.filter(e=>e.pair).length,thirdMiss:es.filter(e=>e.thirdMiss).length}];}));
fs.writeFileSync(path.join(out,'baseline.jsonl'),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
fs.writeFileSync(path.join(out,'audit.json'),JSON.stringify({...audit,inputHash:inputHash.digest('hex')},null,2));
fs.writeFileSync(path.join(out,'development-summary.json'),JSON.stringify(summarize(records.filter(r=>r.partition==='development')),null,2));
fs.writeFileSync(path.join(out,'holdout-summary.sealed.json'),JSON.stringify(summarize(records.filter(r=>r.partition==='holdout')),null,2));
console.log(JSON.stringify({audit:{listed:audit.listed,evaluated:audit.evaluated,resultMissing:audit.resultMissing.length,cancelled:audit.cancelled.length,ties:audit.ties.length,rankConflicts:audit.rankConflicts.length,gradeDisagreement:audit.gradeDisagreement.length},development:summarize(records.filter(r=>r.partition==='development'))},null,2));
