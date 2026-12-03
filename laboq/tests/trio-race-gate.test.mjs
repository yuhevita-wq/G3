import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {rankTrioWithLine, trioLineFeatures, trioRaceGatePasses, trioRacePrice, trioRaceReturn,
  TRIO_RACE_POLICY} from '../lib/trio-race-gate.ts';

test('lineup scoring requires the complete active field and ignores odds when ranking', () => {
  const cars = [1, 2, 3, 4, 5];
  const lines = [[1, 2, 3], [4], [5]];
  const features = trioLineFeatures(lines, cars);
  assert.deepEqual(features([1, 2, 4]), {topology: 2, frontPair: 1, solo: 1});
  assert.deepEqual(features([2, 3, 4]), {topology: 2, frontPair: 0, solo: 1});
  assert.equal(trioLineFeatures([[1, 2, 3], [4]], cars), null);
  assert.equal(trioLineFeatures([[1, 2, 3], [4, 4]], cars), null);

  const tickets = [
    {key: '1-2-4', cars: [1, 2, 4], p: 0.4, odds: 1.2},
    {key: '1-2-3', cars: [1, 2, 3], p: 0.3, odds: 200},
    {key: '1-4-5', cars: [1, 4, 5], p: 0.3, odds: 3},
  ];
  const ranked = rankTrioWithLine(tickets, lines, cars);
  assert.deepEqual(ranked.map(row => row.key), ['1-2-3', '1-2-4', '1-4-5']);
  assert.deepEqual(ranked.map(row => row.p), rankTrioWithLine(tickets.map(row => ({...row, odds: null})),
    lines, cars).map(row => row.p));
  assert.ok(Math.abs(ranked.reduce((sum, row) => sum + row.p, 0) - 1) < 1e-12);
});

test('the entire three-ticket portfolio sets the price band', () => {
  assert.deepEqual(trioRacePrice('7/S', [6, 6, 6]), {synthetic: 2, band: 1, key: '7/S/1'});
  assert.equal(trioRacePrice('7/S', [6, 6, null]), null);
  assert.equal(trioRacePrice('7/S', [6, 6]), null);
});

test('both time periods must meet the minimum and stay profitable after the largest payout', () => {
  const good = {races: 100, paid: 32_000, maxPaid: 1_500};
  const concentrated = {...good, maxPaid: 2_000};
  assert.equal(trioRaceReturn(concentrated, true), 1);
  assert.equal(trioRaceGatePasses({discovery: good, validation: good}), true);
  assert.equal(trioRaceGatePasses({discovery: good, validation: concentrated}), false);
  assert.equal(trioRaceGatePasses({discovery: {...good, races: 99}, validation: good}), false);
  assert.equal(trioRaceGatePasses(undefined), false);
});

test('the published policy and approved cells agree with the live decision rule', () => {
  const study = JSON.parse(readFileSync(new URL('../public/research/trio-race-gate/summary.json', import.meta.url)));
  assert.deepEqual(study.policy, TRIO_RACE_POLICY);
  assert.deepEqual(Object.keys(study.cells).filter(key => trioRaceGatePasses(study.cells[key])), study.approved);
});
