import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedOdds} from '../lib/combined-odds.ts';
import {referenceOddsBand} from '../lib/reference-odds-band.ts';

const roster=n=>Array.from({length:n},(_,i)=>({car:i+1,name:`選手${i+1}`,absent:false}));
const tickets=[[1,2,3],[2,1,3]];
const evaluate=(n,multiple,pending=false)=>referenceOddsBand(roster(n),tickets,combinedOdds(tickets,{'1-2-3':multiple*2,'2-1-3':multiple*2}),pending);

test('historical seven-rider band adds 3.5–4 while retaining 8–20 and excluding the gap using unrounded odds',()=>{
 for(const [odds,status] of [[3.4999,'outside'],[3.5,'inside'],[3.7,'inside'],[3.9999,'inside'],[4,'outside'],[4.0001,'outside'],[6,'outside'],[7.5,'outside'],[7.9999,'outside'],[8,'inside'],[17,'inside'],[19.9999,'inside'],[20,'outside'],[20.0001,'outside'],[25,'outside'],[30,'outside']])assert.equal(evaluate(7,odds).position,status,`${odds}倍`);
});
test('historical nine-rider band includes 25, the 30–50 band and 50, but excludes 150',()=>{
 for(const [odds,status] of [[3.5,'outside'],[3.9999,'outside'],[24.9999,'outside'],[25,'inside'],[29.9999,'inside'],[30,'inside'],[40,'inside'],[49.9999,'inside'],[50,'inside'],[100,'inside'],[149.9999,'inside'],[150,'outside'],[150.0001,'outside']])assert.equal(evaluate(9,odds).position,status);
 assert.equal(evaluate(9,40).condition,'9車立て · 合成25倍以上150倍未満');
});
test('count the actual race roster, not the three riders used in tickets; unsupported fields are not marked',()=>{
 assert.equal(evaluate(7,10).fieldSize,7);assert.equal(evaluate(9,100).fieldSize,9);
 for(const n of [3,5,6,8])assert.equal(evaluate(n,10),null);
 const entries=roster(9);entries[8].absent=true;
 assert.equal(referenceOddsBand(entries,tickets,combinedOdds(tickets,{'1-2-3':200,'2-1-3':200})),null);
});
test('incomplete, invalid or empty prices and pending race lines never produce a band match',()=>{
 for(const odds of [{},{'1-2-3':20},{'1-2-3':20,'2-1-3':0},{'1-2-3':20,'2-1-3':NaN},{'1-2-3':20,'2-1-3':Infinity}])assert.equal(referenceOddsBand(roster(7),tickets,combinedOdds(tickets,odds)).position,'pending');
 assert.equal(referenceOddsBand(roster(7),[],combinedOdds([],{})).position,'pending');
 assert.equal(referenceOddsBand(roster(7),[[1,1,3]],combinedOdds([[1,1,3]],{'1-1-3':10})).position,'pending');
 assert.equal(evaluate(7,10,true).position,'pending');
 assert.equal(referenceOddsBand(roster(7),[[1,2,9]],combinedOdds([[1,2,9]],{'1-2-9':10})).position,'pending');
});
test('same ticket set is re-evaluated when odds or additional selected tickets change',()=>{
 const entries=roster(7),odds={'1-2-3':20,'2-1-3':20,'3-1-2':20};
 assert.equal(referenceOddsBand(entries,tickets,combinedOdds(tickets,odds)).position,'inside');
 const extra=[...tickets,[3,1,2]];
 assert.equal(referenceOddsBand(entries,extra,combinedOdds(extra,odds)).position,'outside');
 assert.equal(referenceOddsBand(entries,tickets,combinedOdds(tickets,{'1-2-3':50,'2-1-3':50})).position,'outside');
 assert.equal(referenceOddsBand(entries,[...tickets,tickets[0]],combinedOdds([...tickets,tickets[0]],odds)).position,'inside');
});
test('display-only evaluation does not mutate the roster, tickets or combined prices',()=>{
 const entries=roster(7),book={'1-2-3':20,'2-1-3':20},combined=combinedOdds(tickets,book),before=JSON.stringify([entries,tickets,book,combined]);
 assert.equal(referenceOddsBand(entries,tickets,combined).condition,'7車立て · 合成3.5倍以上4倍未満 または 8倍以上20倍未満');
 assert.equal(JSON.stringify([entries,tickets,book,combined]),before);
});
