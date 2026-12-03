import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import {buildHaruqTheory, HARUQ_THEORY_ORIGIN} from '../../lib/haruq-theory.ts';
import {TRIO_FORMS, TRIO_RULE, priceTrio, trioCandidates, trioGroup, trioMarketRisk, trioOffers} from '../../lib/trio-strategy.ts';
import {dateFromId} from '../../lib/bank.ts';

const [payoutFile, oddsDirectory, outputDirectory] = process.argv.slice(2);
const root = 'public/data';
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const catalog = read(root + '/catalog.json');
const riders = new Map(catalog.riders.map(r => [r.rider_key, r.id]));
const days = new Map(), histories = new Map(), payouts = new Map();
const counts = {};
const bump = key => { counts[key] = (counts[key] ?? 0) + 1; };
async function* gzipRows(file) {
  for await (const line of readline.createInterface({
    input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity,
  })) yield JSON.parse(line);
}
for await (const [id, ...payout] of gzipRows(payoutFile)) payouts.set(id, payout);
const book = (source, kind) => ({
  status: 'available',
  quotes: Object.fromEntries(Object.entries(source ?? {}).map(([key, value]) =>
    [key.replaceAll('=', '-'), {low: value, high: value}])),
  kind,
});
const cells = {}, controlCells = {};
const samples = [];
const ids = new Set();
for (const year of [2025, 2026]) {
  for await (const row of gzipRows(path.join(oddsDirectory, `odds_${year}.jsonl.gz`))) {
    const id = row.race_id, date = dateFromId(id);
    if (date < TRIO_RULE.trainingStart || date > TRIO_RULE.validationEnd) continue;
    if (ids.has(id)) throw Error(`オッズ重複 ${id}`);
    ids.add(id);
    bump(year + '/odds');
    if (!days.has(date)) days.set(date, new Map(read(`${root}/days/${date}.json`).map(r => [r.id, r])));
    const race = days.get(date).get(id);
    if (!race?.entries?.length) { bump(year + '/card_missing'); continue; }
    const result = payouts.get(id);
    if (!result) { bump(year + '/payout_missing'); continue; }
    const [trioWin, trioPaid, trifectaWin, trifectaPaid] = result;
    const trio = book(row.odds['3連複'], 'trio'), trifecta = book(row.odds['3連単'], 'trifecta');
    const cars = race.entries.filter(e => !e.absent).map(e => e.car);
    const risk = trioMarketRisk(cars, trifecta);
    if (!risk || Object.keys(trio.quotes).length !== cars.length * (cars.length - 1) * (cars.length - 2) / 6) {
      bump(year + '/market_incomplete');
      continue;
    }
    if (Math.round(100 * (trio.quotes[trioWin]?.low ?? 0)) !== trioPaid ||
        Math.round(100 * (trifecta.quotes[trifectaWin]?.low ?? 0)) !== trifectaPaid) {
      bump(year + '/payout_price_mismatch');
      continue;
    }
    const group = trioGroup(race.entries);
    if (group.endsWith('/unknown')) { bump(year + '/class_unknown'); continue; }
    bump(year + '/matched');
    const inputs = race.entries.map(entry => {
      const rider = entry.id ?? riders.get(entry.key);
      if (rider === undefined) return {entry, history: [], matched: false};
      if (!histories.has(rider)) histories.set(rider, read(`${root}/riders/${rider}.json`));
      return {entry: {...entry, id: rider}, history: histories.get(rider), matched: true};
    });
    const theory = buildHaruqTheory(inputs, race, catalog.tracks, catalog.types);
    const candidates = trioCandidates(race.entries, theory.axes);
    if (!candidates.length) bump(year + '/no_forms');
    const [first, second] = trifectaWin.split('-').slice(0, 2);
    const pairHit = [first, second].sort().join('-') === risk.pair;
    samples.push({id, date, risk, trioWin, trioPaid, pairHit,
      forms: candidates.flatMap(candidate => {
        const priced = priceTrio(candidate, trio, group);
        if (!priced) return [];
        if (date <= TRIO_RULE.trainingEnd) {
          for (const target of risk.dangerous ? [controlCells] : [cells, controlCells]) {
            const cell = target[priced.cellKey] ??= {races: 0, hits: 0};
            cell.races++;
            cell.hits += Number(candidate.keys.includes(trioWin));
          }
        }
        return [{priced, group}];
      })});
  }
}

