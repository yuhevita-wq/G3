import type {Entry} from '../bank.ts';
import type {SevenMarket, SevenMarkets} from '../seven-markets.ts';
import purchase from './purchase-model.json' with {type: 'json'};

export const PURCHASE_MODELS = purchase.markets;
export type PurchaseMarket = keyof typeof PURCHASE_MODELS;
export const PURCHASE_MARKETS = Object.keys(PURCHASE_MODELS) as PurchaseMarket[];
const windowMs = 120_000;

export type PurchaseSnapshot = {
  observedAt: string;
  target: number;
  quotes: {key: string; odds: number}[];
};

export const purchaseTarget = (deadline: string | null) => deadline ? Date.parse(deadline) - 300_000 : NaN;

function identity(entries: Entry[]) {
  return JSON.stringify(entries.filter(entry => !entry.absent)
    .map(entry => [entry.car, entry.key]).sort(([a], [b]) => Number(a) - Number(b)));
}

export function purchaseBookMatches(book: SevenMarkets, raceId: string, entries: Entry[]) {
  return book.raceId === raceId && identity(book.entries) === identity(entries);
}

export function purchaseSnapshot(market: SevenMarket, deadline: string | null): PurchaseSnapshot | null {
  const observedAt = market.observedAt;
  if (!observedAt || market.phase !== 'pre_race' || market.status !== 'available') return null;
  const observed = Date.parse(observedAt);
  const fetched = Date.parse(market.fetchedAt);
  const target = purchaseTarget(deadline);
  if (!Number.isFinite(target) || !Number.isFinite(observed) || !Number.isFinite(fetched)
    || observed < target - windowMs || observed > target || fetched < observed || fetched >= target + 300_000) return null;
  const quotes = Object.entries(market.quotes)
    .filter(([, q]) => Number.isFinite(q.low) && q.low >= 1 && q.low === q.high)
    .map(([key, q]) => ({key, odds: q.low}))
    .sort((a, b) => a.odds - b.odds || a.key.localeCompare(b.key));
  if (!quotes.length || quotes.length !== market.expected) return null;
  return {observedAt, target, quotes: quotes.slice(0, 50)};
}

export function learnedPurchase(market: PurchaseMarket, snapshot: PurchaseSnapshot, candidates: {key: string; probability: number}[]) {
  const model = PURCHASE_MODELS[market];
  const probabilities = new Map(candidates.map(row => [row.key, row.probability]));
  const [intercept, ownWeight, priceWeight, curveWeight] = model.calibration_coefficients;
  const evaluated = snapshot.quotes.flatMap(({key, odds}) => {
    const chance = probabilities.get(key);
    if (chance === undefined) return [];
    const p = Math.max(1e-8, Math.min(chance, 1 - 1e-8));
    const price = Math.max(1.000001, odds);
    const logit = intercept + ownWeight * Math.log(p / (1 - p))
      - priceWeight * Math.log(price - 1) + curveWeight * Math.log(price) ** 2;
    const probability = 1 / (1 + Math.exp(-logit));
    return [{key, odds, probability, expectedReturn: probability * odds}];
  }).sort((a, b) => b.expectedReturn - a.expectedReturn || a.key.localeCompare(b.key));

  if (evaluated.length !== snapshot.quotes.length) return null;
  return {
    best: evaluated[0],
    tickets: evaluated.filter(row => row.expectedReturn >= model.threshold).slice(0, model.max_tickets),
  };
}
