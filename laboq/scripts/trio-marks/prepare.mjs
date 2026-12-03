import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import {once} from 'node:events';
import {finished} from 'node:stream/promises';
import {buildHaruqTheory} from '../../lib/haruq-theory.ts';
import {trioCandidates, trioGroup} from '../../lib/trio-strategy.ts';
import {trioMarkFeatures} from '../../lib/trio-marks.ts';
import {dateFromId} from '../../lib/bank.ts';

const [payoutFile, oddsDirectory, destination, start = '2025-07-01', end = '2026-06-30'] = process.argv.slice(2);
const firstYear = Number(start.slice(0, 4)), lastYear = Number(end.slice(0, 4));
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
const stream = zlib.createGzip();
const target = fs.createWriteStream(destination);
stream.pipe(target);
const ids = new Set();
for (let year = firstYear; year <= lastYear; year++) {
  for await (const row of gzipRows(path.join(oddsDirectory, `odds_${year}.jsonl.gz`))) {
    const id = row.race_id, date = dateFromId(id);
    if (date < start || date > end) continue;
    if (ids.has(id)) throw Error(`オッズ重複 ${id}`);
    ids.add(id);
    bump(year + '/odds');
    if (!days.has(date)) days.set(date, new Map(read(`${root}/days/${date}.json`).map(r => [r.id, r])));
    const race = days.get(date).get(id);
    if (!race?.entries?.length) { bump(year + '/card_missing'); continue; }
    const result = payouts.get(id);
    if (!result) { bump(year + '/payout_missing'); continue; }
    const [win, paid] = result;
    const odds = Object.fromEntries(Object.entries(row.odds['3連複'] ?? {}).map(([key, value]) => [key.replaceAll('=', '-'), value]));
    if (Math.round(100 * (odds[win] ?? 0)) !== paid) { bump(year + '/payout_mismatch'); continue; }
    const group = trioGroup(race.entries);
    if (group.endsWith('/unknown')) { bump(year + '/class_unknown'); continue; }
    const inputs = race.entries.map(entry => {
      const rider = entry.id ?? riders.get(entry.key);
      if (rider === undefined) return {entry, history: [], matched: false};
      if (!histories.has(rider)) histories.set(rider, read(`${root}/riders/${rider}.json`));
      return {entry: {...entry, id: rider}, history: histories.get(rider), matched: true};
    });
    const theory = buildHaruqTheory(inputs, race, catalog.tracks, catalog.types);
    const rows = trioMarkFeatures(race.entries, theory.axes);
    if (!rows.length) { bump(year + '/no_marks'); continue; }
    if (rows.length !== Object.keys(odds).length || !rows.every(r => Number.isFinite(odds[r.key]) && odds[r.key] >= 1)) {
      bump(year + '/market_incomplete'); continue;
    }
    const fixed = trioCandidates(race.entries, theory.axes);
    const axes = theory.axes.map(a => [a.id, Object.fromEntries(a.rows.filter(r => r.available && r.starts > 0 && /^[◎○▲△]$/.test(r.mark))
      .map(r => [r.entry.car, r.mark]))]);
    const encoded = {id, date, group, track: race.track, win, paid, axes,
      fixed: Object.fromEntries(fixed.map(f => [f.form.id, f.keys])),
      rows: rows.map(r => [r.key, odds[r.key], r.structure, r.features])};
    bump(year + '/matched');
    if (!stream.write(JSON.stringify(encoded) + '\n')) await once(stream, 'drain');
  }
}
stream.end();
await finished(target);
console.log(JSON.stringify(counts, null, 2));
