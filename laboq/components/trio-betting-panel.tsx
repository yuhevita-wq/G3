'use client';

import {useEffect, useMemo, useState} from 'react';
import {Download, RefreshCw} from 'lucide-react';
import type {Entry, Race} from '@/lib/bank';
import type {HaruqSeed} from '@/lib/haruq-seed';
import {settleVehicleTickets, type SevenMarkets, type SevenResult} from '@/lib/seven-markets';
import {liveTrioPriceAvailable, TRIO_RULE, trioCandidates, trioGroup, trioMarketRisk, trioOffers} from '@/lib/trio-strategy';
import calibration from '@/public/research/trio/calibration.json';
import markModel from '@/public/research/trio-marks/model.json';
import markStudy from '@/public/research/trio-marks/summary.json';
import {scoreTrioMarks, trioMarkFeatures} from '@/lib/trio-marks';
import {rankTrioWithLine, TRIO_RACE_POLICY, trioRaceBandLabel, trioRaceGatePasses, trioRacePrice,
  trioRaceReturn, type RaceGateCell} from '@/lib/trio-race-gate';
import raceStudy from '@/public/research/trio-race-gate/summary.json';

const pct = (p: number | null) => p === null ? '—' : `${(p * 100).toFixed(1)}%`;
const cash = (yen: number) => `${yen.toLocaleString('ja-JP')}円`;
const combo = (key: string) => key.replaceAll('-', '＝');
const raceCells: Record<string, RaceGateCell> = raceStudy.cells;
const {points, unit, minRaces, validationEnd} = TRIO_RACE_POLICY;
const periods = [['discovery', '2026年1〜3月'], ['validation', '2026年4〜6月']] as const;
const grades: Record<string, string> = {A12: 'A級1・2班', A3: 'A級チャレンジ', S: 'S級'};
const comparison = markStudy.results.holdout;
const comparisons = [
  ['印モデル上位3点', comparison.mark3],
  ['従来の2人軸・相手3人', comparison.fixedTwoAxis3],
  ['市場人気上位3点', comparison.market3],
  ['印と価格で最大3点', comparison.price3],
] as const;
const jpTime = new Intl.DateTimeFormat('ja-JP', {timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});

async function getData<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, {signal, cache: 'no-store'});
  if (!response.ok) throw Error('公開データを取得できませんでした');
  return response.json();
}

function sameField(left: Entry[], right: Entry[]) {
  const active = (entries: Entry[]) => entries.filter(e => !e.absent).map(e => `${e.car}/${e.key}`).sort().join('|');
  return active(left) === active(right);
}

