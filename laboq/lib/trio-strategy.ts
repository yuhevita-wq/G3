import {exclusiveSynthetic, ticketKey, type SevenMarket} from './seven-markets.ts';
import type {HaruqSeed} from './haruq-seed.ts';
import type {Entry} from './bank.ts';

export const TRIO_RULE = {
  trainingStart: '2025-07-01',
  trainingEnd: '2025-12-31',
  validationEnd: '2026-06-30',
  minSamples: 100,
  units: 10,
  pairShare: 0.30,
  pairLead: 1.5,
  thirdMax: 0.40,
  thirdEffective: 3,
} as const;

export const TRIO_FORMS = [
  {id: 'core3', label: '上位3人 1点', axis: 0, size: 3},
  {id: 'double4', label: '2人軸・相手2人', axis: 2, size: 4},
  {id: 'double5', label: '2人軸・相手3人', axis: 2, size: 5},
  {id: 'single4', label: '1人軸・相手3人', axis: 1, size: 4},
  {id: 'box4', label: '4人ボックス', axis: 0, size: 4},
  {id: 'single5', label: '1人軸・相手4人', axis: 1, size: 5},
] as const;

export type TrioForm = typeof TRIO_FORMS[number];
export type TrioCandidate = {form: TrioForm; keys: string[]; cars: number[]};
export type TrioCell = {races: number; hits: number};
export type TrioCalibration = {cells: Record<string, TrioCell>; enabled: boolean};
export type MarketRisk = {pair: string; pairShare: number; pairLead: number; thirdTop: number; thirdEffective: number; dangerous: boolean};

const MARKS = ['◎', '○', '▲', '△'];

export function trioCandidates(entries: Entry[], axes: HaruqSeed['axes']): TrioCandidate[] {
  const ranked = entries.filter(e => !e.absent).map(e => {
    const counts = [0, 0, 0, 0];
    for (const axis of axes) {
      const row = axis.rows.find(r => r.entry.car === e.car && r.available && r.starts > 0);
      const index = MARKS.indexOf(row?.mark ?? '');
      if (index >= 0) counts[index]++;
    }
    return {car: e.car, counts};
  }).filter(r => r.counts.some(Boolean));
  const compare = (a: typeof ranked[number], b: typeof ranked[number]) => {
    for (let i = 0; i < MARKS.length; i++) {
      const difference = b.counts[i] - a.counts[i];
      if (difference) return difference;
    }
    return 0;
  };
  ranked.sort(compare);

  const candidates: TrioCandidate[] = [];
  for (const form of TRIO_FORMS) {
    if (ranked.length < form.size) continue;
    // A tied rider may be included in the same group, but never split across a cut.
    if (ranked.length > form.size && compare(ranked[form.size - 1], ranked[form.size]) === 0) continue;
    if (form.axis && compare(ranked[form.axis - 1], ranked[form.axis]) === 0) continue;
    const cars = ranked.slice(0, form.size).map(r => r.car);
    const anchors = cars.slice(0, form.axis);
    const keys: string[] = [];
    for (let a = 0; a < cars.length - 2; a++) {
      for (let b = a + 1; b < cars.length - 1; b++) {
        for (let c = b + 1; c < cars.length; c++) {
          const trio = [cars[a], cars[b], cars[c]];
          if (anchors.every(car => trio.includes(car))) keys.push(ticketKey('trio', trio)!);
        }
      }
    }
    candidates.push({form, cars, keys: keys.sort()});
  }
  return candidates;
}

