import fs from 'node:fs';import path from 'node:path';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const file=process.argv[2],out=process.argv[3];
const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse).filter(r=>r.partition==='development');
const variants=['baseline','third-all-contexts','split-all-primary','split-consistent-place','split-line-place','split-consistent-or-line','grade-shared-anchor','split-and-grade','third-primary-place','third-primary-any','line-plus-third-primary','grade-line-anchor','candidate'];
const stats=Object.fromEntries(variants.map(id=>[id,{races:0,tickets:0,hits:0,pairs:0,thirdMiss:0,addedTickets:0,recovered:[],lost:[]}]));
const upper=s=>s==='◎'||s==='○',placed=s=>s==='▲'||s==='△';
for(const row of rows){
 const original=row.evaluation.unified.keys,originalSet=new Set(original),prefixes=new Set(original.map(k=>k.split('-').slice(0,2).join('-')));
 const axes=row.choices.map(choice=>row.input.conditions.find(c=>c.id===choice.basis).axes.find(a=>a.id===choice.id));
 const active=row.input.race.entries.filter(e=>!e.absent).map(e=>e.car),flat=row.input.race.lines?.flat()??[];
 const safeLines=row.input.race.lines?.length&&flat.length===active.length&&new Set(flat).size===flat.length&&flat.every(c=>active.includes(c))?row.input.race.lines:null;
 const primary=axes.filter(a=>a.id==='type'||a.id==='role'),cars=a=>a.rows.filter(r=>r.available&&r.starts>0&&!r.entry.absent);
 const split={all:[],consistent:[],line:[],either:[]},grade=[],gradeLine=[];
 for(const a of primary){
  const us=cars(a).filter(r=>upper(r.mark)).map(r=>r.entry.car);if(us.length!==2)continue;
  for(const lower of cars(a).filter(r=>placed(r.mark)).map(r=>r.entry.car)){
   const consistent=primary.length===2&&primary.every(p=>cars(p).some(r=>r.entry.car===lower&&placed(r.mark)));
   for(const first of us){const third=us.find(c=>c!==first);const line=safeLines?.find(l=>l.includes(first));const adjacent=!!line&&line.includes(lower)&&Math.abs(line.indexOf(first)-line.indexOf(lower))===1;
    const key=[first,lower,third].join('-');split.all.push(key);if(consistent)split.consistent.push(key);if(adjacent)split.line.push(key);if(consistent||adjacent)split.either.push(key);
   }
  }
 }
 for(const c of row.input.conditions.filter(c=>c.id==='grade'||c.id==='both'))for(const a of c.axes.filter(a=>a.id==='type'||a.id==='role')){
  const us=cars(a).filter(r=>upper(r.mark));if(us.length!==2)continue;
  const own=primary.find(p=>p.id===a.id),anchor=us.find(r=>r.mark==='◎')?.entry.car;
  if(!own||!cars(own).some(r=>r.entry.car===anchor&&r.mark==='◎'))continue;
  const pair=new Set(us.map(r=>r.entry.car));
  const candidate=row.evaluation[c.id].keys.filter(k=>{const xs=k.split('-').map(Number);return pair.has(xs[0])&&pair.has(xs[1]);});
  if(us.every(r=>r.starts>=20))grade.push(...candidate);
  const line=safeLines?.find(l=>l.includes(us[0].entry.car));if(line?.includes(us[1].entry.car)&&Math.abs(line.indexOf(us[0].entry.car)-line.indexOf(us[1].entry.car))===1)gradeLine.push(...candidate);
 }
 const third=row.input.conditions.flatMap(c=>row.evaluation[c.id].keys).filter(k=>prefixes.has(k.split('-').slice(0,2).join('-')));
 const thirdPrimary=(symbols,prefixSet)=>row.input.conditions.flatMap(c=>row.evaluation[c.id].keys.filter(k=>{const t=k.split('-').map(Number);return prefixSet.has(t.slice(0,2).join('-'))&&c.axes.filter(a=>a.id==='type'||a.id==='role').some(a=>cars(a).some(r=>r.entry.car===t[2]&&symbols(r.mark)));}));
 const placedThird=thirdPrimary(placed,prefixes),anyThird=thirdPrimary(s=>s!=='—',prefixes);
 const linePrefixes=new Set([...original,...split.line].map(k=>k.split('-').slice(0,2).join('-'))),lineThird=thirdPrimary(s=>s!=='—',linePrefixes);
 const candidatePrefixes=new Set([...original,...split.line,...gradeLine].map(k=>k.split('-').slice(0,2).join('-'))),candidateThird=thirdPrimary(s=>s!=='—',candidatePrefixes);
 const sets={baseline:original,'third-all-contexts':[...original,...third],'split-all-primary':[...original,...split.all],'split-consistent-place':[...original,...split.consistent],'split-line-place':[...original,...split.line],'split-consistent-or-line':[...original,...split.either],'grade-shared-anchor':[...original,...grade],'split-and-grade':[...original,...split.either,...grade],'third-primary-place':[...original,...placedThird],'third-primary-any':[...original,...anyThird],'line-plus-third-primary':[...original,...split.line,...lineThird],'grade-line-anchor':[...original,...gradeLine],'candidate':[...original,...split.line,...gradeLine,...candidateThird]};
 for(const [id,keys] of Object.entries(sets)){
  const set=new Set(keys),ps=new Set([...set].map(k=>k.split('-').slice(0,2).join('-'))),hit=row.wins.some(w=>set.has(w)),pair=row.wins.some(w=>ps.has(w.split('-').slice(0,2).join('-'))),s=stats[id];
  s.races++;s.tickets+=set.size;s.hits+=+hit;s.pairs+=+pair;s.thirdMiss+=+(pair&&!hit);s.addedTickets+=[...set].filter(k=>!originalSet.has(k)).length;
  if(hit&&!row.evaluation.unified.hit)s.recovered.push(row.raceId);if(!hit&&row.evaluation.unified.hit)s.lost.push(row.raceId);
 }
}
for(const s of Object.values(stats)){s.meanPoints=s.tickets/s.races;s.hitsPer100Tickets=100*s.hits/s.tickets;}
fs.writeFileSync(out,JSON.stringify(stats,null,2));console.log(JSON.stringify(Object.fromEntries(Object.entries(stats).map(([id,s])=>[id,{...s,recovered:s.recovered.length,lost:s.lost.length}])),null,2));
