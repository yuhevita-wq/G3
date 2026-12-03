import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {integrateConditionEvidence} from '../lib/unified-reference.ts';
import {expandReference,mergeReference} from '../lib/reference-tickets.ts';
const cases=JSON.parse(fs.readFileSync(new URL('./fixtures/top3-placement.json',import.meta.url)));
for(const c of cases)test(`top3 integration keeps basic tickets and opts into exact supplement ${c.raceId}`,()=>{
 const {conditions,race}=c.input,original=JSON.stringify(conditions),args=[conditions,race.entries,race.lines??null];
 const basic=integrateConditionEvidence(...args),included=integrateConditionEvidence(...args,{includeTop3:true});
 assert.equal(JSON.stringify(conditions),original);assert.deepEqual(basic.tickets.map(t=>t.join('-')).sort(),c.baseKeys);
 assert.deepEqual(included.tickets.map(t=>t.join('-')).sort(),c.newKeys);
 assert.deepEqual(basic.axes,included.axes);assert.deepEqual(basic.choices,included.choices);assert.deepEqual(basic.conditions,included.conditions);
 assert.deepEqual(included.tickets,mergeReference([...basic.reference.patterns,...basic.top3Support.patterns]));
 assert.equal(included.tickets.length-basic.tickets.length,basic.top3Support.added);
 for(const p of basic.top3Support.patterns){assert.deepEqual(p.tickets,expandReference(p.fields));assert.ok(p.confidence.score>=0&&p.confidence.score<=100);}
});
