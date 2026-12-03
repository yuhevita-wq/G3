import test from 'node:test';import assert from 'node:assert/strict';
import {referenceStrengthMatches,strengthPatternFeatures} from '../lib/reference-strength-patterns.ts';
const entries=[1,2,3,4].map(car=>({car,name:String(car)}));
const rows=marks=>entries.map((entry,i)=>({entry,available:true,starts:100,first:i===0?40:20,second:20,third:10,mark:marks[i]}));
const race={date:'2026-07-01',grade:'F1',day:1,entries,lines:[[1,2],[3,4]]};
const prediction={model:'INDEPENDENT_REFERENCE_V2_3',heads:[1,2],lineReady:true,axes:[{id:'type',rows:rows(['◎','○','▲','△'])},{id:'role',rows:rows(['◎','○','▲','△'])},{id:'length',rows:rows(['◎','▲','○','△'])},{id:'track',rows:rows(['▲','△','◎','○'])}]};
const context={start:'2025-01-01',basis:'primary',points:8};
test('matching patterns preserve separate evidence without adding their hit rates',()=>{
 const found=referenceStrengthMatches(race,prediction,context);
 assert.equal(found.length,6);assert.equal(new Set(found.map(e=>e.id)).size,6);
 assert.ok(found.some(e=>e.id==='pattern-headsRelation'));
 assert.ok(!found.some(e=>e.id==='pattern-lengthPairLine'));
 assert.ok(found.every(e=>e.confirmation.roi<100));
 assert.equal(strengthPatternFeatures(race,prediction).primaryHeadAgreement,3);
});
test('post-period and prediction-context gates prevent retrospective or edited-selection claims',()=>{
 assert.deepEqual(referenceStrengthMatches({...race,date:'2026-06-30'},prediction,context),[]);
 for(const change of [{start:'2026-01-01'},{basis:'selection'},{points:0}])assert.deepEqual(referenceStrengthMatches(race,prediction,{...context,...change}),[]);
 assert.deepEqual(referenceStrengthMatches(race,{...prediction,model:'changed'},context),[]);
 const unknown=referenceStrengthMatches(race,{...prediction,lineReady:false},context);
 assert.ok(!unknown.some(e=>['pattern-headsRelation','pattern-typePairLine','pattern-rolePairLine'].includes(e.id)));
});
test('result and price metadata do not affect strength labels or mutate tickets',()=>{
 const original=JSON.stringify(prediction),a=referenceStrengthMatches(race,prediction,context),b=referenceStrengthMatches({...race,result:[4,3,2],odds:{'4-3-2':999}},prediction,context);
 assert.deepEqual(a,b);assert.equal(JSON.stringify(prediction),original);
});
