import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import readline from 'node:readline';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {integrateConditionEvidence,CONDITIONS} from '../lib/unified-reference.ts';
import {top3Placement,top3PlacementCandidates} from '../lib/top3-placement.ts';
import {mergeReference,expandReference} from '../lib/reference-tickets.ts';
import {verifiedRaceClass} from '../lib/race-type.ts';
const input=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);fs.mkdirSync(out,{recursive:true});
const protocol={version:1,primary:'Keep current marks and integrated tickets. Select two top3-rate candidates after excluding current ◎○ within each chosen primary axis; exact ties pending. An extra candidate must be unmarked in that axis, marked in the other primary axis, and adjacent in a complete lineup to one of the two upper riders. Add exact six permutations of candidate plus this same upper pair, grouped by candidate position, deduplicated against the existing set. No thresholds fitted to outcomes.',comparison:'Existing v35 set versus additive complement. Same-number added-ticket control from printed ▲△ plus the same axis upper pair (first available exact tickets, result-free ordering); evaluate only races with enough control tickets. Separate previous design Jan-Feb and previously observed Mar-Oct; neither is claimed pristine unseen.',frozenAt:new Date().toISOString(),moduleSHA256:crypto.createHash('sha256').update(fs.readFileSync(new URL('../lib/top3-placement.ts',import.meta.url))).digest('hex')};
fs.writeFileSync(path.join(out,'protocol.json'),JSON.stringify(protocol,null,2));
const races=new Map(fs.readdirSync('public/data/days').filter(f=>f.startsWith('2026-')).flatMap(f=>JSON.parse(fs.readFileSync('public/data/days/'+f))).map(r=>[r.id,r]));
const names={type:'同レース種別',role:'同ライン役割',track:'同バンク',length:'同周長'};
const agg={},examples=[],audit={evaluated:0,ties:0,markMismatches:0,formationChecks:0,previousMissing:0},records=[];
const newGroup=()=>({races:0,baseHits:0,newHits:0,baseTickets:0,newTickets:0,changed:0,added:0,extraHits:0,first:0,second:0,third:0,positionHits:{first:0,second:0,third:0},candidateRaces:0,acceptedRaces:0,equalControl:{races:0,tickets:0,primaryExtraHits:0,controlExtraHits:0},byDate:{}});
const csv=fs.createWriteStream(path.join(out,'race-comparison.csv'));csv.write('race_id,date,class,grade,line_known,base_points,new_points,base_hit,new_hit,added_points,first_points,second_points,third_points,control_points,control_extra_hit,primary_extra_hit,unrestricted_added,cross_support_added,line_only_added\n');
const stream=fs.createReadStream(input).pipe(zlib.createGunzip());
for await(const line of readline.createInterface({input:stream,crlfDelay:Infinity})){
 const row=JSON.parse(line),race=races.get(row.raceId);assert.ok(race);const entries=race.entries;
 const cond=CONDITIONS.map(c=>({...c,axes:Object.entries(row.conditions[c.id]).map(([id,rs])=>({id,name:names[id],rows:rs.map(([car,starts,first,second,third,mark])=>({entry:entries.find(e=>e.car===car),starts,first,second,third,mark,available:starts>0&&!entries.find(e=>e.car===car).absent}))}))}));
 const old=integrateConditionEvidence(cond,entries,race.lines??null,{includeTop3:false});
 const supplement=top3Placement(old.reference.patterns,old.axes,entries,race.lines??null),newTickets=mergeReference([...old.reference.patterns,...supplement.patterns]),baseKeys=new Set(old.tickets.map(t=>t.join('-'))),newKeys=new Set(newTickets.map(t=>t.join('-')));
 assert.ok([...baseKeys].every(k=>newKeys.has(k)));assert.equal(newKeys.size-baseKeys.size,supplement.added);
 for(const p of supplement.patterns){assert.deepEqual(p.tickets,expandReference(p.fields));assert.ok(p.confidence.score>=0&&p.confidence.score<=100);audit.formationChecks++;}
 const final=Object.entries(row.results).filter(([car,[started,rank]])=>started&&rank>=1&&rank<=3),counts=[1,2,3].map(n=>final.filter(([,r])=>r[1]===n).length),wins=[];
 for(const [a,ar] of final)for(const [b,br] of final)for(const [c,cr] of final){if(new Set([a,b,c]).size!==3)continue;const rs=[ar[1],br[1],cr[1]];if(rs[0]!==1||rs[1]<rs[0]||rs[2]<rs[1])continue;if(rs.every((r,i)=>r===i+1||(i>0&&r===rs[i-1])))wins.push([a,b,c].join('-'));}
 if(wins.length>1)audit.ties++;assert.ok(wins.length);
 const baseHit=wins.some(w=>baseKeys.has(w)),newHit=wins.some(w=>newKeys.has(w)),extraHit=!baseHit&&newHit;
 const positions={first:[],second:[],third:[]};for(const p of supplement.patterns)for(const t of p.tickets){const c=supplement.candidates.find(c=>p.id.startsWith(`top3-${c.axisId}-${c.car}-`));assert.ok(c);positions[['first','second','third'][t.indexOf(c.car)]].push(t.join('-'));}
 const allCandidates=top3PlacementCandidates(old.axes,entries,race.lines??null);
 const proposals=filter=>mergeReference(allCandidates.filter(filter).map(c=>({tickets:expandReference([c.pair.concat(c.car),c.pair.concat(c.car),c.pair.concat(c.car)])}))).filter(t=>!baseKeys.has(t.join('-')));
 const unrestricted=proposals(()=>true),cross=proposals(c=>c.supportIds.length>0),lineOnly=proposals(c=>c.neighbors.length>0);
 const controlProposals=old.axes.filter(a=>a.id==='type'||a.id==='role').flatMap(a=>{const us=a.rows.filter(r=>r.available&&!r.entry.absent&&(r.mark==='◎'||r.mark==='○')).map(r=>r.entry.car);if(us.length!==2)return [];return a.rows.filter(r=>r.available&&!r.entry.absent&&(r.mark==='▲'||r.mark==='△')).map(r=>{const cars=[...us,r.entry.car];return {tickets:expandReference([cars,cars,cars])};});});
 const controlAll=mergeReference(controlProposals).filter(t=>!baseKeys.has(t.join('-'))),control=controlAll.slice(0,supplement.added),controlEligible=supplement.added>0&&control.length===supplement.added,controlExtra=!baseHit&&wins.some(w=>control.some(t=>t.join('-')===w));
 const cls=verifiedRaceClass(entries)??'unknown',period=row.date<'2026-03-01'?'early':'late',lineKnown=supplement.candidates.some(c=>c.lineReady);
 for(const key of ['all',period,row.date.slice(0,7),period+'|'+cls,period+'|'+(race.grade||'unknown')]){
  const a=agg[key]??(agg[key]=newGroup());a.races++;a.baseHits+=+baseHit;a.newHits+=+newHit;a.baseTickets+=baseKeys.size;a.newTickets+=newKeys.size;a.changed+=+(supplement.added>0);a.added+=supplement.added;a.extraHits+=+extraHit;a.candidateRaces+=+(allCandidates.length>0);a.acceptedRaces+=+allCandidates.some(c=>c.eligible);
  for(const position of ['first','second','third']){a[position]+=positions[position].length;a.positionHits[position]+=+(!baseHit&&wins.some(w=>positions[position].includes(w)));}
  if(controlEligible){a.equalControl.races++;a.equalControl.tickets+=supplement.added;a.equalControl.primaryExtraHits+=+extraHit;a.equalControl.controlExtraHits+=+controlExtra;}
  const d=a.byDate[row.date]??(a.byDate[row.date]=[0,0,0,0]);d[0]++;d[1]+=+extraHit;d[2]+=supplement.added;d[3]+=+baseHit;
 }
 csv.write([race.id,row.date,cls,race.grade,+lineKnown,baseKeys.size,newKeys.size,+baseHit,+newHit,supplement.added,...['first','second','third'].map(p=>positions[p].length),controlEligible?control.length:'',controlEligible?+controlExtra:'',controlEligible?+extraHit:'',unrestricted.length,cross.length,lineOnly.length].join(',')+'\n');
 if(extraHit&&examples.length<20)examples.push({raceId:race.id,date:row.date,track:race.track,no:race.no,lines:race.lines,wins,baseKeys:[...baseKeys],newKeys:[...newKeys],supplement});
 if(row.date==='2026-10-31'||(extraHit&&records.length<15))records.push({raceId:race.id,input:{race,conditions:cond},wins,baseKeys:[...baseKeys].sort(),newKeys:[...newKeys].sort()});
 audit.evaluated++;if(audit.evaluated%2000===0)console.log('evaluated '+audit.evaluated);
}
csv.end();
for(const [name,value] of [['summary',agg],['audit',audit],['examples',examples],['regressions',records]])fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(value));
console.log(JSON.stringify({audit,summary:Object.fromEntries(['all','early','late'].map(k=>[k,agg[k]]))},null,2));
