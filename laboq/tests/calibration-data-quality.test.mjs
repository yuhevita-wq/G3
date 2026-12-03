import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {parseLines} from '../lib/race-details.ts';
test('published lineup is matched to active riders, not withdrawn roster rows',()=>{
 const html='<div class="line_position"><span class="icon_p"><span class="p001">1</span></span><span class="icon_p"><span class="p002">2</span></span><span class="icon_p space"></span><span class="icon_p"><span class="p003">3</span></span></div>';
 const entries=[1,2,3,4].map(car=>({car,absent:car===4}));
 assert.deepEqual(parseLines(html,entries),[[1,2],[3]]);
 assert.equal(parseLines(html,entries.map(e=>({...e,absent:false}))),null);
 assert.equal(parseLines(html,entries.map(e=>({...e,absent:true}))),null);
});
test('verified grade corrections agree in both archive cards and exact-ID history records',()=>{
 const fixes=JSON.parse(fs.readFileSync(new URL('../public/data/grade-corrections.json',import.meta.url))).corrections;
 const days=new Map(),histories=new Map();
 for(const fix of fixes){
  if(!days.has(fix.date))days.set(fix.date,JSON.parse(fs.readFileSync(new URL(`../public/data/days/${fix.date}.json`,import.meta.url))));
  const race=days.get(fix.date).find(r=>r.id===fix.raceId);assert.equal(race.grade,fix.newGrade);
  for(const entry of race.entries){
   if(!histories.has(entry.id))histories.set(entry.id,JSON.parse(fs.readFileSync(new URL(`../public/data/riders/${entry.id}.json`,import.meta.url))));
   const row=histories.get(entry.id).find(h=>h[11]===fix.raceId);assert.ok(row);assert.equal(row[4],fix.newGrade);
  }
 }
});
test('verified line corrections cover active riders and preserve ordered role identities',()=>{
 const fixes=JSON.parse(fs.readFileSync(new URL('../public/data/line-corrections.json',import.meta.url))).corrections;
 const days=new Map(),histories=new Map();
 for(const fix of fixes){
  if(!days.has(fix.date))days.set(fix.date,JSON.parse(fs.readFileSync(new URL(`../public/data/days/${fix.date}.json`,import.meta.url))));
  const race=days.get(fix.date).find(r=>r.id===fix.raceId);assert.deepEqual(race.lines,fix.lines);
  const active=race.entries.filter(e=>!e.absent);assert.deepEqual([...race.lines.flat()].sort((a,b)=>a-b),active.map(e=>e.car).sort((a,b)=>a-b));
  for(const e of active){
   if(!histories.has(e.id))histories.set(e.id,JSON.parse(fs.readFileSync(new URL(`../public/data/riders/${e.id}.json`,import.meta.url))));
   const row=histories.get(e.id).find(h=>h[11]===race.id),line=race.lines.find(l=>l.includes(e.car)),pos=line.indexOf(e.car),members=line.map(c=>active.find(e=>e.car===c).id);
   assert.equal(row[12],line.length===1?'solo':pos===0?'lead':pos===1?'second':'tail');assert.equal(row[13],pos+1);assert.equal(row[14],line.length);assert.equal(row[15],pos?members[pos-1]:null);assert.deepEqual(row[16],members);
  }
 }
});
