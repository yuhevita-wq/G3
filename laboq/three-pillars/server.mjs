import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { allRaceResults, daily, raceCardSource } from '../lib/live.ts';
import { dateFromId, validDate } from '../lib/bank.ts';
import { precloseInput, publicOddsInput, markets } from './live-input.mjs';
import { aggregateDays, pillarIds, raceStatus, settleHistorical, settleLive, summarize } from './ledger.mjs';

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

const hosted = process.env.LABOQ_HOSTED === '1';
const remoteStore = hosted ? await import('./hosting/store.mjs') : null;
const dir = resolve(process.env.LABOQ_STATE_DIR || resolve(here, 'state'));
await mkdir(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(resolve(dir, 'preclose.sqlite'));
db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
db.exec('CREATE TABLE IF NOT EXISTS preclose (id TEXT PRIMARY KEY, day TEXT NOT NULL, record TEXT NOT NULL)');
db.exec('CREATE INDEX IF NOT EXISTS preclose_day ON preclose(day)');
const getSnapshot = db.prepare('SELECT record FROM preclose WHERE id = ?');
db.exec('CREATE TABLE IF NOT EXISTS capture_attempt (id TEXT PRIMARY KEY, day TEXT NOT NULL, attempted_at TEXT NOT NULL, error TEXT NOT NULL)');
const insertAttempt = db.prepare('INSERT INTO capture_attempt VALUES(?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET attempted_at = excluded.attempted_at, error = excluded.error');
const getAttempts = db.prepare('SELECT id, error FROM capture_attempt WHERE day BETWEEN ? AND ?');
const getAttempt = db.prepare('SELECT error FROM capture_attempt WHERE id = ?');
const getRange = db.prepare('SELECT day, record FROM preclose WHERE day BETWEEN ? AND ? ORDER BY day, id');
const insertSnapshot = db.prepare('INSERT INTO preclose(id, day, record) VALUES(?, ?, ?) ON CONFLICT(id) DO NOTHING');

async function readSnapshot(id) {
  if (hosted) return remoteStore.hostedRecords.read(dateFromId(id), id);
  const row = getSnapshot.get(id);
  return row ? JSON.parse(row.record) : null;
}

function runPython(action, dates, payload) {
  const env = { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' };
  if (action === 'inference') delete env.KEIRIN_SEVEN_BET_PRIVATE_KEY_PEM;
  return new Promise((resolve, reject) => {
    const args = [python + '/bridge.py', action, ...(dates ?? [])];
    const child = execFile(process.env.LABOQ_PYTHON || 'python3.12', args, {
      cwd: python, env, timeout: action === 'historical_range' ? 900_000 : 100_000, maxBuffer: 16 * 1024 * 1024,
    }, (error, stdout) => {
      if (error) return reject(new Error(action !== 'inference'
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
function archivedDay(day) {
  if (day < '2021-01-01' || day > '2026-10-31') return Promise.resolve([]);
  const cached = history.get(day);
  if (cached) return cached;
  const source = hosted
    ? remoteStore.archiveMonth(day.slice(0, 7)).then(({ rows }) => rows.filter((row) => row.card.date === day))
    : runPython('historical', [day]);
  const pending = source.then((rows) => {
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

const resultCache = new Map();
function liveResult(id) {
  const now = Date.now();
  const cached = resultCache.get(id);
  if (cached && cached.until > now) return cached.pending;
  const pending = allRaceResults(id)
    .then((value) => ({ status: value.status, value }))
    .catch(() => ({ status: 'failed' }));
  const entry = { pending, until: now + 30_000 };
  resultCache.set(id, entry);
  if (resultCache.size > 512) resultCache.delete(resultCache.keys().next().value);
  pending.then((result) => {
    entry.until = Date.now() + (result.status === 'confirmed' ? 600_000 : 12_000);
  });
  return pending;
}

const inProgress = new Map();
async function snapshot(id) {
  const saved = await readSnapshot(id);
  if (saved) return saved;
  if (inProgress.has(id)) return inProgress.get(id);
  const pending = (async () => {
    const { input, source } = await precloseInput(id);
    const score = await runPython('inference', null, input);
    if (score.error) throw new Error(score.error);
    const recordedAt = new Date().toISOString();
    if (Date.parse(recordedAt) >= Date.parse(input.features.race.deadline)) {
      throw new Error('保存前に締切を過ぎました');
    }
    const record = { input, source, score, recordedAt, assets: versions };
    if (hosted) return remoteStore.hostedRecords.save(input.features.race.race_date, id, record);
    insertSnapshot.run(id, input.features.race.race_date, JSON.stringify(record));
    return readSnapshot(id);
  })().catch(async (error) => {
    const day = dateFromId(id);
    if (hosted) {
      const prior = await remoteStore.hostedRecords.lastError(day, id).catch(() => null);
      if (!prior || Date.now() - Date.parse(prior.recordedAt) > 30_000) {
        await remoteStore.hostedRecords.attempt(day, id, error.message).catch(() => {});
      }
    } else {
      insertAttempt.run(id, day, new Date().toISOString(), error.message);
    }
    throw error;
  }).finally(() => inProgress.delete(id));
  inProgress.set(id, pending);
  return pending;
}

const calculations = new Map();

function calculateRace(id, mode, cardSource) {
  const key = mode + '/' + id;
  const cached = calculations.get(key);
  if (cached && cached.until > Date.now()) return cached.promise;
  const entry = { until: Infinity };
  entry.promise = (async () => {
    let prepared;
    try {
      prepared = await publicOddsInput(id, mode, cardSource);
    } catch (error) {
      return error.message === '確定オッズはまだ公開されていません'
        ? { calculationMessage: error.message } : { error: error.message };
    }
    const { input, source } = prepared;
    try {
      const score = await runPython('inference', null, input);
      if (score.error) return { error: score.error };
      return { score, source, pricePhase: input.price_phase, deadline: input.features.race.deadline };
    } catch (error) {
      return { calculationMessage: error.message };
    }
  })().then((value) => {
    entry.value = value;
    const now = Date.now();
    entry.until = value.pricePhase === 'final' ? now + 600_000
      : value.pricePhase === 'preclose' ? Math.min(now + 25_000, Date.parse(value.deadline))
      : now + 10_000;
    return value;
  });
  calculations.set(key, entry);
  if (calculations.size > 512) calculations.delete(calculations.keys().next().value);
  return entry.promise;
}

async function evaluatedRace(id, phase, saved, archived) {
  const [source, result] = await Promise.all([
    raceCardSource(id).catch((error) => ({ error: error.message })),
    liveResult(id),
  ]);
  const card = source.card ?? archived?.card ?? (saved ? snapshotCard(saved) :
    (await daily(dateFromId(id)).catch(() => [])).find((race) => race.id === id));
  if (!card) return null;
  const savedView = phase === 'preclose' ? publicSnapshot(saved) : null;
  const analysis = savedView ? null : source.card
    ? await calculateRace(id, phase === 'final' ? 'final' : 'auto', source) : { error: source.error };
  const score = savedView?.score ?? analysis?.score;
  const payouts = result.value ? Object.fromEntries(Object.entries(result.value.markets).map(([kind, market]) => [
    markets[kind], market,
  ])) : null;
  const raceBalance = score ? pillarIds.map((id) => {
    const { stake, paid } = settleLive(score, result.value, id);
    return { id, stake, paid };
  }) : [];
  return { card, snapshot: savedView, score, analysis, payouts, resultStatus: result.status,
    finishes: result.value?.finishes, raceBalance, error: analysis?.error,
    calculationMessage: analysis?.calculationMessage };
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

async function settledRecords(records) {
  const rows = [];
  for (let offset = 0; offset < records.length; offset += 5) {
    const batch = await Promise.all(records.slice(offset, offset + 5).map(async ({ score }) => ({
      score, result: await liveResult(score.race_id),
    })));
    rows.push(...batch);
  }
  return rows;
}

const liveSettle = (row, id) => settleLive(row.score, row.result?.value, id);
const reportCache = new Map();
function report(phase, start, end) {
  const key = [phase, start, end].join('/');
  const cached = reportCache.get(key);
  if (cached && (cached.status === 'pending' || cached.until > Date.now())) return cached;
  if ([...reportCache.values()].filter((job) => job.status === 'pending').length >= 3) {
    return { status: 'busy' };
  }
  const job = { status: 'pending' };
  reportCache.set(key, job);
  const collect = phase === 'final' ? finalDays(start, end) : liveDays(start, end);
  collect.then((days) => {
    job.totals = aggregateDays(days);
    job.days = days.length;
    job.status = 'ready';
    job.until = Date.now() + (phase === 'final' ? 900_000 : 25_000);
  }).catch((error) => {
    job.status = 'failed';
    job.error = error.message;
    job.until = Date.now() + 5_000;
  }).finally(() => {
    if (reportCache.size > 16) {
      for (const [otherKey, entry] of reportCache) {
        if (reportCache.size <= 16) break;
        if (entry.status !== 'pending') reportCache.delete(otherKey);
      }
    }
  });
  return job;
}

async function finalDays(start, end) {
  const first = start < '2021-01-01' ? '2021-01-01' : start;
  const last = end > '2026-10-31' ? '2026-10-31' : end;
  if (first > last) return [];
  if (first === last) {
    const rows = await archivedDay(first);
    return rows.length ? [{ day: first, totals: summarize(rows, settleHistorical) }] : [];
  }
  if (hosted) {
    const months = [];
    for (let at = new Date(first.slice(0, 7) + '-01T00:00:00Z'); at.toISOString().slice(0, 7) <= last.slice(0, 7);
      at.setUTCMonth(at.getUTCMonth() + 1)) {
      months.push(at.toISOString().slice(0, 7));
    }
    const result = [];
    for (let i = 0; i < months.length; i += 5) {
      const batch = await Promise.all(months.slice(i, i + 5).map(remoteStore.archiveMonth));
      for (const { totals } of batch) result.push(...totals.filter(({ day }) => day >= first && day <= last));
    }
    return result.sort((a, b) => a.day.localeCompare(b.day));
  }
  const rows = await runPython('historical_range', [first, last]);
  if (!Array.isArray(rows)) throw new Error(rows.error || '過去データの形式が不正です');
  return rows;
}

async function liveRows(start, end) {
  if (hosted) return remoteStore.hostedRecords.range('records', start, end);
  return getRange.all(start, end).map((row) => ({ day: row.day, value: JSON.parse(row.record) }));
}

async function attemptRows(start, end) {
  if (hosted) {
    const rows = await remoteStore.hostedRecords.range('attempts', start, end);
    return rows.map(({ value }) => value);
  }
  return getAttempts.all(start, end);
}

async function liveDays(start, end) {
  const [records, attempts] = await Promise.all([liveRows(start, end), attemptRows(start, end)]);
  const scored = await settledRecords(records.map((row) => row.value));
  const byDay = new Map();
  const append = (day, row) => {
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(row);
  };
  const ids = new Set();
  records.forEach(({ day }, index) => {
    append(day, scored[index]);
    ids.add(scored[index].score.race_id);
  });
  for (const { id, error } of attempts) {
    if (!ids.has(id)) append(dateFromId(id), { error });
  }
  return [...byDay].sort(([a], [b]) => a.localeCompare(b))
    .map(([day, rows]) => ({ day, totals: summarize(rows, liveSettle) }));
}

async function cachedEvaluations(races, phase) {
  return (await Promise.all(races.map(async ({ id }) => {
    const cached = ['final', 'auto'].map((mode) => calculations.get(mode + '/' + id))
      .find((entry) => entry?.value?.pricePhase === phase && entry.until > Date.now());
    if (!cached) return null;
    return { id, score: cached.value.score, result: await liveResult(id) };
  }))).filter(Boolean);
}

function dayResponse(races, records, settle, warning, annotations = []) {
  const lookup = new Map(records.map((record) => [record.score?.race_id || record.card?.id || record.id, record]));
  const statuses = new Map([...annotations.map((record) => [record.id, record]), ...lookup]);
  return {
    races: races.map((race) => ({
      ...race,
      models: pillarIds.map((id) => ({ id, status: raceStatus(statuses.get(race.id), id) })),
    })),
    totals: summarize(races.map(({ id }) => lookup.get(id) ?? {}), settle),
    ...(warning ? { warning } : {}),
  };
}

const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pillars.css', ['pillars.css', 'text/css; charset=utf-8']],
]);
const assets = new Map();
for (const [url, [file, type]] of staticFiles) {
  const raw = await readFile(resolve(here, file));
  assets.set(url, { type, raw });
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
    if (hosted && request.method === 'POST' && pathname === '/api/archive-import') {
      const { importArchive } = await import('./hosting/import.mjs');
      const result = await importArchive(request, query.get('month') || '');
      return send(response, result.body, result.status);
    }
    if (request.method === 'POST' && pathname === '/api/preclose') {
      const origin = request.headers.origin;
      if ((origin && new URL(origin).host !== request.headers.host) ||
          request.headers['sec-fetch-site'] === 'cross-site') return send(response, { error: '不正な取得元です' }, 403);
      if (!/^\d{16}$/.test(id)) return send(response, { error: 'レースIDが不正です' }, 400);
      return send(response, publicSnapshot(await snapshot(id)));
    }
    if (request.method !== 'GET' || !['/api/day', '/api/race', '/api/ledger', '/api/performance'].includes(pathname)) {
      return send(response, { error: 'ページが見つかりません' }, 404);
    }
    if (!['preclose', 'final'].includes(phase)) return send(response, { error: '検証区分が不正です' }, 400);
    if (pathname === '/api/performance') {
      const start = query.get('start') || '';
      const end = query.get('end') || '';
      if (!validDate(start) || !validDate(end) || start > end) return send(response, { error: '集計期間が不正です' }, 400);
      if (hosted) {
        const days = await (phase === 'final' ? finalDays(start, end) : liveDays(start, end));
        return send(response, { status: 'ready', totals: aggregateDays(days), days: days.length, start, end, phase });
      }
      const job = report(phase, start, end);
      if (job.status === 'failed') return send(response, { error: job.error }, 503);
      const { status, totals, days } = job;
      return send(response, { status, totals, days, start, end, phase }, status === 'ready' ? 200 : 202);
    }
    if (!validDate(day)) return send(response, { error: '日付が不正です' }, 400);
    if (phase === 'final') {
      const rows = await archivedDay(day).catch(() => []);
      if (pathname === '/api/race') {
        if (!/^\d{16}$/.test(id) || dateFromId(id) !== day) return send(response, { error: 'レースIDと日付が一致しません' }, 400);
        const row = rows.find(({ card }) => card.id === id);
        if (row?.score) {
          const raceBalance = pillarIds.map((id) => ({ id, ...settleHistorical(row, id) }));
          return send(response, { ...row, archived: true, raceBalance });
        }
        const detail = await evaluatedRace(id, phase, null, row);
        return detail ? send(response, detail) : send(response, { error: 'レース情報を取得できません' }, 404);
      }
      if (rows.length) {
        const responseDay = dayResponse(rows.map(({ card: { id, track, no, type, grade } }) => ({
          id, track, no, type, grade,
        })), rows, settleHistorical);
        return send(response, pathname === '/api/day' ? responseDay : { totals: responseDay.totals });
      }
      const current = await daily(day).catch(() => []);
      const scored = await cachedEvaluations(current, 'final');
      const responseDay = dayResponse(current.map(({ id, track, no, type, grade }) => ({
        id, track, no, type, grade,
      })), scored, liveSettle);
      return send(response, pathname === '/api/day' ? responseDay : { totals: responseDay.totals });
    }
    if (pathname === '/api/day' || pathname === '/api/ledger') {
      const [records, attempts] = await Promise.all([liveRows(day, day), attemptRows(day, day)]);
      const saved = records.map(({ value }) => value);
      let warning;
      const [current, scored] = await Promise.all([
        daily(day).catch((error) => {
          if (!saved.length) throw error;
          warning = '公開日程を取得できません。保存済みレースを表示しています。';
          return [];
        }),
        settledRecords(saved),
      ]);
      const rows = new Map(current.map(({ id, track, no, type, grade }) => [id, { id, track, no, type, grade }]));
      for (const r of saved) {
        const { id, track, no, type, grade } = snapshotCard(r);
        if (!rows.has(id)) rows.set(id, { id, track, no, type, grade });
      }
      const catalog = [...rows.values()];
      const checked = await cachedEvaluations(catalog, 'preclose');
      const responseDay = dayResponse(catalog, [...attempts, ...scored], liveSettle, warning, checked);
      if (pathname === '/api/day') return send(response, responseDay);
      return send(response, { totals: responseDay.totals });
    }
    if (!/^\d{16}$/.test(id) || dateFromId(id) !== day) return send(response, { error: 'レースIDと日付が一致しません' }, 400);
    const saved = await readSnapshot(id);
    const detail = await evaluatedRace(id, phase, saved);
    return detail ? send(response, detail) : send(response, { error: 'レース情報を取得できません' }, 404);
  } catch (error) {
    return send(response, { error: error instanceof Error ? error.message : '取得できませんでした' }, 503);
  }
}).listen(Number(process.env.PORT || 8080), process.env.LABOQ_HOST || '127.0.0.1');
