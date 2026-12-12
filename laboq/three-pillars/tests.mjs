import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFeatures } from './live-input.mjs';
import { aggregateDays, raceStatus, settleHistorical, settleLive, summarize } from './ledger.mjs';

const entries = Array.from({ length: 5 }, (_, index) => ({
  car: index + 1, name: '選手' + (index + 1), key: 'key' + index, class: 'A1', pref: '東京', term: 90,
}));
const card = {
  id: '2820260903030001', date: '2026-09-05', track: '立川', grade: 'F1', type: 'Ａ級一般',
  no: 1, entries, lines: [[3, 1], [2], [5, 4]],
};
function officialCard({ blankScore = false, amended = false } = {}) {
  const columns = '競走得点,S,B,逃,捲,差,マ,1着,2着,3着,着外,勝率,2連対率,3連対率'.split(',');
  const headings = columns.map((c) => '<th>' + c + '</th>').join('');
  const rows = entries.slice().reverse().map((e) => {
    const changed = amended && e.car === 1;
    const gear = changed ? '<span class="before">3.92</span><br><span class="after">3.93</span>' : '3.92';
    const fields = [changed ? 'SS' : 'A1', '追', gear, blankScore ? '—' : '84.00', '3', '1', '0', '1',
      '3', '2', '3', '3', '3', '11', '15.0', '30.0', '45.0'];
    return '<tr><td class="num">' + e.car + '</td><td class="rider">' + e.name +
      '<span class="home">東京 / 32 / 90</span></td>' + fields.map((c) => '<td>' + c + '</td>').join('') + '</tr>';
  }).join('');
  return '<dt>発走予定</dt><dd>10:45</dd><dt class="bet">投票締切</dt><dd>10:40</dd>' +
    '<table class="racecard_table"><tr>' + headings + '</tr>' + rows + '</table>';
}
test('公開カードの列と車番順を推論入力に対応させる', () => {
  const features = cardFeatures(officialCard(), card);
  assert.deepEqual(features.entries.map((e) => e.car_no), [1, 2, 3, 4, 5]);
  assert.deepEqual(features.entries.map((e) => e.line_position), [2, 1, 1, 2, 1]);
  assert.equal(features.race.race_type, 'A級一般');
  assert.equal(features.race.deadline, '2026-09-05T10:40:00+09:00');
  assert.equal(features.entries[0].top3_rate, 45);
  assert.equal(features.entries[0].s_count, 3);
});
test('S級S班と公式出走表の変更後ギヤ倍率を使う', () => {
  const revised = { ...card, entries: entries.map((e) => e.car === 1 ? { ...e, class: 'SS' } : e) };
  const features = cardFeatures(officialCard({ amended: true }), revised);
  assert.equal(features.entries[0].class, 'SS');
  assert.equal(features.entries[0].gear, 3.93);
});
test('欠損した得点、未取得ライン、欠場を計算に通さない', () => {
  assert.throws(() => cardFeatures(officialCard({ blankScore: true }), card), /scoreが未取得/);
  assert.throws(() => cardFeatures(officialCard(), { ...card, lines: null }), /公開ライン/);
  const cancelled = { ...card, entries: entries.map((e) => ({ ...e, absent: e.car === 1 })) };
  assert.throws(() => cardFeatures(officialCard(), cancelled), /欠場/);
});
const score = {
  race_id: card.id,
  pillars: [
    { id: 'cross_logit_trio', market: '3renpuku', tickets: [{ selection: '1-2-3' }] },
    { id: 'cross_logit_wide', market: 'wide', tickets: [{ selection: '1-2' }, { selection: '1-3' }] },
    { id: 'rulsif_trio', market: '3renpuku', tickets: [{ selection: '1-2-3' }] },
  ],
};
test('過去収支はワイド複数的中を合算し、3連複の重複はモデルごとに計上する', () => {
  const record = { score, payouts: { '3renpuku': { '1-2-3': 900 }, wide: { '1-2': 240, '1-3': 360 } } };
  const totals = summarize([record], settleHistorical);
  assert.deepEqual(totals.map(({ settledStake, paid }) => [settledStake, paid]), [[100, 900], [200, 600], [100, 900], [0, 0]]);
});
test('締切前記録の未照合額は回収率から独立し、確定ワイドは全額を合算する', () => {
  const id = 'cross_logit_wide';
  const result = { raceId: card.id, markets: { wide: {
    status: 'confirmed', payouts: [{ key: '1-2', yen: 240 }, { key: '1-3', yen: 360 }],
    refundCars: [], refundFrames: [], allRefund: false,
  } } };
  assert.equal(settleLive(score, result, id).paid, 600);
  assert.equal(settleLive(score, null, id).paid, null);
  const total = summarize([{ score, result: null }], (r, pillar) => settleLive(r.score, r.result, pillar))[1];
  assert.equal(total.roi, null);
  assert.equal(total.pendingStake, 200);
  assert.equal(total.settledStake, 0);
});

test('モデル別の日別・累積収支と結果未確定・取得失敗を区別する', () => {
  const result = { score, payouts: { '3renpuku': { '1-2-3': 900 }, wide: { '1-2': 240, '1-3': 360 } } };
  const totals = summarize([result, { error: 'データ不足' }, {}], settleHistorical);
  const combined = aggregateDays([
    { day: '2026-09-05', totals },
    { day: '2026-09-06', totals },
  ]);
  const cross = combined.find((r) => r.id === 'cross_logit_trio');
  const wide = combined.find((r) => r.id === 'cross_logit_wide');
  assert.deepEqual(cross.series.map((r) => [r.daily, r.profit]), [[800, 800], [800, 1600]]);
  assert.deepEqual([wide.hitRaces, wide.hits, wide.profit, wide.unavailable, wide.unrecorded], [2, 4, 800, 2, 2]);
  assert.equal(raceStatus({ score, result: { status: 'pending' } }, 'cross_logit_wide').verification, 'pending');
  assert.equal(raceStatus({ score, result: { status: 'failed' } }, 'cross_logit_wide').verification, 'failed');
  assert.equal(raceStatus({ error: 'オッズ未取得' }, 'cross_logit_wide'), 'unavailable');
  assert.equal(raceStatus({}, 'cross_logit_wide'), 'unrecorded');
});

test('一致ワイドの旧記録は未計算で、的中と収支は独立して集計する', () => {
  const payouts = { '3renpuku': { '1-2-3': 900 }, wide: { '1-2': 240, '1-3': 360 } };
  const legacy = { score, payouts };
  const agreement = { id: 'wide_consensus', market: 'wide', tickets: [{ selection: '1-3' }] };
  const upgraded = { score: { ...score, pillars: [...score.pillars, agreement] }, payouts };
  assert.equal(raceStatus(legacy, agreement.id), 'unrecorded');
  const prior = summarize([legacy], settleHistorical);
  const now = summarize([legacy, upgraded], settleHistorical);
  assert.deepEqual(now.map(({ settledStake, paid }) => [settledStake, paid]), [[200, 1800], [400, 1200], [200, 1800], [100, 360]]);
  const totals = aggregateDays([{ day: '2026-09-05', totals: prior.slice(0, 3) }, { day: '2026-09-06', totals: now }]);
  const consensus = totals.find((row) => row.id === agreement.id);
  assert.equal(consensus.unrecorded, 2);
  assert.equal(consensus.scoredRaces, 1);
  assert.deepEqual(consensus.series, [{ day: '2026-09-06', daily: 260, profit: 260 }]);
});
