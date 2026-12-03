import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPurchase} from '../lib/purchase-assessment.ts';
import {combinedOdds} from '../lib/combined-odds.ts';
import {referenceOddsBand} from '../lib/reference-odds-band.ts';

const roster=n=>Array.from({length:n},(_,i)=>({car:i+1,name:`選手${i+1}`,absent:false}));
const es=roster(7),ts=[];for(let a=1;a<=7;a++)for(let b=1;b<=7;b++)for(let c=1;c<=7;c++)if(new Set([a,b,c]).size===3&&ts.length<12)ts.push([a,b,c]);
const assess=(tickets,odds,unit=100,pending=false)=>assessPurchase(es,tickets,combinedOdds(tickets,odds,unit),pending);
test('the same equal stakes can lose on a hit inside the old band, or profit outside it',()=>{
 const mixed=Object.fromEntries(ts.map((t,i)=>[t.join('-'),i?1000:10])),safe=Object.fromEntries(ts.map(t=>[t.join('-'),20]));
 assert.equal(referenceOddsBand(es,ts,combinedOdds(ts,mixed)).position,'inside');assert.equal(assess(ts,mixed).status,'mixed');assert.equal(assess(ts,mixed).minNet,-200);
 assert.equal(referenceOddsBand(es,ts,combinedOdds(ts,safe)).position,'outside');assert.equal(assess(ts,safe).status,'all-positive');assert.equal(assess(ts,safe).minNet,800);
});
test('profit, break-even and loss use actual number of deduplicated tickets, not a fixed cap',()=>{
 const tickets=[[1,2,3],[2,1,3]],prices={'1-2-3':2,'2-1-3':2};
 assert.equal(assess(tickets,prices).status,'nonpositive');assert.equal(assess(tickets,prices).maxNet,0);
 assert.equal(assess(tickets,{'1-2-3':2,'2-1-3':3}).status,'mixed');
 const r=assess([...tickets,tickets[0]],{'1-2-3':2.1,'2-1-3':3});assert.equal(r.total,200);assert.equal(r.minNet,10);assert.equal(r.status,'all-positive');
 for(const n of [5,6,7,8,9])assert.equal(assessPurchase(roster(n),tickets,combinedOdds(tickets,{'1-2-3':3,'2-1-3':4})).status,'all-positive');
});
test('missing prices, invalid stake and line/roster uncertainty are not financial approvals',()=>{
 for(const [odds,unit,pending] of [[{},100,false],[{'1-2-3':20},0,false],[{'1-2-3':20},100,true]])assert.equal(assess([[1,2,3]],odds,unit,pending).status,'pending');
 assert.equal(assessPurchase(es,[[1,2,9]],combinedOdds([[1,2,9]],{'1-2-9':30})).status,'pending');
 assert.equal(assessPurchase([...es,es[0]],[[1,2,3]],combinedOdds([[1,2,3]],{'1-2-3':30})),null);
});
test('financial conditions do not claim a hit probability or mutate source inputs',()=>{
 const prices={'1-2-3':5},tickets=[[1,2,3]],combined=combinedOdds(tickets,prices),before=JSON.stringify([es,tickets,prices,combined]);
 const r=assessPurchase(es,tickets,combined);assert.equal(r.hitEvidence,'unverified');assert.equal('recommended' in r,false);assert.equal('probability' in r,false);assert.equal(JSON.stringify([es,tickets,prices,combined]),before);
});
