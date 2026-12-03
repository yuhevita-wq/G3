import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {BANK_WATCH_VERSION,currentBankWatch,priorWatchEvents,validWatchShard,watchOutcomeCounts,watchFinish} from '../lib/bank-watch.ts';
const entry={car:1,key:'選手|東京|100',name:'選手',pref:'東京',term:100,class:'S2'};
const axes=()=>['track','type','length','role'].map(id=>({id,name:id,rows:[{entry,mark:id==='track'?'◎':id==='type'?'▲':'—',starts:3,first:0,second:0,third:0,available:true}]}));
const race={id:'now',date:'2026-04-01',track:'福井競輪'};
const event=(raceId,date,finish=1,started=true)=>({raceId,date,no:1,finish,started});
const profile=events=>({key:entry.key,name:entry.name,pref:entry.pref,term:entry.term,track:race.track,events});
test('bank-only upper nomination remains eligible with a small sample and zero historical podiums',()=>{
 const r=currentBankWatch(axes(),entry);assert.equal(r.qualifies,true);assert.equal(r.comparison,'complete');assert.equal(r.bank.n,3);assert.equal(r.bank.first+r.bank.second+r.bank.third,0);
 for(const id of ['type','length','role']){const a=axes();a.find(a=>a.id===id).rows[0].mark='○';assert.equal(currentBankWatch(a,entry).qualifies,false);}
});
test('missing axes are comparison-pending, not lower evidence; roster identity and absence are respected',()=>{
 const a=axes();a.find(a=>a.id==='role').rows[0].available=false;
 const r=currentBankWatch(a,entry);assert.equal(r.qualifies,true);assert.equal(r.comparison,'partial');assert.equal(r.others.role.n,0);
 assert.equal(currentBankWatch(a.filter(a=>a.id==='track'),entry).comparison,'none');
 assert.equal(currentBankWatch(a,{...entry,key:'another rider'}).qualifies,false);
 assert.equal(currentBankWatch(a,{...entry,absent:true}).qualifies,false);
 a[0].rows[0].entry={...entry,absent:true};assert.equal(currentBankWatch(a,entry).qualifies,false);
});
test('past views exclude target-day, future and target-race records, including future-only profiles',()=>{
 const events=[event('past','2026-03-20'),event('same-day','2026-04-01'),event('future','2026-10-01'),event('now','2026-03-01')],p=profile(events);
 assert.deepEqual(priorWatchEvents(p,entry,race).map(e=>e.raceId),['past']);assert.deepEqual(p.events,events);
 assert.deepEqual(priorWatchEvents(profile([event('future','2026-10-01')]),entry,race),[]);
 assert.deepEqual(priorWatchEvents({...p,track:'別バンク'},entry,race),[]);
 for(const key of ['key','name','pref'])assert.deepEqual(priorWatchEvents({...p,[key]:'other'},entry,race),[]);
 assert.deepEqual(priorWatchEvents({...p,term:101},entry,race),[]);
});
test('historical outcomes distinguish started non-podiums and nonstarters, without a confidence score',()=>{
 const counts=watchOutcomeCounts([event('a','2026-01-01',1),event('b','2026-01-02',2),event('c','2026-01-03',3),event('d','2026-01-04',7),event('e','2026-01-05',null),event('f','2026-01-06',null,false)]);
 assert.deepEqual(counts,{total:6,started:5,notStarted:1,first:1,second:1,third:1,other:2});
 assert.equal(watchFinish({finish:null,started:false}),'未出走');assert.equal(watchFinish({finish:null,started:true}),'着順なし（出走）');assert.equal('score' in counts,false);
});
test('all packaged records preserve ledger totals, identities, extraction and asset hashes',()=>{
 const root=new URL('../public/data/bank-watch/',import.meta.url),index=JSON.parse(fs.readFileSync(new URL('index.json',root))),keys=new Set(),seen=new Set();let profiles=0,events=0,complete=0;
 assert.equal(index.version,BANK_WATCH_VERSION);
 for(const [track,asset]of Object.entries(index.tracks)){
  assert.match(asset.file,/^track-\d{3}\.json$/);const bytes=fs.readFileSync(new URL(asset.file,root));assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),asset.sha256);
  const shard=JSON.parse(bytes);assert.equal(validWatchShard(shard,track),true);assert.equal(validWatchShard(shard,'wrong track'),false);
  for(const [key,p]of Object.entries(shard.profiles)){
   profiles++;keys.add(key);assert.equal(key,p.key);assert.equal(track,p.track);
   for(const e of p.events){
    events++;const identity=e.raceId+'|'+key;assert.equal(seen.has(identity),false);seen.add(identity);
    assert.ok(e.date>='2026-01-01'&&e.date<='2026-10-31');assert.ok(['◎','○'].includes(e.bank.mark));assert.ok(e.bank.n>0);
    assert.ok(Object.values(e.others).every(m=>!['◎','○'].includes(m.mark)));if(e.comparison==='complete'){complete++;assert.ok(Object.values(e.others).every(m=>m.n>0));}
   }
  }
 }
 assert.deepEqual({riders:keys.size,profiles,events,complete,partial:events-complete},index.counts);
 assert.deepEqual(index.counts,{riders:1979,profiles:8057,events:11552,complete:9205,partial:2347});
});
