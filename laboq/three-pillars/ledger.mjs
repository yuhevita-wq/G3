import { settleVehicleTickets } from '../lib/seven-markets.ts';

export const pillarIds = ['cross_logit_trio', 'cross_logit_wide', 'rulsif_trio'];

export function settleLive(score, result, pillarId) {
  const pillar = score.pillars.find((p) => p.id === pillarId);
  const kind = pillar.market === 'wide' ? 'wide' : 'trio';
  const tickets = pillar.tickets.map(({ selection }) => ({ kind, key: selection, unit: 100 }));
  return settleVehicleTickets(tickets, result, score.race_id);
}

export function settleHistorical(record, pillarId) {
  const pillar = record.score.pillars.find((p) => p.id === pillarId);
  const payout = record.payouts[pillar.market];
  const stake = 100 * pillar.tickets.length;
  const paid = payout ? pillar.tickets.reduce((sum, ticket) => sum + (payout[ticket.selection] ?? 0), 0) : null;
  return { stake, paid };
}

export function summarize(records, settle) {
  return pillarIds.map((id) => {
    const total = { id, scoredRaces: 0, candidateRaces: 0, tickets: 0, settledStake: 0, paid: 0, pendingStake: 0 };
    for (const record of records) {
      if (!record.score) continue;
      const { stake, paid } = settle(record, id);
      total.scoredRaces++;
      total.candidateRaces += Number(stake > 0);
      total.tickets += stake / 100;
      if (paid === null) total.pendingStake += stake;
      else {
        total.settledStake += stake;
        total.paid += paid;
      }
    }
    return {
      ...total,
      profit: total.paid - total.settledStake,
      roi: total.settledStake ? 100 * total.paid / total.settledStake : null,
    };
  });
}