export function trioMarketRisk(cars: number[], market: SevenMarket): MarketRisk | null {
  if (cars.length < 4 || market.status !== 'available' ||
      Object.keys(market.quotes).length !== cars.length * (cars.length - 1) * (cars.length - 2)) return null;
  const pairs: {key: string; weight: number; third: number[]}[] = [];
  for (let i = 0; i < cars.length - 1; i++) {
    for (const b of cars.slice(i + 1)) {
      const a = cars[i];
      const third: number[] = [];
      for (const c of cars) {
        if (c === a || c === b) continue;
        const ab = market.quotes[`${a}-${b}-${c}`]?.low;
        const ba = market.quotes[`${b}-${a}-${c}`]?.low;
        if (![ab, ba].every(o => Number.isFinite(o) && o >= 1)) return null;
        third.push(1 / ab + 1 / ba);
      }
      pairs.push({key: ticketKey('quinella', [a, b])!, weight: third.reduce((s, w) => s + w, 0), third});
    }
  }
  pairs.sort((a, b) => b.weight - a.weight);
  const [first, second] = pairs;
  const pairShare = first.weight / pairs.reduce((s, p) => s + p.weight, 0);
  const pairLead = first.weight / second.weight;
  const conditional = first.third.map(w => w / first.weight);
  const thirdTop = Math.max(...conditional);
  const thirdEffective = 1 / conditional.reduce((s, p) => s + p * p, 0);
  const dangerous = pairShare >= TRIO_RULE.pairShare && pairLead >= TRIO_RULE.pairLead &&
    thirdTop <= TRIO_RULE.thirdMax && thirdEffective >= TRIO_RULE.thirdEffective;
  return {pair: first.key, pairShare, pairLead, thirdTop, thirdEffective, dangerous};
}

export function trioGroup(entries: Entry[]): string {
  const active = entries.filter(e => !e.absent);
  const classes = active.map(e => e.class?.normalize('NFKC').replace(/[\s級班]/g, ''));
  const grade = classes.every(c => /^S[12S]$/.test(c)) ? 'S'
    : classes.every(c => /^A[12]$/.test(c)) ? 'A12'
    : classes.every(c => c === 'A3') ? 'A3' : 'unknown';
  return `${active.length}/${grade}`;
}

export function priceTrio(candidate: TrioCandidate, market: SevenMarket, group: string) {
  const quotes = candidate.keys.map(key => market.quotes[key]);
  if (quotes.some(q => !q || !Number.isFinite(q.low) || q.low < 1 || q.low !== q.high)) return null;
  const synthetic = exclusiveSynthetic('trio', quotes)!.low;
  const breakEven = 1 / synthetic;
  const band = [0.15, 0.25, 0.40, 0.60].filter(edge => breakEven >= edge).length;
  // At a fixed number of 100-yen units, increment the currently lowest payout.
  // This maximizes the minimum possible payout among all tickets.
  const counts = quotes.map(() => 1);
  for (let used = counts.length; used < TRIO_RULE.units; used++) {
    let lowest = 0;
    for (let i = 1; i < counts.length; i++) {
      if (counts[i] * quotes[i].low < counts[lowest] * quotes[lowest].low) lowest = i;
    }
    counts[lowest]++;
  }
  const worstPayout = Math.min(...quotes.map((q, i) => Math.round(100 * q.low) * counts[i]));
  const tickets = candidate.keys.map((key, i) => ({kind: 'trio' as const, key, unit: 100 * counts[i], odds: quotes[i].low}));
  return {candidate, synthetic, breakEven, practicalBreakEven: 100 * TRIO_RULE.units / worstPayout, tickets,
    cellKey: `${group}/${candidate.form.id}/${band}`};
}

export function trioOffers(candidates: TrioCandidate[], market: SevenMarket | null, group: string, cells: TrioCalibration['cells']) {
  const offers = candidates.map(candidate => {
    const priced = market ? priceTrio(candidate, market, group) : null;
    const cell = priced && !group.endsWith('/unknown') ? cells[priced.cellKey] ?? null : null;
    const hitRate = cell?.races ? cell.hits / cell.races : null;
    const margin = priced && hitRate !== null ? hitRate - Math.max(priced.breakEven, priced.practicalBreakEven) : null;
    const passes = !!cell && cell.races >= TRIO_RULE.minSamples && margin !== null && margin > 1e-12;
    return {candidate, priced, cell, hitRate, margin, passes};
  });
  const best = offers.filter(o => o.passes).sort((a, b) => b.margin! - a.margin!)[0] ?? null;
  return {offers, best};
}

export function liveTrioPriceAvailable(book: {
  deadline: string | null;
  markets: {trifecta: SevenMarket; trio: SevenMarket};
}, now: number) {
  const deadline = Date.parse(book.deadline ?? '');
  return deadline > now && [book.markets.trifecta, book.markets.trio].every(market => {
    const observed = Date.parse(market.observedAt ?? '');
    const fetched = Date.parse(market.fetchedAt);
    return market.status === 'available' && market.phase === 'pre_race' &&
      observed <= fetched && fetched <= now && fetched < deadline;
  });
}
