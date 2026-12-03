import fs from 'node:fs';import assert from 'node:assert/strict';
import {sClassPurchaseDecision,S_CLASS_PURCHASE_RULE} from '../lib/s-class-purchase.ts';
const rows=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));let checked=0,eligible=0,selected=0,hits=0,cost=0,returned=0;
for(const r of rows){
 const scope=r.n===7&&r.cls==='S'&&r.grade==='F1';const want=scope&&r.synthetic>=15.6;const before=JSON.stringify(r);
 const race={id:r.raceId,date:r.date,track:r.track,no:r.no,type:r.stage,grade:r.grade,day:r.day,source:'replay',entries:r.entries,lines:r.lines};
 const tickets=r.tickets.map(t=>t.split('-').map(Number));const market={raceId:r.raceId,entries:r.entries,odds:r.prices,status:'partial',confirmed:true,fetchedAt:'2026-11-06T03:00:00Z',deadline:null};
 const d=sClassPurchaseDecision({race,entries:r.entries,tickets,market,model:S_CLASS_PURCHASE_RULE.model,start:'2025-01-01',standard:true});
 assert.equal(d.status,scope?(want?'reference-in':'reference-out'):'out-of-scope',r.raceId);
 if(scope){eligible++;assert.equal(d.inside,want);assert.ok(Math.abs(d.synthetic-r.synthetic)<1e-9);}
 if(want){selected++;hits+=+r.hit;cost+=r.cost;returned+=r.returned;}
 assert.equal(JSON.stringify(r),before);checked++;
}
assert.deepEqual({checked,eligible,selected,hits,cost,returned},{checked:6230,eligible:1200,selected:382,hits:12,cost:325400,returned:541840});
console.log(JSON.stringify({pass:true,checked,eligible,selected,hits,cost,returned,roi:100*returned/cost}));
