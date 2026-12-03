import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
import {applyLaboqMode,LABOQ_DEFAULT_MODE,laboqSourceForms,laboqSelectionKey} from '../lib/laboq-reference.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
import {selectReferenceScenarios} from '../lib/reference-scenarios.ts';
import {laboqPurchaseSnapshot} from '../lib/laboq-settlement.ts';
import {aggregateDayBalance} from '../lib/venue-day-balance.ts';

const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:`r${i+1}`,pref:'東京',term:100,class:'A1'}));
const axis=(id,marks)=>({id,name:id,rows:entries.map((entry,i)=>({entry,mark:marks[i],starts:50,first:8,second:6,third:4,available:true}))});
// Reproduce the supplied three Keio-kaku source forms through the actual
// existing center generator, rather than feeding the adapter prebuilt forms.
const axes=[axis('type',['○','◎','▲','—','△','—','—']),axis('length',['◎','▲','○','—','△','—','—']),axis('role',['◎','—','○','—','▲','—','△']),axis('track',['—','▲','○','—','◎','—','△'])];
const original=()=>integrateIndependentEvidence([{id:'none',label:'限定なし',axes}],entries,null);
const keys=ts=>ts.map(t=>t.join('-'));
const modes=['baseline','split_first','outside_first','combined'];
const race={id:'2720261106010003',date:'2026-11-06',track:'京王閣競輪',no:3,type:'A級予選',grade:'F2',day:1,entries,source:'test'};
const confirmed=(finish,pay=[])=>({raceId:race.id,status:'confirmed',finishes:[...finish,...entries.map(e=>e.car).filter(c=>!finish.includes(c))].map((car,i)=>({car,name:entries[car-1].name,rank:i+1,status:String(i+1)})),trifecta:pay,source:'test',fetchedAt:'2026-11-06T14:00:00Z'});
const snapshot=(r,mode,result,unit='100',market=null,pending=false)=>laboqPurchaseSnapshot({raceId:race.id,start:'2025-01-01',entries,tickets:r.tickets,market,raceResult:result,unit:Number(unit),pending,sClass:{race,model:r.version,standard:mode==='baseline'}},{mode,conditionId:r.conditionId,sourceId:r.sourceId,unit});

test('live adapter reproduces supplied 16 / 13 / 13 / 24 with identical source candidates',()=>{
 const b=original(),before=JSON.stringify(b);
 assert.equal(LABOQ_DEFAULT_MODE,'combined');
 assert.deepEqual(laboqSourceForms(b.reference.patterns).map(f=>[f.pair,f.thirdCandidates]),[[[1,2],[3,5,7]],[[1,3],[2,5,7]],[[3,5],[2,7]]]);
 assert.deepEqual(modes.map(mode=>applyLaboqMode(b,mode).tickets.length),[16,13,13,24]);
 assert.equal(JSON.stringify(b),before);
 const sets=new Set(b.tickets.map(t=>[...t].sort().join('-')));
 for(const mode of modes){
  const r=applyLaboqMode(b,mode);
  assert.strictEqual(r.axes,b.axes);assert.strictEqual(r.conditions,b.conditions);assert.strictEqual(r.choices,b.choices);
  for(const p of [...r.reference.patterns,...r.top3Support.patterns])assert.deepEqual(expandReference(p.fields),p.tickets);
  assert.deepEqual(selectReferenceScenarios(r.reference.patterns,[]).tickets,r.tickets);
  assert.deepEqual(mergeReference(r.reference.patterns),r.allTickets);
  if(mode!=='baseline')for(const t of r.tickets){
   assert(sets.has([...t].sort().join('-')));assert(!r.laboq.excludedTopTwoPairs.includes(t.slice(0,2).sort((a,b)=>a-b).join('|')));
  }
 }
});

const {cases}=JSON.parse(fs.readFileSync(new URL('./fixtures/conditional-mark-removal.json',import.meta.url)));
for(const c of cases)test(`legacy exact regression: ${c.case} primary, all extras, and supplements`,()=>{
 const axes=Object.entries(c.axes).map(([id,rows])=>({id,name:id,rows:rows.map(([car,starts,first,second,third,mark])=>({entry:c.entries.find(e=>e.car===car),starts,first,second,third,mark,available:starts>0}))}));
 const b=integrateIndependentEvidence([{id:'none',label:'限定なし',axes}],c.entries,c.lines),r=applyLaboqMode(b,'baseline');
 assert.deepEqual(keys(r.tickets).sort(),c.expectedPrimary.slice().sort());assert.deepEqual(keys(r.allTickets).sort(),c.expectedAll.slice().sort());
 for(const k of ['reference','tickets','allTickets','scenarios','top3Support','conditions','axes'])assert.strictEqual(r[k],b[k]);
 const legacySelection=selectReferenceScenarios(b.reference.patterns,b.scenarios.additionalIds),selection=selectReferenceScenarios(r.reference.patterns,r.scenarios.additionalIds);
 assert.deepEqual(selection,legacySelection);
 for(const mode of modes.slice(1)){
  const view=applyLaboqMode(b,mode),all=[...view.allTickets,...mergeReference(view.top3Support.patterns)];
  for(const t of all)assert(!view.laboq.excludedTopTwoPairs.includes(t.slice(0,2).sort((a,b)=>a-b).join('|')));
  for(const p of [...view.reference.patterns,...view.top3Support.patterns])assert.deepEqual(expandReference(p.fields),p.tickets);
 }
});

