import fs from 'node:fs';import path from 'node:path';import readline from 'node:readline';import zlib from 'node:zlib';import {once} from 'node:events';import {createHash} from 'node:crypto';
import {finished} from 'node:stream/promises';
import {abilityCandidates,candidateWon,wilsonLower,V9_AXES,V9_VERSION} from '../../lib/v9-signals.ts';import {BET_KINDS} from '../../lib/seven-markets.ts';
const dir=path.resolve(process.argv[2]??'../laboq-v9'),file=path.join(dir,fs.existsSync(path.join(dir,'study.jsonl.gz'))?'study.jsonl.gz':'study.jsonl'),out=path.resolve(process.argv[3]??path.join(dir,'research'));fs.mkdirSync(out,{recursive:true});
async function* races(){const stream=fs.createReadStream(file);for await(const line of readline.createInterface({input:file.endsWith('.gz')?stream.pipe(zlib.createGunzip()):stream,crlfDelay:Infinity}))yield JSON.parse(line);}
const stats=new Map(),featureCounts={single:0,pair:0,triple:0};let count=0;
const period=m=>m<='2026-02'?'development':m==='2026-03'?'calibration':m==='2026-04'?'selection':'evaluation';
function blankAbility(){return {n:0,hits:0,expected:0,paid:0,priced:0,marginalHits:[],marginalUniform:[]};}
function finishAbility(s){for(const p of ['development','calibration','selection','evaluation']){const v=s[p];v.rate=v.n?v.hits/v.n:null;v.uniformLift=v.expected?v.hits/v.expected:null;v.stake=v.priced*100;v.profit=v.paid-v.stake;v.roi=v.stake?100*v.paid/v.stake:null;const marginalProduct=v.marginalHits.length?v.marginalHits.reduce((p,h)=>p*h/v.n,1):null,uniformProduct=v.marginalUniform.length?v.marginalUniform.reduce((p,h)=>p*h/v.n,1):null;v.interactionRatio=marginalProduct&&uniformProduct&&v.expected?(v.hits/v.n)/(marginalProduct*(v.expected/v.n)/uniformProduct):null;}return s;}
async function exportAbilities(rows,model){fs.writeFileSync(path.join(out,'model.json'),JSON.stringify(model));const stream=zlib.createGzip({level:6}),sink=fs.createWriteStream(path.join(out,'ability-all.jsonl.gz'));stream.pipe(sink);for(const s of rows)if(!stream.write(JSON.stringify(s)+'\n'))await once(stream,'drain');stream.end();await finished(sink);}
function exportCSV(report){const csv=[['mask','axes','strategy','period','targets','purchases','hits','points','stake','paid','profit','roi','roiExMax','maxPayout','maxDrawdown','highHits','missedHigh'].join(',')];for(const r of report.results)for(const p of ['selection','evaluation']){const t=r[p];csv.push([r.mask,r.axes.join('+'),r.strategy,p,...['targets','purchases','hits','points','stake','paid','profit','roi','roiExMax','maxPayout','maxDrawdown','highHits','missedHigh'].map(k=>t[k]??'')].join(','));}fs.writeFileSync(path.join(out,'all-310-experiments.csv'),csv.join('\n')+'\n');}
function marginals(c,podium,frames,r){
 if(c.cars.length===1)return null;
 const rank=car=>podium.indexOf(car),n=r.n;
 if(c.kind==='wide'||c.kind==='trio')return {hits:c.cars.map(car=>rank(car)>=0),base:c.cars.map(()=>3/n)};
 if(c.kind==='quinella')return {hits:c.cars.map(car=>rank(car)>=0&&rank(car)<2),base:c.cars.map(()=>2/n)};
 if(c.kind==='exacta'||c.kind==='trifecta')return {hits:c.cars.map((car,i)=>podium[i]===car),base:c.cars.map(()=>1/n)};
 if(c.kind==='frameExacta')return {hits:c.cars.map((car,i)=>frames[car]===frames[podium[i]]),base:c.cars.map(car=>r.entries.filter(e=>!e.absent&&frames[e.car]===frames[car]).length/n)};
 if(c.kind==='frameQuinella'&&frames[c.cars[0]]!==frames[c.cars[1]])return {hits:c.cars.map(car=>podium.slice(0,2).some(p=>frames[p]===frames[car])),base:c.cars.map(car=>{const size=r.entries.filter(e=>!e.absent&&frames[e.car]===frames[car]).length;return 1-(n-size)*(n-size-1)/(n*(n-1));})};
 return null;
}
for await(const r of races()){
 if(process.argv.includes('--model-only')&&r.month>='2026-04')continue;
 const podium=r.win.split('-').map(Number),cs=abilityCandidates(r.axes,r.entries,r.lines,r.frameByCar);
 for(const c of cs){let s=stats.get(c.feature);if(!s){s={feature:c.feature,mask:c.mask,signals:c.signals.map(s=>s.label),signalIds:c.signals.map(s=>s.id),relation:c.relation,lineRelation:c.lineRelation,ability:c.ability,kind:c.kind,field:c.field,development:blankAbility(),calibration:blankAbility(),selection:blankAbility(),evaluation:blankAbility(),monthly:{}};stats.set(c.feature,s);}
  const hit=candidateWon(c,podium,r.frameByCar),p=r.payouts[c.kind],paid=c.kind&&p?.status==='confirmed'?(p.payouts[c.key]??0):null,m=marginals(c,podium,r.frameByCar,r);
  for(const b of [s[period(r.month)],s.monthly[r.month]??=blankAbility()]){b.n++;b.hits+=hit;b.expected+=c.nullProbability;if(paid!==null){b.paid+=paid;b.priced++;}if(m)for(let i=0;i<m.hits.length;i++){b.marginalHits[i]=(b.marginalHits[i]??0)+m.hits[i];b.marginalUniform[i]=(b.marginalUniform[i]??0)+m.base[i];}}
  featureCounts[c.signals.length===1?'single':c.signals.length===2?'pair':'triple']++;
 }
 if(++count%1000===0)console.log('ability',count,'features',stats.size);
}
// Probability is learned from finish events only. Price is absent here.
const bins={};for(const s of stats.values()){const d=s.development;if(!d.n)continue;s.p=(d.hits+2*d.expected/d.n)/(d.n+2);const k=s.kind??'rider',b=Math.min(49,Math.floor(s.p*50));const bucket=(bins[k]??=Array.from({length:50},()=>({n:0,hits:0,lo:0,hi:0})))[b];bucket.n+=s.calibration.n;bucket.hits+=s.calibration.hits;}
const calibration={};for(const [kind,values]of Object.entries(bins)){const blocks=[];for(let i=0;i<values.length;i++){const v=values[i];if(!v.n)continue;blocks.push({...v,lo:i/50,hi:(i+1)/50});while(blocks.length>1){const a=blocks.at(-2),b=blocks.at(-1);if(a.hits/a.n<=b.hits/b.n)break;blocks.splice(-2,2,{n:a.n+b.n,hits:a.hits+b.hits,lo:a.lo,hi:b.hi});}}
 calibration[kind]=blocks.map(b=>({...b,p:b.hits/b.n,lower:wilsonLower(b.hits,b.n)}));}
