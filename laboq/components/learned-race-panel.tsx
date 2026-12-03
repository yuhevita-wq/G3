'use client';

import {useMemo, useState} from 'react';
import LearnedPurchasePanel from '@/components/learned-purchase-panel';
import type {Entry, History, Race} from '@/lib/bank';
import {
  LEARNED_MARKETS, LEARNED_THROUGH, predictLearnedRace, type LearnedMarket,
} from '@/lib/laboq-ml/predict';

import evaluation from '@/lib/laboq-ml/evaluation.json';

const points = evaluation.points;
const holdout = evaluation['2026-09_to_10'];
const pct = (value: number) => (100 * value).toFixed(1) + '%';

export default function LearnedRacePanel({race, records}: {
  race: Race;
  records: {entry: Entry; history: History[]}[];
}) {
  const [market, setMarket] = useState<LearnedMarket>('wide');
  const [open, setOpen] = useState(false);
  const entries = useMemo(() => records.map(({entry}) => entry), [records]);
  const result = useMemo(() => predictLearnedRace(race, records), [race, records]);
  const names = new Map(records.map(({entry}) => [entry.car, entry.name]));
  return <details className="filter-card wide-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><strong>機械学習の予測</strong>　5券種の着順予測・3券種の購入判定</summary>
    <p className="filter-hint">2026年9〜10月の検証から。{LEARNED_MARKETS[market]}・{points[market]}点の的中率 {pct(holdout.results.ml.markets[market].hit_rate)}（{holdout.baseline_common_races.toLocaleString('ja-JP')}レース）、均等買い回収率 {pct(holdout.results.ml.markets[market].return_rate)}（払戻を照合できた{holdout.results.ml.markets[market].settled_races.toLocaleString('ja-JP')}レース）。</p>
    {race.date <= LEARNED_THROUGH
      ? <p className="filter-hint">学習期間内のレースです。予測表示は2026年7月1日以降が対象です。</p>
      : !result
        ? <p className="filter-hint">このレースの出走表・選手実績からは予測を算出できません。</p>
        : <>
          <p className="filter-hint">同じ級区分の前日までの実績を使用。{result.lineAvailable ? '公表の並び予想を反映しています。' : '並び予想が揃っていないため、ライン項目を欠損として計算しています。'}組番は的中確率順の比較用です。</p>
          <div className="scope-buttons" aria-label="機械学習の券種">
            {(Object.keys(LEARNED_MARKETS) as LearnedMarket[]).map(key =>
              <button key={key} type="button" className={market === key ? 'scope active' : 'scope'}
                aria-pressed={market === key} onClick={() => setMarket(key)}>{LEARNED_MARKETS[key]}</button>
            )}
          </div>
          {open && (market === 'quinella' || market === 'exacta' || market === 'trio') &&
            <LearnedPurchasePanel key={race.id} race={race} entries={entries} market={market} candidates={result.tickets[market]}/>}
          <div className="table-wrap"><table>
            <thead><tr><th>組番</th><th>推定的中確率</th></tr></thead>
            <tbody>{result.tickets[market].slice(0, points[market]).map(row =>
              <tr key={row.key}><td>{['wide', 'quinella', 'trio'].includes(market) ? row.key.replaceAll('-', '＝') : row.key}</td>
                <td>{pct(row.probability)}</td></tr>
            )}</tbody>
          </table></div>
          <details><summary>選手ごとの着順確率</summary>
            <div className="table-wrap"><table>
              <thead><tr><th>選手</th><th>1着</th><th>2着</th><th>3着</th><th>3連対</th></tr></thead>
              <tbody>{result.riders.map(({car, places}) =>
                <tr key={car}><td>{car} {names.get(car)}</td>
                  {places.map((probability, place) => <td key={place}>{pct(probability)}</td>)}
                  <td>{pct(places.reduce((sum, probability) => sum + probability, 0))}</td></tr>
              )}</tbody>
            </table></div>
          </details>
        </>}
  </details>;
}
