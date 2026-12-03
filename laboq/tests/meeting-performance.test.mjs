import test from 'node:test';import assert from 'node:assert/strict';
import {MEETING_PERFORMANCE,meetingPerformance} from '../lib/meeting-performance.ts';
test('whole-meeting ledger reproduces displayed profit and loss, without splitting event days',()=>{
 for(const part of ['discovery','confirmation']){
  const rows=MEETING_PERFORMANCE.ledger[part],s=MEETING_PERFORMANCE.baseline[part];
  assert.equal(rows.length,s.meetings);assert.equal(new Set(rows.map(m=>m.meetingId)).size,rows.length);
  assert.equal(rows.reduce((n,m)=>n+m.cost,0),s.cost);assert.equal(rows.reduce((n,m)=>n+m.returned,0),s.returned);
  assert.equal(rows.filter(m=>m.net>0).length,s.profitable);
  for(const m of rows){assert.equal(m.net,m.returned-m.cost);assert.equal(m.start.replaceAll('-',''),m.meetingId.slice(2));}
 }
});
test('venue selection preserves one record per meeting and reports exploratory candidates separately',()=>{
 const u=meetingPerformance('宇都宮競輪');assert.equal(u.ledger.length,15);
 assert.equal(u.conditions.find(r=>r.day===null).discovery.profitable,7);
 assert.equal(u.conditions.find(r=>r.day===null).confirmation.profitable,0);
 assert.deepEqual(meetingPerformance('存在しない競輪場'),{conditions:[],ledger:[]});
 assert.equal(MEETING_PERFORMANCE.confirmedCount,0);assert.equal(MEETING_PERFORMANCE.roiCandidates.length,4);
 assert.ok(MEETING_PERFORMANCE.roiCandidates.every(r=>r.discovery.roi>100&&r.confirmation.roi>100));
});