const model={};for(const s of stats.values()){const d=s.development,cal=s.calibration,block=calibration[s.kind??'rider']?.find(b=>s.p>=b.lo&&s.p<=b.hi);if(d.n>=200&&d.hits>=10&&cal.n>=50){s.estimate={n:d.n,hits:d.hits,p:s.p,lower:wilsonLower(d.hits,d.n),calibrationN:cal.n,calibrationHits:cal.hits,calibratedLower:Math.min(wilsonLower(cal.hits,cal.n),block?.lower??0)};model[s.feature]=s.estimate;}}
if(process.argv.includes('--model-only')){fs.writeFileSync(path.join(out,'model-early-only.json'),JSON.stringify(model));console.log('Early-only model',Object.keys(model).length);process.exit(0);}
if(process.argv.includes('--abilities-only')){await exportAbilities([...stats.values()].map(finishAbility),model);const report=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(out,'report.json.gz'))));exportCSV(report);report.provenance.serializationRepair={exporterSha256:createHash('sha256').update(fs.readFileSync(new URL(import.meta.url))).digest('hex'),reason:'Stream JSONL to avoid V8 single-string size limit; no selection or purchase rule changed; existing complete financial ledger retained.'};fs.writeFileSync(path.join(out,'report.json.gz'),zlib.gzipSync(JSON.stringify(report),{level:9}));console.log('Resumed ability export',stats.size);process.exit(0);}
const strategies=['A',...BET_KINDS.map(k=>'B:'+k),'C','D'],results=[],byCase=new Map();
function blank(){return {targets:0,purchases:0,skips:0,hits:0,points:0,stake:0,paid:0,profit:0,maxPayout:0,highHits:0,missedHigh:0,peak:0,equity:0,maxDrawdown:0};}
for(let mask=1;mask<32;mask++)for(const strategy of strategies){const row={mask,axes:V9_AXES.filter((_,i)=>mask&(1<<i)),strategy,selection:blank(),evaluation:blank(),monthly:{},byKind:{},byTrack:{},bySignal:{},hash:createHash('sha256')};results.push(row);byCase.set(`${mask}:${strategy}`,row);}
const ledger=zlib.createGzip();ledger.pipe(fs.createWriteStream(path.join(out,'all-ledger.jsonl.gz')));const cohort={targets:0,common:0,excluded:[],monthly:{},historicalOnly:true,pristineUnknownRaces:0},featureOpportunities=new Set();let generated=0;
function update(t,keys,r,scope=BET_KINDS){const stake=keys.length*100,paid=keys.reduce((s,x)=>s+(r.payouts[x.kind].payouts[x.key]??0),0);t.targets++;t.purchases+=keys.length>0;t.skips+=!keys.length;t.hits+=paid>0;t.points+=keys.length;t.stake+=stake;t.paid+=paid;t.profit+=paid-stake;t.maxPayout=Math.max(t.maxPayout,paid);t.highHits+=keys.filter(x=>(r.payouts[x.kind].payouts[x.key]??0)>=10000).length;
 const bought=new Set(keys.map(x=>`${x.kind}:${x.key}`));for(const k of scope)if(r.payouts[k]?.status==='confirmed')for(const [key,amount]of Object.entries(r.payouts[k].payouts))t.missedHigh+=amount>=10000&&!bought.has(`${k}:${key}`);
 t.equity+=paid-stake;t.peak=Math.max(t.peak,t.equity);t.maxDrawdown=Math.max(t.maxDrawdown,t.peak-t.equity);return {stake,paid};}
