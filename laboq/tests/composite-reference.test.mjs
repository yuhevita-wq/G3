import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compositeReference,referenceEvidence,REFERENCE_AXES,winInterval,markQuality} from '../lib/composite-reference.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
import {parseEntries} from '../lib/bank.ts';
import {parseLines} from '../lib/race-details.ts';
const entries=Array.from({length:7},(_,i)=>({car:i+1,name:`選手${i+1}`,key:String(i),pref:'東京',term:100,class:'A1'}));
const lines=[[1,5,6],[2,3],[4,7]];
function axis(id,symbols=['◎','○','▲','△','—','—','—'],wins=[20,18,10,8,2,1,0],n=100){return {id,name:id,rows:entries.map((entry,i)=>({entry,mark:symbols[i],starts:n,first:wins[i],second:10,third:8,available:true}))};}
const axes=()=>REFERENCE_AXES.map(a=>axis(a.id));
const solo=entries.map(e=>[e.car]);
function sparseAxes(assignments){return REFERENCE_AXES.map(x=>({...axis(x.id),name:x.name,rows:entries.map(entry=>({entry,mark:assignments[x.id]?.[entry.car]??'—',available:!!assignments[x.id]?.[entry.car],starts:assignments[x.id]?.[entry.car]?1:0,first:0,second:0,third:0}))}));}
test('complementary partial axes combine even when no axis covers every entrant and same bank is empty',()=>{
 const a=sparseAxes({type:{1:'◎',3:'▲'},length:{2:'○'},role:{4:'△'}}),r=compositeReference(a,entries,solo);
 assert.ok(r.canCompose);assert.deepEqual(r.usable,['type','length','role']);assert.ok(r.coverage.every(c=>c.known<c.total));assert.deepEqual(r.heads,[1,2]);
 assert.deepEqual(mergeReference(r.patterns),[[1,2,3],[2,1,3]]);assert.equal(r.summaries.find(s=>s.entry.car===1).marks.find(m=>m.id==='length').mark,'—');
 assert.ok(r.notices.some(n=>n.includes('ほかの項目で確認できる印を組み合わせます')));
});
test('three separate upper nominations can combine with an independently supported finishing partner',()=>{
 const a=sparseAxes({type:{1:'◎',4:'▲'},length:{2:'◎'},role:{3:'◎'}}),r=compositeReference(a,entries,solo),tickets=mergeReference(r.patterns);
 assert.ok(r.canCompose);assert.equal(r.fixed,null);assert.deepEqual(r.heads,[1,2,3]);assert.equal(tickets.length,6);assert.ok(tickets.every(t=>t[2]===4&&t[0]!==t[1]));
 assert.ok(r.patterns.every(p=>p.id.startsWith('combined-')));assert.ok(r.patterns.every(p=>p.reason.includes('別項目')));
});
test('when a same-axis partner overlaps the only finishing candidate the cross-axis alternative is still tried',()=>{
 const r=compositeReference(sparseAxes({type:{1:'◎',4:'○'},length:{2:'◎',4:'▲'},role:{3:'◎',4:'▲'}}),entries,solo),tickets=mergeReference(r.patterns);
 assert.ok(r.canCompose);assert.ok(tickets.some(t=>t[0]===1));assert.ok(tickets.every(t=>new Set(t).size===3&&t[2]===4));assert.ok(r.patterns.some(p=>p.id==='combined-1'));
});
test('partial evidence is not manufactured into a third entrant when the combined roles are insufficient',()=>{
 const r=compositeReference(sparseAxes({type:{1:'◎'},length:{2:'▲'}}),entries,solo);
 assert.equal(r.canCompose,false);assert.equal(r.patterns.length,0);assert.equal(r.mode,'組み立て不可');assert.match(r.decision,/複合/);
});
test('an available finishing mark alone is used from a partial axis rather than discarded for lacking upper marks',()=>{
 const r=compositeReference(sparseAxes({track:{1:'◎'},type:{2:'○'},role:{3:'▲'}}),entries,solo);
 assert.ok(r.usable.includes('role'));assert.equal(r.coverage.find(c=>c.id==='role').known,1);assert.ok(r.canCompose);assert.ok(mergeReference(r.patterns).every(t=>t[2]===3));
});
test('a stable upper pair keeps its fold without automatically adding every split',()=>{
 const r=compositeReference(axes(),entries,solo);assert.deepEqual(r.heads,[1,2]);assert.equal(r.patterns.length,1);assert.deepEqual(r.patterns[0].fields,[[1,2],[1,2],[3,4]]);assert.equal(mergeReference(r.patterns).length,4);
});
test('split supplement requires the exact same-axis upper-upper-place relationship',()=>{
 const a=[axis('track'),axis('type'),axis('length'),axis('role',['◎','△','○','▲','—','—','—'])];
 const r=compositeReference(a,entries,solo),p=r.patterns.find(p=>p.id==='pair-main-split-1');
 assert.deepEqual(p.fields,[[1],[3],[2]]);assert.ok(!r.patterns.some(p=>p.id==='pair-main-split-2'));assert.equal(p.category,'別展開の補完');
});
test('four upper candidates become their supported pairs, not all permutations or automatic splits',()=>{
 const a=[axis('track'),axis('type',['▲','△','◎','○','—','—','—']),axis('length',['○','◎','△','▲','—','—','—']),axis('role',['△','▲','○','◎','—','—','—'])];
 const r=compositeReference(a,entries,solo),t=mergeReference(r.patterns);assert.deepEqual(r.heads,[1,2,3,4]);assert.equal(r.patterns.length,2);assert.equal(t.length,8);
 assert.ok(t.every(t=>t[0]<3?t[1]===3-t[0]:t[1]===7-t[0]));
});
test('an isolated upper nomination uses its same-axis counterpart only as an ordered partner',()=>{
 const a=REFERENCE_AXES.map(x=>axis(x.id,x.id==='track'?['◎','○','▲','△','—','—','—']:['—','—','◎','○','▲','△','—']));
 const r=compositeReference(a,entries,solo);assert.deepEqual(r.heads,[1,3,4]);assert.ok(r.pairAdded.includes(2));assert.deepEqual(r.lineAdded,[]);assert.equal(r.summaries.find(s=>s.entry.car===2).selection,'同項目の上位相手');
 assert.ok(mergeReference(r.patterns).every(t=>t[0]!==2));
});
test('formation points follow the race structure rather than a fixed point target',()=>{
 const one=[axis('track')],four=axes();
 const a=compositeReference(one,entries,solo),b=compositeReference(four,entries,solo);
 assert.equal(mergeReference(a.patterns).length,2);assert.equal(mergeReference(b.patterns).length,4);
 assert.deepEqual(a.heads,b.heads);assert.equal(a.fixed,null);assert.equal(b.fixed,null);
});
test('same-bank evidence with one start contributes even if a rival has zero starts',()=>{
 const a=REFERENCE_AXES.map(x=>axis(x.id,x.id==='track'?['◎','○','▲','△','—','—','—']:['—','—','◎','○','▲','△','—']));
 for(const r of a[0].rows){r.starts=1;r.first=r.entry.car===1?1:0;r.second=r.entry.car===2?1:0;r.third=r.entry.car===3?1:0;}
 a[0].rows[6]={...a[0].rows[6],available:false,starts:0,mark:'◎'};
 const result=compositeReference(a,entries,solo);
 assert.ok(result.usable.includes('track'));assert.ok(result.heads.includes(1));assert.equal(result.summaries.find(s=>s.entry.car===1).primary,1);
 const missing=result.summaries.find(s=>s.entry.car===7);assert.equal(missing.primary,0);assert.equal(missing.marks.find(m=>m.id==='track').mark,'—');
 assert.ok(result.patterns.length>0);assert.equal(result.coverage.find(c=>c.id==='track').known,6);assert.equal(result.coverage.find(c=>c.id==='track').used,true);
});
test('partial same-bank coverage never qualifies as complete evidence for head locking',()=>{
 const a=REFERENCE_AXES.map(x=>axis(x.id,undefined,[800,100,60,40,20,10,0],1000));
 a[0].rows[6]={...a[0].rows[6],available:false,starts:0,mark:'—'};
 const result=compositeReference(a,entries,lines);assert.equal(result.usable.length,4);assert.equal(result.fixed,null);assert.ok(result.patterns.length>0);
});
test('a wholly empty same-bank axis is not fabricated or allowed to suppress other axes',()=>{
 const a=axes();for(const r of a[0].rows){r.available=false;r.starts=0;r.mark='—';}
 const result=compositeReference(a,entries,solo);assert.ok(!result.usable.includes('track'));assert.ok(result.patterns.length>0);assert.ok(result.notices.some(n=>n.includes('全選手が実績なし')));
});
test('same-grade toggle recomputes four marks and formations from that grade only',()=>{
 const race={id:'grade-switch',date:'2026-11-03',track:'宇都宮競輪',type:'A級予選',day:1,grade:'F1',entries,lines:solo};
 const distributions={F1:[[5,3,0,2],[4,4,0,2],[0,0,5,5],[0,0,4,6],[0,0,0,10],[0,0,0,10],[0,0,0,10]],F2:[[0,0,0,100],[0,0,0,100],[0,0,0,100],[0,0,0,100],[0,0,0,100],[50,40,0,10],[45,45,0,10]]};
 const inputs=entries.map((entry,index)=>({entry,matched:true,history:Object.entries(distributions).flatMap(([grade,rows])=>rows[index].flatMap((count,rank)=>Array.from({length:count},(_,n)=>['2026-01-01',0,0,1,grade,'A1',1,0,0,rank+1,'A12',`${grade}-${index}-${rank}-${n}`,'solo',1,1,null,[index],[]])))}));
 const build=limited=>{const evidence=referenceEvidence(inputs,race,[race.track],[race.type],'2025-01-01',limited);return {evidence,result:compositeReference(evidence,entries,solo)};};
 const all=build(false),f1=build(true);
 assert.ok(all.evidence.every(a=>a.rows.every(r=>r.starts===110)));
 assert.ok(f1.evidence.every(a=>a.rows.every(r=>r.starts===10)));
 assert.deepEqual(all.result.heads,[6,7]);assert.deepEqual(f1.result.heads,[1,2]);
 const oneF1Axis=f1.evidence.map(a=>a.id==='type'?a:{...a,rows:a.rows.map(r=>({...r,available:false,starts:0,mark:'—'}))});
 const oneF1Result=compositeReference(oneF1Axis,entries,solo);assert.deepEqual(oneF1Result.usable,['type']);assert.deepEqual(oneF1Result.heads,[1,2]);assert.ok(oneF1Result.patterns.length>0);
 const keep={track:[],type:[1,3],length:[2],role:[4]};
 const partialF1=f1.evidence.map(a=>({...a,rows:a.rows.map(r=>keep[a.id].includes(r.entry.car)?r:{...r,available:false,starts:0,mark:'—'})}));
 const partialF1Result=compositeReference(partialF1,entries,solo);assert.equal(partialF1Result.canCompose,true);assert.deepEqual(partialF1Result.heads,[1,2]);assert.ok(partialF1Result.coverage.every(c=>c.known<c.total));assert.ok(partialF1.flatMap(a=>a.rows).filter(r=>r.available).every(r=>r.starts===10));
 const allTickets=mergeReference(all.result.patterns),f1Tickets=mergeReference(f1.result.patterns);
 assert.ok(allTickets.length&&f1Tickets.length);assert.ok(allTickets.every(t=>[6,7].includes(t[0])));assert.ok(f1Tickets.every(t=>[1,2].includes(t[0])));
 const noTargetGrade=inputs.map(x=>({...x,history:x.history.filter(h=>h[4]==='F2')}));
 const empty=referenceEvidence(noTargetGrade,race,[race.track],[race.type],'2025-01-01',true);
 assert.ok(empty.every(a=>a.rows.every(r=>r.starts===0)));assert.equal(compositeReference(empty,entries,solo).patterns.length,0);
 assert.deepEqual(build(false).result,all.result);
});
test('mark quality has no additive priority; ◎○ and ○○○ are both central',()=>{
 const a=markQuality(['◎','○']),b=markQuality(['○','○','○']);
 assert.equal(a.upperGroup,'core');assert.equal(b.upperGroup,'core');
 assert.equal(markQuality(['○','○']).upperGroup,b.upperGroup);
 assert.equal(markQuality(['▲','△']).placeGroup,markQuality(['▲','▲','△']).placeGroup);
 assert.equal(markQuality(['△','△']).placeGroup,markQuality(['△','△','△']).placeGroup);
 assert.equal('upperPriority' in a,false);
});
test('two upper marks and three upper marks both survive in complete formations',()=>{
 const a=[axis('track',['◎','○','—','▲','△','—','—']),axis('type',['○','◎','—','▲','△','—','—']),axis('length',['—','○','◎','▲','△','—','—']),axis('role',['—','—','◎','○','▲','△','—'])];
 const r=compositeReference(a,entries,solo);assert.deepEqual(r.heads,[1,2,3]);assert.equal(r.fixed,null);
 const tickets=mergeReference(r.patterns);assert.ok(tickets.some(t=>t[0]===1));assert.ok(tickets.some(t=>t[0]===2));
 assert.ok(r.summaries.every(s=>!('upperPriority' in s)));assert.ok(r.patterns.every(p=>!p.reason.includes('優先度')));
});
test('two place marks are not dropped simply because another rider has three',()=>{
 const a=[axis('track',['◎','○','▲','△','—','—','—']),axis('type',['◎','○','△','▲','—','—','—']),axis('length',['◎','○','—','▲','△','—','—']),axis('role',['◎','○','—','—','▲','△','—'])];
 const r=compositeReference(a,entries,solo);assert.deepEqual(r.places,[3,4,5]);
 assert.equal(r.summaries.find(s=>s.entry.car===3).place,2);assert.equal(r.summaries.find(s=>s.entry.car===4).place,3);
 const center=mergeReference(r.patterns.filter(p=>p.category==='中心案'));assert.ok(center.some(t=>t[2]===3));assert.ok(center.some(t=>t[2]===4));assert.ok(center.every(t=>!t.includes(6)));
});
test('when only isolated △ evaluations exist they are retained together',()=>{
 const a=[axis('track',['◎','○','△','—','—','—','—']),axis('type',['◎','○','—','△','—','—','—']),axis('length',['◎','○','—','—','△','—','—']),axis('role',['◎','○','—','—','—','△','—'])];
 assert.deepEqual(compositeReference(a,entries,solo).places,[3,4,5,6]);
});
function dispersedPlaces(){return [
 axis('track',['◎','○','▲','△','—','—','—']),
 axis('type',['◎','○','▲','—','△','—','—']),
 axis('length',['◎','○','—','—','—','▲','△']),
 axis('role',['◎','○','—','—','—','△','▲']),
];}
test('one ◎ and repeated ○ remain in the same qualitative cohort',()=>{
 const a=[axis('track',['◎','—','▲','○','△','—','—']),axis('type',['▲','○','◎','—','△','—','—']),axis('length',['▲','○','◎','—','—','△','—']),axis('role',['▲','—','◎','○','—','—','△'])];
 const r=compositeReference(a,entries,solo),one=r.summaries.find(s=>s.entry.car===1),two=r.summaries.find(s=>s.entry.car===2);
 assert.equal(one.primary,1);assert.equal(two.secondary,2);assert.equal(one.upperGroup,two.upperGroup);assert.equal(one.upperGroup,'core');assert.ok(r.heads.includes(1)&&r.heads.includes(2));assert.equal(r.fixed,null);
 const tickets=mergeReference(r.patterns);assert.ok(tickets.some(t=>t[0]===1));assert.ok(tickets.some(t=>t[0]===2));
});
test('weak single-mark upper candidates are not all returned as heads or finishing partners',()=>{
 const a=[axis('track'),axis('type'),axis('length'),axis('role',['◎','—','—','▲','△','○','—'])];
 const r=compositeReference(a,entries,solo);
 assert.deepEqual(r.heads,[1,2]);assert.equal(r.summaries.find(s=>s.entry.car===6).upperGroup,'support');
 assert.ok(mergeReference(r.patterns).every(t=>!t.includes(6)));assert.equal(r.summaries.find(s=>s.entry.car===6).selection,'今回は保留');
});
test('two lower marks beat scattered single marks across every center formation',()=>{
 const r=compositeReference(dispersedPlaces(),entries,solo);
 assert.deepEqual(r.places,[3,6,7]);assert.ok(r.summaries.filter(s=>r.places.includes(s.entry.car)).every(s=>s.place===2));
 const tickets=mergeReference(r.patterns);assert.ok(tickets.length);assert.ok(tickets.every(t=>!t.includes(4)&&!t.includes(5)));
 assert.deepEqual(r.patterns.find(p=>p.id==='pair-main').fields,[[1,2],[1,2],[3,6,7]]);
 assert.ok(!r.patterns.some(p=>p.id.startsWith('pair-main-split')));
});
test('a single ▲ is meaningful while single △ remains auxiliary',()=>{
 const a=[axis('track',['◎','○','△','—','—','—','—']),axis('type',['◎','○','—','▲','—','—','—']),axis('length',['◎','○','—','—','△','—','—']),axis('role',['◎','○','—','—','—','▲','—'])];
 const r=compositeReference(a,entries,solo);assert.deepEqual(r.places,[4,6]);assert.equal(r.summaries.find(s=>s.entry.car===7).selection,'今回は保留');
});
test('line supplements cannot restore dropped candidates without mark support',()=>{
 const r=compositeReference(dispersedPlaces(),entries,[[1,4],[2,5],[3],[6],[7]]);
 assert.deepEqual(r.lineAdded,[]);assert.ok(mergeReference(r.patterns).every(t=>!t.includes(4)&&!t.includes(5)));assert.ok(r.patterns.filter(p=>p.category==='中心案').every(p=>p.tickets.every(t=>!t.includes(4)&&!t.includes(5))));
 assert.ok(mergeReference(r.patterns).every(t=>![4,5].includes(t[0])));
 for(const p of r.patterns.filter(p=>p.id.startsWith('line-pair-'))){const partner=p.fields[1][0];assert.ok(p.fields[2].every(c=>![4,5].includes(c)||c===partner));}
});
test('a discarded single ○ cannot regain a winning branch through a lineup reversal',()=>{
 const a=[axis('track',['◎','○','—','▲','△','—','—']),axis('type',['◎','○','—','▲','△','—','—']),axis('length',['◎','○','—','▲','△','—','—']),axis('role',['◎','—','○','▲','△','—','—'])];
 const r=compositeReference(a,entries,[[1,3],[2,7],[4,5,6]]);assert.deepEqual(r.heads,[1,2]);assert.ok(!r.lineAdded.includes(3));assert.ok(mergeReference(r.patterns).every(t=>t[0]!==3));
});
test('upper agreement produces two-way pair, never assumes ◎ must win',()=>{const r=compositeReference(axes(),entries,lines);assert.equal(r.mode,'2人の折り返し');assert.equal(r.fixed,null);assert.deepEqual(r.heads,[1,2]);assert.deepEqual(r.patterns[0].fields,[[1,2],[1,2],[3,4]]);const center=mergeReference(r.patterns.filter(p=>p.category==='中心案'));assert.ok(center.some(t=>t[0]===1));assert.ok(center.some(t=>t[0]===2));});
test('tiny perfect samples cannot trigger first place lock',()=>{const a=REFERENCE_AXES.map(a=>axis(a.id,undefined,[1,0,0,0,0,0,0],1));const r=compositeReference(a,entries,lines);assert.equal(r.fixed,null);assert.equal(r.mode,'2人の折り返し');assert.ok(winInterval(1,1)[0]<winInterval(0,1)[1]);});
test('first place lock needs all axes, unique wins, and interval separation in type and role',()=>{const strong=REFERENCE_AXES.map(a=>axis(a.id,undefined,[800,100,60,40,20,10,0],1000));const r=compositeReference(strong,entries,lines);assert.equal(r.fixed,1);assert.equal(r.mode,'頭固定');assert.ok(mergeReference(r.patterns).every(t=>t[0]===1));for(const id of ['type','role']){const weakened=strong.map(a=>a.id===id?axis(id,undefined,[51,49,10,8,2,1,0],100):a);assert.equal(compositeReference(weakened,entries,lines).fixed,null);}});
test('a contradictory axis prevents fixed head even with large samples elsewhere',()=>{const a=REFERENCE_AXES.map(a=>axis(a.id,undefined,[800,100,60,40,20,10,0],1000));a[2]=axis('length',['○','◎','▲','△','—','—','—'],[800,810,60,40,20,10,0],1000);assert.equal(compositeReference(a,entries,lines).fixed,null);});
test('split support keeps more than two heads and only uses actual co-upper pairs',()=>{const a=[axis('track'),axis('type',['▲','△','◎','○','—','—','—']),axis('length',['○','◎','△','▲','—','—','—']),axis('role',['△','▲','○','◎','—','—','—'])];const r=compositeReference(a,entries,lines);assert.equal(r.mode,'頭分散');assert.deepEqual(r.heads,[1,2,3,4]);for(const p of r.patterns.filter(p=>p.id.startsWith('spread-')&&!p.id.startsWith('spread-split-'))){const h=p.fields[0][0];assert.deepEqual(p.fields[1],h<3?[3-h]:[7-h]);}assert.ok(mergeReference(r.patterns).length<7*6*5);});
test('one usable axis generates formations without requiring other axes',()=>{const a=axes();for(const x of a.slice(1))for(const row of x.rows){row.available=false;row.starts=0;row.mark='—';}const r=compositeReference(a,entries,lines);assert.deepEqual(r.usable,['track']);assert.equal(r.singleAxisName,'track');assert.equal(r.mode,'2人の折り返し');assert.ok(r.patterns.length>0);assert.deepEqual(r.heads,[1,2]);assert.equal(r.axes.length,4);assert.equal(r.notices.length,3);assert.equal(r.summaries.find(s=>s.entry.car===1).selection,'頭候補');});
test('each of the four axes can stand alone',()=>{
 for(const target of REFERENCE_AXES){const a=axes();for(const x of a.filter(x=>x.id!==target.id))for(const row of x.rows){row.available=false;row.starts=0;row.mark='—';}
  const r=compositeReference(a,entries,solo);assert.deepEqual(r.usable,[target.id]);assert.ok(r.patterns.length>0);assert.equal(r.fixed,null);assert.ok(!r.decision.includes('2つ未満'));assert.ok(mergeReference(r.patterns).every(t=>t.every(c=>[1,2,3].includes(c))));
 }
});
test('absent rival is excluded from completeness, head, and every ticket',()=>{const e=entries.map(x=>({...x,absent:x.car===7})),a=axes();for(const x of a){x.rows[6].available=false;x.rows[6].starts=0;}const r=compositeReference(a,e,[[1,5,6],[2,3],[4]]);assert.equal(r.usable.length,4);assert.ok(mergeReference(r.patterns).every(t=>!t.includes(7)));});
test('missing, duplicated, and stale lines cannot create line links or head lock',()=>{for(const l of [null,[[1,2]],[[1,5,6],[2,3],[4,4,7]]]){const r=compositeReference(axes(),entries,l);assert.equal(r.lineReady,false);assert.equal(r.fixed,null);assert.ok(r.patterns.every(p=>p.category==='中心案'));assert.match(r.patterns[0].reason,/並び未確認/);}});
test('unmarked teammates and tails are not blanket additions',()=>{const r=compositeReference(axes(),entries,lines),t=mergeReference(r.patterns);assert.ok(t.length);assert.ok(t.every(t=>t.every(c=>![5,6,7].includes(c))));assert.deepEqual(r.lineAdded,[]);});
test('point counts, repeated cars, overlap, deterministic inputs, and line order',()=>{const r=compositeReference(axes(),entries,lines);for(const p of r.patterns){assert.deepEqual(p.tickets,expandReference(p.fields));assert.equal(p.points,p.tickets.length);assert.ok(p.tickets.every(t=>new Set(t).size===3));}const merged=mergeReference(r.patterns);assert.equal(new Set(merged.map(t=>t.join('-'))).size,merged.length);const reordered=compositeReference(axes().map(a=>({...a,rows:[...a.rows].reverse()})),[...entries].reverse(),lines);assert.deepEqual(mergeReference(reordered.patterns),merged);});
test('real archived card uses four original independent marks, excludes target/future results',()=>{
 const html=fs.readFileSync(new URL('./fixtures/utsunomiya-20261101-r11.html',import.meta.url),'utf8'),e=parseEntries(html,'2420261030030011');
 const root=new URL('../public/data/',import.meta.url),catalog=JSON.parse(fs.readFileSync(new URL('catalog.json',root)));
 const race={id:'2420261030030011',date:'2026-11-01',track:'宇都宮競輪',type:'決勝',day:3,grade:'F2',entries:e,lines:parseLines(html,e)};
 const inputs=e.map(entry=>{const id=catalog.riders.find(r=>r.rider_key===entry.key)?.id;return {entry,matched:id!==undefined,history:id===undefined?[]:JSON.parse(fs.readFileSync(new URL(`riders/${id}.json`,root)))};});
 const evidence=referenceEvidence(inputs,race,catalog.tracks,catalog.types,'2025-01-01',false),r=compositeReference(evidence,e,race.lines);
 assert.equal(evidence.length,4);assert.ok(r.patterns.length>0);
 const future=inputs.map(x=>({...x,history:[...x.history,['2026-11-01',0,0,1,'F2','A1',1,0,0,1],['2026-11-02',0,0,1,'F2','A1',1,0,0,1]]}));
 assert.deepEqual(referenceEvidence(future,race,catalog.tracks,catalog.types,'2025-01-01',false),evidence);
 assert.ok(mergeReference(r.patterns).every(t=>t.every(c=>e.some(x=>x.car===c))));
 const late=referenceEvidence(inputs,race,catalog.tracks,catalog.types,'2026-11-01',false);assert.equal(compositeReference(late,e,race.lines).patterns.length,0);
});
