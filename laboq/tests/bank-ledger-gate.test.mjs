import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {bankLedgerEligibility,gateBankEvidence,bankLedgerSummary,defaultBankLedgerRegistry} from '../lib/bank-ledger-gate.ts';
import {integrateLedgerEvidence} from '../lib/independent-reference.ts';
import {currentBankWatch} from '../lib/bank-watch.ts';
import {CONDITIONS} from '../lib/unified-reference.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,pref:'東京',term:100,class:'S2',key:`選手${i+1}|東京|100`}));
const race={id:'target',date:'2026-04-01',track:'福井競輪'};
const registry=(cars=[],firstDate='2026-03-01',track=race.track)=>({version:'BANK_LEDGER_ELIGIBILITY_V1',sourceSha256:'test',tracks:{[track]:Object.fromEntries(cars.map(car=>[entries[car-1].key,{firstDate}]))}});
const axis=(id,marks)=>({id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i],starts:3,first:0,second:0,third:0,available:true}))});
const conditions=()=>CONDITIONS.map(c=>({...c,axes:[axis('track',['—','—','▲','△','◎','○','—']),...['type','length','role'].map(id=>axis(id,['◎','○','▲','△','—','—','—']))]}));
test('same rider and bank need a strictly earlier record; future registrations reveal no eligibility or date',()=>{
 const entry=entries[4];assert.deepEqual(bankLedgerEligibility(entry,race,registry([5])),{registered:true,firstObserved:'2026-03-01'});
 for(const data of [registry(),registry([5],race.date),registry([5],'2026-05-01'),registry([5],'2026-03-01','別バンク')])assert.deepEqual(bankLedgerEligibility(entry,race,data),{registered:false,firstObserved:null});
 assert.equal(bankLedgerEligibility({...entry,pref:'別府県'},race,registry([5])).registered,false);
 assert.equal(bankLedgerEligibility(entry,{...race,date:'invalid'},registry([5])).registered,false);
 assert.equal(bankLedgerEligibility(entry,race,registry([5],'2026-02-30')).registered,false);
});
test('the gate masks bank marks only, keeps eligible ▲△, does not rerank or mutate observation inputs',()=>{
 const axes=conditions()[0].axes,before=JSON.stringify(axes),g=gateBankEvidence(axes,entries,race,registry([3,5]));
 assert.equal(JSON.stringify(axes),before);assert.deepEqual(g.axes.slice(1),axes.slice(1));
 assert.equal(g.axes[0].rows[4].mark,'◎');assert.equal(g.axes[0].rows[4].available,true);
 assert.equal(g.axes[0].rows[2].mark,'▲');assert.equal(g.status.rows[2].used,true);
 assert.equal(g.axes[0].rows[5].mark,'—');assert.equal(g.axes[0].rows[5].available,false);
 assert.equal(g.status.rows[5].rawMark,'○');assert.equal(g.status.rows[5].used,false);
 assert.equal(g.status.rows[4].used,true);assert.equal(g.status.rows[4].starts,3);
 assert.equal(g.status.rows[4].registered,true); // no sample-size or past-podium threshold
 assert.match(bankLedgerSummary(g.status,false),/評価項目の選択で未使用/);
});
test('explicit legacy gate masks all four conditions while preserving raw observation inputs',()=>{
 const cs=conditions(),r=integrateLedgerEvidence(cs,entries,null,race,'none','all',registry());
 assert.equal(r.reference.heads.includes(5),false);assert.equal(r.reference.heads.includes(1),true);
 assert.equal(r.axes.find(a=>a.id==='track').rows[4].mark,'—');
 assert.equal(r.observedConditions[0].axes.find(a=>a.id==='track').rows[4].mark,'◎');
 assert.equal(currentBankWatch(r.observedConditions[0].axes,entries[4]).qualifies,true);
 assert.equal(r.conditions.every(c=>c.axes.find(a=>a.id==='track').rows.every(row=>row.mark==='—'&&!row.available)),true);
 const allowed=integrateLedgerEvidence(cs,entries,null,race,'none','all',registry([5]));assert.equal(allowed.reference.heads.includes(5),true);
});
test('explicit bank-only choice cannot bypass the ledger gate and never silently falls back to other sources',()=>{
 const cs=conditions();
 for(const condition of ['none','class','grade','both']){
  const blocked=integrateLedgerEvidence(cs,entries,null,race,condition,'track',registry());assert.deepEqual(blocked.allTickets,[]);assert.equal(blocked.sourceId,'track');
  const allowed=integrateLedgerEvidence(cs,entries,null,race,condition,'track',registry([3,4,5,6]));assert.ok(allowed.allTickets.length>0);
  const other=integrateLedgerEvidence(cs,entries,null,race,condition,'type',registry());assert.ok(other.allTickets.length>0);
 }
});
test('registration is independent of outcomes, and compiled eligibility matches every archived first observation',()=>{
 const root=new URL('../public/data/bank-watch/',import.meta.url),index=JSON.parse(fs.readFileSync(new URL('index.json',root)));let count=0;
 assert.equal(defaultBankLedgerRegistry.sourceSha256,index.sourceSha256);
 for(const [track,asset]of Object.entries(index.tracks)){
  const data=JSON.parse(fs.readFileSync(new URL(asset.file,root)));
  for(const [key,p]of Object.entries(data.profiles)){
   count++;const record=defaultBankLedgerRegistry.tracks[track][key],firstDate=p.events.map(e=>e.date).sort()[0];assert.equal(record.firstDate,firstDate);
   assert.deepEqual(Object.keys(record),['firstDate']);
   const entry={car:1,key,name:p.name,pref:p.pref,term:p.term,class:'S2'};
   assert.equal(bankLedgerEligibility(entry,{...race,track,date:firstDate}).registered,false);
   assert.equal(bankLedgerEligibility(entry,{...race,track,date:'2026-11-01'}).registered,true);
  }
 }
 assert.equal(count,8057);assert.equal(Object.values(defaultBankLedgerRegistry.tracks).reduce((n,ps)=>n+Object.keys(ps).length,0),count);
});
