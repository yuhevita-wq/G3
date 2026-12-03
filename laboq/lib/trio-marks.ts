import type {Entry} from './bank.ts';
import type {HaruqSeed} from './haruq-seed.ts';
import {ticketKey} from './seven-markets.ts';

const AXES = ['track', 'type', 'length', 'role'];
const SYMBOLS = ['欠', '無', '◎', '○', '▲', '△'];
export const TRIO_MARK_FEATURES = [
  ...AXES.flatMap(axis => SYMBOLS.map(symbol => `${axis}/${symbol}`)),
  '上位印の重複', '相手印の重複', '上位印と相手印の併存',
  '上位印あり人数', '相手印のみ人数', '無印人数',
  ...AXES.flatMap(axis => [`${axis}/◎○`, `${axis}/◎○＋▲△`, `${axis}/◎○＋無印`, `${axis}/上位印1＋相手印2`]),
] as const;
export const TRIO_MARK_POLICY = {rankLimit: 8, edge: 1.10, points: 3, unit: 100} as const;

type TicketFeature = {key: string; cars: number[]; features: number[]; structure: string};
type Model = {weights: number[]};
export type ScoredTrio = TicketFeature & {p: number; rank: number; odds: number | null; value: number | null};

export function trioMarkFeatures(entries: Entry[], axes: HaruqSeed['axes']): TicketFeature[] {
  const cars = [...new Set(entries.filter(e => !e.absent).map(e => e.car))].sort((a, b) => a - b);
  const marks = AXES.map(id => {
    const rows = axes.find(axis => axis.id === id)?.rows ?? [];
    const byCar = new Map(rows.map(row => [row.entry.car, row]));
    return new Map(cars.map(car => {
      const row = byCar.get(car);
      const index = row?.available && row.starts > 0 ? SYMBOLS.indexOf(row.mark) : 0;
      return [car, index === -1 ? 1 : index];
    }));
  });
  if (!marks.some(axis => [...axis.values()].some(symbol => symbol >= 2))) return [];

  const upper = (symbol: number) => symbol === 2 || symbol === 3;
  const placed = (symbol: number) => symbol >= 4;
  const ticketFeatures: TicketFeature[] = [];
  for (let a = 0; a < cars.length - 2; a++) {
    for (let b = a + 1; b < cars.length - 1; b++) {
      for (const third of cars.slice(b + 1)) {
        const trio = [cars[a], cars[b], third];
        const key = ticketKey('trio', trio);
        if (!key) continue;
        const profiles = trio.map(car => marks.map(axis => axis.get(car)!));
        const byAxis = marks.map((_, i) => profiles.map(profile => profile[i]));
        const counts = byAxis.flatMap(values => SYMBOLS.map((_, i) => values.filter(v => v === i).length));
        const upperCounts = profiles.map(values => values.filter(upper).length);
        const placeCounts = profiles.map(values => values.filter(placed).length);
        const u = upperCounts.filter(Boolean).length;
        const p = placeCounts.filter((count, i) => count > 0 && upperCounts[i] === 0).length;
        const none = trio.length - u - p;
        const features = [
          ...counts,
          upperCounts.filter(n => n >= 2).length, placeCounts.filter(n => n >= 2).length,
          upperCounts.filter((n, i) => n > 0 && placeCounts[i] > 0).length,
          u, p, none,
          ...byAxis.flatMap(values => {
            const up = values.filter(upper).length, place = values.filter(placed).length;
            return [Number(up === 2), Number(up === 2 && place === 1), Number(up === 2 && values.includes(1)),
              Number(up === 1 && place === 2)];
          }),
        ];
        ticketFeatures.push({key, cars: trio, features, structure: `上位${u}・相手${p}・無印${none}`});
      }
    }
  }
  return ticketFeatures;
}

export function scoreTrioMarks(features: TicketFeature[], model: Model, quotes: Record<string, {low: number; high: number}> = {}): ScoredTrio[] {
  if (!features.length) return [];
  if (!model.weights.length || model.weights.length > TRIO_MARK_FEATURES.length || !model.weights.every(Number.isFinite)) {
    throw Error('3連複の印モデル係数が不正です');
  }
  const logits = features.map(row => model.weights.reduce((score, w, i) => score + w * row.features[i], 0));
  const max = Math.max(...logits);
  const masses = logits.map(logit => Math.exp(logit - max));
  const total = masses.reduce((sum, mass) => sum + mass, 0);
  return features.map((row, i) => {
    const quote = quotes[row.key];
    const odds = quote && quote.low === quote.high && Number.isFinite(quote.low) && quote.low >= 1 ? quote.low : null;
    const p = masses[i] / total;
    const rank = 1 + logits.filter(logit => logit > logits[i] + 1e-12).length;
    return {...row, p, rank, odds, value: odds === null ? null : p * odds};
  }).sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key));
}

export function selectTrioMarks(scored: ScoredTrio[], points: number = TRIO_MARK_POLICY.points) {
  return scored.filter(row => row.rank <= TRIO_MARK_POLICY.rankLimit && row.value !== null && row.value >= TRIO_MARK_POLICY.edge)
    .sort((a, b) => b.value! - a.value! || a.rank - b.rank || a.key.localeCompare(b.key)).slice(0, points);
}
