import fs from 'node:fs';import assert from 'node:assert/strict';
import {purchaseDecision,CHALLENGE_PURCHASE_RULE} from '../lib/s-class-purchase.ts';
const rows=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));let eligible=0,selected=0,hits=0,cost=0,returned=0;
for(const r of rows){
 if(r.cls!=='A3')continue;
 const scope=r.n===7&&r.stage==='準決勝'&&r.lines.map(l=>l.length).sort((a,b)=>b-a).join('-')==='3-2-2',want=scope&&r.synthetic>=3;
 const race={id:r.raceId,date:r.date,type:r.stage,grade:r.grade,entries:r.entries,lines:r.lines};
 const before=JSON.stringify(r),d=purchaseDecision({race,entries:r.entries,tickets:r.tickets.map(t=>t.split('-').map(Number)),market:{raceId:r.raceId,entries:r.entries,odds:r.prices,status:'partial',confirmed:true,fetchedAt:'2026-11-06T03:00:00Z',deadline:null},model:CHALLENGE_PURCHASE_RULE.model,start:'2025-01-01',standard:true});
 assert.equal(d.status,scope?(want?'reference-in':'reference-out'):'out-of-scope',r.raceId);
 if(scope)eligible++;
 if(want){selected++;hits+=+r.hit;cost+=r.cost;returned+=r.returned;}
 assert.equal(JSON.stringify(r),before);
}
assert.deepEqual({eligible,selected,hits,cost,returned},{eligible:122,selected:85,hits:11,cost:65800,returned:107180});
console.log(JSON.stringify({pass:true,eligible,selected,hits,cost,returned,roi:100*returned/cost}));
