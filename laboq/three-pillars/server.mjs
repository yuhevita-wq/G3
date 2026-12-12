import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { allRaceMarkets, allRaceResults, daily, raceCardSource } from '../lib/live.ts';
import { dateFromId, validDate } from '../lib/bank.ts';
import { parseSevenResult } from '../lib/seven-markets.ts';
import { cardDeadline, cardFeatures, joinOdds, precloseInput, publicOddsInput, markets } from './live-input.mjs';
import { aggregateDays, consensusId, pillarIds, raceStatus, settleHistorical, settleLive, summarize } from './ledger.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const python = resolve(here, 'python');
const consensusVersion = 'wide-consensus-v1';
const shinWideVersion = 'shin-wide-v1';
const versions = {
  'shin_wide_inference.py': '0231439f1d2dd58f0e8a61efac6be7050bf8789e',
  'wide_consensus_inference.py': '26dd4e1a6496ee068443357526b87e7ba5e20a6a',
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
const dailyArchive = hosted ? await readFile(resolve(python, 'consensus-daily.b64'), 'ascii')
  .then((encoded) => {
    const digest = createHash('sha1').update('blob ' + Buffer.byteLength(encoded) + '\0').update(encoded).digest('hex');
    if (digest !== 'dbb59ab8b61f211fd2b94fd884d96563f7d1c970') throw new Error('Verified daily archive blob mismatch');
    return JSON.parse(gunzipSync(Buffer.from(encoded, 'base64')));
  })
  .catch((error) => { if (error.code !== 'ENOENT') throw error; return null; }) : null;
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
db.exec('CREATE TABLE IF NOT EXISTS live_replay (id TEXT PRIMARY KEY, day TEXT NOT NULL, record TEXT NOT NULL)');
db.exec('CREATE INDEX IF NOT EXISTS replay_day ON live_replay(day)');
db.exec('CREATE TABLE IF NOT EXISTS day_processing (mode TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL, record TEXT NOT NULL, PRIMARY KEY(mode,id))');
db.exec('CREATE INDEX IF NOT EXISTS processing_day ON day_processing(mode,day)');
const getReplay = db.prepare('SELECT record FROM live_replay WHERE id = ?');
const replayRange = db.prepare('SELECT day, record FROM live_replay WHERE day BETWEEN ? AND ? ORDER BY day, id');
const insertReplay = db.prepare('INSERT INTO live_replay VALUES(?, ?, ?) ON CONFLICT(id) DO NOTHING');
const getProcessing = db.prepare('SELECT record FROM day_processing WHERE mode = ? AND day = ?');
const setProcessing = db.prepare('INSERT INTO day_processing VALUES(?, ?, ?, ?) ON CONFLICT(mode,id) DO UPDATE SET record = excluded.record');

async function readReplay(day, id) {
  if (hosted) return remoteStore.hostedRecords.readReplay(day, id);
  const row = getReplay.get(id);
  return row ? JSON.parse(row.record) : null;
}

async function persistScore(id, record) {
  const day = record.input.features.race.race_date;
  if (record.input.price_phase === 'final') {
    if (hosted) return remoteStore.hostedRecords.saveReplay(day, id, record);
    insertReplay.run(id, day, JSON.stringify(record));
    return readReplay(day, id);
  }
  if (Date.now() >= Date.parse(record.input.features.race.deadline)) {
    throw new Error('保存前に締切を過ぎました。確定オッズ公開後に事後検証できます');
  }
  if (hosted) return remoteStore.hostedRecords.save(day, id, record);
  insertSnapshot.run(id, day, JSON.stringify(record));
  return readSnapshot(id);
}

async function rememberFailure(day, mode, report) {
  if (hosted) return remoteStore.hostedRecords.saveProcessing(day, mode, report.id, report);
  setProcessing.run(mode, report.id, day, JSON.stringify(report));
}

async function processingRows(day, mode) {
  if (hosted) return (await remoteStore.hostedRecords.range('processing-' + mode, day, day)).map((row) => row.value);
  return getProcessing.all(mode, day).map((row) => JSON.parse(row.record));
}

async function replayRecords(start, end) {
  if (hosted) return remoteStore.hostedRecords.range('replays', start, end);
  return replayRange.all(start, end).map((row) => ({ day: row.day, value: JSON.parse(row.record) }));
}

async function replayRows(day) {
  return (await replayRecords(day, day)).map((row) => row.value);
}


async function readSnapshot(id) {
  if (hosted) return remoteStore.hostedRecords.read(dateFromId(id), id);
  const row = getSnapshot.get(id);
  return row ? JSON.parse(row.record) : null;
}

function runPython(action, dates, payload) {
  const env = { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' };
  if (['inference', 'consensus_replay'].includes(action)) delete env.KEIRIN_SEVEN_BET_PRIVATE_KEY_PEM;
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
    return persistScore(id, { input, source, score, recordedAt, assets: versions });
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

function calculateRace(id, mode, cardSource, fresh = false) {
  const key = [consensusVersion, shinWideVersion, mode, id].join('/');
  const cached = calculations.get(key);
  if (cached && (cached.until === Infinity || (!fresh && cached.until > Date.now()))) return cached.promise;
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

const consensusReplays = new Map();
async function evaluatedRecord(record, includeShin = false) {
  const input = record?.input;
  if (!input || !record.score) return record;
  const hasConsensus = record.score.pillars.some((pillar) => pillar.id === consensusId);
  if (hasConsensus && (!includeShin || record.score.shin_wide)) return record;
  const deadline = Date.parse(input.features?.race?.deadline);
  const fetched = Date.parse(record.source?.oddsAt);
  if (input.price_phase === 'preclose' && !(fetched < deadline && Date.parse(record.recordedAt) < deadline)) return record;
  if (input.price_phase !== 'preclose' && input.price_phase !== 'final') return record;
  if (!input.final_odds?.wide || !input.final_odds?.['3rentan']) return record;
  const key = [consensusVersion, shinWideVersion, input.price_phase, input.race_id, record.recordedAt, record.source?.oddsAt].join('/');
  if (!consensusReplays.has(key)) {
    const pending = runPython('consensus_replay', null, { input, score: record.score })
      .then((score) => ({ ...record, score, consensusRecalculated: !hasConsensus,
        shinWideRecalculated: Boolean(score.shin_wide) }))
      .catch(() => record);
    consensusReplays.set(key, pending);
    if (consensusReplays.size > 512) consensusReplays.delete(consensusReplays.keys().next().value);
  }
  return consensusReplays.get(key);
}

async function evaluatedRace(id, phase, saved, archived, fixedOnly, fresh) {
  const replay = fixedOnly && saved ? null : await evaluatedRecord(await readReplay(dateFromId(id), id), true);
  if (fixedOnly || Date.now() >= Date.parse(saved?.input?.features?.race?.deadline)) saved = await evaluatedRecord(saved, true);
  const [source, result] = await Promise.all([
    raceCardSource(id).catch((error) => ({ error: error.message })),
    replay ? resultFor(replay) : liveResult(id),
  ]);
  const card = source.card ?? archived?.card ?? (saved || replay ? snapshotCard(saved ?? replay) :
    (await daily(dateFromId(id)).catch(() => [])).find((race) => race.id === id));
  if (!card) return null;
  const savedView = phase === 'preclose' && !replay ? publicSnapshot(saved) : null;
  const showFixed = savedView && (fixedOnly || Date.now() >= Date.parse(savedView.deadline));
  const analysis = replay ? { score: replay.score, source: replay.source, pricePhase: 'final', recordedAt: replay.recordedAt,
    consensusRecalculated: replay.consensusRecalculated, shinWideRecalculated: replay.shinWideRecalculated }
    : showFixed ? null : source.card
    ? await calculateRace(id, phase === 'final' ? 'final' : 'auto', source, fresh) : { error: source.error };
  const snapshot = showFixed || (analysis?.pricePhase === 'preclose' && savedView) ? savedView : null;
  const score = analysis?.score ?? (showFixed ? savedView.score : null);
  const payouts = result.value ? Object.fromEntries(Object.entries(result.value.markets).map(([kind, market]) => [
    markets[kind], market,
  ])) : null;
  const verified = replay?.score ?? (showFixed ? savedView.score : analysis?.score);
  const raceBalance = verified ? raceBalances({ score: verified, result }) : [];
  return { card, snapshot, score, analysis, payouts, resultStatus: result.status,
    finishes: result.value?.finishes, raceBalance, error: analysis?.error,
    calculationMessage: analysis?.calculationMessage };
}

function publicSnapshot(record) {
  if (!record) return null;
  return { score: record.score, recordedAt: record.recordedAt, source: record.source,
    consensusRecalculated: record.consensusRecalculated, shinWideRecalculated: record.shinWideRecalculated,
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
    const batch = await Promise.all(records.slice(offset, offset + 5).map(async (record) => {
      const [evaluated, result] = await Promise.all([evaluatedRecord(record), resultFor(record)]);
      return { score: evaluated.score, result };
    }));
    rows.push(...batch);
  }
  return rows;
}

const liveSettle = (row, id) => settleLive(row.score, row.result?.value, id);
const finalPreviews = new Map();
function rememberFinalPreview(day, row) {
  const id = row.score.race_id;
  const previous = finalPreviews.get(id);
  if (reconciliation(previous?.row.result) === 'confirmed' && reconciliation(row.result) !== 'confirmed') return;
  finalPreviews.set(id, { day, row });
  if (finalPreviews.size > 3000) finalPreviews.delete(finalPreviews.keys().next().value);
}
function previewDays(start, end) {
  const grouped = new Map();
  for (const { day, row } of finalPreviews.values()) {
    if (day < start || day > end) continue;
    if (!grouped.has(day)) grouped.set(day, []);
    grouped.get(day).push(row);
  }
  return [...grouped].sort(([a], [b]) => a.localeCompare(b))
    .map(([day, rows]) => ({ day, totals: summarize(rows, liveSettle) }));
}

const reportCache = new Map();
function report(phase, start, end) {
  const key = [consensusVersion, phase, start, end].join('/');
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

async function archivedFinalDays(start, end) {
  const first = start < '2021-01-01' ? '2021-01-01' : start;
  const last = end > '2026-10-31' ? '2026-10-31' : end;
  if (first > last) return [];
  if (dailyArchive) return dailyArchive.days.filter(({ day }) => day >= first && day <= last);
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

async function finalDays(start, end) {
  let storageUnavailable = false;
  const [archived, replays] = await Promise.all([archivedFinalDays(start, end), replayRecords(start, end).catch((error) => {
    if (!isStorageDenied(error) || !dailyArchive) throw error;
    storageUnavailable = true;
    return [];
  })]);
  const days = new Map(archived.map(({ day, totals }) => [day, totals]));
  const replaysByDay = new Map();
  for (const { day, value } of replays) {
    if (!replaysByDay.has(day)) replaysByDay.set(day, []);
    replaysByDay.get(day).push(value);
  }
  for (const [day, records] of replaysByDay) {
    const known = await archivedDay(day);
    const canonical = new Map(known.map((row) => [row.card.id, row]));
    const extras = records.filter((row) => !canonical.get(row.score.race_id)?.score);
    if (!extras.length) continue;
    for (const scored of await settledRecords(extras)) canonical.set(scored.score.race_id, scored);
    days.set(day, summarize([...canonical.values()],
      (row, id) => row.payouts ? settleHistorical(row, id) : liveSettle(row, id)));
  }
  for (const { day, totals } of previewDays(start, end)) {
    if (!days.has(day) && day > '2026-10-31') days.set(day, totals);
  }
  const result = [...days].sort(([dayA], [dayB]) => dayA.localeCompare(dayB)).map(([day, totals]) => ({ day, totals }));
  if (storageUnavailable) result.storageUnavailable = true;
  return result;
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

function stages(id) {
  return { id, card: false, line: false, odds: false, acquired: false, executed: false, inferred: false, saved: false };
}

function existingReport(record, phase) {
  return {
    ...stages(record.input.race_id), ...record.processing, reused: true,
    acquired: true, inferred: true, saved: true, pricePhase: phase,
  };
}

async function resultFor(record) {
  if (['confirmed', 'cancelled'].includes(record.result?.status)) return record.result;
  const id = record.input.race_id;
  const day = record.input.features.race.race_date;
  if (hosted) {
    const settled = await remoteStore.hostedRecords.readSettlement(day, id).catch(() => null);
    if (settled) return settled;
  }
  return liveResult(id);
}

function reconciliation(result) {
  if (result?.status !== 'confirmed') return result?.status;
  const payouts = result.value?.markets;
  return ['trio', 'wide'].every((kind) => ['confirmed', 'cancelled'].includes(payouts?.[kind]?.status))
    ? 'confirmed' : 'failed';
}

function purchaseList(score, deadline) {
  if (!score) return null;
  const groups = score.pillars.filter((pillar) => pillar.tickets.length).map(({ id, market, tickets }) => ({
    id, market, tickets: tickets.map(({ selection, odds_min, odds_max }) => ({ selection, odds_min, odds_max })),
  }));
  return groups.length ? { deadline, groups } : null;
}

function storedPurchaseList(record) {
  return record ? purchaseList(record.score, record.input.features.race.deadline) : null;
}

function balanceRow(record, result) {
  return { id: record.input.race_id, score: record.score, result, pricePhase: record.input.price_phase };
}

const processing = new Map();
function processRace(day, phase, id, archived, previewOnly) {
  const key = phase + '/' + id + (previewOnly ? '/preview' : '');
  if (processing.has(key)) return processing.get(key);
  const job = (async () => {
    const report = stages(id);
    let step = '保存記録の確認';
    let preview = previewOnly;
    try {
      if (archived?.score) {
        return { ...report, acquired: true, inferred: true, saved: true, reused: true,
          pricePhase: 'final', resultStatus: 'confirmed', balances: raceBalances(archived) };
      }
      const [replay, fixed] = preview ? [] : await Promise.all([
        readReplay(day, id),
        phase === 'preclose' ? readSnapshot(id) : null,
      ]).catch((error) => {
        if (!isStorageDenied(error)) throw error;
        preview = true;
        return [];
      });
      const mode = phase === 'final' ? 'final' : 'auto';
      const reusable = await evaluatedRecord(replay ?? (fixed && Date.now() < Date.parse(fixed.input.features.race.deadline) ? fixed : null));
      if (reusable) {
        const result = await resultFor(reusable);
        const display = balanceRow(reusable, result);
        return { ...existingReport(reusable, display.pricePhase), reused: true, executed: false,
          resultStatus: reconciliation(result), models: modelStatuses(display),
          balances: raceBalances(display), purchases: storedPurchaseList(reusable) };
      }

      step = '出走表取得';
      const cardSource = await raceCardSource(id);
      report.card = true;
      report.line = Boolean(cardSource.card.lines?.length);
      step = '並び・出走表の照合';
      const features = cardFeatures(cardSource.text, cardSource.card);
      report.line = features.line.length > 0;
      step = '全発売券種のオッズ取得・照合';
      const board = await allRaceMarkets(id);
      const { input, source } = joinOdds(id, cardSource, board, mode, features);
      report.odds = true;
      report.acquired = true;
      report.pricePhase = input.price_phase;
      step = '三本柱の推論';
      report.executed = true;
      const score = await runPython('inference', null, input);
      if (score.error) throw new Error(score.error);
      report.inferred = true;
      step = '推論結果の保存';
      const recordedAt = new Date().toISOString();
      const record = { input, source, score, recordedAt, assets: versions };
      const stored = preview ? record : await persistScore(id, {
        ...record, processing: { ...report, saved: true },
      }).catch((error) => {
        if (!isStorageDenied(error)) throw error;
        preview = true;
        return record;
      });
      report.saved = !preview;
      step = '結果・払戻の照合';
      const settled = await liveResult(id);
      if (hosted && !preview && ['confirmed', 'cancelled'].includes(reconciliation(settled))) {
        await remoteStore.hostedRecords.saveSettlement(day, id, settled).catch(() => {});
      }
      const picks = storedPurchaseList(stored);
      const display = balanceRow(stored, settled);
      if (preview && display.pricePhase === 'final') rememberFinalPreview(day, display);
      return { ...report, preview, resultStatus: reconciliation(settled), models: modelStatuses(display),
        balances: raceBalances(display), purchases: picks && { ...picks, preview } };
    } catch (error) {
      const failure = { ...report, preview, step, error: error.message };
      if (preview) return failure;
      await rememberFailure(day, phase, failure).catch((storageError) => {
        failure.error += ' ／ 処理記録の保存失敗: ' + storageError.message;
      });
      return failure;
    }
  })().finally(() => processing.delete(key));
  processing.set(key, job);
  return job;
}

function raceBalances(row) {
  return row.score.pillars.map(({ id, market, tickets }) => {
    const { stake, paid, hits, rows } = row.payouts ? settleHistorical(row, id) : settleLive(row.score, row.result?.value, id);
    const hitSelections = row.payouts
      ? tickets.filter((t) => (row.payouts[market]?.[t.selection] ?? 0) > 0).map((t) => t.selection)
      : rows.filter((ticket) => ticket.status === 'hit').map((ticket) => ticket.key);
    return { id, stake, paid, hits, hitSelections };
  });
}


function modelStatuses(row) {
  return pillarIds.map((id) => ({ id, status: raceStatus(row, id) }));
}

function raceMeta({ id, track, no, type, grade }) {
  return { id, track, no, type, grade };
}

async function dayCatalog(day, phase, archiveRows = [], fixed = [], replays = []) {
  const known = [...archiveRows.map((row) => row.card), ...fixed.map(snapshotCard), ...replays.map(snapshotCard)];
  const catalog = new Map(known.map((row) => [row.id, raceMeta(row)]));
  let warning;
  try {
    // A canonical final-price day is already a verified catalog. For other days use the live schedule.
    if (!archiveRows.length || phase !== 'final') {
      for (const race of await daily(day)) catalog.set(race.id, raceMeta(race));
    }
  } catch (error) {
    if (!known.length) throw error;
    warning = '公開日程を取得できません。保存済みのレースを表示しています。';
  }
  return { races: [...catalog.values()], warning };
}

async function dayDashboard(day, phase) {
  const [snapshots, replays, failures, archived] = await Promise.all([
    liveRows(day, day), replayRows(day), processingRows(day, phase),
    archivedDay(day).catch((error) => { if (isStorageDenied(error)) throw error; return []; }),
  ]);
  const fixed = snapshots.map((row) => row.value);
  const { races, warning } = await dayCatalog(day, phase, archived, fixed, replays);
  const archiveById = new Map(archived.map((row) => [row.card.id, { ...row, pricePhase: 'final' }]));
  const [fixedRows, replayResults] = await Promise.all([
    settledRecords(fixed),
    settledRecords(replays),
  ]);
  const fixedById = new Map(fixedRows.map((row) => [row.score.race_id, { ...row, pricePhase: 'preclose' }]));
  const replayById = new Map(replayResults.map((row) => [row.score.race_id, { ...row, pricePhase: 'final' }]));
  const failuresById = new Map(failures.map((row) => [row.id, row]));
  const fixedSaved = new Map(fixed.map((record) => [record.input.race_id, record]));
  const replaySaved = new Map(replays.map((record) => [record.input.race_id, record]));
  const settleDay = (row, id) => row.payouts ? settleHistorical(row, id) : liveSettle(row, id);
  function balancesFor(schedule) {
    const final = schedule.map(({ id }) => {
      const historical = archiveById.get(id);
      return historical?.score ? historical : replayById.get(id) ??
        (phase === 'final' ? failuresById.get(id) : undefined) ?? historical ?? {};
    });
    return {
      preclose: summarize(schedule.map(({ id }) => fixedById.get(id) ?? {}), liveSettle),
      final: summarize(final, settleDay),
    };
  }
  const { preclose: precloseTotals, final: finalTotals } = balancesFor(races);
  const byVenue = new Map();
  for (const race of races) {
    if (!byVenue.has(race.track)) byVenue.set(race.track, []);
    byVenue.get(race.track).push(race);
  }
  const venueTotals = [...byVenue].map(([track, schedule]) => ({ track, ...balancesFor(schedule) }));
  const diagnostics = [];
  const chosenRows = [];
  const annotated = races.map((race) => {
    const id = race.id;
    const historical = archiveById.get(id);
    const failure = failuresById.get(id);
    const chosen = historical?.score ? historical
      : replayById.get(id) ?? (phase === 'preclose' ? fixedById.get(id) : undefined) ?? failure ?? historical;
    chosenRows.push(chosen ?? {});
    const saved = chosen?.pricePhase === 'final' ? replaySaved.get(id) : fixedSaved.get(id);
    const verified = saved ? existingReport(saved, chosen.pricePhase)
      : historical?.score ? { id, acquired: true, inferred: true, saved: true, reused: true, pricePhase: 'final' } : failure;
    if (verified) diagnostics.push({ ...verified, resultStatus: reconciliation(chosen?.result) ?? (historical?.score ? 'confirmed' : undefined) });
    const final = historical?.score ? historical : replayById.get(id);
    return { ...race, models: modelStatuses(chosen), pricePhase: chosen?.score ? chosen.pricePhase : undefined,
      balances: final ? { final: raceBalances(final) } : undefined,
      purchases: {
        preclose: phase === 'preclose' ? storedPurchaseList(fixedSaved.get(id)) : null,
        final: historical?.score ? purchaseList(historical.score) : storedPurchaseList(replaySaved.get(id)),
      },
    };
  });
  const overviewTotals = summarize(chosenRows, settleDay);
  return { races: annotated, totals: phase === 'final' ? finalTotals : precloseTotals, replayTotals: finalTotals,
    overviewTotals, venueTotals, diagnostics, warning };
}

async function requestIds(request) {
  let body = '';
  for await (const part of request) {
    body += part;
    if (body.length > 2048) return null;
  }
  try {
    const { ids } = JSON.parse(body);
    return Array.isArray(ids) && ids.length > 0 && ids.length <= 5 &&
      ids.every((id) => typeof id === 'string' && /^\d{16}$/.test(id)) && new Set(ids).size === ids.length ? ids : null;
  } catch {
    return null;
  }
}

const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pillars.css', ['pillars.css', 'text/css; charset=utf-8']],
  ['/manifest.webmanifest', ['pwa/manifest.webmanifest', 'application/manifest+json; charset=utf-8']],
  ['/install.js', ['pwa/install.js', 'text/javascript; charset=utf-8']],
  ['/sw.js', ['pwa/sw.js', 'text/javascript; charset=utf-8']],
  ['/icons/keirin-192.png', ['pwa/keirin-192.png', 'image/png']],
  ['/icons/keirin-512.png', ['pwa/keirin-512.png', 'image/png']],
  ['/icons/keirin-maskable-512.png', ['pwa/keirin-maskable-512.png', 'image/png']],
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

const storageError = '検証記録の保存先にアクセスできません。';
const isStorageDenied = (error) => /Vercel Blob:.*(?:403|forbidden)/i.test(error?.message ?? '');

async function publicDay(day, phase) {
  const { races } = await dayCatalog(day, phase);
  return { races: races.map((race) => ({ ...race, models: modelStatuses(null) })),
    totals: [], replayTotals: [], overviewTotals: [], venueTotals: [], diagnostics: [] };
}

async function publicRace(id, phase, fresh) {
  const source = await raceCardSource(id);
  const analysis = await calculateRace(id, phase === 'final' ? 'final' : 'auto', source, fresh);
  let deadline = analysis.deadline;
  if (!deadline) {
    try { deadline = cardDeadline(source.text, source.card); }
    catch { /* The upstream card has no verified closing time yet. */ }
  }
  let result;
  try {
    result = parseSevenResult(source.text, id, source.card.entries, source.card.url);
  } catch {
    result = { status: 'failed' };
  }
  const payouts = result.markets ? Object.fromEntries(Object.entries(result.markets).map(([kind, market]) => [
    markets[kind], market,
  ])) : null;
  const raceBalance = analysis.score ? raceBalances({ score: analysis.score, result: { value: result.markets ? result : null } }) : [];
  return { card: source.card, score: analysis.score, analysis, deadline, payouts, raceBalance, resultStatus: result.status,
    finishes: result.finishes, error: analysis.error, calculationMessage: analysis.calculationMessage };
}

createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'");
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
    const preview = query.get('preview') === '1';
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
    if (request.method === 'POST' && pathname === '/api/day-process') {
      const origin = request.headers.origin;
      if ((origin && new URL(origin).host !== request.headers.host) ||
          request.headers['sec-fetch-site'] === 'cross-site') return send(response, { error: '不正な取得元です' }, 403);
      if (!validDate(day) || !['preclose', 'final'].includes(phase)) {
        return send(response, { error: '日付または検証区分が不正です' }, 400);
      }
      const ids = await requestIds(request);
      if (!ids) return send(response, { error: '対象レースは1〜5件で指定してください' }, 400);
      const archived = preview && (phase === 'preclose' || query.get('catalog') === 'public')
        ? [] : await archivedDay(day).catch(() => []);
      const { races } = await dayCatalog(day, phase, archived);
      const allowed = new Set(races.map((race) => race.id));
      if (ids.some((raceId) => !allowed.has(raceId))) return send(response, { error: '指定日の開催対象外です' }, 400);
      const byId = new Map(archived.map((row) => [row.card.id, row]));
      const reports = await Promise.all(ids.map((raceId) => processRace(day, phase, raceId, byId.get(raceId), preview)));
      return send(response, { reports });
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
        const queryDays = phase === 'final' ? finalDays(start, end) : liveDays(start, end);
        let previewOnly = false;
        const days = await queryDays.catch((error) => {
          if (phase !== 'final' || !isStorageDenied(error)) throw error;
          previewOnly = true;
          return previewDays(start, end);
        });
        return send(response, { status: 'ready', totals: aggregateDays(days), days: days.length, start, end, phase,
          previewOnly, storageUnavailable: days.storageUnavailable });
      }
      const job = report(phase, start, end);
      if (job.status === 'failed') return send(response, { error: job.error }, 503);
      const { status, totals, days } = job;
      return send(response, { status, totals, days, start, end, phase }, status === 'ready' ? 200 : 202);
    }
    if (!validDate(day)) return send(response, { error: '日付が不正です' }, 400);
    if (pathname === '/api/day' && preview) return send(response, await publicDay(day, phase));
    if (pathname === '/api/day' || pathname === '/api/ledger') {
      const dashboard = await dayDashboard(day, phase).catch((error) => {
        if (pathname !== '/api/day' || !isStorageDenied(error)) throw error;
        return publicDay(day, phase).then((value) => ({ ...value, storageUnavailable: true, warning: storageError }));
      });
      return send(response, pathname === '/api/day' ? dashboard : {
        totals: dashboard.totals, replayTotals: dashboard.replayTotals, venueTotals: dashboard.venueTotals, diagnostics: dashboard.diagnostics,
      });
    }
    if (!/^\d{16}$/.test(id) || dateFromId(id) !== day) {
      return send(response, { error: 'レースIDと日付が一致しません' }, 400);
    }
    const fixedOnly = phase === 'preclose' && query.get('record') === 'preclose';
    const fresh = query.get('fresh') === '1';
    if (preview) return send(response, await publicRace(id, phase, fresh));
    try {
      const [rows, saved] = await Promise.all([
        archivedDay(day).catch((error) => { if (isStorageDenied(error)) throw error; return []; }),
        phase === 'preclose' ? readSnapshot(id) : null,
      ]);
      const archived = rows.find(({ card }) => card.id === id);
      if (archived?.score && !(fixedOnly && saved)) {
        const raceBalance = raceBalances(archived);
        return send(response, { ...archived, archived: true, raceBalance });
      }
      const detail = await evaluatedRace(id, phase, saved, archived, fixedOnly, fresh);
      return detail ? send(response, detail) : send(response, { error: 'レース情報を取得できません' }, 404);
    } catch (error) {
      if (!isStorageDenied(error) || fixedOnly) throw error;
      return send(response, await publicRace(id, phase, fresh));
    }
  } catch (error) {
    return send(response, { error: isStorageDenied(error) ? storageError : error instanceof Error ? error.message : '取得できませんでした' }, 503);
  }
}).listen(Number(process.env.PORT || 8080), process.env.LABOQ_HOST || '127.0.0.1');
