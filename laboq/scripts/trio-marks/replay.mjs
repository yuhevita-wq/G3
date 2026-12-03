import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import {once} from 'node:events';
import {finished} from 'node:stream/promises';
import {TRIO_MARK_FEATURES, TRIO_MARK_POLICY, scoreTrioMarks, selectTrioMarks} from '../../lib/trio-marks.ts';

const [data, modelFile, coverageFile, out] = process.argv.slice(2);
const model = JSON.parse(fs.readFileSync(modelFile, 'utf8'));
const coverage = JSON.parse(fs.readFileSync(coverageFile, 'utf8'));
fs.mkdirSync(out, {recursive: true});
const results = {}, metrics = {}, structures = {}, signals = {}, priceBands = {};
const examples = {wins: [], misses: []};
const policyNames = ['mark1', 'mark3', 'market3', 'fixedTwoAxis3', 'fixedBox4', 'price1', 'price3'];
const phaseStats = () => Object.fromEntries(policyNames.map(name => [name, blank()]));
const dates = {}, groups = {training: {}, selection: {}, holdout: {}};
const ledger = zlib.createGzip();
const ledgerFile = fs.createWriteStream(path.join(out, 'ticket-ledger.jsonl.gz'));
ledger.pipe(ledgerFile);

function blank() { return {races: 0, tickets: 0, hits: 0, paid: 0, max: 0, stake: 0, profit: 0}; }
function settled(stat, bets, race) {
  if (!bets.length) return;
  const payout = bets.includes(race.win) ? race.paid : 0;
  stat.races++; stat.tickets += bets.length; stat.hits += Number(payout > 0);
  stat.paid += payout; stat.max = Math.max(stat.max, payout);
  stat.stake += bets.length * TRIO_MARK_POLICY.unit; stat.profit = stat.paid - stat.stake;
}
function report(stat) {
  return {...stat, hitRate: stat.races ? stat.hits / stat.races : null,
    roi: stat.stake ? stat.paid / stat.stake : null, roiExMax: stat.stake ? (stat.paid - stat.max) / stat.stake : null};
}
const keys = rows => rows.map(row => row.key);
for await (const line of readline.createInterface({input: fs.createReadStream(data).pipe(zlib.createGunzip()), crlfDelay: Infinity})) {
  const race = JSON.parse(line);
  const partition = race.date <= model.trainingEnd ? 'training' : race.date <= model.selectionEnd ? 'selection' : 'holdout';
  groups[partition][race.group] = (groups[partition][race.group] ?? 0) + 1;
  if (partition === 'training') continue;
  const quotes = Object.fromEntries(race.rows.map(([key, low]) => [key, {low, high: low}]));
  const features = race.rows.map(([key, , structure, features]) => ({key, cars: key.split('-').map(Number), structure, features}));
  const scored = scoreTrioMarks(features, model, quotes);
  const month = race.date.slice(0, 7);
  const holdout = race.date > model.selectionEnd;
  const half = !holdout ? 'selection' : month <= '2026-03' ? '2026Q1' : '2026Q2';
  const buckets = holdout ? ['holdout', half, month] : [half];
  const market = [...scored].sort((a, b) => a.odds - b.odds || a.key.localeCompare(b.key));
  const price = selectTrioMarks(scored);
  const bets = {
    mark1: keys(scored.slice(0, 1)),
    mark3: keys(scored.slice(0, 3)),
    market3: keys(market.slice(0, 3)),
    fixedTwoAxis3: race.fixed.double5 ?? [],
    fixedBox4: race.fixed.box4 ?? [],
    price1: keys(price.slice(0, 1)),
    price3: keys(price),
  };
  for (const bucket of buckets) {
    results[bucket] ??= phaseStats();
    for (const name of policyNames) settled(results[bucket][name], bets[name], race);
  }

  const day = dates[race.date] ??= {priceStake: 0, pricePaid: 0, markHit: 0, fixedHit: 0, common: 0};
  if (holdout) {
    day.priceStake += bets.price3.length * TRIO_MARK_POLICY.unit;
    day.pricePaid += bets.price3.includes(race.win) ? race.paid : 0;
    if (bets.fixedTwoAxis3.length === 3) {
      day.common++;
      day.markHit += Number(bets.mark3.includes(race.win));
      day.fixedHit += Number(bets.fixedTwoAxis3.includes(race.win));
      for (const [name, tickets] of [['commonMark3', bets.mark3], ['commonFixed3', bets.fixedTwoAxis3]]) {
        settled(results.holdout[name] ??= blank(), tickets, race);
      }
    }
  }

  for (const [name, candidate] of Object.entries(model.models)) {
    const alternative = name === model.primary ? scored : scoreTrioMarks(features, candidate, quotes);
    const winner = alternative.find(row => row.key === race.win);
    for (const bucket of buckets) {
      const metric = (metrics[bucket] ??= {})[name] ??= {races: 0, loss: 0, top1: 0, top3: 0, top8: 0, top8Points: 0};
      metric.races++; metric.loss -= Math.log(winner.p);
      metric.top1 += Number(alternative[0].key === race.win);
      metric.top3 += Number(alternative.slice(0, 3).some(row => row.key === race.win));
      metric.top8 += Number(winner.rank <= TRIO_MARK_POLICY.rankLimit);
      metric.top8Points += alternative.filter(row => row.rank <= TRIO_MARK_POLICY.rankLimit).length;
    }
  }

  if (!holdout) continue;
  for (const row of scored) {
    const isHit = row.key === race.win;
    const s = structures[row.structure] ??= {tickets: 0, hits: 0, paid: 0, mark3: blank(), price3: blank()};
    s.tickets++; s.hits += Number(isHit); s.paid += isHit ? race.paid : 0;
    if (bets.mark3.includes(row.key)) settled(s.mark3, [row.key], race);
    if (bets.price3.includes(row.key)) {
      settled(s.price3, [row.key], race);
      const band = row.odds < 5 ? '1–5' : row.odds < 15 ? '5–15' : row.odds < 30 ? '15–30' : row.odds < 60 ? '30–60' : '60+';
      const priceStat = priceBands[band] ??= {raw: blank(), probability: 0};
      settled(priceStat.raw, [row.key], race); priceStat.probability += row.p;
    }
    for (const [i, name] of TRIO_MARK_FEATURES.entries()) {
      const value = row.features[i];
      if (i < 30 || !value) continue;
      const sig = signals[name] ??= {tickets: 0, hits: 0, paid: 0};
      sig.tickets++; sig.hits += Number(isHit); sig.paid += isHit ? race.paid : 0;
    }
  }
  const describe = row => ({key: row.key, rank: row.rank, probability: row.p, odds: row.odds, value: row.value, structure: row.structure});
  if (price.length > 0) {
    const hit = price.some(row => row.key === race.win);
    const sample = hit ? examples.wins : examples.misses;
    if (sample.length < 100) {
      sample.push({id: race.id, date: race.date, track: race.track, group: race.group, axes: race.axes, winner: race.win,
        payoutYen: race.paid, fixed: race.fixed.double5 ?? [], markTop: scored.slice(0, 3).map(describe), selected: price.map(describe)});
    }
  }
  const row = {id: race.id, date: race.date, group: race.group, win: race.win, paid: race.paid,
    ranked: scored.slice(0, 8).map(describe), priced: price.map(describe), bets};
  if (!ledger.write(JSON.stringify(row) + '\n')) await once(ledger, 'drain');
}
ledger.end();
await finished(ledgerFile);

