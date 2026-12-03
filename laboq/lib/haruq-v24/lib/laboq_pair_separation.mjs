/**
 * LABOQ V1 hypothesis experiment: "◎○ do not usually occupy 1st & 2nd together".
 * Pure combinatorial layer; never computes rider marks or uses result/odds to select tickets.
 * Input forms are the existing baseline ◎○ reversal formations, each described by:
 *   { id, pair: [riderA, riderB], thirdCandidates: [riderC, ...] }
 * Rider numbers may be numeric or string (returned ticket keys are strings).
 * Modes:
 *   baseline:       ◎-○-相手 / ○-◎-相手
 *   split_first:    ◎-相手-○ / ○-相手-◎
 *   outside_first:  相手-◎-○ / 相手-○-◎
 *   combined:       split_first ∪ outside_first
 * For experimental modes, strictTopTwoPairs=true disallows any marked ◎○ source pair
 * from taking 1st & 2nd together, including when a ticket originated in another form.
 * The original 'baseline' mode is deliberately never filtered.
 * This file is a standalone integration module, NOT a patch applied to the live website.
 */
export const MODES = Object.freeze({
  BASELINE: 'baseline',
  SPLIT_FIRST: 'split_first',
  OUTSIDE_FIRST: 'outside_first',
  COMBINED: 'combined',
});

function numberId(v) {
  const str = String(v).trim();
  if (!/^[0-9]+$/.test(str) || Number(str) < 1) {
    throw new TypeError(`不正な車番: ${String(v)}`);
  }
  return String(Number(str));
}

function pairKey(a, b) {
  return [a, b].sort((x, y) => Number(x) - Number(y)).join('|');
}

function ticketKey(values) { return values.join('-'); }

function validTriplet(t) {
  return t.length === 3 && new Set(t).size === 3;
}

export function buildLaboqTickets(sourceForms, {
  mode = MODES.SPLIT_FIRST,
  strictTopTwoPairs = true,
} = {}) {
  if (!Array.isArray(sourceForms)) throw new TypeError('sourceForms は配列');
  if (!Object.values(MODES).includes(mode)) throw new TypeError(`不明な mode: ${mode}`);

  // Only pairs explicitly provided by the existing baseline system are excluded.
  // Never infer a pair from odds, actual finishing order, or a different race.
  const prepared = sourceForms.map((form, idx) => {
    if (!Array.isArray(form.pair) || form.pair.length !== 2) {
      throw new TypeError(`form[${idx}].pair が不正`);
    }
    if (!Array.isArray(form.thirdCandidates)) {
      throw new TypeError(`form[${idx}].thirdCandidates が不正`);
    }
    const pair = form.pair.map(numberId);
    const thirdCandidates = [...new Set(form.thirdCandidates.map(numberId))];
    if (pair[0] === pair[1]) throw new TypeError(`同一車番の上位ペア: ${pair[0]}`);
    return { id: String(form.id ?? idx), pair, thirdCandidates };
  });
  const prohibited = new Set(prepared.map(f => pairKey(...f.pair)));
  const ticketByKey = new Map();
  const byForm = [];

  for (const form of prepared) {
    const [a,b] = form.pair;
    const thisFormKeys = new Set();
    for (const c of form.thirdCandidates) {
      let candidates;
      if (mode === MODES.BASELINE) {
        candidates = [[a,b,c],[b,a,c]];
      } else if (mode === MODES.SPLIT_FIRST) {
        candidates = [[a,c,b],[b,c,a]];
      } else if (mode === MODES.OUTSIDE_FIRST) {
        candidates = [[c,a,b],[c,b,a]];
      } else {
        candidates = [[a,c,b],[b,c,a],[c,a,b],[c,b,a]];
      }
      for (const numbers of candidates) {
        if (!validTriplet(numbers)) continue;
        if (mode !== MODES.BASELINE && strictTopTwoPairs && prohibited.has(pairKey(numbers[0], numbers[1]))) continue;
        const key = ticketKey(numbers);
        thisFormKeys.add(key);
        if (!ticketByKey.has(key)) ticketByKey.set(key, numbers);
      }
    }
    byForm.push({ id:form.id, label: `${a}・${b}組`, ticketKeys:[...thisFormKeys].sort(sortTickets) });
  }
  const tickets = [...ticketByKey.keys()].sort(sortTickets);
  return {
    mode, strictTopTwoPairs: mode !== MODES.BASELINE && strictTopTwoPairs,
    tickets, ticketCount:tickets.length, byForm,
    sourceFormCount:prepared.length,
    excludedTopTwoPairs: [...prohibited].sort(),
  };
}

function sortTickets(k1,k2) {
  const a=k1.split('-').map(Number), b=k2.split('-').map(Number);
  for (let i=0;i<3;i++) if (a[i]!==b[i]) return a[i]-b[i];
  return 0;
}

/** Return null when even one requested ticket has no usable *actual* price. */
export function compositeOdds(tickets, oddsByTicket) {
  if (!tickets.length) return null;
  let reciprocal = 0;
  for (const key of tickets) {
    const odds = oddsByTicket?.[key];
    if (typeof odds !== 'number' || !Number.isFinite(odds) || odds < 1) return null;
    reciprocal += 1/odds;
  }
  return reciprocal > 0 ? 1/reciprocal : null;
}

/** Exact-hit evaluation only: no assumption about date, settled payout, refunds, dead heats. */
export function hitStatus(tickets, confirmedFinishTriple) {
  if (!Array.isArray(confirmedFinishTriple) || confirmedFinishTriple.length !== 3) return null;
  return tickets.includes(ticketKey(confirmedFinishTriple.map(numberId)));
}
