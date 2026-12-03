import fs from'node:fs';import path from'node:path';import readline from'node:readline';import zlib from'node:zlib';import assert from'node:assert/strict';import{createHash}from'node:crypto';
import{LABOQ_RESEARCH_CONFIGS,generateResearchReference,researchReferenceFromEvidence,researchPurchaseSnapshot}from'../lib/laboq-research.ts';
const args=process.argv.slice(2),arg=k=>args.includes(k)?args[args.indexOf(k)+1]:null,root=path.resolve(arg('--research-root')??'../integrated-12'),limit=Number(arg('--limit')??8192),outDir=path.resolve(arg('--output')??'outputs/research-verification');fs.mkdirSync(outDir,{recursive:true});
const expected=new Map(),studyIds={4:'length-interval',10:'length-field-day',17:'divisions'};
for await(const l of readline.createInterface({input:fs.createReadStream(path.join(root,'results/selected-ledger.jsonl.gz')).pipe(zlib.createGunzip()),crlfDelay:Infinity})){
 const r=JSON.parse(l),id=studyIds[r.definition];if(id)expected.set(`${id}:${r.id}`,r.keys.slice().sort());
}
const catalog=JSON.parse(fs.readFileSync('public/data/catalog.json')),byKey=new Map(catalog.riders.map(r=>[r.rider_key,r.id])),histories=new Map(),days=new Map(),market=JSON.parse(fs.readFileSync(path.join(root,'data/market-payout.json'))),hashes=Object.fromEntries(LABOQ_RESEARCH_CONFIGS.map(c=>[c.id,{actual:createHash('sha256'),expected:createHash('sha256')}]));
const totals=Object.fromEntries(LABOQ_RESEARCH_CONFIGS.map(c=>[c.id,{targets:0,races:0,hits:0,points:0,stake:0,paid:0,profit:0,axesChecked:0}]));let races=0;const start=Date.now();
const fd=fs.openSync(path.join(outDir,'race-ledger.jsonl'),'w');
for await(const line of readline.createInterface({input:fs.createReadStream(path.join(root,'data/replay.jsonl')),crlfDelay:Infinity})){
 if(races>=limit)break;const r=JSON.parse(line);
 if(!days.has(r.date))days.set(r.date,JSON.parse(fs.readFileSync(`public/data/days/${r.date}.json`)));
 const race=days.get(r.date).find(x=>x.id===r.id);assert(race,`missing race ${r.id}`);assert.deepEqual(race.lines??null,r.lines);
 const inputs=race.entries.map(entry=>{const id=entry.id??byKey.get(entry.key);if(!histories.has(id))histories.set(id,JSON.parse(fs.readFileSync(`public/data/riders/${id}.json`)));return{entry:{...entry,id},history:histories.get(id),matched:true};});
 for(const c of LABOQ_RESEARCH_CONFIGS){
  // Actual public entry point, fresh histories. No outcomes/odds arguments.
  const actual=generateResearchReference(inputs,race,catalog.tracks,catalog.types,c.id),cached=researchReferenceFromEvidence(r.axes,r.entries,r.lines,c.id),keys=actual.tickets.map(t=>t.join('-')).sort(),want=expected.get(`${c.id}:${r.id}`);assert(want,`missing study keys ${r.id}`);
  assert.deepEqual(keys,want,`race tickets ${c.id} ${r.id}`);assert.deepEqual(cached.tickets,actual.tickets,`cached vs fresh ${c.id} ${r.id}`);
  const rowValues=a=>a.rows.map(x=>[x.entry.car,x.mark,x.starts,x.first,x.second,x.third,x.available]);for(const a of actual.axes){assert.deepEqual(rowValues(a),rowValues(r.axes.find(x=>x.id===a.id)),`fresh mark ${a.id} ${r.id}`);totals[c.id].axesChecked++;}
  hashes[c.id].actual.update(`${r.id}:${keys.join(',')}\n`);hashes[c.id].expected.update(`${r.id}:${want.join(',')}\n`);
  // Reconstruct the actual podium independently from source rider histories.
  const finishes=inputs.map(x=>{const h=x.history.filter(h=>h[11]===r.id);assert.equal(h.length,1);return{car:x.entry.car,name:x.entry.name,rank:h[0][9],status:String(h[0][9])};}),podium=[1,2,3].map(rank=>{const found=finishes.filter(f=>f.rank===rank);assert.equal(found.length,1);return found[0].car;}).join('-');assert.equal(podium,r.win);const payout=market.payouts[r.id][podium];assert.equal(payout,r.payout);
  const settled=researchPurchaseSnapshot({raceId:r.id,start:'2025-01-01',entries:inputs.map(x=>x.entry),tickets:actual.tickets,market:{raceId:r.id,entries:inputs.map(x=>x.entry),odds:market.markets[r.id],status:'complete',confirmed:true,fetchedAt:'2026-07-01T00:00:00Z'},raceResult:{raceId:r.id,status:'confirmed',finishes,trifecta:[{combination:podium,yen:payout}],source:'study actual payout',fetchedAt:'2026-07-01T00:00:00Z'},unit:100,sClass:{race,model:actual.version,standard:false}},c.id,'100');
  const t=totals[c.id];t.targets++;t.races+=keys.length>0;t.hits+=settled.hit.status==='hit';t.points+=keys.length;t.stake+=settled.settlement.stake;t.paid+=settled.settlement.payout??0;t.profit+=settled.settlement.net;
  fs.writeSync(fd,JSON.stringify({id:r.id,config:c.id,keys,expected:want,points:keys.length,hit:settled.hit.status,stake:settled.settlement.stake,paid:settled.settlement.payout,net:settled.settlement.net})+'\n');
 }
 if(++races%250===0)console.log(JSON.stringify({races,seconds:(Date.now()-start)/1000}));
}
fs.closeSync(fd);const report={races,complete:races===8192,perRaceTicketMismatches:0,freshMarkMismatches:0,totals,hashes:{},seconds:(Date.now()-start)/1000};
for(const c of LABOQ_RESEARCH_CONFIGS){const t=totals[c.id];t.roi=100*t.paid/t.stake;report.hashes[c.id]={actual:hashes[c.id].actual.digest('hex'),expected:hashes[c.id].expected.digest('hex')};assert.equal(report.hashes[c.id].actual,report.hashes[c.id].expected);if(races===8192)for(const k of['races','hits','points','stake','paid','profit'])assert.equal(t[k],c.historical[k],`${c.id} ${k}`);}
fs.writeFileSync(path.join(outDir,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
