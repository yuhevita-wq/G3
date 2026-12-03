import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {integrateConditionEvidence as current} from '../lib/unified-reference.ts';
import {integrateConditionEvidence as previous} from '../lib/unified-reference-v1.ts';
const cases=JSON.parse(fs.readFileSync(new URL('./fixtures/calibration-202602.json',import.meta.url)));
for(const c of cases)test(`February development regression ${c.raceId}: ${c.rule}`,()=>{
 const {race,conditions}=c.input,args=[conditions,race.entries,race.lines??null],old=previous(...args),now=current(...args),oldKeys=old.tickets.map(t=>t.join('-')).sort(),newKeys=now.tickets.map(t=>t.join('-')).sort();
 assert.deepEqual(oldKeys,[...c.oldKeys].sort());assert.deepEqual(newKeys,c.expectedKeys);
 assert.ok(!c.wins.some(w=>oldKeys.includes(w)));assert.ok(c.wins.some(w=>newKeys.includes(w)));
 assert.ok(oldKeys.every(k=>newKeys.includes(k)));assert.ok(now.reference.patterns.some(p=>p.id.startsWith(c.rule)&&c.wins.some(w=>p.tickets.some(t=>t.join('-')===w))));
});
