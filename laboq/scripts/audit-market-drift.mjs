import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import readline from 'node:readline';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {mergeReference,expandReference} from '../lib/reference-tickets.ts';
import {verifiedRaceClass} from '../lib/race-type.ts';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
const out=path.resolve(process.argv[2]),input=path.resolve(process.argv[3]);
const stages=[13,17,18,19,20,22,23,24,25,26,30,31,33,35,36],modules=new Map();
for(const n of stages){const name=n<18?'reference-tickets.ts':n<30?'composite-reference.ts':n<33?'reference-v7.ts':'unified-reference.ts';modules.set(n,await import(path.join(out,'engines',String(n),'lib',name)));}
const data=JSON.parse(fs.readFileSync(path.join(out,'market.json'))),markets=new Map(data.map(r=>[r.raceId,r]));
const races=new Map(fs.readdirSync('public/data/days').filter(f=>f.startsWith('2026-')).flatMap(f=>JSON.parse(fs.readFileSync('public/data/days/'+f))).map(r=>[r.id,r]));
const audit={inputs:0,matched:0,noMarket:0,invalidMarket:0,missingLine:0,errors:[],ties:0};
const aggregate={},transitions={},candidateAgreement={},examples=[],fullSample=[];
const labels={track:'同バンク',type:'同レース種別',length:'同周長',role:'同ライン役割'};
const conditions=[{id:'none',label:'限定なし',grade:false,sameClass:false},{id:'class',label:'同級区分',grade:false,sameClass:true},{id:'grade',label:'同グレード',grade:true,sameClass:false},{id:'both',label:'両方限定',grade:true,sameClass:true}];
const freeze={created:new Date().toISOString(),stageVersions:stages,canonicalInputs:'Current corrected histories and marks; source-algorithm changes isolated by supplying the same evidence. Historical data/parser fixes are retained, not rolled back.',market:'Complete final trifecta odds only, normalized reciprocal-odds shares; these are market price shares, not truth probabilities or executable pre-deadline quotes.',metrics:'Mean popular-decile share, mean odds-rank percentile (0 popular/1 unpopular), market density = mean(normalized reciprocal odds over selected tickets)/(1/N); added versus removed exact tickets. Per-race arithmetic means, paired common nonempty outputs. Different counts are reported; no artificial odds-contrarian filtering.',historicalOutputs:'Before unified output, all visible patterns are replayed as a deduplicated set; those screens initially selected none, so this is output comparison, not historical betting replay.'};
fs.writeFileSync(path.join(out,'audit-protocol.json'),JSON.stringify(freeze,null,2));
const rawOutput=zlib.createGzip({level:6}),rawFile=fs.createWriteStream(path.join(out,'market-replay.jsonl.gz'));rawOutput.pipe(rawFile);
function metric(tickets,market,wins){
 const keys=[...new Set(tickets.map(t=>t.join('-')))].filter(k=>market.q.has(k)),n=keys.length;if(!n)return {n:0,hit:false,lift:null,popular:null,rank:null,mass:null,geometricOdds:null};
 const mass=keys.reduce((s,k)=>s+market.q.get(k),0),popular=keys.filter(k=>market.rank.get(k)<=Math.ceil(market.N*.1)).length/n,rank=keys.reduce((s,k)=>s+(market.rank.get(k)-1)/(market.N-1),0)/n,logOdds=keys.reduce((s,k)=>s+Math.log(market.odds[k]),0)/n;
 return {n,hit:wins.some(w=>keys.includes(w)),lift:mass/n*market.N,popular,rank,mass,geometricOdds:Math.exp(logOdds)};
}
function add(k,m){const a=aggregate[k]??(aggregate[k]={races:0,generated:0,tickets:0,hits:0,lift:0,popular:0,rank:0,mass:0,logOdds:0});a.races++;a.tickets+=m.n;a.hits+=+m.hit;if(m.n){a.generated++;for(const x of ['lift','popular','rank','mass'])a[x]+=m[x];a.logOdds+=Math.log(m.geometricOdds);}}
function transition(k,oldTickets,newTickets,oldM,newM,market,date,wins){
 if(!oldM.n||!newM.n)return;
 const os=new Set(oldTickets.map(t=>t.join('-'))),ns=new Set(newTickets.map(t=>t.join('-'))),added=newTickets.filter(t=>!os.has(t.join('-'))),removed=oldTickets.filter(t=>!ns.has(t.join('-'))),am=metric(added,market,wins),rm=metric(removed,market,wins);
 const a=transitions[k]??(transitions[k]={races:0,changed:0,equalCount:0,liftDelta:0,rankDelta:0,popularDelta:0,pointDelta:0,liftUp:0,liftDown:0,removed:0,added:0,addedRankSum:0,removedRankSum:0,comparableChanges:0,removedVsAddedRank:0,byDate:{}});
 a.races++;a.changed+=+(added.length>0||removed.length>0);a.equalCount+=+(oldM.n===newM.n);a.liftDelta+=newM.lift-oldM.lift;a.rankDelta+=newM.rank-oldM.rank;a.popularDelta+=newM.popular-oldM.popular;a.pointDelta+=newM.n-oldM.n;a.liftUp+=+(newM.lift>oldM.lift+1e-12);a.liftDown+=+(newM.lift<oldM.lift-1e-12);a.removed+=removed.length;a.added+=added.length;
 if(am.n)a.addedRankSum+=am.rank*am.n;if(rm.n)a.removedRankSum+=rm.rank*rm.n;
 if(am.n&&rm.n){a.comparableChanges++;a.removedVsAddedRank+=rm.rank-am.rank;}
 const d=a.byDate[date]??(a.byDate[date]=[0,0,0]);d[0]++;d[1]+=newM.lift-oldM.lift;d[2]+=newM.rank-oldM.rank;
 return {added:added.map(t=>t.join('-')),removed:removed.map(t=>t.join('-')),addedRank:am.rank,removedRank:rm.rank};
}
function top3Marks(rows){
 const rs=rows.map(r=>({...r,mark:'—'})).filter(r=>r.available&&!r.entry.absent&&r.starts>0);
 const cmp=(a,b)=>(b.first+b.second+b.third)/b.starts-(a.first+a.second+a.third)/a.starts||b.starts-a.starts||(b.first+b.second)/b.starts-(a.first+a.second)/a.starts||b.first/b.starts-a.first/a.starts;
 rs.sort(cmp);for(let i=0;i<rs.length;i++){if((i>0&&cmp(rs[i-1],rs[i])===0)||(i+1<rs.length&&cmp(rs[i],rs[i+1])===0))continue;rs[i].mark=['◎','○','▲','△'][i]??'—';}return rows.map(r=>rs.find(x=>x.entry.car===r.entry.car)??{...r,mark:'—'});
}
const stream=fs.createReadStream(input).pipe(zlib.createGunzip());
for await(const line of readline.createInterface({input:stream,crlfDelay:Infinity})){
 const raw=JSON.parse(line),race=races.get(raw.raceId);if(!race||race.date>'2026-06-30')continue;audit.inputs++;
 const mr=markets.get(race.id);if(!mr){audit.noMarket++;continue;}
 const active=race.entries.filter(e=>!e.absent).map(e=>e.car),N=active.length*(active.length-1)*(active.length-2),odds=mr.odds,keys=Object.keys(odds);
 if(keys.length!==N||keys.some(k=>!Number.isFinite(odds[k])||odds[k]<1||new Set(k.split('-')).size!==3||k.split('-').some(c=>!active.includes(+c)))){audit.invalidMarket++;continue;}
 const sorted=[...keys].sort((a,b)=>odds[a]-odds[b]||a.localeCompare(b)),rank=new Map(sorted.map((k,i)=>[k,i+1]));
 const invSum=keys.reduce((s,k)=>s+1/odds[k],0),q=new Map(keys.map(k=>[k,(1/odds[k])/invSum])),market={N,odds,rank,q};
 const cond=conditions.map(c=>({...c,axes:Object.entries(raw.conditions[c.id]).map(([id,rs])=>({id,name:labels[id],rows:rs.map(([car,starts,first,second,third,mark])=>({entry:race.entries.find(e=>e.car===car),starts,first,second,third,mark,available:starts>0&&!race.entries.find(e=>e.car===car).absent}))}))}));
 const axes=cond[0].axes,outputs={},winRows=Object.entries(raw.results).filter(([,r])=>r[0]&&r[1]>=1&&r[1]<=3),wins=[];
 for(const [a,ar] of winRows)for(const [b,br] of winRows)for(const [c,cr] of winRows){if(new Set([a,b,c]).size!==3)continue;const rs=[ar[1],br[1],cr[1]];if(rs[0]!==1||rs[1]<rs[0]||rs[2]<rs[1])continue;if(rs.every((r,i)=>r===i+1||(i>0&&r===rs[i-1])))wins.push([a,b,c].join('-'));}
 if(wins.length>1)audit.ties++;if(!race.lines)audit.missingLine++;
 for(const n of stages){
  try{const m=modules.get(n);let result;
   if(n<18)result=m.referenceTickets(axes.find(a=>a.id==='track').rows,race.lines??null);
   else if(n<33)result=m.compositeReference(axes,race.entries,race.lines??null);
   else result=m.integrateConditionEvidence(cond,race.entries,race.lines??null);
   outputs['v'+n]=n<33?mergeReference(result.patterns):result.tickets;
   if(n===36){outputs.v36full=mergeReference([...result.reference.patterns,...result.top3Support.patterns]);outputs.v36allAxes=mergeReference(modules.get(26).compositeReference(result.axes,race.entries,race.lines??null).patterns);}
  }catch(error){audit.errors.push({raceId:race.id,n,message:error.message});throw error;}
 }
 outputs.primaryOnly=mergeReference(modules.get(26).compositeReference(axes.filter(a=>a.id==='type'||a.id==='role'),race.entries,race.lines??null).patterns);
 outputs.independent=mergeReference(axes.flatMap(a=>modules.get(26).compositeReference([a],race.entries,race.lines??null).patterns));
 // Analyze each independent source separately, without a majority vote.
 for(const a of axes){outputs['axis_'+a.id]=mergeReference(modules.get(26).compositeReference([a],race.entries,race.lines??null).patterns);const margin=new Map(active.map(c=>[c,0]));for(const [k,p] of q){const cs=k.split('-').map(Number);margin.set(cs[0],margin.get(cs[0])+p);margin.set(cs[1],margin.get(cs[1])+p);}const marketPair=[...margin].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,2).map(x=>x[0]);
  for(const [method,rs] of [['top2',a.rows],['top3',top3Marks(a.rows)]]){const pair=rs.filter(r=>r.mark==='◎'||r.mark==='○').map(r=>r.entry.car);if(pair.length!==2)continue;const key=a.id+'|'+method,s=candidateAgreement[key]??(candidateAgreement[key]={races:0,both:0,overlap:0,meanMarginal:0});s.races++;s.both+=+pair.every(c=>marketPair.includes(c));s.overlap+=pair.filter(c=>marketPair.includes(c)).length;s.meanMarginal+=pair.reduce((n,c)=>n+margin.get(c),0)/2;}
 }
 outputs.repaired=integrateIndependentEvidence(cond,race.entries,race.lines??null).tickets;
 const metrics=Object.fromEntries(Object.entries(outputs).map(([k,ts])=>[k,metric(ts,market,wins)])),cls=verifiedRaceClass(race.entries)??'unknown';
 for(const [name,m] of Object.entries(metrics))for(const p of ['all',race.date.slice(0,7),cls])add(p+'|'+name,m);
 const pairs=[['v13','v17'],['v17','v18'],['v18','v19'],['v19','v20'],['v20','v22'],['v22','v23'],['v23','v24'],['v24','v25'],['v25','v26'],['v26','primaryOnly'],['primaryOnly','v30'],['v26','v30'],['v30','v31'],['v31','v33'],['v33','v35'],['v35','v36'],['v36','v36full'],['v36','v36allAxes'],['v26','independent'],['v36','repaired']];
 let priorityDiff;
 for(const [old,next] of pairs){const diff=transition(old+'>'+next,outputs[old],outputs[next],metrics[old],metrics[next],market,race.date,wins);if(old==='v26'&&next==='v30')priorityDiff=diff;}
 if(priorityDiff&&priorityDiff.removed.length&&examples.length<30){const removedBank=axes.find(a=>a.id==='track').rows.filter(r=>r.mark==='◎'||r.mark==='○').map(r=>r.entry.car);examples.push({raceId:race.id,date:race.date,track:race.track,no:race.no,grade:race.grade,class:cls,lines:race.lines,bankUpper:removedBank,axes:axes.map(a=>({id:a.id,upper:a.rows.filter(r=>r.mark==='◎'||r.mark==='○').map(r=>r.entry.car)})),before:metrics.v26,after:metrics.v30,diff:priorityDiff,removedExamples:priorityDiff.removed.map(k=>({key:k,odds:odds[k],rank:rank.get(k)})).slice(0,12)});}
 rawOutput.write(JSON.stringify({raceId:race.id,date:race.date,class:cls,metrics,outputs:Object.fromEntries(Object.entries(outputs).map(([k,v])=>[k,v.map(t=>t.join('-'))]))})+'\n');
 audit.matched++;if(audit.matched%1500===0)console.log('matched '+audit.matched);
}
rawOutput.end();await new Promise(resolve=>rawFile.on('close',resolve));
for(const [name,value] of [['market-summary',aggregate],['market-transitions',transitions],['mark-market-agreement',candidateAgreement],['market-examples',examples],['market-audit',audit]])fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(value));
console.log(JSON.stringify({audit,stages:Object.fromEntries(Object.entries(aggregate).filter(([k])=>k.startsWith('all|'))),transitions:Object.fromEntries(Object.entries(transitions).map(([k,{byDate,...v}])=>[k,v])),candidateAgreement},null,2));
