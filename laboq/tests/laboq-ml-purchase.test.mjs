import assert from 'node:assert/strict';
import test from 'node:test';
import {learnedPurchase, purchaseBookMatches, purchaseSnapshot} from '../lib/laboq-ml/purchase.ts';

const deadline = '2026-11-27T20:00:00+09:00';
const valid = {
  status: 'available', phase: 'pre_race', observedAt: '2026-11-27T19:55:00+09:00',
  fetchedAt: '2026-11-27T19:55:24+09:00', expected: 2,
  quotes: {'1-2': {low: 15, high: 15}, '2-1': {low: 3, high: 3}},
};

test('accepts the training window and rejects final, missing, older or later quotes', () => {
  assert.ok(purchaseSnapshot(valid, deadline));
  assert.ok(purchaseSnapshot({...valid, observedAt: '2026-11-27T19:53:00+09:00'}, deadline));
  for (const override of [
    {phase: 'final'}, {status: 'partial'}, {observedAt: null}, {observedAt: '2026-11-27T19:52:00+09:00'},
    {observedAt: '2026-11-27T19:56:00+09:00'}, {fetchedAt: deadline}, {expected: 3},
  ]) assert.equal(purchaseSnapshot({...valid, ...override}, deadline), null);
});

test('applies the GitHub coefficients, threshold and ticket cap', () => {
  const snapshot = purchaseSnapshot(valid, deadline);
  const plan = learnedPurchase('exacta', snapshot, [{key: '1-2', probability: .2}, {key: '2-1', probability: .3}]);
  assert.deepEqual(plan.tickets.map(row => row.key), ['1-2']);
  const expected = 15 / (1 + Math.exp(-(-.27488505036796 + .1375977837767184 * Math.log(.2 / .8)
    - .5853517625729603 * Math.log(14) - .07889256415972416 * Math.log(15) ** 2)));
  assert.ok(Math.abs(plan.best.expectedReturn - expected) < 1e-12);
  assert.equal(learnedPurchase('exacta', snapshot, [{key: '1-2', probability: .2}]), null);
});

test('binds an odds book to the race and active rider identities', () => {
  const entries = [{car: 1, key: 'a'}, {car: 2, key: 'b'}];
  const book = {raceId: 'race', entries};
  assert.equal(purchaseBookMatches(book, 'race', [...entries].reverse()), true);
  assert.equal(purchaseBookMatches(book, 'other', entries), false);
  assert.equal(purchaseBookMatches(book, 'race', [{car: 1, key: 'c'}, entries[1]]), false);
});
