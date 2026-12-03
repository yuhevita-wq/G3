import assert from 'node:assert/strict';
import {MODES, buildLaboqTickets, compositeOdds, hitStatus} from '../lib/laboq_pair_separation.mjs';

// Real structure observed on the public LABOQ page, Keio-kaku 3R, 2026-11-06.
const source = [
  {id:'type',pair:[1,2],thirdCandidates:[3,5,7]},
  {id:'length-role',pair:[1,3],thirdCandidates:[2,5,7]},
  {id:'track',pair:[3,5],thirdCandidates:[2,7]},
];
const base = buildLaboqTickets(source, {mode:MODES.BASELINE});
const A = buildLaboqTickets(source, {mode:MODES.SPLIT_FIRST});
const B = buildLaboqTickets(source, {mode:MODES.OUTSIDE_FIRST});
const combined = buildLaboqTickets(source, {mode:MODES.COMBINED});
assert.equal(base.ticketCount,16);
assert.equal(A.ticketCount,13);
assert.equal(B.ticketCount,13);
assert.equal(combined.ticketCount,24);
assert(base.tickets.includes('1-2-3'));
assert(!A.tickets.includes('1-2-3'));
assert(!B.tickets.includes('1-2-3'));
assert(A.tickets.includes('1-5-2'));
assert(B.tickets.includes('5-1-2'));
// Every new ticket is a permutation of one of the *same* baseline rider triplets.
const tripletSets = new Set(base.tickets.map(x=>x.split('-').sort((a,b)=>Number(a)-Number(b)).join(',')));
for (const variant of [A,B,combined]) {
  for (const t of variant.tickets) {
    const riderSet=t.split('-').sort((a,b)=>Number(a)-Number(b)).join(',');
    assert(tripletSets.has(riderSet));
    const topTwo = t.split('-').slice(0,2).sort((a,b)=>Number(a)-Number(b)).join('|');
    assert(!['1|2','1|3','3|5'].includes(topTwo));
  }
}
assert.equal(hitStatus(base.tickets,[2,6,7]),false);
assert.equal(hitStatus(combined.tickets,[2,6,7]),false);
assert.equal(hitStatus(A.tickets,[1,5,2]),true);
assert.equal(hitStatus(A.tickets,null),null);
assert.equal(compositeOdds(['1-2-3','2-1-3'],{'1-2-3':4,'2-1-3':4}),2);
assert.equal(compositeOdds(['1-2-3','2-1-3'],{'1-2-3':4}),null);
assert.throws(()=>buildLaboqTickets([{pair:[1,1],thirdCandidates:[2]}]));
console.log('PASS: baseline 16, split A 13, outsider B 13, combined 24; strict ◎○ 1-2 exclusion; preserve rider sets; odds missing guarded; exact hit checks.');
