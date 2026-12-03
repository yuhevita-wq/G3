import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {BANK_GEOMETRIES} from '../lib/bank-condition-data.ts';
import {angleLabel,angleDifferenceLabel,bankConditionAt,compareBanks,geometryDifference,geometryFor} from '../lib/bank-condition-comparison.ts';
const tracks=['広島競輪','熊本競輪','松戸競輪'],types=['S級予選'];
const race={id:'target',date:'2026-01-10',track:'広島競輪',type:'S級予選',day:1,grade:'F1',no:1,source:'archive'};
const entry={car:1,name:'選手',key:'選手|広島|100',pref:'広島',term:100,class:'S1'};
const h=(date,track,rank,started=1,absent=0,unknown=0,grade='F1',cls='S2',id=date)=>[date,track,0,1,grade,cls,started,absent,unknown,rank,'S',id];
const input=history=>({entry,history,matched:true});
test('geometry differences use exact arcseconds and no joint similarity score',()=>{
 const a=geometryFor('広島競輪'),b=geometryFor('熊本競輪'),d=geometryDifference(a,b);
 assert.deepEqual(d,{straightM:2.4,centerArcseconds:6229,straightArcseconds:-2056});
 assert.equal(angleLabel(12361),'3°26′01″');assert.equal(angleDifferenceLabel(-1),'−0°00′01″');assert.equal('score' in d,false);
});
test('historical dates respect rebuilt-bank boundaries and never turn unknown periods into present facts',()=>{
 assert.equal(bankConditionAt('広島競輪','2025-11-29').historical,null);
 assert.equal(bankConditionAt('広島競輪','2025-11-30').historical.centerArcseconds,117100);
 assert.equal(bankConditionAt('熊本競輪','2024-07-19').historical,null);
 assert.ok(bankConditionAt('熊本競輪','2024-07-20').historical);
 assert.equal(bankConditionAt('熊本競輪','2026-11-05').historical,null);
 assert.equal(bankConditionAt('松戸競輪','2026-01-01').historical,null);
 assert.equal(bankConditionAt('松戸競輪','2026-01-01').reference.straightM,38.2);
 assert.equal(bankConditionAt('未掲載','2026-01-01').state,'unknown_track');
 assert.equal(bankConditionAt('熊本競輪','2025-02-29').state,'invalid_date');
});
test('each bank stays separate; zero podiums, absence, unknown results, same-day and future histories remain distinct',()=>{
 const history=[h('2025-12-01',0,5),h('2025-12-02',0,null,0,1),h('2025-12-03',0,null,0,0,1),h('2025-12-04',1,1),h('2026-01-10',0,1),h('2026-01-11',0,1),h('2025-12-06',0,1,1,0,0,'F1','S2','target')];
 const [r]=compareBanks([input(history)],race,'熊本競輪',tracks,types,'2025-01-01');
 assert.deepEqual([r.currentStats.starts,r.currentStats.first,r.currentStats.absent,r.currentStats.unknown,r.currentStats.top3],[1,0,1,1,0]);
 assert.equal(r.otherStats.starts,1);assert.equal(r.otherStats.top3,100);
 assert.equal(compareBanks([input(history)],race,null,tracks,types,'2025-01-01')[0].otherStats,null);
 assert.equal(history.length,7);
});
test('documented-only mode exposes excluded sample sizes without reusing reference values',()=>{
 const history=[h('2025-11-01',0,1),h('2025-12-01',0,3),h('2025-12-01',2,2)];
 const [r]=compareBanks([input(history)],race,'松戸競輪',tracks,types,'2025-01-01',false,false,true);
 assert.equal(r.currentStats.starts,1);assert.equal(r.currentStats.third,1);assert.equal(r.current.unverified.starts,1);
 assert.equal(r.otherStats.starts,0);assert.equal(r.otherStats.top3,null);assert.equal(r.other.unverified.starts,1);
});
test('date range, grade and current class are independent, and unmatched identities cannot borrow history',()=>{
 const history=[h('2025-12-01',0,1,1,0,0,'F1','S2'),h('2025-12-02',0,2,1,0,0,'G3','SS'),h('2025-12-03',0,3,1,0,0,'F1','A1'),h('2025-11-01',0,1),h('2025-12-04',0,1,1,0,0,'','')];
 const run=(grade,cls)=>compareBanks([input(history)],race,null,tracks,types,'2025-12-01',grade,cls)[0].currentStats;
 assert.equal(run(false,false).starts,4);assert.equal(run(true,false).starts,2);assert.equal(run(false,true).starts,2);assert.equal(run(true,true).starts,1);
 assert.equal(compareBanks([{...input(history),matched:false}],race,null,tracks,types,'2025-01-01')[0].currentStats.starts,0);
});
test('all packaged histories agree with the saved linkage coverage and exact bank identities',()=>{
 const root=new URL('../public/data/',import.meta.url),catalog=JSON.parse(fs.readFileSync(new URL('catalog.json',root)));
 assert.deepEqual(BANK_GEOMETRIES.map(g=>g.track).sort(),[...catalog.tracks].sort());
 const counts={entries:0,starts:0,documentedEntries:0,documentedStarts:0};
 for(const name of fs.readdirSync(new URL('riders/',root))){
  for(const h of JSON.parse(fs.readFileSync(new URL('riders/'+name,root)))){
   const b=bankConditionAt(catalog.tracks[h[1]],h[0]);assert.ok(b.reference);counts.entries++;counts.starts+=h[6];if(b.historical){counts.documentedEntries++;counts.documentedStarts+=h[6];}
  }
 }
 assert.deepEqual(counts,{entries:323864,starts:323391,documentedEntries:12405,documentedStarts:12387});
});
