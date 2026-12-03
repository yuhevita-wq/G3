import {readFileSync} from 'node:fs';

import {validDate} from '../lib/bank.ts';
import {daily, wideVenueDay} from '../lib/live.ts';
import {learnedPurchase, PURCHASE_MARKETS, purchaseBookMatches, purchaseSnapshot} from '../lib/laboq-ml/purchase.ts';
import {LEARNED_THROUGH, predictLearnedRace} from '../lib/laboq-ml/predict.ts';
import evaluation from '../lib/laboq-ml/evaluation.json' with {type: 'json'};
import {exclusiveSynthetic, settleVehicleTickets} from '../lib/seven-markets.ts';
import {buildLinkedTickets, LINKED_MARKETS} from '../lib/wide-dokan/linked-tickets.ts';
import {wideMarkAxes, wideMarkFeatures} from '../lib/wide-dokan/mark-features.ts';
import {wideResultTotals} from '../lib/wide-dokan/official.ts';
import {calibratedTopThreeRates, podiumModel} from '../lib/wide-dokan/portfolio.ts';
import {archivedWideResult, evaluateWideVenue, WIDE_VIRTUAL_STAKE} from '../lib/wide-dokan/replay.ts';
import {streakPairs} from '../lib/wide-dokan/streak.ts';
import {trifectaProfiles} from '../lib/wide-dokan/trifecta-order.ts';
import {vetoFeatures} from '../lib/wide-dokan/veto-features.ts';
import vetoModel from '../lib/wide-dokan/veto-model.json' with {type: 'json'};
import streakStudy from '../research/wide_streak_results.json' with {type: 'json'};
import markStudy from '../research/wide_mark_recommendation_results.json' with {type: 'json'};

const SOURCE = '202d33f073ca89d89eb0bf6de30108ad2497635a';
const DATA = new URL('../public/data/', import.meta.url);
const MARKETS = ['wide', ...LINKED_MARKETS];
const VETO_MARKETS = ['exacta', 'quinella'];

