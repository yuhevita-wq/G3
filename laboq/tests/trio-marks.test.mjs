import assert from 'node:assert/strict';
import {test} from 'node:test';
import {TRIO_MARK_FEATURES, scoreTrioMarks, selectTrioMarks, trioMarkFeatures} from '../lib/trio-marks.ts';

const entries = [4, 3, 1, 2, 5].map(car => ({car, absent: car === 5}));
const axis = (id, pairs) => ({id, rows: pairs.map(([car, mark]) => ({entry: {car}, mark, available: true, starts: 3}))});
const axes = [axis('type', [[1, '◎'], [2, '○'], [3, '▲'], [4, '—']]), axis('role', [[1, '○'], [4, '◎']])];
const index = feature => TRIO_MARK_FEATURES.indexOf(feature);

test('unordered tickets include unmarked riders and distinguish unavailable marks', () => {
  const rows = trioMarkFeatures(entries, axes);
  assert.deepEqual(rows.map(row => row.key), ['1-2-3', '1-2-4', '1-3-4', '2-3-4']);
  const place = rows[0], other = rows[1];
  assert.equal(place.features[index('type/◎○＋▲△')], 1);
  assert.equal(other.features[index('type/◎○＋無印')], 1);
  assert.equal(other.features[index('type/無')], 1);
  assert.equal(other.features[index('role/欠')], 1);
  assert.equal(place.structure, '上位2・相手1・無印0');
  assert.deepEqual(trioMarkFeatures(entries, []), []);
});

test('odds do not change the ranking or normalized mark probabilities', () => {
  const rows = trioMarkFeatures(entries, axes);
  const weights = TRIO_MARK_FEATURES.map(name => Number(name === 'type/◎○＋▲△'));
  const unpriced = scoreTrioMarks(rows, {weights});
  const priced = scoreTrioMarks(rows, {weights}, {'1-2-3': {low: 2, high: 2}, '1-2-4': {low: 12, high: 12}});
  assert.deepEqual(priced.map(row => [row.key, row.rank, row.p]), unpriced.map(row => [row.key, row.rank, row.p]));
  assert.ok(Math.abs(priced.reduce((sum, row) => sum + row.p, 0) - 1) < 1e-12);
  assert.deepEqual(selectTrioMarks(priced).map(row => row.key), ['1-2-4']);
});

test('price selection caps points and discards candidates outside the mark ranks', () => {
  const scored = [1, 2, 3, 4, 8, 9].map(rank => ({key: String(rank), rank, value: rank === 1 ? 1.09 : 1 + rank / 10}));
  assert.deepEqual(selectTrioMarks(scored).map(row => row.rank), [8, 4, 3]);
  assert.deepEqual(selectTrioMarks(scored, 1).map(row => row.rank), [8]);
});
