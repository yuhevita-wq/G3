import { settleVehicleTickets } from '../lib/seven-markets.ts';

export const consensusId = 'wide_consensus';
export const pillarIds = ['cross_logit_trio', 'cross_logit_wide', 'rulsif_trio', consensusId];

export function settleLive(score, result, pillarId) {
  const pillar = score.pillars.find((p) => p.id === pillarId);
  const kind = pillar.market === 'wide' ? 'wide' : 'trio';
  const tickets = pillar.tickets.map(({ selection }) => ({ kind, key: selection, unit: 100 }));
  const settlement = settleVehicleTickets(tickets, result, score.race_id);
  return {
    ...settlement,
    hits: settlement.rows.filter((r) => r.status === 'hit').length,
  };
}

export function settleHistorical(record, pillarId) {
  const pillar = record.score.pillars.find((p) => p.id === pillarId);
  const payout = record.payouts[pillar.market];
  const stake = 100 * pillar.tickets.length;
  const paid = payout ? pillar.tickets.reduce((sum, ticket) => sum + (payout[ticket.selection] ?? 0), 0) : null;
  const hits = payout ? pillar.tickets.filter((ticket) => (payout[ticket.selection] ?? 0) > 0).length : 0;
  return { stake, paid, hits };
}

export function raceStatus(record, id) {
  if (!record?.score) return record?.error ? 'unavailable' : 'unrecorded';
  const pillar = record.score.pillars.find((p) => p.id === id);
  if (!pillar) return id === consensusId && record.score.consensus_error ? 'unavailable' : 'unrecorded';
  const { status, value } = record.result ?? {};
  const market = value?.markets?.[pillar.market === 'wide' ? 'wide' : 'trio'];
  const balance = record.payouts ? settleHistorical(record, id) : settleLive(record.score, value, id);
  const verification = status === 'failed' || market?.status === 'unavailable' ? 'failed'
    : (record.payouts || market?.status === 'confirmed' || market?.status === 'cancelled') ? 'settled' : 'pending';
  return {
    state: pillar.tickets.length ? 'candidates' : 'empty',
    candidates: pillar.tickets.length,
    verification,
    hits: balance.hits,
  };
}

export const countFields = [
  'scoredRaces', 'candidateRaces', 'settledRaces', 'hitRaces', 'tickets', 'hits',
  'settledStake', 'paid', 'pendingStake', 'unavailable', 'unrecorded', 'pending', 'fetchFailures',
];

export function emptyTotals(id) {
  return { id, ...Object.fromEntries(countFields.map((field) => [field, 0])) };
}

export function calculateRates(total) {
  return {
    ...total,
    profit: total.paid - total.settledStake,
    roi: total.settledStake ? 100 * total.paid / total.settledStake : null,
    raceHitRate: total.settledRaces ? 100 * total.hitRaces / total.settledRaces : null,
  };
}

export function summarize(records, settle) {
  return pillarIds.map((id) => {
    const total = emptyTotals(id);
    for (const record of records) {
      const status = raceStatus(record, id);
      if (typeof status === 'string') {
        total[status]++;
        continue;
      }
      const { stake, paid, hits } = settle(record, id);
      total.scoredRaces++;
      total.candidateRaces += Number(stake > 0);
      total.tickets += stake / 100;
      if (status.verification === 'failed') total.fetchFailures++;
      if (status.verification === 'pending') total.pending++;
      if (paid === null) total.pendingStake += stake;
      else {
        total.settledStake += stake;
        total.paid += paid;
        total.settledRaces += Number(stake > 0);
        total.hits += hits;
        total.hitRaces += Number(hits > 0);
      }
    }
    return calculateRates(total);
  });
}

export function aggregateDays(days) {
  return pillarIds.map((id) => {
    const total = emptyTotals(id);
    const series = [];
    for (const { day, totals } of days) {
      const row = totals.find((r) => r.id === id);
      if (!row) {
        const reference = totals[0];
        total.unrecorded += (reference?.scoredRaces ?? 0) + (reference?.unavailable ?? 0) + (reference?.unrecorded ?? 0);
        continue;
      }
      for (const field of countFields) total[field] += row[field] ?? 0;
      if (id !== consensusId || row.scoredRaces > 0) {
        series.push({ day, profit: total.paid - total.settledStake, daily: row.paid - row.settledStake });
      }
    }
    return { ...calculateRates(total), series };
  });
}