function data(path, fallback) {
  try {
    return JSON.parse(readFileSync(new URL(path, DATA), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

function evaluatePurchase(kind, card, learned, books) {
  if (!learned) return {status: card.date <= LEARNED_THROUGH ? 'in_training_period' : 'no_prediction'};
  const snapshots = books.flatMap(book => {
    const market = book.markets[kind];
    if (!market || !purchaseBookMatches(book, card.id, card.entries)) return [];
    const snapshot = purchaseSnapshot(market, book.deadline);
    return snapshot ? [snapshot] : [];
  });
  const deadlines = new Set(snapshots.map(snapshot => snapshot.target));
  if (deadlines.size > 1) return {status: 'conflicting_deadlines'};
  const snapshot = snapshots.sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
  if (!snapshot) return {status: 'no_qualifying_odds'};
  const result = learnedPurchase(kind, snapshot, learned.tickets[kind]);
  return result ? {status: result.tickets.length ? 'candidate' : 'pass', observedAt: snapshot.observedAt, ...result}
    : {status: 'unmatched_odds'};
}

function evaluateVeto(kind, card, tickets, market, sameLine) {
  if (sameLine) return {status: 'requires_same_line_off'};
  const features = market && market.phase !== 'unknown'
    ? vetoFeatures(card, tickets, tickets.map(ticket => market.quotes[ticket.key]))
    : null;
  const fitted = vetoModel.markets[kind];
  const score = features?.reduce((sum, value, index) =>
    sum + fitted.coef[index] * (value - fitted.mean[index]) / fitted.scale[index], fitted.intercept);
  if (!Number.isFinite(score)) return {status: 'not_evaluable'};
  const loss = 1 / (1 + Math.exp(-score));
  return {status: loss > fitted.cutoff ? 'pass_candidate' : 'no_veto', loss, phase: market.phase};
}

function resultsWithArchive(card, live, archive) {
  const stored = archivedWideResult(card, archive);
  return live?.status === 'confirmed' && stored
    ? {...live, markets: {...live.markets, wide: stored.markets.wide}}
    : live ?? stored;
}

function settledTotals(rows) {
  const settled = rows.filter(row => row.payout !== null);
  const graded = settled.filter(row => row.graded);
  const stake = settled.reduce((sum, row) => sum + row.stake, 0);
  const payout = settled.length ? settled.reduce((sum, row) => sum + row.payout, 0) : null;
  return {
    stake, payout, profit: payout === null ? null : payout - stake,
    returnRatePercent: payout === null || stake === 0 ? null : 100 * payout / stake,
    settled: settled.length, pending: rows.length - settled.length,
    graded: graded.length, hits: graded.filter(row => row.hit).length,
  };
}

function analyzeCard(meta, row, catalog, getHistory, sameLine, archive, books) {
  const liveCard = row?.race;
  const card = meta.entries ? {...meta, lines: meta.lines ?? liveCard?.lines} : liveCard ?? meta;
  const official = resultsWithArchive(meta, row?.result, archive);
  const records = (card.entries ?? []).map(entry => ({entry, history: getHistory(entry)}));
  const tactics = new Map();
  for (const entry of card.entries ?? []) {
    const published = liveCard?.entries?.find(rider => rider.car === entry.car && rider.key === entry.key);
    const profile = published?.tactics ?? entry.tactics;
    if (profile) tactics.set(entry.car, profile);
  }
  const axes = wideMarkAxes(card, records, catalog);
  const podiums = podiumModel(card, records);
  const baseWide = streakPairs(podiums, streakStudy.winner, tactics);
  const expandedWide = streakPairs(podiums, streakStudy.winner, tactics, card.lines);
  const pairs = sameLine ? expandedWide : baseWide;
  const features = baseWide.length === 2 ? wideMarkFeatures(card, records, baseWide, catalog, axes) : null;
  const recommended = features !== null && markStudy.two.leader.conditions.every(condition => features.race.has(condition));
  const formations = pairs.length
    ? buildLinkedTickets(card, axes, pairs, row?.markets ?? undefined, trifectaProfiles(card, records, catalog.types), baseWide)
    : {quinella: [], exacta: [], trio: [], trifecta: []};
  const wideRace = evaluateWideVenue([meta], {[meta.id]: pairs}, [{race: liveCard ?? meta, result: official}]).rows[0];
  const markets = {};
  for (const kind of MARKETS) {
    const grouped = kind === 'trio' || kind === 'trifecta';
    const tickets = kind === 'wide' ? pairs.map(key => ({kind, key, unit: WIDE_VIRTUAL_STAKE}))
      : grouped ? formations[kind].flatMap(group => group.tickets) : formations[kind];
    const market = kind === 'wide' ? row?.odds ?? null : row?.markets?.[kind] ?? null;
    const settlement = kind === 'wide' ? wideRace.result
      : tickets.length && official?.markets[kind]?.status !== 'not_offered'
        ? settleVehicleTickets(tickets, official, meta.id) : null;
    const outcomes = kind === 'wide' ? settlement?.rows ?? [] : (settlement?.rows ?? [])
      .map(ticket => ({stake: ticket.stake, payout: ticket.paid, outcome: ticket.status}));
    const activeTickets = kind === 'wide' ? tickets : settlement?.rows ?? [];
    const quotes = activeTickets.map(ticket => market?.quotes[ticket.key]);
    markets[kind] = {
      tickets: activeTickets.map((ticket, i) => ({...ticket, odds: quotes[i] ?? null})),
      formations: grouped && settlement ? formations[kind] : [],
      marketStatus: market?.status ?? null,
      resultStatus: official?.markets[kind]?.status ?? null,
      oddsPhase: market?.phase ?? null,
      synthetic: kind !== 'wide' && quotes.every(Boolean) ? exclusiveSynthetic(kind, quotes) : null,
      virtualStake: activeTickets.reduce((sum, ticket) => sum + ticket.unit, 0),
      settlement,
      balance: settlement ? {...wideResultTotals(outcomes),
        hit: outcomes.some(ticket => ticket.outcome === 'hit'),
        graded: outcomes.some(ticket => ticket.outcome !== 'refunded')} : null,
      recommendation: kind === 'wide' ? recommended : null,
      experimentalVeto: VETO_MARKETS.includes(kind) ? evaluateVeto(kind, card, activeTickets, market, sameLine) : null,
    };
  }

  // The learned panel uses the selected card and its lineup lookup, rather than the venue-wide tactics overlay.
  const selectedCard = meta.entries ? meta : liveCard ?? meta;
  const learnedCard = {...selectedCard, lines: selectedCard.lines?.length ? selectedCard.lines : liveCard?.lines ?? null};
  const learnedRecords = (learnedCard.entries ?? []).map(entry => ({entry, history: getHistory(entry)}));
  const learned = predictLearnedRace(learnedCard, learnedRecords);
  return {
    id: meta.id, date: meta.date, track: meta.track, no: meta.no,
    inputCoverage: {
      entries: card.entries?.length ?? 0, lineup: card.lines ?? null,
      tacticsCars: [...tactics.keys()], historyCars: records.filter(record => record.history.length).map(record => record.entry.car),
    },
    independentTopThreeRates: calibratedTopThreeRates(podiums),
    wide: {base: baseWide, sameLineExtra: expandedWide.filter(pair => !baseWide.includes(pair)), reference: null},
    markets,
    learned: {
      predictions: learned ? {...learned, tickets: Object.fromEntries(MARKETS.map(kind =>
        [kind, learned.tickets[kind].slice(0, evaluation.points[kind])]))} : null,
      purchase: Object.fromEntries(MARKETS.map(kind => [kind, PURCHASE_MARKETS.includes(kind)
        ? evaluatePurchase(kind, learnedCard, learned, books) : {status: 'not_defined'}])),
    },
  };
}

export async function replay(input, {sameLine, fetchPublic}) {
  const request = Array.isArray(input) ? {cards: input} : input?.id ? {cards: [input]} : input;
  if (!request || typeof request !== 'object') throw Error('レース出走表JSONを指定してください。');
  const catalog = data('catalog.json');
  const ids = new Map(catalog.riders.map(rider => [rider.rider_key, rider.id]));
  const histories = new Map();
  const getHistory = entry => {
    const id = entry.id ?? ids.get(entry.key);
    if (id === undefined) return [];
    if (!Number.isSafeInteger(id) || id < 0) throw Error('選手IDが不正です。');
    if (!histories.has(id)) histories.set(id, data('riders/' + id + '.json'));
    return histories.get(id);
  };

  const date = request.date;
  if (date !== undefined && !validDate(date)) throw Error('開催日が不正です。');
  const cards = request.cards ?? (date && (catalog.dates.includes(date)
    ? data('days/' + date + '.json') : fetchPublic ? await daily(date) : null));
  if (!Array.isArray(cards) || !cards.length) throw Error('出走表がありません。JSON入力または --fetch-public を使用してください。');

  const venues = new Map();
  const idsSeen = new Set();
  for (const card of cards) {
    if (!card || !/^\d{16}$/.test(card.id) || !validDate(card.date) || !card.track || !Number.isInteger(card.no)) {
      throw Error('出走表に有効な id、date、track、no が必要です。');
    }
    if (idsSeen.has(card.id)) throw Error('レースIDが重複しています。');
    idsSeen.add(card.id);
    const key = card.date + '/' + card.track;
    if (!venues.has(key)) venues.set(key, []);
    venues.get(key).push(card);
  }

  const suppliedRows = new Map((request.rows ?? []).map(row => [row.race.id, row]));
  const books = new Map();
  for (const book of request.purchaseBooks ?? []) {
    if (!books.has(book.raceId)) books.set(book.raceId, []);
    books.get(book.raceId).push(book);
  }
  const output = {sourceCommit: SOURCE, sameLine, venueDays: []};
  for (const group of venues.values()) {
    const {date, track} = group[0];
    const rows = fetchPublic ? (await wideVenueDay(date, track)).rows : [];
    const publicRows = new Map(rows.map(row => [row.race.id, row]));
    const archive = date >= '2025-01-01' && date <= '2026-06-30' ? data('wide-streak/' + date + '.json', {}) : {};
    const races = group.sort((a, b) => a.no - b.no).map(card => analyzeCard(
      card, suppliedRows.get(card.id) ?? publicRows.get(card.id), catalog, getHistory, sameLine, archive, books.get(card.id) ?? [],
    ));
    const totals = Object.fromEntries(MARKETS.map(kind => [kind, settledTotals(races.flatMap(
      race => race.markets[kind].balance ? [race.markets[kind].balance] : [],
    ))]));
    output.venueDays.push({date, track, totals, races});
  }
  return output;
}
