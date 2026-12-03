// Run from the Site root with the output of prepare.mjs and full 2026 trifecta odds.
import fs from 'node:fs';
import readline from 'node:readline';
import zlib from 'node:zlib';
import {TRIO_RACE_POLICY as policy, rankTrioWithLine, trioRaceGatePasses, trioRacePeriodPasses, trioRacePrice} from '../../lib/trio-race-gate.ts';
import {scoreTrioMarks} from '../../lib/trio-marks.ts';
import {trioMarketRisk} from '../../lib/trio-strategy.ts';

const [samplesFile, oddsFile, destination] = process.argv.slice(2);
async function* rows(file) {
  const stream = fs.createReadStream(file).pipe(zlib.createGunzip());
  for await (const line of readline.createInterface({input: stream, crlfDelay: Infinity})) yield JSON.parse(line);
}

const races = new Map();
const days = new Map();
const model = JSON.parse(fs.readFileSync('public/research/trio-marks/model.json', 'utf8'));
function getCard(date, id) {
  if (!days.has(date)) {
    const day = JSON.parse(fs.readFileSync(`public/data/days/${date}.json`, 'utf8'));
    days.set(date, new Map(day.map(race => [race.id, race])));
  }
  const card = days.get(date).get(id);
  if (!card?.entries?.length) throw Error(`出走表が不足 ${id}`);
  return card;
}

for await (const race of rows(samplesFile)) {
  if (race.date >= policy.discoveryStart && race.date <= policy.validationEnd) {
    if (races.has(race.id)) throw Error(`レースIDが重複 ${race.id}`);
    races.set(race.id, race);
  }
}
const blank = () => ({races: 0, hits: 0, paid: 0, maxPaid: 0});
const split = () => ({discovery: blank(), validation: blank()});
const record = (stats, paid) => {
  stats.races++;
  stats.hits += Number(paid > 0);
  stats.paid += paid;
  stats.maxPaid = Math.max(stats.maxPaid, paid);
};

const cells = {};
const baseline = split();
const excluded = {noLine: 0, missingTrifecta: 0, dangerous: 0};
const eligible = [];
const seen = new Set();
for await (const source of rows(oddsFile)) {
  const race = races.get(source.race_id);
  if (!race) continue;
  if (seen.has(race.id)) throw Error(`オッズが重複 ${race.id}`);
  seen.add(race.id);
  const card = getCard(race.date, race.id);
  const cars = card.entries.filter(entry => !entry.absent).map(entry => entry.car);
  const features = race.rows.map(([key, , structure, features]) => ({
    key, cars: key.split('-').map(Number), structure, features,
  }));
  const trioQuotes = Object.fromEntries(race.rows.map(([key, low]) => [key, {low, high: low}]));
  const tickets = rankTrioWithLine(scoreTrioMarks(features, model, trioQuotes), card.lines, cars).slice(0, policy.points);
  if (!tickets.length) { excluded.noLine++; continue; }
  const quotes = Object.fromEntries(Object.entries(source.odds['3連単'] ?? {}).map(([key, low]) => [key, {low, high: low}]));
  const risk = trioMarketRisk(cars, {status: 'available', quotes});
  if (!risk) { excluded.missingTrifecta++; continue; }
  if (risk.dangerous) { excluded.dangerous++; continue; }

  const price = trioRacePrice(race.group, tickets.map(ticket => ticket.odds));
  if (!price) throw Error(`3連複の確定オッズが不足 ${race.id}`);
  const period = race.date <= policy.discoveryEnd ? 'discovery' : 'validation';
  const paid = tickets.some(ticket => ticket.key === race.win) ? race.paid : 0;
  record(baseline[period], paid);
  record((cells[price.key] ??= split())[period], paid);
  eligible.push({key: price.key, period, paid});
}
excluded.missingTrifecta += races.size - seen.size;

const discovered = Object.keys(cells).filter(key => trioRacePeriodPasses(cells[key].discovery)).sort();
const approved = discovered.filter(key => trioRaceGatePasses(cells[key]));
const forwarded = split();
for (const race of eligible) {
  if (discovered.includes(race.key)) record(forwarded[race.period], race.paid);
}
const summary = {policy, oddsPhase: 'final', baseline, excluded, discovered, forwarded, approved,
  cells: Object.fromEntries(Object.entries(cells).sort(([a], [b]) => a.localeCompare(b)))};
fs.writeFileSync(destination, JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({baseline, excluded, discovered, forwarded, approved,
  cells: Object.fromEntries(discovered.map(key => [key, cells[key]]))}, null, 2));