function blank() { return {races: 0, hits: 0, stake: 0, paid: 0, maxPaid: 0, points: 0, split: 0, expectedHits: 0, forecasts: 0}; }
function finish(s) {
  return {...s, hitRate: s.races ? s.hits / s.races : null, breakEven: s.races ? s.split / s.races : null,
    expectedHitRate: s.forecasts ? s.expectedHits / s.forecasts : null, profit: s.paid - s.stake, roi: s.stake ? s.paid / s.stake : null,
    roiExMax: s.stake ? (s.paid - s.maxPaid) / s.stake : null};
}
function settle(s, offer, row, expectedHit = null) {
  const won = offer.tickets.find(t => t.key === row.trioWin);
  const paid = won ? row.trioPaid * won.unit / 100 : 0;
  s.races++; s.hits += Number(!!won); s.stake += 100 * TRIO_RULE.units;
  s.paid += paid; s.maxPaid = Math.max(s.maxPaid, paid);
  s.points += offer.tickets.length; s.split += offer.practicalBreakEven; if (expectedHit !== null) { s.forecasts++; s.expectedHits += expectedHit; }
}
const monthly = {}, totals = {filter: blank(), control: blank(), vetoOnly: blank(), excluded: blank()};
const danger = {danger: {races: 0, pairHits: 0}, other: {races: 0, pairHits: 0}};
const forms = Object.fromEntries(TRIO_FORMS.map(form => [form.id, {danger: blank(), other: blank()}]));
const selection = [];
const ideal = {filter: blank(), control: blank()};
function settleIdeal(total, row, table) {
  // Sensitivity check with perfectly balanced payouts and no 100-yen rounding.
  const eligible = row.forms.flatMap(({priced}) => {
    const cell = table[priced.cellKey];
    if (!cell || cell.races < TRIO_RULE.minSamples) return [];
    const rate = cell.hits / cell.races;
    return rate > priced.breakEven + 1e-12 ? [{priced, rate, edge: rate - priced.breakEven}] : [];
  }).sort((a, b) => b.edge - a.edge);
  const best = eligible[0];
  if (!best) return;
  const {priced, rate} = best;
  const won = priced.tickets.find(t => t.key === row.trioWin);
  const paid = won ? 1000 * (row.trioPaid / 100) / (priced.breakEven * won.odds) : 0;
  total.races++; total.hits += Number(!!won); total.stake += 1000;
  total.paid += paid; total.maxPaid = Math.max(total.maxPaid, paid);
  total.points += priced.tickets.length; total.split += priced.breakEven;
  total.forecasts++; total.expectedHits += rate;
}
for (const row of samples) {
  if (row.date <= TRIO_RULE.trainingEnd) continue;
  if (!row.risk.dangerous) settleIdeal(ideal.filter, row, cells);
  settleIdeal(ideal.control, row, controlCells);
  const bucket = row.risk.dangerous ? 'danger' : 'other';
  danger[bucket].races++; danger[bucket].pairHits += Number(row.pairHit);
  const month = row.date.slice(0, 7);
  monthly[month] ??= {filter: blank(), control: blank(), vetoOnly: blank(), excluded: blank()};
  for (const form of row.forms) settle(forms[form.priced.candidate.form.id][bucket], form.priced, row);
  const candidates = row.forms.map(form => form.priced.candidate);
  const market = {quotes: Object.fromEntries(row.forms.flatMap(form => form.priced.tickets.map(t => [t.key, {low: t.odds, high: t.odds}])))};
  const group = row.forms[0]?.group ?? '';
  const filtered = row.risk.dangerous ? null : trioOffers(candidates, market, group, cells).best;
  const control = trioOffers(candidates, market, group, controlCells).best;
  for (const [key, offer] of [['filter', filtered], ['control', control], ['vetoOnly', row.risk.dangerous ? null : control], ['excluded', row.risk.dangerous ? control : null]]) {
    if (!offer) continue;
    settle(totals[key], offer.priced, row, offer.hitRate); settle(monthly[month][key], offer.priced, row, offer.hitRate);
    selection.push({id: row.id, date: row.date, policy: key, form: offer.candidate.form.id,
      historicalRate: offer.hitRate, breakEven: offer.priced.practicalBreakEven, tickets: offer.priced.tickets,
      winningKey: row.trioWin, payoutYen: row.trioPaid});
  }
}
const enabled = totals.filter.races >= TRIO_RULE.minSamples && finish(totals.filter).roiExMax > 1;
const result = {origin: HARUQ_THEORY_ORIGIN, historicalOdds: 'final', enabled, counts, danger,
  calibrationCells: Object.keys(cells).length, qualifiedCells: Object.values(cells).filter(c => c.races >= TRIO_RULE.minSamples).length,
  totals: Object.fromEntries(Object.entries(totals).map(([k, s]) => [k, finish(s)])),
  monthly: Object.fromEntries(Object.entries(monthly).sort().map(([m, rows]) => [m, Object.fromEntries(Object.entries(rows).map(([k, s]) => [k, finish(s)]))])),
  idealAllocation: Object.fromEntries(Object.entries(ideal).map(([k, s]) => [k, finish(s)])),
  forms: Object.fromEntries(Object.entries(forms).map(([k, rows]) => [k, Object.fromEntries(Object.entries(rows).map(([name, s]) => [name, finish(s)]))])),
};
fs.mkdirSync(outputDirectory, {recursive: true});
fs.writeFileSync(path.join(outputDirectory, 'summary.json'), JSON.stringify(result, null, 2) + '\n');
fs.writeFileSync(path.join(outputDirectory, 'calibration.json'), JSON.stringify({enabled, cells}) + '\n');
fs.writeFileSync(path.join(outputDirectory, 'validation-ledger.jsonl.gz'), zlib.gzipSync(selection.map(r => JSON.stringify(r)).join('\n') + '\n'));
console.log(JSON.stringify(result, null, 2));
