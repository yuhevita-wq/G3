import fs from'node:fs';import path from'node:path';import readline from'node:readline';import zlib from'node:zlib';import{once}from'node:events';import{finished}from'node:stream/promises';import{OFFER_VERSION,podiumContexts,possiblePodiums,seedRoles,theoreticalOffers}from'../../lib/theoretical-offers.ts';
const root=path.resolve('../laboq-theory-reset-20261107'),sourceId=JSON.parse(fs.readFileSync('lib/haruq-offer-source.json')).sourceId,meta=new Map(),cases=[];
async function* lines(file){for await(const l of readline.createInterface({input:fs.createReadStream(file).pipe(zlib.createGunzip()),crlfDelay:Infinity}))yield JSON.parse(l);}
for await(const r of lines('../laboq-v9/study.jsonl.gz'))meta.set(r.id,r);
for await(const r of lines('../laboq-difficulty-20261107/sources.jsonl.gz'))if(r.sourceId==='haruq-v24')cases.push({...r,sourceId});
const cells={};let trainRaces=0;
for(const r of cases){if(r.month>'2026-03'||!r.baseKeys.length)continue;const m=meta.get(r.id),base=r.baseKeys.map(k=>k.split('-').map(Number)),roles=seedRoles(base),podiums=possiblePodiums(m.entries);trainRaces++;
 for(const p of podiums){const won=p.join('-')===m.win;for(const key of podiumContexts(p,roles,m.n,m.lines)){const e=cells[key]??={opportunities:0,hits:0};e.opportunities++;e.hits+=won;}}
}
const model={version:OFFER_VERSION,sourceId,trainingEnd:'2026-03-31',trainingPeriod:'2026-01-01〜2026-03-31',alpha:200,cells,races:trainRaces,calibrated:false};fs.writeFileSync(root+'/model.json',JSON.stringify(model));
const sink=fs.createWriteStream(root+'/ledger.jsonl.gz'),out=zlib.createGzip();out.pipe(sink);const totals={};let n=0;
for(const r of cases){const m=meta.get(r.id),base=r.baseKeys.map(k=>k.split('-').map(Number)),book={raceId:r.id,entries:m.entries,frameByCar:m.frameByCar,markets:Object.fromEntries(['trifecta','trio','exacta','quinella','wide','frameExacta','frameQuinella'].map(k=>[k,m.markets[k]??{status:m.payouts[k]?.status==='not_offered'?'not_offered':'not_acquired',quotes:{}}]))};
 for(const objective of ['profit','return','all']){const d=theoreticalOffers({base,entries:m.entries,lines:m.lines,candidates:r.candidates,book,model,objective}),paid=d.tickets.reduce((s,t)=>s+(m.payouts[t.kind]?.payouts[t.key]??0),0),item={id:r.id,date:r.date,objective,keys:d.tickets.map(t=>[t.kind,t.key]),points:d.tickets.length,stake:d.stake,paid,expectedPayout:d.expectedPayout,expectedProfit:d.expectedProfit,probabilityMass:d.probabilityMass};
  if(!out.write(JSON.stringify(item)+'\n'))await once(out,'drain');const phase=r.month<='2026-03'?'training':r.month==='2026-04'?'april':'evaluation';
  for(const key of [objective+'/'+phase,objective+'/'+r.month]){const s=totals[key]??={targets:0,purchases:0,hits:0,points:0,stake:0,paid:0,expectedPayout:0,maxPayout:0,kindMix:{}};s.targets++;s.purchases+=d.tickets.length>0;s.hits+=paid>0;s.points+=d.tickets.length;s.stake+=d.stake;s.paid+=paid;s.expectedPayout+=d.expectedPayout??0;s.maxPayout=Math.max(s.maxPayout,paid);for(const k of new Set(d.tickets.map(t=>t.kind)))s.kindMix[k]=(s.kindMix[k]??0)+1;}
 }
 if(++n%1000===0)console.log(n);
}
out.end();await finished(sink);for(const x of Object.values(totals)){x.profit=x.paid-x.stake;x.roi=x.stake?100*x.paid/x.stake:null;x.roiExMax=x.stake?100*(x.paid-x.maxPayout)/x.stake:null;x.theoreticalRoi=x.stake?100*x.expectedPayout/x.stake:null;}
const report={version:OFFER_VERSION,sourceId,races:n,trainingRaces:trainRaces,modelCells:Object.keys(cells).length,validation:'uncalibrated_theory_user_decides',pristineUnknown:false,historicalOdds:'final',totals};fs.writeFileSync(root+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
