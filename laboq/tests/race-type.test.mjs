import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {raceTypeKey,verifiedRaceClass,resolvedRaceType} from '../lib/race-type.ts';import {summarize,parseEntries} from '../lib/bank.ts';import {riderMarks} from '../lib/marks.ts';
const race={id:'2420261030030011',date:'2026-11-01',track:'宇都宮競輪',type:'決勝',day:3,grade:'F2',no:11,source:'fixture',entries:parseEntries(fs.readFileSync(new URL('fixtures/utsunomiya-20261101-r11.html',import.meta.url),'utf8'),'2420261030030011')};
const catalog=JSON.parse(fs.readFileSync(new URL('../public/data/catalog.json',import.meta.url)));
const inputs=race.entries.map(entry=>{const id=catalog.riders.find(r=>r.rider_key===entry.key)?.id;return {entry,matched:id!==undefined,history:id===undefined?[]:JSON.parse(fs.readFileSync(new URL(`../public/data/riders/${id}.json`,import.meta.url)))};});
test('Utsunomiya current card verified as A1/A2 final despite bare label',()=>{assert.equal(race.entries.length,7);assert.equal(verifiedRaceClass(race.entries),'A12');assert.equal(resolvedRaceType(race),'A級決勝');});
test('bare and explicit labels agree only in the verified class',()=>{assert.equal(raceTypeKey('決勝','A12'),raceTypeKey('Ａ級決勝','A12'));assert.notEqual(raceTypeKey('決勝','S'),raceTypeKey('決勝','A12'));assert.notEqual(raceTypeKey('チャレンジ決勝','A3'),raceTypeKey('A級決勝','A12'));assert.equal(raceTypeKey('決勝',null),null);assert.equal(verifiedRaceClass([{class:'A1'},{class:'S2'}]),null);assert.equal(raceTypeKey('S級決勝','A12'),null);});
test('unverified historical class is not guessed from current rider class',()=>{const h=[['2026-01-01',0,0,3,'F2','A1',1,0,0,1]];const r={...race,entries:[{class:'A1'}]};assert.equal(summarize(h,r,{track:false,type:true,day:false},['宇都宮競輪'],['決勝']).starts,0);});
test('verified class is historical race-level context, not a rider current or individual class',()=>{const h=[['2026-01-01',0,0,3,'F1','A1',1,0,0,1,'S']];assert.equal(summarize(h,race,{track:false,type:true,day:false},['宇都宮競輪'],['決勝']).starts,0);});
test('final and semifinal stay distinct while equivalent round aliases agree',()=>{assert.notEqual(raceTypeKey('A級決勝','A12'),raceTypeKey('A級準決勝','A12'));assert.equal(raceTypeKey('S級一予選','S'),raceTypeKey('S級一次予選','S'));});
test('real race regression: exact stored final counts and podium totals',()=>{const expected=[[18,6,3,1],[27,8,4,3],[7,2,2,1],[19,4,4,4],[6,1,1,2],[2,1,0,0],[6,0,2,2]];inputs.forEach((x,i)=>{const s=summarize(x.history,race,{track:false,type:true,day:false},catalog.tracks,catalog.types);assert.deepEqual([s.starts,s.first,s.second,s.third],expected[i]);});});
test('the misleading one final for Fujita was an S-class final and is excluded',()=>{const x=inputs.find(x=>x.entry.name==='藤田周磨');const bare=x.history.filter(r=>catalog.types[r[2]]==='決勝');assert.equal(bare.length,1);assert.equal(bare[0][10],'S');assert.equal(bare[0][0],'2025-07-16');const s=summarize(bare,race,{track:false,type:true,day:false},catalog.tracks,catalog.types);assert.equal(s.starts,0);});
test('marks use the same corrected type aggregate as the details table',()=>{const marks=riderMarks(inputs,race,catalog.tracks,catalog.types);assert.deepEqual(marks.map(m=>m.axes.type.starts),[18,27,7,19,6,2,6]);});