function finish(t){return {...t,roi:t.stake?100*t.paid/t.stake:null,roiExMax:t.stake?100*(t.paid-t.maxPayout)/t.stake:null,maxShare:t.paid?t.maxPayout/t.paid:null,hitRate:t.purchases?100*t.hits/t.purchases:null};}
for await(const r of races()){
 cohort.targets++;if(!r.completeSeven){cohort.excluded.push(r.id);continue;}cohort.common++;cohort.monthly[r.month]=(cohort.monthly[r.month]??0)+1;
 if(r.month<'2026-04')continue;
 const candidates=abilityCandidates(r.axes,r.entries,r.lines,r.frameByCar).filter(c=>c.kind&&c.key&&model[c.feature]);
 const priced=candidates.flatMap(c=>{const e=model[c.feature],q=r.markets[c.kind]?.quotes[c.key];if(!q)return[];const expected=Math.min(e.lower,e.calibratedLower)*q.low;return expected>1.1?[{...c,expected,low:q.low,high:q.high}]:[];});
 for(const c of priced)featureOpportunities.add(c.feature);
 for(let mask=1;mask<32;mask++){
  // Reconstruct the retained signal set and compete/dedupe afresh per mask.
  // A feature's local probabilities are invariant to unrelated removed axes.
  const unique=new Map();for(const c of priced){if((c.mask&mask)!==c.mask)continue;const key=`${c.kind}:${c.key}`,old=unique.get(key);if(!old||c.expected>old.expected)unique.set(key,c);}
  const all=[...unique.values()].sort((a,b)=>a.kind.localeCompare(b.kind)||a.key.localeCompare(b.key)),groups=Object.fromEntries(BET_KINDS.map(k=>[k,all.filter(c=>c.kind===k)])),best=BET_KINDS.map(k=>({k,margin:groups[k].reduce((s,c)=>s+c.expected-1,0)})).sort((a,b)=>b.margin-a.margin||BET_KINDS.indexOf(a.k)-BET_KINDS.indexOf(b.k))[0].k;
  for(const strategy of strategies){const keys=strategy==='D'?all:strategy==='C'?groups[best]:groups[strategy==='A'?'trifecta':strategy.slice(2)],row=byCase.get(`${mask}:${strategy}`),cash=update(row[period(r.month)],keys,r);update(row.monthly[r.month]??=blank(),keys,r);update(row.byTrack[r.track]??=blank(),keys,r);
   for(const kind of BET_KINDS)update(row.byKind[kind]??=blank(),keys.filter(c=>c.kind===kind),r,[kind]);
   const signalGroups=new Map();for(const c of keys){const ss=c.signals.map(s=>s.label).join(' × ');if(!signalGroups.has(ss))signalGroups.set(ss,[]);signalGroups.get(ss).push(c);}for(const [ss,tickets]of signalGroups)update(row.bySignal[ss]??=blank(),tickets,r);
   const ticketKeys=keys.map(c=>`${c.kind}:${c.key}`),line=JSON.stringify({id:r.id,date:r.date,mask,strategy,keys:ticketKeys,stake:cash.stake,paid:cash.paid})+'\n';row.hash.update(line);if(!ledger.write(line))await once(ledger,'drain');generated++;
  }
 }
 if(generated%31000===0)console.log('portfolios',generated,'race',r.id);
}ledger.end();await once(ledger,'end');
for(const row of results){row.hash=row.hash.digest('hex');for(const key of ['selection','evaluation'])row[key]=finish(row[key]);for(const cat of ['monthly','byKind','byTrack','bySignal'])for(const key of Object.keys(row[cat]))row[cat][key]=finish(row[cat][key]);}
const selected=[...results].sort((a,b)=>b.selection.profit-a.selection.profit||a.axes.length-b.axes.length||a.mask-b.mask||a.strategy.localeCompare(b.strategy))[0];
const abilityRows=[...stats.values()].map(finishAbility);
const stableAbilities=abilityRows.filter(s=>s.estimate&&s.signals.length>=2&&s.evaluation.n>=50).sort((a,b)=>(b.evaluation.rate-b.evaluation.expected/b.evaluation.n)-(a.evaluation.rate-a.evaluation.expected/a.evaluation.n));
const report={version:V9_VERSION,cohort,periods:{development:'2026-01-01 / 2026-02-28',calibration:'2026-03-01 / 2026-03-31',selection:'2026-04-01 / 2026-04-30',evaluation:'2026-05-01 / 2026-06-30',pristineUnknown:false},counts:{masks:31,strategiesPerMask:strategies.length,experiments:results.length,distinctFeatureStrata:stats.size,signalCombinations:20+190+1140,featureOccurrences:featureCounts,pricedFeatures:featureOpportunities.size,ledgerRows:generated},selected:{mask:selected.mask,axes:selected.axes,strategy:selected.strategy,selection:selected.selection,evaluation:selected.evaluation,monthly:selected.monthly,byKind:selected.byKind,byTrack:selected.byTrack,bySignal:selected.bySignal},results,calibration,topAbilities:stableAbilities.slice(0,100),adoption:{approved:false,removedAxes:[],retainAxes:[...V9_AXES],reason:'Final historical prices and already-researched periods cannot validate executable future purchase value; all five axes retained pending prospective evidence.'}};
report.provenance={input:createHash('sha256').update(fs.readFileSync(file)).digest('hex'),script:createHash('sha256').update(fs.readFileSync(new URL(import.meta.url))).digest('hex'),coverage:JSON.parse(fs.readFileSync(path.join(dir,'checks/data-coverage.json')))};
fs.writeFileSync(path.join(out,'report.json.gz'),zlib.gzipSync(JSON.stringify(report),{level:9}));await exportAbilities(abilityRows,model);exportCSV(report);
console.log(JSON.stringify({counts:report.counts,cohort:{targets:cohort.targets,common:cohort.common,excluded:cohort.excluded.length},selected:{mask:selected.mask,axes:selected.axes,strategy:selected.strategy,selection:selected.selection,evaluation:selected.evaluation}},null,2));
