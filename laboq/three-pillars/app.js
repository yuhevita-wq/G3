const models = {
  cross_logit_trio: { title: 'クロスロジット・3連複', short: 'クロス・3連複', style: 'cross', color: '#91f1cd' },
  cross_logit_wide: { title: 'クロスロジット・ワイド', short: 'クロス・ワイド', style: 'wide', color: '#b8b8ff' },
  rulsif_trio: { title: 'RuLSIF・3連複', short: 'RuLSIF・3連複', style: 'density', color: '#f7cc88' },
  wide_consensus: { title: '一致ワイド（クロスロジット × Shin）', short: '一致ワイド', style: 'consensus', color: '#9edcf8' },
};
const markets = { '3rentan': '3連単', '3renpuku': '3連複', '2shatan': '2車単', '2shafuku': '2車複',
  wide: 'ワイド', '2wakutan': '2枠単', '2wakufuku': '2枠複' };
const consensusId = 'wide_consensus';
const consensusNote = '一致ワイドは独立した仮想成績です。クロス・ワイドと同じ組番のため、両者の収支は合算しません。';
const results = { confirmed: '結果確定', pending: '結果未確定', cancelled: '中止・返還',
  failed: '結果取得失敗', unavailable: '払戻未取得', not_offered: '発売なし' };
const el = (id) => document.getElementById(id);
const squash = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const n = (value) => Number(value ?? 0).toLocaleString('ja-JP');
const yen = (value) => value == null ? '—' : n(value) + '円';
const pct = (value) => value == null ? '—' : Number(value).toFixed(2) + '%';
const dateOptions = { timeZone: 'Asia/Tokyo' };
const calendar = new Intl.DateTimeFormat('sv-SE', { ...dateOptions, dateStyle: 'short' });
const dateLabel = new Intl.DateTimeFormat('ja-JP', { ...dateOptions, dateStyle: 'full' });
const clock = new Intl.DateTimeFormat('ja-JP', { ...dateOptions, dateStyle: 'short', timeStyle: 'medium' });
const today = () => calendar.format(new Date());
const label = (day) => dateLabel.format(new Date(day + 'T00:00:00+09:00'));
function time(value) {
  if (!value) return '未取得';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? squash(value) : clock.format(date);
}
const phases = { preclose: '締切前オッズ', final: '確定オッズ' };