export default function TrioBettingPanel({race, entries, axes, linePending}: {
  race: Race; entries: Entry[]; axes: HaruqSeed['axes']; linePending: boolean;
}) {
  const [book, setBook] = useState<SevenMarkets | null>(null);
  const [result, setResult] = useState<SevenResult | null>(null);
  const [marketState, setMarketState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [resultFailed, setResultFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const ctrl = new AbortController();
    let busy = false;
    let settled = false;
    let latestMarket: SevenMarkets | null = null;
    const load = async () => {
      if (busy || ctrl.signal.aborted) return;
      busy = true;
      const markets = latestMarket?.markets.trio.phase === 'final' && latestMarket.markets.trifecta.phase === 'final' &&
          latestMarket.markets.trio.status === 'available' && latestMarket.markets.trifecta.status === 'available'
        ? Promise.resolve(latestMarket)
        : getData<SevenMarkets>(`/api/markets?id=${race.id}`, ctrl.signal);
      const results = settled ? Promise.resolve(null) : getData<SevenResult>(`/api/market-results?id=${race.id}`, ctrl.signal);
      await Promise.all([
        markets.then(value => {
          if (ctrl.signal.aborted) return;
          latestMarket = value;
          setBook(value);
          setMarketState('loaded');
        }).catch(() => {
          if (ctrl.signal.aborted) return;
          setBook(null);
          setMarketState('failed');
        }),
        results.then(value => {
          if (!value || ctrl.signal.aborted || value.raceId !== race.id) return;
          settled = value.status === 'cancelled' || value.markets.trio.status === 'confirmed' || value.markets.trio.allRefund;
          setResult(value);
          setResultFailed(false);
        }).catch(() => { if (!ctrl.signal.aborted) setResultFailed(true); }),
      ]);
      if (!ctrl.signal.aborted) setNow(Date.now());
      busy = false;
    };
    void load();
    const polling = window.setInterval(load, 45_000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      ctrl.abort();
      window.clearInterval(polling);
      window.clearInterval(clock);
    };
  }, [race.id, refresh]);

  const matching = book?.raceId === race.id && sameField(entries, book.entries);
  const market = matching ? book.markets.trio : null;
  const group = trioGroup(entries);
  const [fieldSize, grade] = group.split('/');
  const activeCars = useMemo(() => entries.filter(e => !e.absent).map(e => e.car), [entries]);
  const candidates = useMemo(() => trioCandidates(entries, axes), [entries, axes]);
  const risk = useMemo(() => matching ? trioMarketRisk(activeCars, book.markets.trifecta) : null,
    [matching, book, activeCars]);
  const {offers} = useMemo(() => trioOffers(candidates, market, group, calibration.cells), [candidates, market, group]);
  const scored = useMemo(() => scoreTrioMarks(trioMarkFeatures(entries, axes), markModel, market?.quotes), [entries, axes, market]);
  const displayed = useMemo(() => rankTrioWithLine(scored, race.lines, activeCars).slice(0, points),
    [scored, race.lines, activeCars]);
  const displayedP = displayed.reduce((sum, ticket) => sum + ticket.p, 0);
  const price = trioRacePrice(group, displayed.map(ticket => ticket.odds));
  const cell = price ? raceCells[price.key] : undefined;
  const previewTickets = displayed.map(ticket => ({kind: 'trio' as const, key: ticket.key, unit}));
  const previewSettlement = settleVehicleTickets(previewTickets, result, race.id);
  const settlement = result?.markets.trio;
  const final = book?.markets.trio.phase === 'final' || book?.markets.trifecta.phase === 'final';
  const closed = final || result?.status === 'confirmed' || result?.status === 'cancelled' ||
    (book?.deadline ? Date.parse(book.deadline) <= now : false);

  const reason = closed ? '締切後・結果照合'
    : linePending ? '並びを確認中'
    : !scored.length ? '見送り・印の資料不足'
    : displayed.length < points ? '見送り・並びまたは組番の不足'
    : marketState === 'loading' ? 'オッズ確認中'
    : marketState === 'failed' ? '見送り・オッズ取得失敗'
    : !matching ? '出走選手の照合待ち'
    : risk?.dangerous ? '見送り・3連単市場の危険条件'
    : !price || !risk || !liveTrioPriceAvailable(book, now) ? '見送り・締切前オッズ未確認'
    : race.date <= validationEnd ? '検証期間・参考表示'
    : !cell ? '見送り・同条件の検証データなし'
    : !trioRaceGatePasses(cell) ? '見送り・同条件の回収率基準未達'
    : '購入候補';
  const picked = reason === '購入候補';

  function download() {
    const rows = [['レースID', '判定', '組番', '印の組み合わせ', '印と並びの順位', '推定的中率（参考）', 'オッズ',
      '合成オッズ', '回収率の検証条件', '試算投資（円）', '結果', '払戻・返還（円）']];
    for (const ticket of displayed) {
      const row = previewSettlement.rows.find(item => item.key === ticket.key);
      rows.push([race.id, reason, combo(ticket.key), ticket.structure, ticket.rank, pct(ticket.p), ticket.odds ?? '',
        price?.synthetic.toFixed(2) ?? '', price?.key ?? '', unit, row?.status ?? '', row?.paid ?? ''].map(String));
    }
    const data = rows.map(row => row.map(value => `"${value.replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + data], {type: 'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = `laboq-trio_${race.id}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="filter-card trio-panel" aria-labelledby="trio-heading">
    <div className="trio-heading">
      <h2 id="trio-heading">3連複の買い目</h2>
      <div className="trio-actions">
        <button className="outline-button" type="button" onClick={() => {
          setBook(null); setMarketState('loading'); setRefresh(n => n + 1);
        }} disabled={marketState === 'loading'}><RefreshCw size={14}/> オッズ更新</button>
        {displayed.length > 0 && <button className="outline-button" type="button" onClick={download}><Download size={14}/> 買い目CSV</button>}
      </div>
    </div>
    <div className={`trio-decision ${picked ? 'trio-buy' : ''}`}>
      <strong>{reason}</strong>
      {displayed.length > 0 && <span>{picked ? '購入候補' : '試算'} {displayed.length}点</span>}
    </div>
    {displayed.length > 0 && <>
      <p className="trio-note">印と並びで上位{points}点を固定し、同じ車立て・級・合成オッズ帯の過去回収率で判定します。</p>
      <div className="table-wrap"><table><thead><tr><th>組番</th><th>印の構成</th><th>順位</th><th>推定的中率</th>
        <th>オッズ</th><th>結果</th></tr></thead><tbody>
        {displayed.map(ticket => {
          const row = previewSettlement.rows.find(item => item.key === ticket.key);
          return <tr key={ticket.key} className={row?.status === 'hit' ? 'trio-row-hit' : ''}>
            <td><strong>{combo(ticket.key)}</strong></td><td><details>
              <summary>{ticket.structure}</summary>
              {axes.map(axis => <div key={axis.id}>{axis.name} {ticket.cars.map(car => {
                const evidence = axis.rows.find(item => item.entry.car === car);
                const mark = evidence?.available && evidence.starts > 0 ? evidence.mark : '資料なし';
                return `${car}番${mark}`;
              }).join(' · ')}</div>)}
            </details></td><td>{ticket.rank}位</td><td>{pct(ticket.p)}</td>
            <td>{ticket.odds?.toFixed(1) ?? '—'}</td>
            <td>{row?.status === 'hit' ? '的中' : row?.status === 'refunded' ? '返還' : row?.status === 'miss' ? '外れ' : '—'}</td>
          </tr>;
        })}
      </tbody></table></div>
      <p className="trio-note">3点の合計推定率 {pct(displayedP)}
        {price && ` · 合成オッズ ${price.synthetic.toFixed(2)}倍`}
        {previewSettlement.profit !== null ? ` · 各${cash(unit)}の試算収支 ${cash(previewSettlement.profit)}` : ''}</p>
    </>}
    <details className="trio-validation" open={price !== null || undefined}>
      <summary>レース選別の検証 · 基準通過 {raceStudy.approved.length}条件</summary>
      <p>同じ条件の3点を各{cash(unit)}で試算。1〜3月と4〜6月でそれぞれ{minRaces}レース以上あり、最高払戻1件分を差し引いても回収率が100%を超える条件を採用します。過去検証には確定オッズを使用しました。</p>
      {price && <p><strong>このレースの条件</strong> {fieldSize}車 · {grades[grade] ?? '級不明'} · 合成 {trioRaceBandLabel(price.band)}
        {!cell && ' · 該当標本なし'}</p>}
      <div className="table-wrap"><table><thead><tr><th>対象</th><th>期間</th><th>レース数</th><th>回収率</th><th>最高払戻差引後</th></tr></thead>
        <tbody>{(cell ? [['このレースと同じ条件', cell], ['危険条件を除いた全体', raceStudy.baseline]] as const
          : [['危険条件を除いた全体', raceStudy.baseline]] as const).flatMap(([label, sample]) =>
          periods.map(([period, title]) => <tr key={label + period}><td>{label}</td><td>{title}</td>
            <td>{sample[period].races.toLocaleString('ja-JP')}</td><td>{pct(trioRaceReturn(sample[period]))}</td>
            <td>{pct(trioRaceReturn(sample[period], true))}</td></tr>))}</tbody></table></div>
      <p><a href="/research/trio-race-gate/summary.json" download>条件別の検証集計を保存</a></p>
    </details>
    {risk && <details className="trio-market">
      <summary>{final ? '確定' : '取得時点の'}3連単市場 · {risk.dangerous ? '危険条件に該当' : '危険条件に該当せず'}</summary>
      <dl className="trio-metrics">
        <div><dt>1・2着の最上位ペア</dt><dd>{combo(risk.pair)}</dd></div>
        <div><dt>折り返しの支持</dt><dd>{pct(risk.pairShare)}</dd></div>
        <div><dt>2番手ペアとの比</dt><dd>{risk.pairLead.toFixed(2)}倍</dd></div>
        <div><dt>3着候補の最大支持</dt><dd>{pct(risk.thirdTop)}</dd></div>
        <div><dt>3着の実効候補数</dt><dd>{risk.thirdEffective.toFixed(2)}人</dd></div>
      </dl>
    </details>}
    {result?.status === 'confirmed' && <p className="trio-note">
      <strong>確定着順</strong>{' · '}{result.finishes.filter(f => f.rank !== null && f.rank <= 3)
        .sort((a, b) => a.rank! - b.rank!).map(f => `${f.rank}着 ${f.car}番 ${f.name}`).join(' · ')}
    </p>}
    {settlement?.status === 'confirmed' && <p className="trio-official">
      <strong>3連複の確定払戻</strong>{settlement.payouts.map(p => <span key={p.key}>{combo(p.key)} · {cash(p.yen)}</span>)}
      {settlement.specialYen !== undefined && <span>特払い · {cash(settlement.specialYen)}</span>}
      <small>100円あたり</small>
    </p>}
    {settlement?.allRefund && <p className="trio-official">3連複は全額返還</p>}
    {resultFailed && !settlement && <p className="trio-note">公式払戻を取得できませんでした。</p>}
    {market && <p className="trio-note">
      {market.phase === 'final' ? '3連複の確定オッズ' : market.observedAt ? `3連複オッズ ${jpTime.format(new Date(market.observedAt))}時点` : '3連複オッズの観測時刻は未確認'}
      {book?.deadline && ` · 締切 ${jpTime.format(new Date(book.deadline))}`}
      {' · '}<a href={market.source} target="_blank" rel="noreferrer">オッズ出典</a>
    </p>}
    {offers.length > 0 && <details className="trio-validation">
      <summary>従来の6形式を比較</summary>
      <p>同じ形・車立て・級・価格帯で集計した過去の的中率です。配分は1レース{cash(TRIO_RULE.units * 100)}の試算です。</p>
      <div className="trio-forms">
      {offers.map(offer => {
        const {candidate, priced, cell, hitRate} = offer;
        const calculated = priced ? settleVehicleTickets(priced.tickets, result, race.id) : null;
        const hitKeys = new Set(settlement?.payouts.map(p => p.key));
        const hit = candidate.keys.some(key => hitKeys.has(key));
        return <details key={candidate.form.id} open={offer === offers[0]} className={hit ? 'trio-form trio-form-hit' : 'trio-form'}>
          <summary>
            <span><strong>{candidate.form.label}</strong> · {candidate.keys.length}点 {hit && <em>的中</em>}</span>
            <span>合成 <strong>{priced ? `${priced.synthetic.toFixed(2)}倍` : '—'}</strong></span>
            <span>実測 <strong>{pct(hitRate)}</strong></span>
          </summary>
          <div className="trio-form-detail">
            {!!candidate.form.axis && <p>軸 {candidate.cars.slice(0, candidate.form.axis).join('・')}番</p>}
            <p>実測 {cell ? `${cell.hits} / ${cell.races}レース` : '標本なし'} · 理論分岐点 {pct(priced?.breakEven ?? null)} · 100円単位の分岐点 {pct(priced?.practicalBreakEven ?? null)}
              {cell && cell.races < TRIO_RULE.minSamples && ` · ${TRIO_RULE.minSamples}レース未満`}{offer.passes && ' · 実測的中率の条件を通過'}</p>
            <div className="table-wrap"><table><thead><tr><th>組番</th><th>オッズ</th><th>試算配分</th><th>結果</th></tr></thead><tbody>
              {candidate.keys.map(key => {
                const row = calculated?.rows.find(r => r.key === key);
                const odds = market?.quotes[key]?.low;
                return <tr key={key} className={hitKeys.has(key) ? 'trio-row-hit' : ''}>
                  <td>{combo(key)}</td><td>{odds?.toFixed(1) ?? '—'}</td><td>{row ? cash(row.unit) : '—'}</td>
                  <td>{row?.status === 'refunded' ? '返還' : hitKeys.has(key) ? '的中'
                    : settlement?.specialYen !== undefined ? '特払い' : settlement?.status === 'confirmed' ? '外れ' : '—'}</td>
                </tr>;
              })}
            </tbody></table></div>
            {calculated && calculated.paid !== null && calculated.profit !== null && <p>
              参考収支 <strong>{cash(calculated.profit)}</strong> · 投資 {cash(calculated.stake)} · 払戻・返還 {cash(calculated.paid)}
            </p>}
          </div>
        </details>;
      })}
      </div>
    </details>}
    <details className="trio-validation">
      <summary>組番を選ぶロジックの検証結果</summary>
      <p>2025年の印と結果で係数を固定し、2026年1〜6月の公式払戻で各100円を試算しました。価格判定には確定オッズを使いました。</p>
      <div className="table-wrap"><table><thead><tr><th>比較</th><th>購入</th><th>的中率</th><th>回収率</th><th>最大払戻除外</th></tr></thead>
        <tbody>{comparisons.map(([label, stats]) => <tr key={label}><td>{label}</td><td>{stats.races}</td>
          <td>{pct(stats.hitRate)}</td><td>{pct(stats.roi)}</td><td>{pct(stats.roiExMax)}</td></tr>)}</tbody></table></div>
      <p><a href="/research/trio-marks/summary.json" download>検証集計を保存</a></p>
    </details>
  </section>;
}
