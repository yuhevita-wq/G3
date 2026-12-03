import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import assert from 'node:assert/strict';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
import {mergeReference,expandReference} from '../lib/reference-tickets.ts';

const [input,out,baselinePath]=process.argv.slice(2);fs.mkdirSync(out,{recursive:true});
const baseline=await import(path.resolve(baselinePath));
const races=new Map(fs.readdirSync('public/data/days').filter(f=>f.startsWith('2026-')).flatMap(f=>JSON.parse(fs.readFileSync('public/data/days/'+f))).map(r=>[r.id,r]));
const names={track:'同バンク',type:'同レース種別',length:'同周長',role:'同ライン役割'};
const config=[['none','限定なし'],['class','同級区分'],['grade','同グレード'],['both','両方限定']];
const aggregate={},examples=[],scoreSummary={races:0,scores:{},minimumPattern:0,distinctScores:0},reasonCounts={};
const changes={races:0,removed:0,added:0,beforePoints:0,afterPoints:0,beforeGe25:0,afterGe25:0,examples:[],outcomeRemovedExamples:[],outcomeAddedExamples:[]};
let checked=0,unchanged=0;const rows=[];
const upper=s=>s==='◎'||s==='○',placed=s=>s==='▲'||s==='△';
function stage(p){return p.id.startsWith('placement-')||p.id.startsWith('condition-placement-')?'placement':p.id.startsWith('combined-')?'crossFallback':p.id.includes('-split-')?'split':p.category==='中心案'?'center':'line';}
for await(const line of readline.createInterface({input:fs.createReadStream(input).pipe(zlib.createGunzip()),crlfDelay:Infinity})){
 const raw=JSON.parse(line),race=races.get(raw.raceId);assert.ok(race);
 const conditions=config.map(([id,label])=>({id,label,grade:id==='grade'||id==='both',sameClass:id==='class'||id==='both',axes:Object.entries(raw.conditions[id]).map(([id,rs])=>({id,name:names[id],rows:rs.map(([car,starts,first,second,third,mark])=>({entry:race.entries.find(e=>e.car===car),starts,first,second,third,mark,available:starts>0&&!race.entries.find(e=>e.car===car).absent}))}))}));
 const result=integrateIndependentEvidence(conditions,race.entries,race.lines??null),old=baseline.integrateIndependentEvidence(conditions,race.entries,race.lines??null);
 for(let i=0;i<result.axes.length;i++)assert.deepEqual(result.axes[i],old.axes[i]);
 assert.deepEqual(result.reference.heads,old.reference.heads);assert.deepEqual(result.reference.places,old.reference.places);
 assert.deepEqual(result.allTickets,old.tickets);
 const beforeKeys=new Set(old.tickets.map(t=>t.join('-'))),afterKeys=new Set(result.tickets.map(t=>t.join('-')));
 const removed=[...beforeKeys].filter(k=>!afterKeys.has(k)),added=[...afterKeys].filter(k=>!beforeKeys.has(k));
 unchanged+=+(JSON.stringify(result.allTickets)===JSON.stringify(old.tickets));checked++;
 changes.races+=+(removed.length>0||added.length>0);changes.removed+=removed.length;changes.added+=added.length;
 const field=race.entries.filter(e=>!e.absent).length,category=field<=7?'upTo7':'over7';
 if(field<=7){changes.beforePoints+=old.tickets.length;changes.afterPoints+=result.tickets.length;changes.beforeGe25+=+(old.tickets.length>=25);changes.afterGe25+=+(result.tickets.length>=25);}
 const a=aggregate[category]??(aggregate[category]={races:0,nonempty:0,points:0,max:0,ge25:0,ge25Points:0,stages:{},headCounts:{},broadThird:0});
 a.races++;a.nonempty+=+(result.tickets.length>0);a.points+=result.tickets.length;a.max=Math.max(a.max,result.tickets.length);a.headCounts[result.reference.heads.length]=(a.headCounts[result.reference.heads.length]??0)+1;
 const covered=new Set(),stages={},details=[];let broadThird=0;
 for(const p of result.reference.patterns){
  assert.deepEqual(p.tickets,expandReference(p.fields));const fresh=p.tickets.filter(t=>!covered.has(t.join('-')));p.tickets.forEach(t=>covered.add(t.join('-')));
  const k=stage(p);stages[k]=(stages[k]??0)+fresh.length;
  const symbol=(axis,c)=>axis.rows.find(r=>r.entry.car===c&&r.available)?.mark??'—';
  const shared=p.tickets.filter(([x,y,z])=>result.axes.some(axis=>upper(symbol(axis,x))&&upper(symbol(axis,y))&&placed(symbol(axis,z))));
  const broad=p.category==='中心案'?p.tickets.filter(([x,y,z])=>!result.axes.some(axis=>upper(symbol(axis,x))&&upper(symbol(axis,y))&&placed(symbol(axis,z)))):[];
  broadThird+=broad.length;
  details.push({id:p.id,category:p.category,title:p.title,fields:p.fields,points:p.points,newPoints:fresh.length,sharedAxisPoints:shared.length,beyondSharedAxis: broad.map(t=>t.join('-')),reason:p.reason});
 }
 assert.equal(covered.size,result.allTickets.length);a.broadThird+=broadThird;
 if(field<=7&&result.tickets.length>=25){a.ge25++;a.ge25Points+=result.tickets.length;for(const [k,n] of Object.entries(stages)){const b=a.stages[k]??(a.stages[k]={points:0,races:0});b.points+=n;b.races+=+(n>0);}}
 if(old.confidence!==null){scoreSummary.races++;scoreSummary.scores[old.confidence]=(scoreSummary.scores[old.confidence]??0)+1;const scores=old.reference.patterns.map(p=>p.confidence.score);scoreSummary.minimumPattern+=+(old.confidence===Math.min(...scores));scoreSummary.distinctScores+=+(new Set(scores).size>1);for(const p of old.reference.patterns)for(const reason of p.confidence.limits)reasonCounts[reason]=(reasonCounts[reason]??0)+1;}
 const outcome=Object.entries(raw.results).filter(([,r])=>r[0]&&r[1]>=1&&r[1]<=3).map(([car,r])=>({car:+car,place:r[1]}));
 const exact=outcome.length===3&&new Set(outcome.map(r=>r.place)).size===3?outcome.sort((a,b)=>a.place-b.place).map(r=>r.car).join('-'):null;
 const comparison={raceId:race.id,date:race.date,track:race.track,no:race.no,field,before:old.tickets.length,after:result.tickets.length,removed,added,outcome,lines:race.lines??null};
 if(removed.length&&field<=7&&old.tickets.length>=25&&changes.examples.length<12)changes.examples.push(comparison);
 if(exact&&removed.includes(exact)&&changes.outcomeRemovedExamples.length<12)changes.outcomeRemovedExamples.push(comparison);
 if(exact&&added.includes(exact)&&changes.outcomeAddedExamples.length<12)changes.outcomeAddedExamples.push(comparison);
 const row={raceId:race.id,date:race.date,track:race.track,no:race.no,field,points:result.tickets.length,heads:result.reference.heads,stages,broadThird,confidence:old.confidence};rows.push(row);
 if(field<=7&&result.tickets.length>=25&&examples.length<24)examples.push({...row,lines:race.lines??null,axes:result.axes.map(axis=>({id:axis.id,name:axis.name,rows:axis.rows.map(r=>({car:r.entry.car,name:r.entry.name,mark:r.mark,starts:r.starts,first:r.first,second:r.second,third:r.third}))})),patterns:details,outcome,input:{conditions,race}});
 if(checked%5000===0)console.log('observed '+checked);
}
const summary={protocol:{period:'2026-01-01..2026-10-31',condition:'none',source:'all',decisions:'No ticket cap, no odds input, no hit-rate score or parameter selection. Outcomes stored only alongside case observations; not used to select changes.',baseline:'84283e78818d7b1130bf7a60a0cbc22118ddac74'},checked,unchanged,aggregate,scoreSummary,reasonCounts,changes};
for(const [name,data]of [['summary',summary],['examples',examples]])fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(data,null,2));
fs.writeFileSync(path.join(out,'rows.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log(JSON.stringify(summary,null,2));
