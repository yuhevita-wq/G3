import assert from 'node:assert/strict';
import test from 'node:test';
import {predictLearnedRace} from '../lib/laboq-ml/predict.ts';

const sampleDate = '2026-10-31';
const race = {date: sampleDate, lines: [[2, 1], [3, 4, 5], [7, 6]]};
const records = Array.from({length: 7}, (_, index) => ({
  entry: {car: index + 1, class: 'S1', term: 100},
  history: [
    ['2026-10-20', 0, 0, 1, 'F1', 'S1', 1, 0, 0, (index % 5) + 1],
    ['2026-06-20', 0, 0, 1, 'F1', 'S2', 1, 0, 0, (index % 3) + 1],
  ],
}));

test('produces coherent probabilities for the five markets and three positions', () => {
  const result = predictLearnedRace(race, records);
  assert.equal(result.lineAvailable, true);
  for (const [market, rows] of Object.entries(result.tickets)) {
    const sum = rows.reduce((total, row) => total + row.probability, 0);
    assert.ok(Math.abs(sum - (market === 'wide' ? 3 : 1)) < 1e-12, market);
    assert.ok(rows.every(row => row.probability > 0 && row.probability < 1), market);
  }
  for (let place = 0; place < 3; place++) {
    assert.ok(Math.abs(result.riders.reduce((sum, rider) => sum + rider.places[place], 0) - 1) < 1e-12);
  }
});

test('does not use same-day or future results and excludes in-sample display', () => {
  const edited = records.map(row => ({...row, history: [...row.history,
    [sampleDate, 0, 0, 1, 'F1', 'S1', 1, 0, 0, 1],
    ['2026-11-01', 0, 0, 1, 'F1', 'S1', 1, 0, 0, 1],
  ]}));
  assert.deepEqual(predictLearnedRace(race, records), predictLearnedRace(race, edited));
  assert.equal(predictLearnedRace({...race, date: '2026-06-30'}, records), null);
});
