import {exclusiveSynthetic} from './seven-markets.ts';
import type {ScoredTrio} from './trio-marks.ts';

export const TRIO_RACE_POLICY = {
  points: 3,
  unit: 100,
  discoveryStart: '2026-01-01',
  discoveryEnd: '2026-03-31',
  validationEnd: '2026-06-30',
  minRaces: 100,
  bandEdges: [2, 3.5, 6, 12],
} as const;

type LineFeatures = {topology: number; frontPair: number; solo: number};
type LineScore = LineFeatures & {p: number};
type PeriodStats = {races: number; paid: number; maxPaid: number};
export type RaceGateCell = {discovery: PeriodStats; validation: PeriodStats};

export function trioLineFeatures(lines: number[][] | null | undefined, activeCars: number[]) {
  const groups = lines?.filter(line => line.length) ?? [];
  const covered = groups.flat();
  if (covered.length !== activeCars.length || new Set(covered).size !== covered.length ||
      covered.some(car => !activeCars.includes(car))) return null;

  const byCar = new Map(groups.flatMap((line, i) => line.map((car, j) => [car, {i, j, size: line.length}] as const)));
  return (cars: number[]): LineFeatures => {
    const positions = cars.map(car => byCar.get(car)!);
    const topology = new Set(positions.map(pos => pos.i)).size;
    const frontPair = topology === 2 && positions.some(a => a.j === 0 &&
      positions.some(b => b.i === a.i && b.j === 1));
    return {topology, frontPair: Number(frontPair), solo: positions.filter(pos => pos.size === 1).length};
  };
}

export function trioLineLogScore({p, topology, frontPair, solo}: LineScore) {
  // Fixed from the 2025 October–December lineup replay. Odds are absent from the score.
  return 0.7489501776469227 * Math.log(p) + 2.513617417363912 * Number(topology === 1) +
    0.23288446909533633 * Number(topology === 2) + 0.863863407771076 * frontPair + 0.27503376410912095 * solo;
}

export function rankTrioWithLine(scored: ScoredTrio[], lines: number[][] | null | undefined, activeCars: number[]) {
  const features = trioLineFeatures(lines, activeCars);
  if (!features || !scored.length) return [];
  const ranked = scored.map(ticket => ({...ticket, logit: trioLineLogScore({...features(ticket.cars), p: ticket.p})}))
    .sort((a, b) => b.logit - a.logit);
  const masses = ranked.map(ticket => Math.exp(ticket.logit - ranked[0].logit));
  const total = masses.reduce((sum, mass) => sum + mass, 0);
  return ranked.map(({logit, ...ticket}, index) => {
    const p = masses[index] / total;
    return {...ticket, p, rank: index + 1, value: ticket.odds === null ? null : p * ticket.odds};
  });
}

export function trioRacePrice(group: string, odds: (number | null)[]) {
  if (odds.length !== TRIO_RACE_POLICY.points || odds.some(o => o === null || !Number.isFinite(o) || o < 1)) return null;
  const synthetic = exclusiveSynthetic('trio', odds.map(o => ({low: o!, high: o!})))!.low;
  const band = TRIO_RACE_POLICY.bandEdges.filter(edge => synthetic >= edge).length;
  return {synthetic, band, key: `${group}/${band}`};
}

export function trioRaceBandLabel(band: number) {
  const edges = TRIO_RACE_POLICY.bandEdges;
  const low = edges[band - 1], high = edges[band];
  return low === undefined ? `${high}倍未満`
    : high === undefined ? `${low}倍以上`
    : `${low}倍以上〜${high}倍未満`;
}

export function trioRaceReturn(stats: PeriodStats, omitMax = false) {
  const stake = stats.races * TRIO_RACE_POLICY.points * TRIO_RACE_POLICY.unit;
  return stake ? (stats.paid - (omitMax ? stats.maxPaid : 0)) / stake : null;
}

export function trioRacePeriodPasses(stats: PeriodStats) {
  return stats.races >= TRIO_RACE_POLICY.minRaces && (trioRaceReturn(stats, true) ?? 0) > 1;
}

export function trioRaceGatePasses(cell: RaceGateCell | undefined) {
  return !!cell && trioRacePeriodPasses(cell.discovery) && trioRacePeriodPasses(cell.validation);
}