const state = { phase: 'preclose', day: today(), view: 'dashboard', list: [], track: '', id: '' };
const active = new Map();
function begin(key) {
  active.get(key)?.abort();
  const controller = new AbortController();
  active.set(key, controller);
  return controller.signal;
}
async function api(path, query = {}, options = {}) {
  const params = new URLSearchParams({ phase: state.phase, day: state.day, id: state.id, ...query });
  const response = await fetch('/api/' + path + '?' + params, options);
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || '取得できませんでした');
  return value;
}
function notice(id, message = '', error = false) {
  el(id).textContent = message;
  el(id).classList.toggle('error', error);
}
function stats(rows) {
  return '<dl class="stat-grid">' + rows.map(([key, value]) =>
    '<div><dt>' + squash(key) + '</dt><dd>' + squash(value) + '</dd></div>').join('') + '</dl>';
}
function table(headings, rows) {
  return '<div class="table-wrap"><table><thead><tr>' + headings.map((head) => '<th scope="col">' + squash(head) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(([first, ...rest]) => '<tr><th scope="row">' + squash(first) + '</th>' +
      rest.map((cell) => '<td>' + squash(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function updateDate() {
  const historical = state.phase === 'final';
  el('phase-note').textContent = historical ? '日付を選ぶと確定オッズで事後検証' : '日付を選ぶと全レースを順次計算。終了後は確定オッズで事後検証';
  el('today').hidden = historical;
  el('day').min = '';
  el('day').max = '';
  for (const id of ['start', 'end']) {
    el(id).min = historical ? '2021-01-01' : '';
    el(id).max = '';
  }
  el('day').value = state.day;
  el('day-label').textContent = label(state.day) + ' ・ ' + phases[state.phase];
}
function show(view, focus = true) {
  state.view = view;
  if (view !== 'dashboard') {
    active.get('detail')?.abort();
    active.get('ledger')?.abort();
    clearTimeout(oddsTimer);
  }
  if (view !== 'performance') active.get('performance')?.abort();
  for (const id of ['dashboard', 'performance']) el(id).hidden = id !== view;
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (view === 'dashboard') {
    loadDay();
    if (state.id) loadRace();
  } else {
    loadReport();
  }
  if (focus) {
    const heading = el(view).querySelector('h1');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function ticketChips(tickets) {
  return '<ul class="purchase-tickets">' + tickets.map((ticket) => {
    const odds = ticket.odds_min === ticket.odds_max ? ticket.odds_min : ticket.odds_min + '–' + ticket.odds_max;
    return '<li><b class="purchase-combination">' + squash(ticket.selection) + '</b><small>' + squash(odds) + '倍</small></li>';
  }).join('') + '</ul>';
}

let purchaseDeadlineTimer;
let purchaseProcessing = false;
let oddsTimer;

function renderPurchases() {
  clearTimeout(purchaseDeadlineTimer);
  const container = el('purchase-groups');
  const expanded = new Map([...container.querySelectorAll('details[data-purchase-group]')]
    .map((details) => [details.dataset.purchaseGroup, details.open]));
  const races = [...state.list].sort((a, b) => a.track.localeCompare(b.track, 'ja') || a.no - b.no);
  const now = Date.now();
  const active = [];
  const expired = [];
  const final = [];
  let nextDeadline = Infinity;
  function trioOnly(list) {
    const groups = list?.groups.filter((group) => group.market === '3renpuku') ?? [];
    return groups.length ? { ...list, groups } : null;
  }
  for (const race of races) {
    const fixed = trioOnly(race.purchases?.preclose);
    const closing = Date.parse(fixed?.deadline);
    if (fixed) {
      if (closing > now) {
        active.push([race, fixed]);
        nextDeadline = Math.min(nextDeadline, closing);
      } else if (!fixed.preview) {
        expired.push([race, fixed]);
      }
    }
    const replay = trioOnly(race.purchases?.final);
    if (replay) final.push([race, replay]);
  }
  const counts = (rows) => n(rows.length) + 'R・' +
    n(rows.reduce((sum, [,list]) => sum + list.groups.reduce((total, model) => total + model.tickets.length, 0), 0)) + '点';
  function listings(rows, price) {
    return rows.map(([race, list]) => {
      const closing = Date.parse(list.deadline);
      const cutoff = Number.isFinite(closing)
        ? '<span class="quiet">締切 ' + new Intl.DateTimeFormat('ja-JP', { ...dateOptions, hour: '2-digit', minute: '2-digit' }).format(closing) + '</span>' : '';
      return '<article class="purchase-race"><header><button type="button" class="purchase-race-link" data-price="' + price + '" data-race="' + squash(race.id) + '">' +
        squash(race.track) + ' ' + squash(race.no) + 'R</button>' + cutoff + '</header>' +
        list.groups.map((group) => '<div class="purchase-model ' + models[group.id].style + '"><strong>' +
          squash(models[group.id].title) + '</strong>' + ticketChips(group.tickets) + '</div>').join('') + '</article>';
    }).join('');
  }
  const empty = purchaseProcessing ? '3連複の買い目を集計中…' : '該当する3連複の買い目はありません。';
  function group(title, items, key, defaultOpen) {
    return '<details class="purchase-group" data-purchase-group="' + key + '"' +
      ((expanded.get(key) ?? defaultOpen) ? ' open' : '') + '><summary>' + title + ' <span>' + counts(items) +
      '</span></summary>' + listings(items, key === 'expired' ? 'preclose' : 'final') + '</details>';
  }
  if (state.phase === 'final') {
    container.innerHTML = '<h3>確定オッズ・事後検証 <span class="quiet">' + counts(final) + '</span></h3>' +
      (final.length ? listings(final, 'final') : '<p class="quiet">' + empty + '</p>');
    return;
  }
  container.innerHTML = '<h3>締切前 <span class="quiet">' + counts(active) + '</span></h3>' +
    (active.length ? listings(active, 'live') : '<p class="quiet">' + empty + '</p>') +
    (expired.length ? group('締切済みの固定記録', expired, 'expired', false) : '') +
    (final.length ? group('確定オッズ・事後検証', final, 'final', !active.length) : '');
  if (Number.isFinite(nextDeadline)) {
    purchaseDeadlineTimer = setTimeout(renderPurchases, Math.min(nextDeadline - now + 10, 2_147_483_647));
  }
}

function renderRaces() {
  const tracks = [...new Set(state.list.map((row) => row.track))];
  if (tracks.length && state.track && !tracks.includes(state.track)) clearRace(true);
  const trackPicker = el('track-picker');
  const trackMarkup = tracks.length ? tracks.map((track) =>
    '<button type="button" class="track-choice" aria-pressed="' + (track === state.track) +
    '" data-track="' + squash(track) + '">' + squash(track.replace(/競輪$/, '')) + '</button>').join('')
    : '<p class="quiet">' + (purchaseProcessing ? '開催を取得中…' : '開催なし') + '</p>';
  if (trackPicker.innerHTML !== trackMarkup) trackPicker.innerHTML = trackMarkup;
  const races = state.list.filter((row) => row.track === state.track).sort((a, b) => a.no - b.no);
  const racePicker = el('race-list');
  const raceMarkup = races.length ? races.map((race) => {
    const groups = race.purchases?.[race.pricePhase]?.groups ?? [];
    const count = groups.filter((group) => group.id !== consensusId).reduce((sum, group) => sum + group.tickets.length, 0);
    const agreement = groups.some((group) => group.id === consensusId && group.tickets.length > 0);
    const hit = race.models?.some(({ status }) => status?.verification === 'settled' && status.hits > 0);
    return '<button type="button" class="race-choice' + (hit ? ' race-hit' : '') + '" data-race="' + squash(race.id) +
      '" aria-pressed="' + (race.id === state.id) + '"><strong>' + squash(race.no) +
      'R</strong>' + (agreement ? '<span class="race-consensus-label">一致ワイド</span>' : '') +
      (hit ? '<span class="race-hit-label">的中</span>' : count ? '<small>' + n(count) + '点</small>' : '') +
      '</button>';
  }).join('') : '<p class="quiet">' + (tracks.length ? '競輪場を選ぶとレース番号が表示されます。' : '開催場を取得するとレースを選べます。') + '</p>';
  if (racePicker.innerHTML !== raceMarkup) racePicker.innerHTML = raceMarkup;
  renderVenueBalance();
  renderPurchases();
}

function clearRace(clearTrack = false) {
  clearTimeout(oddsTimer);
  active.get('detail')?.abort();
  state.id = '';
  state.detailPrice = undefined;
  state.liveDeadline = undefined;
  if (clearTrack) state.track = '';
  el('detail').hidden = true;
}

function renderShinWide(record) {
  const score = record.score ?? record.snapshot?.score;
  const shin = score?.shin_wide;
  const recalculated = record.analysis?.shinWideRecalculated || record.snapshot?.shinWideRecalculated;
  const heading = '<div class="selected-pool shin-wide"><h3>Shin単独・ワイド' +
    (shin ? ' <span class="quiet">' + n(shin.tickets.length) + '点</span>' : '') + '</h3>';
  if (!shin) return heading + '<p class="quiet">' +
    squash(score?.shin_wide_error || (record.error ? 'データ不足' : '未計算')) + '</p></div>';
  const caption = '<p class="quiet">期待値 ' + shin.threshold.toFixed(2) + '以上・下限オッズで判定' +
    (recalculated ? ' ・ 保存済み入力から再計算' : '') + '</p>';
  const rows = shin.tickets.map((t) => [t.selection,
    t.odds_min.toFixed(1) + (t.odds_min === t.odds_max ? '' : '〜' + t.odds_max.toFixed(1)),
    pct(t.shin_probability * 100), t.shin_expected_return_proxy.toFixed(4)]);
  return heading + caption + (rows.length ? table(['組番', 'オッズ', 'Shin確率', 'Shin期待値'], rows)
    : '<p class="quiet">基準を満たす組番なし</p>') + '</div>';
}

function renderRacePicks(groups, context, message = '', record) {
  const consensus = groups.find((group) => group.id === consensusId);
  const balance = record?.raceBalance?.find((row) => row.id === consensusId);
  const summary = groups.filter((group) => group.id !== consensusId && group.tickets.length).map((group) =>
    '<div class="selected-pool ' + models[group.id].style + '"><h3>' + squash(models[group.id].title) +
    ' <span class="quiet">' + n(group.tickets.length) + '点</span></h3>' + ticketChips(group.tickets) + '</div>').join('');
  el('race-picks').innerHTML = '<div class="selected-buy-heading"><h3>買う判定の買い目</h3>' +
    (context ? '<span class="quiet">' + squash(context) + '</span>' : '') + '</div>' +
    (summary || '<p class="quiet">' + squash(message || '買う判定の買い目はありません。') + '</p>') +
    (record ? '<div class="selected-pool consensus"><h3>' + models[consensusId].title + '</h3>' +
      (consensus?.tickets.length ? '<p class="quiet">' + n(consensus.tickets.length) + '点</p>' +
        (consensus.tickets[0].shin_probability == null ? ticketChips(consensus.tickets) : consensusTable(consensus.tickets, balance))
        : '<p class="quiet">' + squash(consensus ? '一致候補なし' : record.score?.consensus_error ?? (record.error ? 'データ不足' : '未計算')) + '</p>') +
      (balance?.stake ? '<p class="quiet">仮想購入 ' + yen(balance.stake) + ' ／ 払戻 ' + yen(balance.paid) +
        ' ／ 収支 ' + yen(balance.paid == null ? null : balance.paid - balance.stake) + '</p>' : '') +
      '</div>' : '') + (record && (record.card || record.score) ? renderShinWide(record) : '');
}

function balanceTable(rows, heading) {
  return '<h3>' + heading + '</h3>' + table(['モデル', '照合済購入額', '払戻', '収支', '未照合購入額'],
    rows.map((r) => r.id === consensusId && !r.scoredRaces
      ? [models[r.id].short, r.unavailable ? 'データ不足' : '未計算', '—', '—', '—']
      : [models[r.id].short, yen(r.settledStake), yen(r.paid),
        r.settledStake ? (r.profit > 0 ? '+' : '') + yen(r.profit) : '—', yen(r.pendingStake)]));
}

function currentBalanceTables(races) {
  return Object.entries({ preclose: '締切前オッズ・今回の照合', final: '確定オッズ・事後検証' })
    .map(([phase, title]) => {
      const rows = races.flatMap((race) => race.balances?.[phase] ?? []);
      if (!rows.length) return '';
      const totals = Object.keys(models).map((id) => ({ id, scoredRaces: 0, settledStake: 0, paid: 0, pendingStake: 0 }));
      for (const row of rows) {
        const model = totals.find((total) => total.id === row.id);
        model.scoredRaces++;
        if (row.paid == null) {
          model.pendingStake += row.stake;
        } else {
          model.settledStake += row.stake;
          model.paid += row.paid;
        }
      }
      for (const model of totals) model.profit = model.paid - model.settledStake;
      return balanceTable(totals, title);
    }).join('');
}

function renderCurrentDayBalance() {
  const { processed, failed } = state.dayProgress;
  const count = state.list.length;
  const coverage = count ? '処理済み ' + n(processed) + ' / ' + n(count) + 'R' +
    (failed ? ' ・ 処理失敗 ' + n(failed) + 'R' : '') : '';
  const tables = currentBalanceTables(state.list);
  el('day-current-balances').innerHTML =
    '<h2>日別収支の途中経過</h2><p class="quiet">各モデル1点100円の仮想収支。' + coverage + '</p>' +
    (tables ? tables + '<p class="quiet">' + consensusNote + '</p>'
      : '<p class="quiet">' + (purchaseProcessing ? '計算結果を取得中…' : '照合できるデータはありません。') + '</p>');
}

function renderVenueBalance() {
  const section = el('venue-balances');
  const venue = state.venueTotals?.find((row) => row.track === state.track);
  const current = state.track ? currentBalanceTables(state.list.filter((row) => row.track === state.track)) : '';
  section.hidden = !venue && !current;
  if (!venue && !current) {
    section.replaceChildren();
    return;
  }
  const hasRecords = (rows) => rows.some((row) => row.scoredRaces > 0);
  const fixed = state.phase === 'preclose' && venue && hasRecords(venue.preclose)
    ? balanceTable(venue.preclose, '締切前の固定記録') : '';
  const final = !current && venue && hasRecords(venue.final) ? balanceTable(venue.final, '確定オッズ・事後検証') : '';
  section.innerHTML = '<h2>' + squash(state.track) + 'の収支</h2>' + (current + fixed + final ||
    '<p class="quiet">この競輪場の集計対象データはまだありません。</p>');
}

function renderDay(value, phase) {
  state.list = value.races;
  state.venueTotals = value.venueTotals;
  if (value.storageUnavailable) {
    el('overview').replaceChildren();
    el('day-balances').textContent = value.warning;
    renderRaces();
    return;
  }

  el('overview').innerHTML = (value.overviewTotals ?? value.totals).map((r) => {
    const model = models[r.id];
    return '<article class="model ' + model.style + '"><h2 class="model-name">' + model.title + '</h2>' +
      '<div class="kpi">' + n(r.candidateRaces) + '<span>候補あり / ' + n(r.scoredRaces) + 'R 計算済</span></div>' +
      stats([
        ['候補なし', n(r.scoredRaces - r.candidateRaces) + 'R'], ['データ不足', n(r.unavailable) + 'R'],
        ['未計算', n(r.unrecorded) + 'R'], ['結果未確定', n(r.pending) + 'R'],
        ['結果・払戻取得失敗', n(r.fetchFailures) + 'R'],
      ]) + '</article>';
  }).join('');
  el('day-balances').innerHTML = phase === 'preclose'
    ? balanceTable(value.totals, '締切前固定記録の日別収支') + balanceTable(value.replayTotals ?? [], '確定オッズ・事後検証の日別収支')
    : balanceTable(value.totals, '確定オッズ・事後検証の日別収支');
  renderRaces();
}

function renderProcessing(rows, done, total) {
  el('processing').hidden = !total;
  const size = (key) => rows.filter((row) => row[key]).length;
  el('processing-counts').innerHTML = stats([
    ['対象・処理済み', n(total) + 'R / ' + n(done) + 'R'],
    ['出走表取得', n(size('card')) + 'R'], ['ライン取得', n(size('line')) + 'R'],
    ['全オッズ取得', n(size('odds')) + 'R'], ['取得成功', n(size('acquired')) + 'R'],
    ['新規推論実行', n(rows.filter((r) => r.executed && !r.reused).length) + 'R'],
    ['新規推論成功', n(rows.filter((r) => r.inferred && !r.reused).length) + 'R'],
    ['推論結果あり', n(size('inferred')) + 'R'],
    ['処理失敗', n(size('error')) + 'R'],
    ['結果照合済み', n(rows.filter((r) => ['confirmed', 'cancelled'].includes(r.resultStatus)).length) + 'R'],
    ['結果未確定', n(rows.filter((r) => r.resultStatus === 'pending').length) + 'R'],
    ['結果取得失敗', n(rows.filter((r) => r.resultStatus === 'failed').length) + 'R'],
  ]);
  const raceById = new Map(state.list.map((race) => [race.id, race]));
  const issues = rows.filter((r) => r.error || r.resultStatus === 'failed');
  el('processing-errors').replaceChildren(...(issues.length ? issues : [{ id: '', error: '失敗記録なし' }]).map((row) => {
    const race = raceById.get(row.id);
    const item = document.createElement('li');
    item.textContent = (race ? race.track + ' ' + race.no + 'R ・ ' : '') +
      (row.step ? row.step + ' ・ ' : '') + (row.error ?? '結果・払戻を取得できません');
    return item;
  }));
}
async function loadForecastBalances() {
  const signal = begin('ledger');
  notice('day-balances', '検証記録を取得中…');
  try {
    const value = await api('ledger', {}, { signal });
    if (signal.aborted) return;
    state.venueTotals = value.venueTotals;
    renderVenueBalance();
    notice('day-balances');
    el('day-balances').innerHTML = balanceTable(value.totals, '締切前固定記録の日別収支') +
      balanceTable(value.replayTotals, '確定オッズ・事後検証の日別収支');
  } catch (error) {
    if (!signal.aborted) notice('day-balances', error.message, true);
  }
}

let dayJob;
function loadDay() {
  const day = state.day;
  const phase = state.phase;
  const key = phase + '/' + day;
  if (dayJob?.key === key) return dayJob.promise;
  dayJob?.controller.abort();
  const controller = new AbortController();
  const { signal } = controller;
  const job = { key, controller };
  dayJob = job;
  job.promise = (async () => {
    for (const id of ['overview', 'race-list', 'day-balances']) el(id).replaceChildren();
    el('processing').hidden = true;
    state.list = [];
    state.venueTotals = [];
    state.dayProgress = { processed: 0, failed: 0 };
    active.get('ledger')?.abort();
    if (phase === 'preclose' && el('stored-review').open) loadForecastBalances();
    purchaseProcessing = true;
    renderCurrentDayBalance();
    renderPurchases();
    renderRaces();
    notice('day-status', '開催一覧を取得中…');
    try {
      const forecast = phase === 'preclose';
      const value = await api('day', { phase, day, ...(forecast ? { preview: '1' } : {}) }, { signal });
      if (signal.aborted) return;
      if (forecast) {
        state.list = value.races;
        renderRaces();
      } else {
        renderDay(value, phase);
      }
      renderCurrentDayBalance();
      const ids = value.races.map((race) => race.id);
      if (!ids.length) {
        purchaseProcessing = false;
        renderCurrentDayBalance();
        renderRaces();
        notice('day-status', value.warning || 'この日付の開催・収録データはありません。');
        return;
      }
      const processed = new Map();
      renderProcessing([], 0, ids.length);
      for (let offset = 0; offset < ids.length; offset += 5) {
        if (signal.aborted) return;
        const selected = ids.slice(offset, offset + 5);
        notice('day-status', '出走表・オッズ取得と三本柱の推論を実行中 ' + processed.size + ' / ' + ids.length + 'R');
        try {
          const batch = await api('day-process', { phase, day, preview: '1',
            ...(value.storageUnavailable ? { catalog: 'public' } : {}) }, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: selected }), signal,
          });
          for (const report of batch.reports) processed.set(report.id, report);
        } catch (error) {
          if (signal.aborted) return;
          for (const id of selected) processed.set(id, { id, step: '一括処理リクエスト', error: error.message });
        }
        if (signal.aborted) return;
        const reports = [...processed.values()];
        renderProcessing(reports, processed.size, ids.length);
        state.dayProgress = { processed: processed.size, failed: reports.filter((report) => report.error).length };
        state.list = state.list.map((row) => {
          const report = processed.get(row.id);
          if (report?.balances) row = { ...row, balances: { ...row.balances, [report.pricePhase]: report.balances } };
          if (report?.models) return { ...row, models: report.models, pricePhase: report.pricePhase,
            purchases: { ...row.purchases, [report.pricePhase]: report.purchases },
          };
          if (report?.error && !row.pricePhase) {
            return { ...row, models: Object.keys(models).map((id) => ({ id, status: 'unavailable' })) };
          }
          return row;
        });
        renderCurrentDayBalance();
        renderRaces();
      }
      purchaseProcessing = false;
      renderCurrentDayBalance();
      renderRaces();
      notice('day-status', '一日分の処理完了 ' + processed.size + ' / ' + ids.length + 'R ・ 推論結果あり ' +
        [...processed.values()].filter((row) => row.inferred).length + 'R');
    } catch (error) {
      if (!signal.aborted) {
        purchaseProcessing = false;
        renderCurrentDayBalance();
        renderRaces();
        notice('day-status', error.message, true);
      }
    }
  })().finally(() => { if (dayJob === job) dayJob = null; });
  return job.promise;
}

function ticketTable(tickets, overlap) {
  return '<div class="table-wrap"><table><thead><tr><th>組番</th><th>市場確率</th><th>推定確率</th><th>期待値</th><th>オッズ</th>' +
    '</tr></thead><tbody>' + tickets.map((t) =>
      '<tr><th scope="row">' + squash(t.selection) + (overlap.has(t.selection) ? '<span class="overlap">重複</span>' : '') +
      '</th><td>' + pct(t.market_probability * 100) + '</td><td>' + pct(t.model_probability * 100) + '</td><td>' +
      t.expected_return_proxy.toFixed(4) + '</td><td>' + t.odds_min.toFixed(1) +
      (t.odds_min === t.odds_max ? '' : '〜' + t.odds_max.toFixed(1)) + '</td></tr>').join('') + '</tbody></table></div>';
}
function consensusTable(tickets, balance) {
  const hits = new Set(balance?.hitSelections);
  return table(['組番', 'オッズ', 'クロス確率', 'クロス期待値', 'Shin確率', 'Shin期待値'],
    tickets.map((t) => [t.selection + (hits.has(t.selection) ? ' 的中' : ''),
      t.odds_min.toFixed(1) + (t.odds_min === t.odds_max ? '' : '〜' + t.odds_max.toFixed(1)),
      pct(t.cross_probability * 100), t.cross_expected_return_proxy.toFixed(4),
      pct(t.shin_probability * 100), t.shin_expected_return_proxy.toFixed(4)]));
}

function renderModels(record) {
  const score = record.score ?? record.snapshot?.score;
  const cross = new Set(score?.pillars.find((p) => p.id === 'cross_logit_trio').tickets.map((t) => t.selection));
  const overlap = new Set(score?.pillars.find((p) => p.id === 'rulsif_trio').tickets.map((t) => t.selection).filter((t) => cross.has(t)));
  el('model-links').innerHTML = Object.entries(models).map(([id, model]) => '<a href="#model-' + id + '">' + model.short + '</a>').join('');
  el('race-models').innerHTML = Object.entries(models).map(([id, model]) => {
    const p = score?.pillars.find((pillar) => pillar.id === id);
    const source = p && (record.analysis?.source ?? record.snapshot?.source)?.markets?.[p.market];
    const balance = record.raceBalance?.find((row) => row.id === id);
    const recalculated = id === consensusId && (record.snapshot?.consensusRecalculated || record.analysis?.consensusRecalculated);
    const missing = record.error || (id === consensusId && score?.consensus_error);
    const caption = recalculated ? ' ・ 保存済み入力から再計算' : '';
    const range = source ? '価格時点 ' + time(source.observedAt) + ' ／ 取得 ' + time(source.fetchedAt)
      : '競輪統合データの確定オッズ ・ 取得時刻の記録なし';
    return '<article id="model-' + id + '" class="model detail ' + model.style + '"><div class="model-header"><h2 class="model-name">' +
      model.title + '</h2><span class="candidate-count">' + (p ? p.tickets.length + '点' : missing ? 'データ不足' : '未計算') +
      '</span></div>' + (p ? '<p class="quiet model-caption">' + range + ' ／ 基準 ' + p.threshold.toFixed(2) +
      (p.market === 'wide' ? ' ・ 下限オッズで判定' : '') + caption + '</p>' : '') +
      (p?.tickets.length ? (id === consensusId ? consensusTable(p.tickets, balance)
        : ticketTable(p.tickets, p.market === '3renpuku' ? overlap : new Set())) :
        '<p class="model-caption">' + squash(p ? '基準を満たす組番なし' : missing || record.calculationMessage || '未計算') + '</p>') +
      (balance ? '<p class="quiet model-caption">仮想購入 ' + yen(balance.stake) + ' ／ 払戻 ' + yen(balance.paid) + ' ／ 収支 ' +
        yen(balance.paid === null ? null : balance.paid - balance.stake) + '</p>' : '') + '</article>';
  }).join('');
}
function renderSupport(record) {
  const entries = (record.card.entries || []).map((e) =>
    [e.car, e.name + (e.absent ? '（欠場）' : ''), e.pref, e.class, e.score ?? '—']);
  const lines = record.card.lines?.length ? '<ul class="line-grid">' + record.card.lines.map((line) =>
    '<li>' + line.map(squash).join(' – ') + '</li>').join('') + '</ul>' : '<p class="quiet">公開ライン未取得</p>';
  const payoutRows = [];
  for (const [market, value] of Object.entries(record.payouts || {})) {
    const final = record.archived === true;
    const payouts = final ? Object.entries(value).map(([key, yen]) => ({ key, yen })) : value.payouts;
    for (const row of payouts) payoutRows.push([markets[market], row.key, yen(row.yen)]);
    if (value.specialYen) payoutRows.push([markets[market], '特払', yen(value.specialYen)]);
    if (value.refundCars?.length) payoutRows.push([markets[market], '返還車番 ' + value.refundCars.join('、'), '—']);
    if (!payouts.length && !value.specialYen) payoutRows.push([markets[market], results[value.status] || '未取得', '—']);
  }
  const finishes = (record.finishes || []).map((r) => (r.rank ? r.rank + '着 ' : '') +
    r.car + '番 ' + (r.name || '') + (r.rank ? '' : ' ' + (r.status || '')));
  const status = record.archived ? '結果確定' : results[record.resultStatus] || '結果未取得';
  el('race-support').innerHTML = '<section class="support race-results" aria-label="結果・払戻">' +
    '<h3>結果・払戻</h3><p class="quiet">' + squash(status) + '</p>' +
    (finishes.length ? '<p>' + finishes.map(squash).join(' ／ ') + '</p>' : '') +
    (payoutRows.length ? table(['券種', '組番・状況', '払戻'], payoutRows) : '') +
    '</section><details class="support"><summary>出走表・ライン</summary><h3>ライン</h3>' + lines +
    '<h3>出走表</h3>' + table(['車番', '選手', '府県', '級班', '競走得点'], entries) + '</details>';
}
function scheduleOddsRefresh() {
  clearTimeout(oddsTimer);
  const { id, liveDeadline } = state;
  if (liveDeadline == null || document.hidden) return;
  const remaining = liveDeadline - Date.now();
  const cadence = remaining <= 300_000 ? 10_000 : 30_000;
  oddsTimer = setTimeout(() => {
    if (state.view !== 'dashboard' || state.id !== id) return;
    if (liveDeadline <= Date.now()) {
      renderRacePicks([], '締切済み', '確定オッズの公開を確認中です。');
      el('model-detail').hidden = true;
    }
    loadRace(true);
  }, Math.min(cadence, Math.max(0, remaining + 10)));
}

function renderRace(record) {
  const {card, snapshot} = record;
  const score = record.score ?? snapshot?.score;
  const pricePhase = score?.pillars[0]?.price_phase;
  const liveView = pricePhase === 'preclose' && Boolean(record.analysis?.score);
  const context = pricePhase === 'final' ? '確定オッズ・事後検証'
    : pricePhase === 'preclose' ? (liveView ? '締切前オッズ' : '締切前の固定記録')
    : phases[state.phase];
  const cutoff = snapshot?.deadline ?? record.deadline ?? record.analysis?.deadline;
  el('race-heading').innerHTML = '<div class="race-heading"><h2>' + squash(card.track) + ' ' + card.no + 'R</h2><p class="quiet">' +
    squash(label(card.date)) + ' ・ ' + squash([card.grade, card.type].filter(Boolean).join(' / ')) + ' ・ ' + context +
    (score ? ' ・ ' + squash(score.model_version) : '') +
    (snapshot ? '<br>固定保存 ' + time(snapshot.recordedAt) : '') +
    (cutoff ? (snapshot ? ' ／ ' : '<br>') + '締切 ' + time(cutoff) + '（日本時間）' : '') + '</p></div>';
  const deadline = Date.parse(cutoff);
  const closedLiveView = liveView && deadline <= Date.now();
  const pickLabel = pricePhase === 'preclose' && deadline <= Date.now()
    ? (liveView ? '締切済み' : '締切済みの固定記録') : context;
  renderRacePicks(closedLiveView ? [] : score?.pillars ?? [], pickLabel,
    closedLiveView ? '締切を過ぎました。確定オッズの公開後に事後検証できます。'
      : !score ? record.error || record.calculationMessage || '買い目は未計算です。' : '', closedLiveView ? null : record);
  const source = record.analysis?.source ?? snapshot?.source;
  if (source?.oddsAt) {
    const times = ['3renpuku', 'wide'].filter((key) => source.markets?.[key]?.observedAt)
      .map((key) => markets[key] + ' ' + time(source.markets[key].observedAt));
    const timing = document.createElement('p');
    timing.className = 'quiet';
    timing.textContent = (times.length ? '提供元のオッズ時刻 ' + times.join(' ／ ') + ' ・ ' : '') +
      'アプリ取得 ' + time(source.oddsAt) + '（日本時間）';
    el('race-picks').prepend(timing);
  }
  renderModels(record);
  el('model-detail').hidden = !score || closedLiveView;
  renderSupport(record);
  const refreshable = state.phase === 'preclose' && !state.detailPrice && pricePhase !== 'final' &&
    (!Number.isFinite(deadline) || deadline > Date.now()) && card.date >= today();
  state.liveDeadline = refreshable ? (Number.isFinite(deadline) ? deadline : Infinity) : undefined;
  if (refreshable) {
    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.className = 'button';
    refresh.textContent = '最新オッズに更新';
    refresh.addEventListener('click', () => loadRace(true));
    el('capture').append(refresh);
    scheduleOddsRefresh();
  }
}
async function loadRace(refresh = false) {
  clearTimeout(oddsTimer);
  const signal = begin('detail');
  if (refresh) {
    for (const button of el('capture').querySelectorAll('button')) button.disabled = true;
    notice('detail-status', '最新オッズを取得中…');
  } else {
    state.liveDeadline = undefined;
    for (const id of ['race-heading', 'model-links', 'capture', 'race-models', 'race-support']) el(id).replaceChildren();
    el('detail').hidden = false;
    el('model-detail').hidden = true;
    el('model-detail').open = false;
    const chosen = state.list.find((row) => row.id === state.id);
    const price = state.detailPrice ?? (chosen?.purchases?.final || state.phase === 'final' ? 'final' : 'preclose');
    const picks = chosen?.purchases?.[price];
    const expired = price === 'preclose' && Date.parse(picks?.deadline) <= Date.now();
    const list = picks?.preview && expired ? null : picks;
    const context = (price === 'final' ? '確定オッズ・事後検証'
      : expired ? '締切済みの固定記録' : '締切前');
    if (chosen) {
      el('race-heading').innerHTML = '<div class="race-heading"><h2>' + squash(chosen.track) +
        ' ' + squash(chosen.no) + 'R</h2></div>';
    }
    renderRacePicks(list?.groups ?? [], list ? context : '', '買い目を確認中…',
      list?.groups.some((group) => group.id === consensusId) ? {} : undefined);
    notice('detail-status', list ? '' : 'レース情報を取得中…');
  }
  try {
    const query = state.detailPrice === 'preclose' ? { record: 'preclose' }
      : state.detailPrice === 'final' ? { phase: 'final' } : {};
    const forecast = state.phase === 'preclose' && state.detailPrice !== 'preclose';
    const record = await api('race', { ...query, ...(forecast ? { preview: '1' } : {}),
      ...(refresh ? { fresh: '1' } : {}) }, { signal });
    if (signal.aborted) return;
    el('capture').replaceChildren();
    renderRace(record);
    notice('detail-status');
  } catch (error) {
    if (!signal.aborted) {
      for (const button of el('capture').querySelectorAll('button')) button.disabled = false;
      notice('detail-status', error.message, true);
      if (state.liveDeadline > Date.now()) scheduleOddsRefresh();
      else if (state.liveDeadline != null) {
        renderRacePicks([], '締切済み', '確定オッズを取得できませんでした。');
        el('model-detail').hidden = true;
      }
    }
  }
}

function periodDefaults() {
  const end = state.day;
  const start = new Date(end + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 6);
  const first = start.toISOString().slice(0, 10);
  el('start').value = state.phase === 'final' && first < '2021-01-01' ? '2021-01-01' : first;
  el('end').value = end;
}
function drawTrend(canvas, row, color) {
  const width = 520;
  const height = 112;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const values = [0, ...row.series.map((p) => p.profit)];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i) => 12 + i * (width - 24) / (values.length - 1);
  const y = (value) => min === max ? height / 2 : 12 + (height - 24) * (max - value) / (max - min);
  ctx.strokeStyle = '#5b7070';
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(12, y(0));
  ctx.lineTo(width - 12, y(0));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((value, i) => i ? ctx.lineTo(x(i), y(value)) : ctx.moveTo(x(i), y(value)));
  ctx.stroke();
}
function renderReport(value) {
  el('report-models').innerHTML = value.totals.map((row) => {
    const model = models[row.id];
    const direction = row.profit > 0 ? ' positive' : row.profit < 0 ? ' negative' : '';
    return '<article class="model ' + model.style + '"><h2 class="model-name">' + model.title + '</h2>' +
      '<div class="kpi' + direction + '">' + (row.settledStake ? yen(row.profit) : '—') + '<span>累積収支</span></div>' +
      (row.series.length ? '<canvas class="trend" id="trend-' + row.id +
        '" role="img" aria-label="累積収支の推移。日別の値は下の表に掲載。"></canvas><div class="trend-caption"><span>' +
        squash(row.series[0].day) + '</span><span>' + squash(row.series.at(-1).day) + '</span></div>' : '') +
      stats([
        ['参加', n(row.candidateRaces) + 'R'], ['計算済', n(row.scoredRaces) + 'R'], ['照合済み参加', n(row.settledRaces) + 'R'],
        ['実測的中', n(row.hitRaces) + 'R / ' + n(row.hits) + '点'], ['実測レース的中率', pct(row.raceHitRate)], ['回収率', pct(row.roi)],
        ['照合済み仮想購入額', yen(row.settledStake)], ['払戻', yen(row.paid)], ['未照合仮想購入額', yen(row.pendingStake)],
        ['データ不足', n(row.unavailable) + 'R'], ['未計算', n(row.unrecorded) + 'R'], ['結果未確定', n(row.pending) + 'R'], ['結果・払戻取得失敗', n(row.fetchFailures) + 'R'],
      ]) + '</article>';
  }).join('');
  const seriesByDay = new Map();
  for (const row of value.totals) {
    const canvas = el('trend-' + row.id);
    if (canvas) drawTrend(canvas, row, models[row.id].color);
    for (const point of row.series) {
      if (!seriesByDay.has(point.day)) seriesByDay.set(point.day, {});
      seriesByDay.get(point.day)[row.id] = point;
    }
  }
  el('report-days').innerHTML = '<p class="quiet">' + consensusNote + '</p>' + (seriesByDay.size ? '<h2>日別収支と累積収支</h2>' +
    table(['開催日', ...Object.values(models).map((m) => m.short + ' 日別 / 累積')],
      [...seriesByDay.entries()].reverse().map(([day, data]) => [day, ...Object.keys(models).map((id) =>
        yen(data[id]?.daily) + ' / ' + yen(data[id]?.profit))])) : '');
}
async function loadReport() {
  const signal = begin('performance');
  const start = el('start').value;
  const end = el('end').value;
  el('report-models').replaceChildren();
  el('report-days').replaceChildren();
  if (!start || !end || start > end) return notice('report-status', '開始日と終了日を確認してください。', true);
  notice('report-status', phases[state.phase] + ' ・ ' + start + ' 〜 ' + end + ' を集計中…');
  try {
    while (!signal.aborted) {
      const value = await api('performance', { start, end }, { signal });
      if (signal.aborted) return;
      if (value.status === 'ready') {
        renderReport(value);
        const source = value.previewOnly ? '今回の確定オッズ検証分（保存済み記録は取得できません）'
          : value.storageUnavailable ? '競輪統合データ・今回の確定オッズ検証分（一部の保存済み記録は取得不可）'
          : state.phase === 'final' ? '収録レース・事後検証' : '固定記録・取得失敗記録';
        notice('report-status', phases[state.phase] + ' ・ ' + start + ' 〜 ' + end + ' ・ ' + source + ' ' + n(value.days) + '日分');
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  } catch (error) {
    if (!signal.aborted) notice('report-status', error.message, true);
  }
}

for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => show(button.dataset.view));
for (const button of document.querySelectorAll('[data-phase]')) button.addEventListener('click', () => {
  if (state.phase === button.dataset.phase) return;
  state.phase = button.dataset.phase;
  clearRace();
  for (const tab of document.querySelectorAll('[data-phase]')) tab.setAttribute('aria-pressed', String(tab === button));
  updateDate();
  periodDefaults();
  show(state.view === 'performance' ? 'performance' : 'dashboard');
});
el('dashboard').addEventListener('click', (event) => {
  const track = event.target.closest('[data-track]');
  if (track) {
    if (state.track !== track.dataset.track) {
      clearRace();
      state.track = track.dataset.track;
      renderRaces();
    }
    return;
  }
  const button = event.target.closest('[data-race]');
  if (!button) return;
  const race = state.list.find((row) => row.id === button.dataset.race);
  if (!race) return;
  state.track = race.track;
  state.id = race.id;
  state.detailPrice = button.dataset.price === 'live' ? undefined : button.dataset.price;
  renderRaces();
  loadRace();
  if (button.dataset.price) el('detail').scrollIntoView({ block: 'start' });
});
el('day').addEventListener('change', () => {
  if (!el('day').value || !el('day').validity.valid) return;
  state.day = el('day').value;
  clearRace();
  updateDate();
  periodDefaults();
  loadDay();
});
el('today').addEventListener('click', () => {
  state.day = today(); clearRace(); updateDate(); periodDefaults(); loadDay();
});
el('refresh').addEventListener('click', () => {
  loadDay();
  if (state.id) loadRace(true);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(oddsTimer);
  else if (state.view === 'dashboard' && state.id && state.liveDeadline != null) scheduleOddsRefresh();
});
el('stored-review').addEventListener('toggle', () => {
  if (state.phase !== 'preclose') return;
  if (el('stored-review').open) loadForecastBalances();
  else active.get('ledger')?.abort();
});
el('period').addEventListener('submit', (event) => { event.preventDefault(); loadReport(); });
updateDate();
periodDefaults();
show('dashboard', false);