test('approved general and selection aliases are symmetric within a class',()=>{
 for(const bucket of ['S','A12','A3']){
  assert.equal(raceTypeKey('一般',bucket),raceTypeKey('特一般',bucket));
  assert.equal(raceTypeKey('選抜',bucket),raceTypeKey('特選',bucket));
 }
 assert.equal(raceTypeKey('Ａ級特一般','A12'),raceTypeKey('一般','A12'));
 assert.equal(raceTypeKey('S級特選','S'),raceTypeKey('選抜','S'));
 assert.notEqual(raceTypeKey('S級特選','S'),raceTypeKey('A級選抜','A12'));
 assert.equal(raceTypeKey('特一般',null),null);
});
test('initial specials and named stages remain separate from the selection group',()=>{
 for(const prefix of ['A級','S級']){
  const bucket=prefix==='A級'?'A12':'S';
  assert.notEqual(raceTypeKey(prefix+'初日特選',bucket),raceTypeKey(prefix+'特選',bucket));
  assert.notEqual(raceTypeKey(prefix+'初特選',bucket),raceTypeKey(prefix+'選抜',bucket));
  assert.notEqual(raceTypeKey(prefix+'特別選抜予選',bucket),raceTypeKey(prefix+'選抜',bucket));
 }
 assert.equal(resolvedRaceType({type:'A級初日特選'}),'A級初日特選');
 assert.equal(resolvedRaceType({type:'A級特一般'}),'A級一般・特一般');
 assert.equal(resolvedRaceType({type:'S級特選'}),'S級選抜・特選');
});
test('aggregate each merged historical row once, and preserve class, dates and grade filters',()=>{
 const types=['A級一般','A級特一般','A級選抜','A級特選','A級初日特選','S級一般','S級特選'];
 const hist=types.map((_,i)=>['2026-01-01',0,i,2,'F2','A1',1,0,0,(i%3)+1]);
 hist.push(['2026-02-01',0,1,2,'F2','A1',1,0,0,1],['2026-02-02',0,1,2,'F2','A1',1,0,0,1]);
 hist.push(['2026-01-01',0,1,2,'F1','A1',1,0,0,3]);
 const r={...race,date:'2026-02-01',track:'宇都宮競輪',grade:'F2',entries:[{class:'A1'}]};
 const scope={track:false,type:true,day:false};
 for(const type of ['一般','特一般']){
  const a=summarize(hist,{...r,type},scope,['宇都宮競輪'],types,'2025-01-01',true);
  assert.deepEqual([a.starts,a.first,a.second,a.third],[2,1,1,0]);assert.equal(a.top2,100);
 }
 for(const type of ['選抜','特選']){
  const a=summarize(hist,{...r,type},scope,['宇都宮競輪'],types);
  assert.deepEqual([a.starts,a.first,a.second,a.third],[2,1,0,1]);assert.equal(a.top3,100);
 }
 assert.equal(summarize(hist,{...r,type:'初日特選'},scope,['宇都宮競輪'],types).starts,1);
 const original=JSON.stringify(hist);
 const m=riderMarks([{entry:{...race.entries[0],car:1},history:hist,matched:true}],{...r,type:'特選'},['宇都宮競輪'],types,'2025-01-01',false,scope)[0];
 assert.equal(m.selected.starts,2);assert.equal(m.axes.type.starts,2);assert.equal(m.top2Rate,50);assert.equal(m.secondThirdRate,50);assert.equal(JSON.stringify(hist),original);
});

test('all approved equivalent round labels share the same key',()=>{
 for(const bucket of ['S','A12','A3'])for(const group of [['予選','特予選'],['一予選','一次予選'],['二予','二予選','二次予選'],['初特選','初日特選'],['特秀','特別優秀']]){
  const keys=group.map(label=>raceTypeKey(label,bucket));assert.equal(new Set(keys).size,1);
 }
 assert.equal(raceTypeKey('Ａ級特予選','A12'),raceTypeKey('A級予選','A12'));
 assert.equal(raceTypeKey('S級初特選','S'),raceTypeKey('S級初日特選','S'));
 assert.notEqual(raceTypeKey('S級特予選','S'),raceTypeKey('A級予選','A12'));
});
test('different advancement rounds and special categories never merge by substring',()=>{
 const labels=['一次予選','一次予選1','一次予選2','二次予選','二次予選A','二次予選B','東二次予選','西二次予選','初日特選','特別選抜予選','選抜','特選(1)','特選(2)','選抜(1)','選抜(2)','一般','一般(1)','一般(2)','優秀','特別優秀','ゴールデンレーサー賞','ドリームレース'];
 assert.equal(new Set(labels.map(l=>raceTypeKey(l,'S'))).size,labels.length);
 assert.notEqual(raceTypeKey('予選','S'),raceTypeKey('一次予選','S'));
 assert.notEqual(raceTypeKey('初日特選','S'),raceTypeKey('特選','S'));
});
test('merged qualifier totals include each row once and flow through marks',()=>{
 const types=['A級予選','A級特予選','特予選','A級初特選','A級初日特選','A級一次予選'];
 const history=types.map((_,i)=>['2026-01-01',0,i,1,'F2','A1',1,0,0,(i%3)+1,'A12']);
 const r={...race,date:'2026-02-01',type:'A級特予選',day:1,entries:[{class:'A1'}]};const scope={track:false,type:true,day:false};
 const a=summarize(history,r,scope,['宇都宮競輪'],types);assert.deepEqual([a.starts,a.first,a.second,a.third],[3,1,1,1]);
 const m=riderMarks([{entry:{...race.entries[0],car:1},history,matched:true}],r,['宇都宮競輪'],types,'2025-01-01',false,scope)[0];assert.equal(m.selected.starts,3);assert.equal(m.top2Rate,200/3);
 assert.equal(summarize(history,{...r,type:'初特選'},scope,['宇都宮競輪'],types).starts,2);
});
