import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {parseEntries} from '../lib/bank.ts';
import {parseSevenMarkets, parseSevenResult, settleVehicleTickets} from '../lib/seven-markets.ts';
import {liveTrioPriceAvailable, priceTrio, trioCandidates, trioMarketRisk, trioOffers} from '../lib/trio-strategy.ts';

const field = Array.from({length: 7}, (_, i) => ({car: i + 1, absent: false, class: 'A1'}));
const axis = cars => ({
  rows: cars.map((car, i) => ({entry: {car}, mark: ['◎', '○', '▲', '△'][i], available: true, starts: 10})),
});
const quotes = odds => ({status: 'available', quotes: Object.fromEntries(Object.entries(odds).map(([k, low]) => [k, {low, high: low}]))});

test('trio forms use unordered distinct marks and leave ties at the boundary open', () => {
  const candidates = trioCandidates(field, [axis([3, 1, 2, 5]), axis([3, 1, 2, 4]), axis([3, 1, 2, 5])]);
  assert.deepEqual(candidates.find(c => c.form.id === 'core3').keys, ['1-2-3']);
  assert.deepEqual(candidates.find(c => c.form.id === 'double4').keys, ['1-2-3', '1-3-5']);
  assert.equal(candidates.find(c => c.form.id === 'single5').keys.length, 6);
  assert(candidates.every(c => c.keys.every(k => !k.includes('6') && !k.includes('7'))));
  const tied = trioCandidates(field, [axis([3, 1, 2, 5]), axis([3, 1, 2, 4])]);
  assert(!tied.some(c => c.form.id === 'box4' || c.form.id === 'double4'));
  assert(tied.some(c => c.form.id === 'double5'));
});

test('the first two places are combined in either direction and third-place spread is conditional', () => {
  const cars = field.map(e => e.car), odds = {};
  for (const a of cars) for (const b of cars) for (const c of cars) {
    if (new Set([a, b, c]).size === 3) odds[[a, b, c].join('-')] = [a, b].includes(1) && [a, b].includes(2) ? 8 : 400;
  }
  const spread = trioMarketRisk(cars, quotes(odds));
  assert.equal(spread.pair, '1-2');
  assert(Math.abs(spread.thirdEffective - 5) < 1e-12);
  assert.equal(spread.dangerous, true);
  odds['1-2-3'] = 1.1; odds['2-1-3'] = 1.1;
  const concentrated = trioMarketRisk(cars, quotes(odds));
  assert.equal(concentrated.dangerous, false);
  delete odds['1-2-3'];
  assert.equal(trioMarketRisk(cars, quotes(odds)), null);
});

test('empirical hit rate has to strictly clear both break-even rates on 100+ observations', () => {
  const candidate = trioCandidates(field, [axis([3, 1, 2, 5])]).find(c => c.form.id === 'double4');
  const market = quotes({'1-2-3': 6, '1-3-5': 10});
  const priced = priceTrio(candidate, market, '7/A12');
  assert.equal(priced.synthetic, 3.75);
  assert.equal(priced.practicalBreakEven, 1000 / 3600);
  assert.deepEqual(priced.tickets.map(t => t.unit), [600, 400]);
  for (const cell of [{races: 99, hits: 60}, {races: 100, hits: 27}, {races: 108, hits: 30}]) {
    assert.equal(trioOffers([candidate], market, '7/A12', {[priced.cellKey]: cell}).best, null);
  }
  assert(trioOffers([candidate], market, '7/A12', {[priced.cellKey]: {races: 100, hits: 28}}).best);
});

test('only verified pre-deadline price snapshots are eligible', () => {
  const now = Date.parse('2026-11-09T13:00:45+09:00');
  const market = {status: 'available', phase: 'pre_race', fetchedAt: '2026-11-09T13:00:42+09:00', observedAt: '2026-11-09T13:00:00+09:00'};
  const book = {deadline: '2026-11-09T13:01:00+09:00', markets: {trifecta: market, trio: market}};
  assert(liveTrioPriceAvailable(book, now));
  assert(!liveTrioPriceAvailable(book, Date.parse(book.deadline)));
  assert(!liveTrioPriceAvailable({...book, markets: {...book.markets, trio: {...market, phase: 'final'}}}, now));
  assert(!liveTrioPriceAvailable({...book, markets: {...book.markets, trio: {...market, observedAt: null}}}, now));
});

test('official nine-rider archive produces a complete risk and verifies a trio payout', () => {
  const html = zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/v9-nine-car.html.gz', import.meta.url))).toString();
  const race = {id: '2820260104020008', date: '2026-01-05', track: '立川競輪', no: 8, day: 2};
  const entries = parseEntries(html, race.id);
  const book = parseSevenMarkets(html, race, entries, 'fixture');
  const result = parseSevenResult(html, race.id, entries, 'fixture');
  const candidate = trioCandidates(entries, [axis([5, 1, 6, 2])])[0];
  const priced = priceTrio(candidate, book.markets.trio, '9/S');
  assert(trioMarketRisk(entries.map(e => e.car), book.markets.trifecta));
  assert(!liveTrioPriceAvailable(book, Date.now()));
  assert.deepEqual(candidate.keys, ['1-5-6']);
  assert.equal(settleVehicleTickets(priced.tickets, result, race.id).paid, 47800);
});
