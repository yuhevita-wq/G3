import type {Entry, History, Race} from '../bank.ts';
import {ticketKey} from '../seven-markets.ts';
import model from './podium-model.json' with {type: 'json'};

export const LEARNED_MODEL_VERSION = model.version;
export const LEARNED_THROUGH = model.trainedThrough;
export const LEARNED_MARKETS = {
  wide: 'ワイド',
  quinella: '2車複',
  exacta: '2車単',
  trio: '3連複',
  trifecta: '3連単',
} as const;
export type LearnedMarket = keyof typeof LEARNED_MARKETS;

type RiderRecord = {entry: Entry; history: History[]};
type TicketProbability = {key: string; probability: number};
const markets = Object.keys(LEARNED_MARKETS) as LearnedMarket[];
const classes = ['SS', 'S1', 'S2', 'A1', 'A2', 'A3'];
const dayMs = 86400000;

function classGroup(code: string) {
  if (['SS', 'S1', 'S2'].includes(code)) return 'S';
  if (['A1', 'A2'].includes(code)) return 'A12';
  return code;
}

function historyFeatures({entry, history}: RiderRecord, date: string, line: number[] | undefined) {
  const time = Date.parse(date);
  const yearStart = new Date(time - 365 * dayMs).toISOString().slice(0, 10);
  const recentStart = new Date(time - 90 * dayMs).toISOString().slice(0, 10);
  const group = classGroup(entry.class);
  const year = history.filter(row => row[0] >= yearStart && row[0] < date && row[6] === 1 && classGroup(row[5]) === group);
  const recent = year.filter(row => row[0] >= recentStart);
  const size = line?.length ?? 0;
  const position = line ? line.indexOf(entry.car) + 1 : 0;
  return [
    ...[1, 2, 3].map(rank => year.filter(row => row[9] === rank).length / Math.max(1, year.length)),
    recent.filter(row => row[9] === 1).length / Math.max(1, recent.length),
    recent.filter(row => row[9] !== null && row[9] >= 1 && row[9] <= 3).length / Math.max(1, recent.length),
    Math.log1p(year.length), entry.car / 9, (entry.term || 0) / 130,
    Number(['SS', 'S1', 'A1'].includes(entry.class)), Number(['S2', 'A2'].includes(entry.class)),
    Number(position === 1 && size > 1), Number(position === 2), Number(position >= 3),
    Number(size === 1), size / 4,
  ];
}

export function predictLearnedRace(race: Race, records: RiderRecord[]) {
  const riders = records.filter(({entry}) => !entry.absent).sort((a, b) => a.entry.car - b.entry.car);
  if (race.date <= LEARNED_THROUGH || !Number.isFinite(Date.parse(race.date))
    || riders.length < 5 || riders.length > 9 || riders.some(({entry}) => !classes.includes(entry.class))) return null;

  const cars = riders.map(({entry}) => entry.car);
  if (new Set(cars).size !== cars.length) return null;
  const published = race.lines ?? [];
  const members = published.flat();
  const lineAvailable = members.length === cars.length && new Set(members).size === cars.length
    && members.every(car => cars.includes(car));
  const lines = riders.map(({entry}) => lineAvailable ? published.find(line => line.includes(entry.car)) : undefined);
  const features = riders.map((rider, index) => historyFeatures(rider, race.date, lines[index]));
  if (features.every(row => row[5] === 0)) return null;

  const base = model.coefficients.map(beta => features.map(row =>
    row.reduce((sum, value, index) => sum + value * beta[index], 0)
  ));
  function conditional(place: number, previous: number[]) {
    const beta = model.coefficients[place];
    const scores = base[place].map((score, candidate) => {
      if (previous.includes(candidate)) return -Infinity;
      for (const [index, prior] of previous.entries()) {
        if (lines[candidate] && lines[candidate] === lines[prior]) score += beta[beta.length - 2 + index];
      }
      return score;
    });
    const max = Math.max(...scores);
    const weights = scores.map(score => Math.exp(score - max));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return weights.map(weight => weight / total);
  }

  const ridersByPlace = cars.map(car => ({car, places: [0, 0, 0]}));
  const probabilities = Object.fromEntries(markets.map(market => [market, new Map<string, number>()])) as Record<LearnedMarket, Map<string, number>>;
  function add(market: LearnedMarket, order: number[], probability: number) {
    const key = ticketKey(market, order);
    if (!key) return;
    const rows = probabilities[market];
    rows.set(key, (rows.get(key) ?? 0) + probability);
  }
  conditional(0, []).forEach((first, a) => {
    conditional(1, [a]).forEach((second, b) => {
      if (!second) return;
      conditional(2, [a, b]).forEach((third, c) => {
        if (!third) return;
        const probability = first * second * third;
        const order = [cars[a], cars[b], cars[c]];
        [a, b, c].forEach((rider, place) => { ridersByPlace[rider].places[place] += probability; });
        add('wide', [order[0], order[1]], probability);
        add('wide', [order[0], order[2]], probability);
        add('wide', [order[1], order[2]], probability);
        add('quinella', order.slice(0, 2), probability);
        add('exacta', order.slice(0, 2), probability);
        add('trio', order, probability);
        add('trifecta', order, probability);
      });
    });
  });
  const tickets = Object.fromEntries(markets.map(market => [market, [...probabilities[market]]
    .map(([key, probability]) => ({key, probability}))
    .sort((a, b) => b.probability - a.probability || a.key.localeCompare(b.key))])) as Record<LearnedMarket, TicketProbability[]>;
  return {riders: ridersByPlace, tickets, lineAvailable};
}
