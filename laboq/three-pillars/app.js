const $ = (id) => document.getElementById(id);
const modelNames = {
  cross_logit_trio: 'クロスロジット・3連複',
  cross_logit_wide: 'クロスロジット・ワイド',
  rulsif_trio: 'RuLSIF・3連複',
};
const marketNames = {
  '3rentan': '3連単', '3renpuku': '3連複', '2shatan': '2車単', '2shafuku': '2車複',
  wide: 'ワイド', '2wakutan': '2枠単', '2wakufuku': '2枠複',
};
const results = {
  confirmed: '結果確定', pending: '結果未確定', cancelled: '中止・返還', failed: '結果・払戻の取得に失敗',
  unavailable: '払戻未取得', not_offered: '発売なし',
};
const japanDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });
const japanTime = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'medium' });
const days = { preclose: japanDay.format(new Date()), final: '2026-10-31' };
const state = { phase: 'preclose', day: days.preclose, track: '', id: '', races: [] };
const requests = new Map();
const text = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const yen = (value) => Number(value).toLocaleString('ja-JP') + '円';
const percent = (value) => value === null ? '—' : Number(value).toFixed(2) + '%';
function time(value) {
  if (!value) return '未取得';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || /^\d{2}:\d{2}/.test(value) ? text(value) : japanTime.format(date);
}
function token(key) {
  requests.get(key)?.abort();
  const next = new AbortController();
  requests.set(key, next);
  return next;
}
async function api(path, { signal, method = 'GET', id = state.id } = {}) {
  const query = new URLSearchParams({ phase: state.phase, day: state.day, id });
  const response = await fetch('/api/' + path + '?' + query, { signal, method });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'データ取得に失敗しました');
  return value;
}
function setStatus(id, message, error = false) {
  const target = $(id);
  target.textContent = message;
  target.classList.toggle('pillars-error', error);
}
function links() {
  const tracks = [...new Set(state.races.map((r) => r.track))];
  $('venues').replaceChildren(...tracks.map((track) => button(track, track === state.track, 'venue', () => {
    state.track = track;
    state.id = state.races.find((r) => r.track === track)?.id || '';
    links();
    loadRace();
  })));
  $('races').replaceChildren(...state.races.filter((r) => r.track === state.track)
    .sort((a, b) => a.no - b.no).map((r) => button(r.no + 'R', r.id === state.id, 'scope', () => {
      state.id = r.id;
      links();
      loadRace();
    })));
}
function button(label, active, kind, click) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.className = kind + (active ? ' active' : '');
  node.setAttribute('aria-pressed', active);
  node.addEventListener('click', click);
  return node;
}
function setPhase(phase) {
  days[state.phase] = state.day;
  state.phase = phase;
  state.day = days[phase];
  state.track = '';
  state.id = '';
  $('day').value = state.day;
  $('day').min = phase === 'final' ? '2021-01-01' : '';
  $('day').max = phase === 'final' ? '2026-10-31' : '';
  $('phase-detail').textContent = phase === 'preclose'
    ? '締切前に記録したレースを集計します。初回の保存時刻と結果はレース別に確認できます。'
    : '競輪統合データの確定オッズで再計算した仮想収支です。収録期間は2021年1月1日〜2026年10月31日です。';
  for (const control of document.querySelectorAll('[data-phase]')) {
    const active = control.dataset.phase === phase;
    control.classList.toggle('active', active);
    control.setAttribute('aria-pressed', active);
  }
  loadDay();
}
async function loadDay() {
  const { signal } = token('day');
  token('race');
  state.races = [];
  links();
  clearRace();
  setStatus('calendar-status', '開催情報を取得中…');
  loadLedger();
  try {
    const { races } = await api('day', { signal });
    if (signal.aborted) return;
    state.races = races;
    state.track = races.some((r) => r.track === state.track) ? state.track : (races[0]?.track || '');
    state.id = races.some((r) => r.id === state.id && r.track === state.track) ? state.id
      : (races.find((r) => r.track === state.track)?.id || '');
    links();
    setStatus('calendar-status', races.length ? '' : (state.phase === 'final' ? '収録レースなし' : '公開された開催情報なし'));
    if (state.id) loadRace();
  } catch (error) {
    if (!signal.aborted) setStatus('calendar-status', error.message, true);
  }
}
function clearRace() {
  for (const id of ['selected-race', 'snapshot-action', 'prediction', 'race-result']) $(id).replaceChildren();
  setStatus('race-status', '');
}
function renderCard(card) {
  const row = (e) => '<tr><td><span class="car car-' + Number(e.car) + '">' + text(e.car) +
    '</span></td><td>' + text(e.name) + (e.absent ? '（欠場）' : '') + '</td><td>' + text(e.pref) +
    '</td><td>' + text(e.term) + '</td><td>' + text(e.class) + '</td><td>' + text(e.score ?? '—') + '</td></tr>';
  const lines = card.lines?.length ? '<ul class="pillars-lines">' + card.lines.map((line) =>
    '<li>' + line.map(text).join(' – ') + '</li>').join('') + '</ul>' : '<p>公開ライン未取得</p>';
  $('selected-race').innerHTML =
    '<div class="race-header"><div><div class="race-kicker">' + text(card.date) + '<span>' + text(card.grade) +
    '</span></div><h2>' + text(card.track) + ' <span class="race-number">' + text(card.no) +
    '<small>R</small></span> <span class="race-kind">' + text(card.type) + '</span></h2>' +
    (card.source === '競輪統合データ' ? '<p class="pillars-meta">競輪統合データ ・ 締切 ' + time(card.deadline) + '</p>' : '') +
    '</div></div><div class="pillars-card"><h3>出走表</h3><div class="table-wrap"><table>' +
    '<thead><tr><th>車番</th><th>選手</th><th>府県</th><th>期</th><th>級班</th><th>競走得点</th></tr></thead><tbody>' +
    (card.entries || []).map(row).join('') + '</tbody></table></div></div><div class="pillars-card"><h3>ライン</h3>' + lines + '</div>';
}
function renderPredictions(record, phase) {
  const snapshot = record.snapshot;
  const score = snapshot?.score || record.score;
  if (!score) {
    $('prediction').innerHTML = '<div class="pillars-card"><h3>三本柱</h3><p>' +
      text(record.error ? '計算不可 ・ ' + record.error : '締切前の固定記録がありません') + '</p></div>';
    return;
  }
  const crossPicks = new Set(score.pillars.find((p) => p.id === 'cross_logit_trio').tickets.map((t) => t.selection));
  const overlap = new Set(score.pillars.find((p) => p.id === 'rulsif_trio').tickets
    .map((t) => t.selection).filter((selection) => crossPicks.has(selection)));
  let label = '<p class="pillars-meta">モデル版 ' + text(score.model_version) + ' ・ 過去検証・確定オッズ</p>';
  if (phase === 'preclose') {
    label = '<p class="pillars-meta">モデル版 ' + text(score.model_version) + ' ・ 締切前オッズ（JST）<br>' +
      '取得 ' + time(snapshot.source.oddsAt) + ' ／ 保存 ' + time(snapshot.recordedAt) + ' ／ 締切 ' + time(snapshot.deadline) + '</p>';
  }
  const cards = score.pillars.map((pillar) => {
    const market = snapshot?.source.markets[pillar.market];
    const rows = pillar.tickets.map((ticket) => '<tr><td>' + text(ticket.selection) +
      (pillar.market === '3renpuku' && overlap.has(ticket.selection) ? '<span class="pillars-overlap">重複</span>' : '') +
      '</td><td>' + percent(100 * ticket.model_probability) + '</td><td>' + percent(100 * ticket.market_probability) +
      '</td><td>' + Number(ticket.odds_min).toFixed(1) + (ticket.odds_min === ticket.odds_max ? '' : '〜' + Number(ticket.odds_max).toFixed(1)) +
      '</td><td>' + Number(ticket.expected_return_proxy).toFixed(4) + '</td></tr>');
    return '<article class="pillars-card"><h3>' + text(modelNames[pillar.id]) + '</h3><p>' + rows.length +
      '点 ・ 期待値 ' + Number(pillar.threshold).toFixed(2) + '以上' +
      (market ? ' ・ 価格時点 ' + time(market.observedAt) : '') + '</p>' +
      (rows.length ? '<div class="table-wrap"><table><thead><tr><th>組番</th><th>モデル確率</th><th>市場基準確率</th>' +
        '<th>オッズ</th><th>推定期待値</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>' :
        '<p>該当する候補はありません。</p>') + '</article>';
  });
  $('prediction').innerHTML = label + cards.join('');
}
function renderResult(record, phase) {
  const status = phase === 'final' ? 'confirmed' : record.resultStatus;
  const tables = Object.entries(record.payouts || {}).map(([market, value]) => {
    const description = phase === 'final' ? '' : ' ・ ' + (results[value.status] || '');
    const payouts = phase === 'final' ? Object.entries(value).map(([key, yen]) => ({ key, yen })) : value.payouts;
    const detail = payouts.map((r) => '<li>' + text(r.key) + '　' + yen(r.yen) + '</li>').join('');
    const special = value.specialYen ? '<p>特払 ' + yen(value.specialYen) + '</p>' : '';
    const refunds = value.refundCars?.length ? '<p>返還車番 ' + value.refundCars.map(text).join('、') + '</p>' : '';
    return '<details><summary>' + text(marketNames[market] || market) + text(description) +
      '</summary>' + (detail ? '<ul>' + detail + '</ul>' : '') + special + refunds + '</details>';
  });
  const finishes = record.finishes?.length ? '<p>' + record.finishes.map((r) =>
    (r.rank ? r.rank + '着 ' : '') + r.car + '番 ' + (r.name || '') + (r.rank ? '' : ' ' + (r.status || ''))).map(text).join(' ／ ') + '</p>' : '';
  const stakes = (record.raceBalance || []).map((r) => '<li>' + text(modelNames[r.id]) + '　仮想購入 ' + yen(r.stake) +
    ' ／ 払戻 ' + (r.paid === null ? '未照合' : yen(r.paid)) + ' ／ 収支 ' + (r.paid === null ? '—' : yen(r.paid - r.stake)) + '</li>');
  $('race-result').innerHTML = '<div class="pillars-card"><h3>結果・払戻</h3><p>' + text(results[status] || '未取得') +
    '</p>' + finishes + tables.join('') + (stakes.length ? '<h3>レース別 仮想収支</h3><ul>' + stakes.join('') + '</ul>' : '') + '</div>';
}
async function loadRace() {
  const { signal } = token('race');
  clearRace();
  const { id, phase } = state;
  if (!id) return;
  setStatus('race-status', '出走表・ライン・結果を取得中…');
  try {
    const record = await api('race', { signal });
    if (signal.aborted) return;
    renderCard(record.card);
    renderPredictions(record, phase);
    renderResult(record, phase);
    setStatus('race-status', '');
    if (phase === 'preclose' && !record.snapshot && state.day >= japanDay.format(new Date()) && record.resultStatus !== 'confirmed') {
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'outline-button';
      save.textContent = '締切前オッズを取得して固定';
      const status = document.createElement('span');
      status.setAttribute('role', 'status');
      $('snapshot-action').append(save, status);
      save.addEventListener('click', async () => {
        save.disabled = true;
        status.textContent = '全券種のオッズを取得中…';
        try {
          await api('preclose', { method: 'POST', id });
          if (state.id === id && state.phase === phase) {
            loadRace();
            loadLedger();
          }
        } catch (error) {
          status.textContent = '計算不可 ・ ' + error.message;
          status.classList.add('pillars-error');
          save.disabled = false;
        }
      });
    }
  } catch (error) {
    if (!signal.aborted) setStatus('race-status', error.message, true);
  }
}
async function loadLedger() {
  const { signal } = token('ledger');
  $('ledger').replaceChildren();
  setStatus('ledger-status', '収支を集計中…');
  try {
    const value = await api('ledger', { signal });
    if (signal.aborted) return;
    const note = state.phase === 'preclose'
      ? '締切前の固定記録を集計。結果未確定 ' + value.pending + 'R ／ 結果取得失敗 ' + value.fetchFailures + 'R'
      : '確定オッズで再計算。計算不可 ' + value.unavailable + 'R';
    setStatus('ledger-status', note + ' ・ 1点100円');
    const rows = value.totals.map((r) => '<tr><th scope="row">' + text(modelNames[r.id]) + '</th><td>' +
      r.scoredRaces + 'R / ' + r.candidateRaces + 'R</td><td>' + r.tickets + '</td><td>' + yen(r.settledStake) +
      '</td><td>' + yen(r.paid) + '</td><td>' + yen(r.profit) + '</td><td>' + percent(r.roi) + '</td><td>' +
      yen(r.pendingStake) + '</td></tr>');
    $('ledger').innerHTML = '<div class="table-wrap"><table><thead><tr><th>モデル</th><th>計算 / 候補あり</th><th>候補点数</th>' +
      '<th>照合済み購入額</th><th>払戻</th><th>収支</th><th>回収率</th><th>未照合購入額</th></tr></thead><tbody>' +
      rows.join('') + '</tbody></table></div>';
  } catch (error) {
    if (!signal.aborted) setStatus('ledger-status', error.message, true);
  }
}

for (const control of document.querySelectorAll('[data-phase]')) {
  control.addEventListener('click', () => { if (control.dataset.phase !== state.phase) setPhase(control.dataset.phase); });
}
$('day').addEventListener('change', () => {
  if (!$('day').value || !$('day').validity.valid) return;
  state.day = $('day').value;
  loadDay();
});
$('refresh').addEventListener('click', loadDay);
$('refresh-ledger').addEventListener('click', loadLedger);
setPhase('preclose');