test('all selected-axis upper pairs are excluded across optional formations too',()=>{
 const b=original(),fields=[[1],[2],[6]],extra={id:'other-source',category:'ライン連動',title:'test',reason:'test',fields,tickets:expandReference(fields),points:1};
 b.reference.patterns.push(extra);b.scenarios.additionalIds.push(extra.id);
 for(const mode of modes.slice(1)){
  const r=applyLaboqMode(b,mode);assert(!keys(r.allTickets).includes('1-2-6'));
  assert(!keys(mergeReference([...r.reference.patterns,...r.top3Support.patterns])).includes('1-2-6'));
 }
});

test('each mode uses the same exact set for prices, stake, hit, payout, and venue total',()=>{
 for(const [i,mode] of modes.entries()){
  const r=applyLaboqMode(original(),mode),n=[16,13,13,24][i];
  const market={raceId:race.id,entries,odds:Object.fromEntries(r.tickets.map(t=>[t.join('-'),130])),status:'partial',confirmed:false,fetchedAt:'2026-11-06T14:00:00Z'};
  const s=snapshot(r,mode,confirmed([2,6,7]),'100',market);
  assert.equal(s.points,n);assert.equal(s.settlement.points,n);assert.equal(s.settlement.stake,n*100);assert.equal(s.settlement.net,-n*100);assert.equal(s.hit.status,'miss');
  assert(Math.abs(s.synthetic-130/n)<1e-10);
  const day=aggregateDayBalance([race],{[race.id]:s.settlement},race.date,race.track);assert.equal(day.net,s.settlement.net);assert.equal(day.stake,n*100);assert.equal(day.hits,0);
  delete market.odds[r.tickets[0].join('-')];assert.equal(snapshot(r,mode,confirmed([2,6,7]),'100',market).synthetic,null);
 }
 const a=applyLaboqMode(original(),'split_first'),win=confirmed([1,5,2],[{combination:'1-5-2',yen:10000}]);
 const s=snapshot(a,'split_first',win,'300');assert.equal(s.hit.status,'hit');assert.equal(s.settlement.stake,3900);assert.equal(s.settlement.payout,30000);assert.equal(s.settlement.net,26100);
});

test('unconfirmed, missing, wrong-race, invalid-unit and no-source are not settled losses',()=>{
 const a=applyLaboqMode(original(),'split_first');
 for(const result of [null,{...confirmed([1,5,2]),status:'pending',finishes:[],trifecta:[]},{...confirmed([1,5,2]),raceId:'other'}])assert.equal(snapshot(a,'split_first',result).settlement.net,null);
 assert.equal(snapshot(a,'split_first',confirmed([1,5,2])).settlement.status,'payout-missing');
 assert.equal(snapshot(a,'split_first',confirmed([2,6,7]),'150').settlement.net,null);
 const b=original();b.reference.patterns=[];b.scenarios={...b.scenarios,primaryIds:[],additionalIds:[]};b.tickets=[];
 const empty=applyLaboqMode(b,'split_first');assert.equal(empty.tickets.length,0);
 const skip=snapshot(empty,'split_first',confirmed([2,6,7]));assert.equal(skip.settlement.status,'skip');assert.equal(skip.settlement.net,0);assert.equal(skip.message,'0点・見送り');assert.notEqual(skip.hit.status,'miss');
 const pending=snapshot(empty,'split_first',null,'100',null,true);assert.equal(pending.settlement.net,null);assert.equal(pending.settlement.status,'loading');
 const cancelled=snapshot(a,'split_first',{...confirmed([2,6,7]),status:'cancelled',finishes:[],trifecta:[]},'200');assert.equal(cancelled.settlement.refund,2600);assert.equal(cancelled.settlement.net,0);
});

test('mode, condition, source and unit each invalidate stale selector snapshots',()=>{
 const key=laboqSelectionKey('split_first','none','all','100');
 for(const args of [['baseline','none','all','100'],['split_first','class','all','100'],['split_first','none','track','100'],['split_first','none','all','300']])assert.notEqual(laboqSelectionKey(...args),key);
});
