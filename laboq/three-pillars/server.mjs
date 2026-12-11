import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { allRaceResults, daily, raceCard } from '../lib/live.ts';
import { dateFromId, validDate } from '../lib/bank.ts';
import { precloseInput, markets } from './live-input.mjs';
import { pillarIds, settleHistorical, settleLive, summarize } from './ledger.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const python = resolve(here, 'python');
const versions = {
  'market_formulas.py': 'ab0a2a5e8f1fdc814eb941dba8e7dc342ec87252',
  'three_pillars_inference.py': '5e12fbf7b2096294d096f066ffe91ced2c2e6c7b',
  'three_pillars_models.json': '82dc8574030a383443045087bb56aebefa78f76a',
  'keirin_data.py': '5c913667c1d15e5d63d75e17b7884472344e3be6',
};
for (const [file, expected] of Object.entries(versions)) {
  const content = await readFile(resolve(python, file));
  const digest = createHash('sha1').update('blob ' + content.length + '\0').update(content).digest('hex');
  if (digest !== expected) throw new Error('Frozen Git blob mismatch: ' + file);
}

const dir = resolve(process.env.LABOQ_STATE_DIR || resolve(here, 'state'));
await mkdir(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(resolve(dir, 'preclose.sqlite'));
db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
db.exec('CREATE TABLE IF NOT EXISTS preclose (id TEXT PRIMARY KEY, day TEXT NOT NULL, record TEXT NOT NULL)');
db.exec('CREATE INDEX IF NOT EXISTS preclose_day ON preclose(day)');
const getSnapshot = db.prepare('SELECT record FROM preclose WHERE id = ?');
const getDay = db.prepare('SELECT record FROM preclose WHERE day = ? ORDER BY id');
const insertSnapshot = db.prepare('INSERT INTO preclose(id, day, record) VALUES(?, ?, ?) ON CONFLICT(id) DO NOTHING');

function readSnapshot(id) {
  const row = getSnapshot.get(id);
  return row ? JSON.parse(row.record) : null;
}

function runPython(action, day, payload) {
  const env = { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' };
  if (action === 'preclose') delete env.KEIRIN_SEVEN_BET_PRIVATE_KEY_PEM;
  return new Promise((resolve, reject) => {
    const args = [python + '/bridge.py', action, ...(day ? [day] : [])];
    const child = execFile(process.env.LABOQ_PYTHON || 'python3.12', args, {
      cwd: python, env, timeout: 100_000, maxBuffer: 16 * 1024 * 1024,
    }, (error, stdout) => {
      if (error) return reject(new Error(action === 'historical'
        ? '競輪統合データの読み込みに失敗しました'
        : 'Python推論を実行できませんでした'));
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error('Python応答を読み取れませんでした')); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(payload ? JSON.stringify(payload) : undefined);
  });
}

const history = new Map();
function historical(day) {
  if (day < '2021-01-01' || day > '2026-10-31') return Promise.resolve([]);
  const cached = history.get(day);
  if (cached) return cached;
  const pending = runPython('historical', day).then((rows) => {
    if (!Array.isArray(rows)) throw new Error(rows.error || '過去データの形式が不正です');
    return rows;
  }).catch((error) => {
    history.delete(day);
    throw error;
  });
  history.set(day, pending);
  if (history.size > 4) history.delete(history.keys().next().value);
  return pending;
}

async function liveResult(id) {
  try {
    const value = await allRaceResults(id);
    return { status: value.status, value };
  } catch {
    return { status: 'failed' };
  }
}

const inProgress = new Map();
async function snapshot(id) {
  const saved = readSnapshot(id);
  if (saved) return saved;
  if (inProgress.has(id)) return inProgress.get(id);
  const pending = (async () => {
    const { input, source } = await precloseInput(id);
    const score = await runPython('preclose', null, input);
    if (score.error) throw new Error(score.error);
    const recordedAt = new Date().toISOString();
    if (Date.parse(recordedAt) >= Date.parse(input.features.race.deadline)) {
      throw new Error('保存前に締切を過ぎました');
    }
    const record = { input, source, score, recordedAt, assets: versions };
    insertSnapshot.run(id, input.features.race.race_date, JSON.stringify(record));
    return readSnapshot(id);
  })().finally(() => inProgress.delete(id));
  inProgress.set(id, pending);
  return pending;
}

function publicSnapshot(record) {
  if (!record) return null;
  return { score: record.score, recordedAt: record.recordedAt, source: record.source,
    deadline: record.input.features.race.deadline, start: record.input.features.race.start_time };
}

function snapshotCard(record) {
  const { race, entries, line } = record.input.features;
  return {
    id: record.input.race_id, date: race.race_date, track: race.track, type: race.race_type,
    grade: race.meeting_grade, no: race.race_no, lines: line,
    entries: entries.map((e) => ({
      car: e.car_no, name: e.player_name, class: e.class, pref: e.prefecture, term: e.term, score: e.score,
    })),
    url: record.source.cardUrl, source: '締切前に保存した出走表',
  };
}

async function liveLedger(day) {
  const records = getDay.all(day).map((row) => JSON.parse(row.record));
  const rows = [];
  for (let offset = 0; offset < records.length; offset += 5) {
    const batch = await Promise.all(records.slice(offset, offset + 5).map(async ({ score }) => {
      const result = await liveResult(score.race_id);
      return { score, result };
    }));
    rows.push(...batch);
  }
  return {
    totals: summarize(rows, (row, id) => settleLive(row.score, row.result.value, id)),
    fetchFailures: rows.filter((row) => row.result.status === 'failed').length,
    pending: rows.filter((row) => row.result.status === 'pending').length,
  };
}

const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pillars.css', ['pillars.css', 'text/css; charset=utf-8']],
  ['/laboq.css', ['../app/globals.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['../public/favicon.svg', 'image/svg+xml']],
]);
const assets = new Map();
for (const [url, [file, type]] of staticFiles) {
  const raw = await readFile(resolve(here, file));
  assets.set(url, { type, raw: url === '/laboq.css'
    ? raw.toString('utf8').replace(/^@import "tailwindcss";\r?\n/, '') : raw });
}

function send(response, data, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const { pathname, searchParams: query } = new URL(request.url, 'http://localhost');
    const asset = assets.get(pathname);
    if (request.method === 'GET' && asset) {
      response.writeHead(200, { 'Content-Type': asset.type });
      return response.end(asset.raw);
    }
    const phase = query.get('phase');
    const day = query.get('day') || '';
    const id = query.get('id') || '';
    if (request.method === 'POST' && pathname === '/api/preclose') {
      const origin = request.headers.origin;
      if ((origin && new URL(origin).host !== request.headers.host) ||
          request.headers['sec-fetch-site'] === 'cross-site') return send(response, { error: '不正な取得元です' }, 403);
      if (!/^\d{16}$/.test(id)) return send(response, { error: 'レースIDが不正です' }, 400);
      return send(response, publicSnapshot(await snapshot(id)));
    }
    if (request.method !== 'GET' || !['/api/day', '/api/race', '/api/ledger'].includes(pathname)) {
      return send(response, { error: 'ページが見つかりません' }, 404);
    }
    if (!validDate(day) || !['preclose', 'final'].includes(phase)) {
      return send(response, { error: '日付または検証区分が不正です' }, 400);
    }
    if (phase === 'final') {
      const rows = await historical(day);
      if (pathname === '/api/day') return send(response, { races: rows.map(({ card: { id, track, no } }) => ({ id, track, no })) });
      if (pathname === '/api/ledger') return send(response, {
        totals: summarize(rows, settleHistorical), unavailable: rows.filter((row) => !row.score).length,
      });
      const row = rows.find(({ card }) => card.id === id);
      if (!row) return send(response, { error: '競輪統合データに対象レースがありません' }, 404);
      const raceBalance = row.score ? pillarIds.map((id) => ({ id, ...settleHistorical(row, id) })) : [];
      return send(response, { ...row, raceBalance });
    }
    if (pathname === '/api/day') {
      const current = await daily(day).catch((error) => {
        if (!getDay.all(day).length) throw error;
        return [];
      });
      const rows = new Map(current.map(({ id, track, no }) => [id, { id, track, no }]));
      for (const r of getDay.all(day)) {
        const card = snapshotCard(JSON.parse(r.record));
        if (!rows.has(card.id)) rows.set(card.id, { id: card.id, track: card.track, no: card.no });
      }
      return send(response, { races: [...rows.values()] });
    }
    if (pathname === '/api/ledger') return send(response, await liveLedger(day));
    if (!/^\d{16}$/.test(id) || dateFromId(id) !== day) return send(response, { error: 'レースIDと日付が一致しません' }, 400);
    const saved = readSnapshot(id);
    const [card, result] = await Promise.all([
      raceCard(id).catch((error) => {
        if (!saved) throw error;
        return snapshotCard(saved);
      }),
      liveResult(id),
    ]);
    const payouts = result.value ? Object.fromEntries(Object.entries(result.value.markets).map(([kind, market]) => [
      markets[kind], market,
    ])) : null;
    const raceBalance = saved ? pillarIds.map((id) => {
      const { stake, paid } = settleLive(saved.score, result.value, id);
      return { id, stake, paid };
    }) : [];
    return send(response, { card, snapshot: publicSnapshot(saved), payouts, resultStatus: result.status,
      finishes: result.value?.finishes, raceBalance });
  } catch (error) {
    return send(response, { error: error instanceof Error ? error.message : '取得できませんでした' }, 503);
  }
}).listen(Number(process.env.PORT || 8080), process.env.LABOQ_HOST || '127.0.0.1');
