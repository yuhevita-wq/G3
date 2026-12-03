import fs from 'node:fs';import assert from 'node:assert/strict';
import {integrateConditionEvidence as current} from '../lib/unified-reference.ts';
import {integrateConditionEvidence as previous} from '../lib/unified-reference-v1.ts';
import {expandReference} from '../lib/reference-tickets.ts';
const [input,out,partition]=process.argv.slice(2);
assert.ok(['development','holdout'].includes(partition));
const rows=fs.readFileSync(input,'utf8').trim().split('\n').map(JSON.parse).filter(r=>r.partition===partition);
const summary={partition,races:rows.length,before:{tickets:0,hits:0,pairs:0,thirdMiss:0},after:{tickets:0,hits:0,pairs:0,thirdMiss:0},recovered:[],lost:[],conditionLossesBefore:0,conditionLossesAfter:0,newBeyondAnyCondition:[],byRule:{},byGrade:{},points:[]};
const records=[];
function evaluate(keys,wins){const set=new Set(keys),ps=new Set(keys.map(k=>k.split('-').slice(0,2).join('-'))),hit=wins.some(w=>set.has(w)),pair=wins.some(w=>ps.has(w.split('-').slice(0,2).join('-')));return {points:keys.length,hit,pair,thirdMiss:pair&&!hit};}
for(const r of rows){
 const race=r.input.race,args=[r.input.conditions,race.entries,race.lines??null];
 const old=previous(...args),now=current(...args),keys=now.tickets.map(t=>t.join('-')),beforeKeys=old.tickets.map(t=>t.join('-'));
 assert.deepEqual([...beforeKeys].sort(),[...r.evaluation.unified.keys].sort(),r.raceId+' baseline reproduction');
 const newSet=new Set(keys);assert.ok(beforeKeys.every(k=>newSet.has(k)),r.raceId+' discarded baseline ticket');
 for(const p of now.reference.patterns){assert.deepEqual(p.tickets,expandReference(p.fields),r.raceId+' expansion mismatch');assert.ok(p.confidence.score>=0&&p.confidence.score<=100);}
 const b=evaluate(beforeKeys,r.wins),a=evaluate(keys,r.wins);
 for(const [name,e] of [['before',b],['after',a]]){summary[name].tickets+=e.points;summary[name].hits+=+e.hit;summary[name].pairs+=+e.pair;summary[name].thirdMiss+=+e.thirdMiss;}
 const recovered=a.hit&&!b.hit,conditionHit=r.evaluation.conditionUnion.hit;
 if(recovered)summary.recovered.push(r.raceId);if(!a.hit&&b.hit)summary.lost.push(r.raceId);
 summary.conditionLossesBefore+=+(conditionHit&&!b.hit);summary.conditionLossesAfter+=+(conditionHit&&!a.hit);
 if(recovered&&!conditionHit)summary.newBeyondAnyCondition.push(r.raceId);
 const winning=now.reference.patterns.filter(p=>r.wins.some(w=>p.tickets.some(t=>t.join('-')===w))).map(p=>({id:p.id,reason:p.reason,fields:p.fields}));
 const rule=p=>p.id.startsWith('placement-line-')?'lineSplit':p.id.startsWith('placement-grade-')?'gradeLine':p.id.startsWith('condition-placement-')?'third':'original';
 for(const kind of new Set(winning.map(rule)))if(recovered)summary.byRule[kind]=(summary.byRule[kind]??0)+1;
 const grade=race.grade||'unknown';if(!summary.byGrade[grade])summary.byGrade[grade]={races:0,beforeHits:0,afterHits:0,beforeTickets:0,afterTickets:0};const g=summary.byGrade[grade];g.races++;g.beforeHits+=+b.hit;g.afterHits+=+a.hit;g.beforeTickets+=b.points;g.afterTickets+=a.points;
 summary.points.push(a.points);
 records.push({raceId:r.raceId,date:r.date,wins:r.wins,before:b,after:a,added:keys.filter(k=>!beforeKeys.includes(k)),recovered,winning,counts:now.calibration.counts,confidence:now.confidence});
}
for(const s of [summary.before,summary.after]){s.meanPoints=s.tickets/rows.length;s.hitRate=100*s.hits/rows.length;s.hitsPer100Tickets=100*s.hits/s.tickets;}
summary.points.sort((a,b)=>a-b);summary.pointDistribution={min:summary.points[0],median:summary.points[Math.floor(summary.points.length*.5)],p90:summary.points[Math.floor(summary.points.length*.9)],max:summary.points.at(-1)};delete summary.points;
fs.writeFileSync(out+'.records.jsonl',records.map(r=>JSON.stringify(r)).join('\n')+'\n');fs.writeFileSync(out+'.summary.json',JSON.stringify(summary,null,2));
console.log(JSON.stringify({...summary,recovered:summary.recovered.length,lost:summary.lost.length,newBeyondAnyCondition:summary.newBeyondAnyCondition.length},null,2));
