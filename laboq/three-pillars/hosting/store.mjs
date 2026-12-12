import { get, list, put } from '@vercel/blob';
import { gunzipSync } from 'node:zlib';

const privateBlob = { access: 'private' };
async function bytes(path, missing = false) {
  const blob = await get(path, { ...privateBlob, useCache: false });
  if (!blob) {
    if (missing) return null;
    throw new Error('この期間の確定オッズ検証データは取込中です');
  }
  if (blob.statusCode !== 200) throw new Error('保存データを読み取れません');
  return Buffer.from(await new Response(blob.stream).arrayBuffer());
}
async function save(path, value, overwrite = false) {
  await put(path, JSON.stringify(value), {
    ...privateBlob, addRandomSuffix: false, allowOverwrite: overwrite,
    contentType: 'application/json',
  });
}
async function read(path) {
  const data = await bytes(path, true);
  return data ? JSON.parse(data) : null;
}
const persistedScores = new Map();

function readScore(path) {
  if (persistedScores.has(path)) return persistedScores.get(path);
  const pending = read(path).then((value) => {
    if (!value && persistedScores.get(path) === pending) persistedScores.delete(path);
    return value;
  }).catch((error) => {
    if (persistedScores.get(path) === pending) persistedScores.delete(path);
    throw error;
  });
  persistedScores.set(path, pending);
  if (persistedScores.size > 512) persistedScores.delete(persistedScores.keys().next().value);
  return pending;
}

async function files(prefix) {
  const rows = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    rows.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return rows;
}
const snapshotPath = (day, id) => 'live/records/' + day + '/' + id + '.json';
const failurePath = (day, id) => 'live/attempts/' + day + '/' + id + '.json';

export const hostedRecords = {
  read: (day, id) => readScore(snapshotPath(day, id)),
  async save(day, id, value) {
    const path = snapshotPath(day, id);
    try {
      await save(path, value);
      return value;
    } catch (error) {
      const stored = await read(path);
      if (!stored) throw error;
      return stored;
    }
  },
  readReplay: (day, id) => readScore('live/replays/' + day + '/' + id + '.json'),
  async saveReplay(day, id, value) {
    const path = 'live/replays/' + day + '/' + id + '.json';
    try {
      await save(path, value);
      return value;
    } catch (error) {
      const stored = await read(path);
      if (!stored) throw error;
      return stored;
    }
  },
  readSettlement: (day, id) => read('live/settlements/' + day + '/' + id + '.json'),
  saveSettlement: (day, id, result) => save('live/settlements/' + day + '/' + id + '.json', result, true),
  saveProcessing: (day, mode, id, value) => save('live/processing-' + mode + '/' + day + '/' + id + '.json', value, true),
  async attempt(day, id, error) {
    await save(failurePath(day, id), { id, error, recordedAt: new Date().toISOString() }, true);
  },
  lastError: (day, id) => read(failurePath(day, id)),
  async range(kind, start, end) {
    const pattern = start === end ? start + '/' : '';
    const roots = await files('live/' + kind + '/' + pattern);
    const paths = roots.map((blob) => [blob.pathname, blob.pathname.split('/')[2]])
      .filter(([, day]) => day >= start && day <= end);
    const rows = [];
    for (let i = 0; i < paths.length; i += 8) {
      rows.push(...await Promise.all(paths.slice(i, i + 8).map(async ([path, day]) => ({
        day, value: await (['records', 'replays'].includes(kind) ? readScore(path) : read(path)),
      }))));
    }
    return rows.filter((row) => row.value).sort((a, b) => a.day.localeCompare(b.day));
  },
};

// The pinned canonical manifest has no file for these months.
const missingMonths = new Set(['2021-01', '2021-04', '2021-12']);
const months = new Map();
const archiveVersions = ['three-pillars-wide-consensus-v2', 'three-pillars-v1'];
const archivePath = (version, month) => 'archive/' + version + '/' + month + '.json.gz';

async function readArchiveMonth(month) {
  for (const version of archiveVersions) {
    const data = await bytes(archivePath(version, month), true);
    if (data) return JSON.parse(gunzipSync(data, { maxOutputLength: 24 * 1024 * 1024 }));
  }
  throw new Error('この期間の確定オッズ検証データは取込中です');
}
export function archiveMonth(month) {
  if (missingMonths.has(month)) return Promise.resolve({ rows: [], totals: [] });
  if (months.has(month)) return months.get(month);
  const pending = readArchiveMonth(month)
    .catch((error) => { months.delete(month); throw error; });
  months.set(month, pending);
  if (months.size > 5) months.delete(months.keys().next().value);
  return pending;
}

export async function publishArchiveMonth(month, buffer) {
  const archive = JSON.parse(gunzipSync(buffer, { maxOutputLength: 24 * 1024 * 1024 }));
  if (!archive.rows?.length || archive.month !== month || !archiveVersions.includes(archive.version) ||
      archive.rows.length > 4000 || archive.rows.some((row) => !row.card?.date?.startsWith(month + '-') ||
        (row.score && row.score.pillars?.some((pillar) => pillar.price_phase !== 'final')))) {
    throw new Error('取込データの形式が不正です');
  }
  if (archive.version === archiveVersions[0] && archive.rows.some((row) =>
    row.score && !row.score.consensus_error && row.score.pillars[3]?.id !== 'wide_consensus')) {
    throw new Error('一致ワイドの検証結果がありません');
  }
  await put(archivePath(archive.version, month), buffer, {
    ...privateBlob, addRandomSuffix: false, allowOverwrite: true, contentType: 'application/gzip',
  });
  months.delete(month);
  return archive.rows.length;
}
