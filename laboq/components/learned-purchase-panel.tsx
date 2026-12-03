'use client';

import {useEffect, useState} from 'react';
import type {Entry, Race} from '@/lib/bank';
import type {SevenMarkets} from '@/lib/seven-markets';
import {
  learnedPurchase, PURCHASE_MARKETS, PURCHASE_MODELS, purchaseBookMatches, purchaseSnapshot, purchaseTarget,
  type PurchaseMarket, type PurchaseSnapshot,
} from '@/lib/laboq-ml/purchase';
import {LEARNED_MARKETS} from '@/lib/laboq-ml/predict';

const toPct = (value: number) => (100 * value).toFixed(1) + '%';
const jstDate = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit'});
const jstTime = new Intl.DateTimeFormat('ja-JP', {timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
type QuotesState = {snapshots: Partial<Record<PurchaseMarket, PurchaseSnapshot>>; target: number; now: number; message: string};

export default function LearnedPurchasePanel({race, entries, market, candidates}: {
  race: Race;
  entries: Entry[];
  market: PurchaseMarket;
  candidates: {key: string; probability: number}[];
}) {
  const [state, setState] = useState<QuotesState>({snapshots: {}, target: NaN, now: 0, message: '締切時刻を確認中'});
  const report = PURCHASE_MODELS[market];
  const raceId = race.id;
  const raceDate = race.date;
  useEffect(() => {
    if (raceDate < jstDate.format(new Date())) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let target = NaN;
    const snapshots: QuotesState['snapshots'] = {};
    function refresh(delay: number) { timer = setTimeout(read, delay); }

    async function read() {
      let message = '';
      try {
        const response = await fetch(`/api/markets?id=${raceId}`, {signal: controller.signal, cache: 'no-store'});
        if (!response.ok) throw Error();
        const book = await response.json() as SevenMarkets;
        if (!purchaseBookMatches(book, raceId, entries)) {
          for (const kind of PURCHASE_MARKETS) delete snapshots[kind];
          message = '出走表とオッズの車番が一致しません。レースを再取得してください。';
        } else {
          const nextTarget = purchaseTarget(book.deadline);
          if (Number.isFinite(nextTarget) && nextTarget !== target) {
            target = nextTarget;
            for (const kind of PURCHASE_MARKETS) delete snapshots[kind];
          }
          for (const kind of PURCHASE_MARKETS) {
            const snapshot = purchaseSnapshot(book.markets[kind], book.deadline);
            const previous = snapshots[kind];
            if (snapshot && (!previous || snapshot.observedAt > previous.observedAt)) snapshots[kind] = snapshot;
          }
          if (!Number.isFinite(target)) message = '投票締切を確認できません。';
        }
      } catch {
        message = '公開オッズを取得できません。';
      }
      if (controller.signal.aborted) return;
      const now = Date.now();
      setState({snapshots: {...snapshots}, target, now, message});
      if (!Number.isFinite(target)) refresh(60_000);
      else if (now < target + 300_000) {
        const waitForWindow = target - 120_000 - now;
        if (now < target || PURCHASE_MARKETS.some(kind => !snapshots[kind] || Date.parse(snapshots[kind]!.observedAt) < target)) {
          refresh(waitForWindow > 0 ? Math.min(waitForWindow, 180_000) : 20_000);
        } else {
          timer = setTimeout(() => setState(prior => ({...prior, now: Date.now()})), target + 300_000 - now);
        }
      }
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [raceId, raceDate, entries]);

  const snapshot = state.snapshots[market];
  const result = snapshot && state.now >= snapshot.target ? learnedPurchase(market, snapshot, candidates) : null;
  const canCalculate = raceDate >= jstDate.format(new Date());
  const status = (canCalculate && Number.isFinite(state.target) && state.now < state.target)
    ? `${jstTime.format(state.target)}に判定`
    : canCalculate && state.message ? state.message : '対象時刻のオッズがないため判定できません。';

  return <section className="filter-card" aria-label="機械学習の購入判定">
    <h3>{LEARNED_MARKETS[market]}の購入判定 <small>実験</small></h3>
    <p className="filter-hint">9〜10月の検証回収率 {toPct(report.test.return_rate)}（購入判定 {report.test.purchased_races.toLocaleString('ja-JP')}R）。</p>
    {result ? <>
      <p aria-live="polite">{state.now >= snapshot!.target + 300_000 && '締切済みの判定記録 · '}<strong>{result.tickets.length ? `購入候補 ${result.tickets.length}点` : '見送り'}</strong>
        {' · '}{jstTime.format(Date.parse(snapshot!.observedAt))}時点のオッズ</p>
      {result.tickets.length ? <div className="table-wrap"><table>
        <thead><tr><th>組番</th><th>オッズ</th><th>補正後の的中確率</th><th>推定回収率</th></tr></thead>
        <tbody>{result.tickets.map(row => <tr key={row.key}>
          <td>{market === 'exacta' ? row.key : row.key.replaceAll('-', '＝')}</td>
          <td>{row.odds.toFixed(1)}倍</td><td>{toPct(row.probability)}</td><td>{toPct(row.expectedReturn)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="filter-hint">最高推定回収率 {toPct(result.best.expectedReturn)}。採用基準 {toPct(report.threshold)}。</p>}
    </> : <p aria-live="polite">{status}</p>}
    <p className="filter-hint">締切5分前を基準に、その時点から最大2分前までの公開オッズを使用します。51組以上ある場合は、オッズの低い順に50組を評価します。</p>
  </section>;
}
