import fs from 'node:fs';
import readline from 'node:readline';
import zlib from 'node:zlib';
import {scoreTrioMarks, selectTrioMarks} from '../../lib/trio-marks.ts';

// The 5–15 band and the unmarked-third observation were found in the
// first-half results. This is a diagnostic, separate from the main policy.
const [input, later, modelFile, output] = process.argv.slice(2);
const model = JSON.parse(fs.readFileSync(modelFile, 'utf8'));
const totals = {};
function add(bucket, policy, tickets, race) {
  const table = totals[bucket] ??= {};
  const stat = table[policy] ??= {universe: 0, races: 0, tickets: 0, hits: 0, paid: 0, max: 0};
  stat.universe++;
  if (!tickets.length) return;
  const hit = tickets.some(row => row.key === race.win);
  stat.races++; stat.tickets += tickets.length; stat.hits += Number(hit);
  if (hit) { stat.paid += race.paid; stat.max = Math.max(stat.max, race.paid); }
}
for (const data of [input, later]) {
  for await (const line of readline.createInterface({input: fs.createReadStream(data).pipe(zlib.createGunzip()), crlfDelay: Infinity})) {
    const race = JSON.parse(line);
    if (race.date <= model.trainingEnd) continue;
    const quotes = Object.fromEntries(race.rows.map(([key, low]) => [key, {low, high: low}]));
    const features = race.rows.map(([key, , structure, features]) => ({key, cars: key.split('-').map(Number), structure, features}));
    const scored = scoreTrioMarks(features, model, quotes);
    const selected = selectTrioMarks(scored);
    const month = race.date.slice(0, 7);
    const bucket = race.date <= model.selectionEnd ? '2025Q4' : month <= '2026-03' ? '2026Q1' : month <= '2026-06' ? '2026Q2' : '2026Summer';
    add(bucket, 'price3', selected, race);
    add(bucket, 'price5to15', selected.filter(row => row.odds >= 5 && row.odds < 15), race);
    add(bucket, 'unmarkedThird', scored.slice(0, 3).filter(row => row.structure === '上位2・相手0・無印1'), race);
  }
}
for (const table of Object.values(totals)) {
  for (const row of Object.values(table)) {
    row.roi = row.tickets ? row.paid / (row.tickets * 100) : null;
    row.roiExMax = row.tickets ? (row.paid - row.max) / (row.tickets * 100) : null;
  }
}
fs.writeFileSync(output, JSON.stringify(totals, null, 2) + '\n');
console.log(totals);
