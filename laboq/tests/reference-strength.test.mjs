import test from 'node:test';import assert from 'node:assert/strict';
import {referenceStrength,STRENGTH_MODEL,STRENGTH_EVIDENCE} from '../lib/reference-strength.ts';
const race={date:'2026-05-01',grade:'F2',day:1};
const context={start:'2025-01-01',basis:'primary',points:8,model:STRENGTH_MODEL};
test('strength label requires frozen model, eligible scope and a nonempty primary set',()=>{
 assert.equal(referenceStrength(race,context)?.id,'f2-first-day');
 for(const change of [{basis:'selection'},{start:'2026-01-01'},{points:0},{model:'other'}])assert.equal(referenceStrength(race,{...context,...change}),null);
 for(const change of [{date:'2026-04-30'},{grade:'F1'},{day:2}])assert.equal(referenceStrength({...race,...change},context),null);
});
test('published evidence includes low return alongside the higher hit rate',()=>{
 const c=STRENGTH_EVIDENCE.confirmation;
 assert.equal(c.hits/c.races*100,c.hitRate);assert.ok(c.hitRate>STRENGTH_EVIDENCE.baseline.hitRate);
 assert.ok(c.meanPoints<STRENGTH_EVIDENCE.baseline.meanPoints);
 assert.ok(Math.abs(c.returned/c.cost*100-c.roi)<1e-10);assert.ok(c.roi<100);
});