const primary = results.holdout.price3;
const evidence = [primary, results['2026Q1'].price3, results['2026Q2'].price3].map(report);
const enabled = evidence.every(row => row.races >= 100 && row.roiExMax > 1);
const summary = {
  coverage, groups, trainingRaces: model.trainingRaces, selectionRaces: model.selectionRaces, primary: model.primary,
  featureCoefficients: Object.fromEntries(TRIO_MARK_FEATURES.slice(0, model.weights.length).map((name, i) => [name, model.weights[i]])),
  odds: 'final', enabled,
  results: Object.fromEntries(Object.entries(results).map(([bucket, stats]) => [bucket, Object.fromEntries(Object.entries(stats).map(([name, stat]) => [name, report(stat)]))])),
  metrics: Object.fromEntries(Object.entries(metrics).map(([bucket, rows]) => [bucket, Object.fromEntries(Object.entries(rows).map(([name, r]) =>
    [name, {races: r.races, logLoss: r.loss / r.races, top1: r.top1 / r.races, top3: r.top3 / r.races, top8: r.top8 / r.races, top8Points: r.top8Points / r.races}]))])),
  structures: Object.fromEntries(Object.entries(structures).map(([name, s]) =>
    [name, {...s, ticketHitRate: s.hits / s.tickets, roi: s.paid / (s.tickets * 100), mark3: report(s.mark3), price3: report(s.price3)}])),
  signals, priceBands: Object.fromEntries(Object.entries(priceBands).map(([name, s]) =>
    [name, {...report(s.raw), projectedTicketHitRate: s.probability / s.raw.tickets}])),
  daily: dates,
};
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'model.json'), JSON.stringify({trainingEnd: model.trainingEnd, selectionEnd: model.selectionEnd,
  evaluationEnd: model.evaluationEnd, primary: model.primary, enabled, weights: model.weights,
  observedFields: [...new Set(Object.keys(groups.training).filter(group => groups.holdout[group])
    .map(group => Number(group.split('/')[0])))].sort((a, b) => a - b)}) + '\n');
fs.writeFileSync(path.join(out, 'examples.json'), JSON.stringify(examples) + '\n');
console.log(JSON.stringify({coverage, enabled, metrics: summary.metrics, results: summary.results.holdout, priceBands: summary.priceBands}, null, 2));
