import test from 'node:test';import assert from 'node:assert/strict';
import {AXIS_CATALOG,EXTRA_AXES,scopeForAxis} from '../lib/axis-catalog.ts';
import {withAxisContext,priorProfile,historyAxisValue} from '../lib/axis-context.ts';
import {summarize,parseDaily} from '../lib/bank.ts';
import {referenceEvidence} from '../lib/composite-reference.ts';
import {unifiedReference} from '../lib/independent-reference.ts';
import {applyLaboqMode,LABOQ_MODES} from '../lib/laboq-reference.ts';
import {expandReference} from '../lib/reference-tickets.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,id:i+1,name:`選手${i+1}`,key:`選手${i+1}|東京|100`,pref:'東京',term:100,class:'A1'}));
const race={id:'6220261005010001',date:'2026-10-05',track:'広島競輪',type:'A級予選',grade:'F2',day:1,no:1,entries,lines:[[1,2,3],[4,5],[6,7]],session:'night',source:'test'};
function inputs(){return entries.map((entry,i)=>({entry,matched:true,history:Array.from({length:10},(_,j)=>[`2026-09-${String(j+1).padStart(2,'0')}`,0,0,1,'F2','A1',1,0,0,j<i+2?(j%2?2:1):j%2?3:4,'A12',`past-${j}`,entry.car===1||entry.car===4||entry.car===6?'lead':'second',1,entry.car<=3?3:2,null,null,entries.filter(e=>e.car!==entry.car).map(e=>[e.id,4,1])])}));}
const tracks=['広島競輪'],types=['A級予選'];
test('all twelve conditions have executable scopes and all sixteen axes are distinct',()=>{
 assert.equal(EXTRA_AXES.length,12);assert.equal(AXIS_CATALOG.length,12);assert.equal(new Set(AXIS_CATALOG.map(a=>a.id)).size,12);
 const xs=inputs(),r=withAxisContext(xs,race);
 for(const x of xs)for(const h of x.history)h[18]={...r.axisContext[x.entry.car]};
 for(const a of EXTRA_AXES){const scope=scopeForAxis(a.id),s=summarize(xs[0].history,r,scope,tracks,types,'2025-01-01',false,1);assert.equal(s.starts,10,a.id);}
 const axes=referenceEvidence(xs,r,tracks,types,'2025-01-01',false,false,true);assert.equal(axes.length,12);
 assert(!axes.some(a=>['track','lineSize','opponent','geometry'].includes(a.id)));
});
test('unknown lineup and insufficient profiles do not become valid comparison keys',()=>{
 const xs=inputs(),r=withAxisContext(xs,{...race,lines:null});
 for(const a of ['lineSize','formation','divisions','linePower','leaderType'])assert.equal(r.axisContext[1][a],null,a);
 const insufficient=inputs();insufficient[0].history=insufficient[0].history.slice(0,4);const p=withAxisContext(insufficient,race);
 assert.equal(p.axisContext[2].opponent,null);assert.equal(p.axisContext[1].linePower,null);assert.equal(p.axisContext[1].leaderType,null);
 const missing=withAxisContext(xs,{...race,session:undefined,grade:''});assert.equal(missing.axisContext[1].session,null);assert.equal(missing.axisContext[1].meetingGrade,null);
});
test('formation ignores display order; solo lines count as a division; incomplete rosters hold',()=>{
 const xs=inputs(),a=withAxisContext(xs,race),b=withAxisContext(xs,{...race,lines:[[6,7],[1,2,3],[4,5]]});assert.equal(a.axisContext[1].formation,b.axisContext[1].formation);
 const solo=withAxisContext(xs,{...race,lines:[[1],[2,3,4],[5,6,7]]});assert.equal(solo.axisContext[1].linePower,'単騎');assert.equal(solo.axisContext[1].divisions,'3分戦');
 assert.equal(withAxisContext(xs,{...race,lines:[[1,2],[2,3,4],[5,6,7]]}).axisContext[1].formation,null);
});
test('prior profiles exclude target day, future, nonstarters and records older than 90 days',()=>{
 const xs=inputs(),before=priorProfile(xs[0].history,race.date);
 const poisoned=[...xs[0].history,...['2026-10-05','2026-10-06','2026-01-01'].map((date,i)=>{const h=structuredClone(xs[0].history[0]);h[0]=date;h[9]=1;return h;})];assert.deepEqual(priorProfile(poisoned,race.date),before);
 const nonstarter=structuredClone(xs[0].history[0]);nonstarter[0]='2026-10-04';nonstarter[6]=0;assert.deepEqual(priorProfile([...xs[0].history,nonstarter],race.date),before);
});
test('all new axes filter mismatches and never fall back to unrestricted history',()=>{
 const xs=inputs(),r=withAxisContext(xs,race);for(const x of xs)for(const h of x.history)h[18]={...r.axisContext[x.entry.car]};
 for(const a of EXTRA_AXES){const bad={...r,axisContext:{...r.axisContext,1:{...r.axisContext[1],[a.id]:null}}};assert.equal(summarize(xs[0].history,bad,scopeForAxis(a.id),tracks,types,'2025-01-01',false,1).starts,0,a.id);}
 const wrong=structuredClone(xs[0].history[0]);wrong[18].formation='2−2−2−1';assert.notEqual(historyAxisValue(wrong,'formation'),r.axisContext[1].formation);
});
test('sixteen-axis live integration, every source switch, exact formations and global cap',()=>{
 const xs=inputs(),r=withAxisContext(xs,race);for(const x of xs)for(const h of x.history)h[18]={...r.axisContext[x.entry.car]};
 const base=unifiedReference(xs,r,tracks,types,'2025-01-01');assert.equal(base.version,'CONTEXT_REFERENCE_V2_12_AXES');assert.equal(base.axes.length,12);
 for(const axis of EXTRA_AXES.filter(a=>AXIS_CATALOG.some(x=>x.id===a.id))){const one=unifiedReference(xs,r,tracks,types,'2025-01-01','none',axis.id);assert.deepEqual(one.axes.map(a=>a.id),[axis.id]);assert.equal(one.axes[0].rows[0].starts,10,axis.id);}
 assert.deepEqual(LABOQ_MODES.map(m=>m.id),['baseline','combined']);
 for(const m of LABOQ_MODES){const out=applyLaboqMode(base,m.id);for(const p of out.reference.patterns)assert.deepEqual(expandReference(p.fields),p.tickets);}
 const future=structuredClone(xs);for(const x of future){const h=structuredClone(x.history[0]);h[0]=race.date;h[9]=1;x.history.push(h);h[0]='2026-10-06';x.history.push(h);}
 assert.deepEqual(unifiedReference(future,r,tracks,types,'2025-01-01').axes,base.axes);
});
test('daily session parsing uses venue header, not global legends',()=>{
 const section=(status)=>`<div class="kaisai-list"><h3 class="kaisai-list_header"><span class="velodrome">広島競輪</span>${status}</h3><table><tr><td class="name">A級予選</td></tr><tr><td><a href="https://keirin.kdreams.jp/hiroshima/racedetail/6220261005010001/">1R</a></td></tr></table></div>`;
 for(const [status,session] of [['morning','morning'],['s2','night'],['s3','midnight']])assert.equal(parseDaily(section(`<span class="icon_status ${status}"></span>`),'2026-10-05')[0].session,session);
 assert.equal(parseDaily('<span class="icon_status s3"></span>'+section(''),'2026-10-05')[0].session,'day');
});
