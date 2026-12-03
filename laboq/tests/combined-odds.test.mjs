import test from 'node:test';import assert from 'node:assert/strict';
import {combinedOdds} from '../lib/combined-odds.ts';
test('two 10x tickets yield 5x synthetic odds and 5x equal-stake payout',()=>{
 const r=combinedOdds([[1,2,3],[2,1,3]],{'1-2-3':10,'2-1-3':10});assert.equal(r.synthetic,5);assert.equal(r.equal.total,200);assert.equal(r.equal.minPayout,1000);assert.equal(r.equal.minMultiple,5);
});
test('unequal prices distinguish theoretical combined odds from equal-stake returns',()=>{
 const r=combinedOdds([[1,2,3],[2,1,3]],{'1-2-3':10,'2-1-3':20});assert.ok(Math.abs(r.synthetic-20/3)<1e-12);assert.equal(r.equal.total,200);assert.equal(r.equal.minMultiple,5);assert.equal(r.equal.maxMultiple,10);assert.equal(r.equal.minNet,800);
});
test('overlapping formations do not inflate investment or inverse odds',()=>{
 const r=combinedOdds([[1,2,3],[1,2,3],[2,1,3]],{'1-2-3':10,'2-1-3':20});assert.equal(r.count,2);assert.equal(r.equal.total,200);assert.ok(Math.abs(r.synthetic-20/3)<1e-12);
});
test('missing, zero, NaN and infinite prices never produce a partial synthetic number',()=>{
 for(const invalid of [undefined,0,-2,NaN,Infinity]){const r=combinedOdds([[1,2,3],[2,1,3]],{'1-2-3':10,'2-1-3':invalid});assert.equal(r.status,'incomplete');assert.equal(r.synthetic,null);assert.equal(r.equal,null);assert.deepEqual(r.missing,['2-1-3']);}
});
test('empty and malformed ticket sets do not produce a price',()=>{
 assert.equal(combinedOdds([],{}).status,'empty');assert.equal(combinedOdds([],{}).synthetic,null);
 assert.equal(combinedOdds([[1,1,3]],{'1-1-3':10}).status,'invalid');assert.equal(combinedOdds([[10,1,3]],{'10-1-3':10}).synthetic,null);
});
test('one ticket and odds at 1.0 are valid; losing money despite a hit is shown accurately',()=>{
 assert.equal(combinedOdds([[1,2,3]],{'1-2-3':1}).synthetic,1);
 const r=combinedOdds([[1,2,3],[2,1,3]],{'1-2-3':1,'2-1-3':2});assert.ok(Math.abs(r.synthetic-2/3)<1e-12);assert.equal(r.equal.minNet,-100);assert.equal(r.equal.maxNet,0);
});
test('changing unit scales money, not synthetic odds; invalid units leave theoretical odds intact',()=>{
 const tickets=[[1,2,3],[2,1,3]],odds={'1-2-3':10,'2-1-3':20};
 const a=combinedOdds(tickets,odds,100),b=combinedOdds(tickets,odds,300);assert.equal(a.synthetic,b.synthetic);assert.equal(b.equal.total,600);assert.equal(b.equal.minPayout,3000);assert.equal(b.equal.maxPayout,6000);
 for(const unit of [0,50,150,NaN,Infinity,Number.MAX_SAFE_INTEGER]){const r=combinedOdds(tickets,odds,unit);assert.equal(r.unitValid,false);assert.equal(r.equal,null);assert.equal(r.synthetic,a.synthetic);}
});
