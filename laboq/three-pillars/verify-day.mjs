// End-to-end check of the date screen protocol with a real, finished race day.
import assert from 'node:assert/strict';

const [origin = 'http://127.0.0.1:8080', day = '2026-12-11'] = process.argv.slice(2);
const query = new URLSearchParams({ phase: 'preclose', day });
async function request(path, ids) {
  const response = await fetch(origin + '/api/' + path + '?' + query, ids ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  } : {});
  const value = await response.json();
  assert.equal(response.status, 200, JSON.stringify(value));
  return value;
}

const initial = await request('day');
assert(initial.races.length > 1, 'No usable live race day');
const reports = [];
for (let index = 0; index < initial.races.length; index += 5) {
  const ids = initial.races.slice(index, index + 5).map((race) => race.id);
  const batch = await request('day-process', ids);
  assert.deepEqual(batch.reports.map((row) => row.id), ids);
  reports.push(...batch.reports);
}
assert(reports.every((row) => row.saved || row.error), 'A scheduled race was not processed');
const saved = reports.filter((row) => row.saved && row.pricePhase === 'final');
assert(saved.length > 1, JSON.stringify(reports));
if (origin.startsWith('http://127.0.0.1:')) {
  assert(saved.filter((row) => row.executed && row.inferred && !row.reused).length > 1,
    'Fresh state did not execute multiple real races');
}
const final = await request('day');
assert.equal(final.diagnostics.length, initial.races.length);
assert.equal(final.races.filter((race) => race.pricePhase === 'final').length, saved.length);
assert.equal(final.totals[0].scoredRaces, initial.totals[0].scoredRaces, 'Final prices altered the preclose ledger');
for (const model of final.replayTotals) {
  assert.equal(model.scoredRaces, saved.length);
  const expected = saved.reduce((sum, row) => sum +
    (row.models?.find((item) => item.id === model.id)?.status.candidates ?? 0), 0);
  assert.equal(model.tickets, expected, model.id);
  const venues = final.venueTotals.map((row) => row.final.find((entry) => entry.id === model.id));
  for (const key of ['tickets', 'hits', 'settledStake', 'paid', 'profit']) {
    assert.equal(venues.reduce((sum, entry) => sum + entry[key], 0), model[key], model.id + ' venue ' + key);
  }

  const listed = final.races.flatMap(({ purchases }) => purchases?.final?.groups ?? [])
    .filter((group) => group.id === model.id).flatMap((group) => group.tickets);
  assert.equal(listed.length, expected, model.id + ' purchase list');
  assert(listed.every((ticket) => /^\d+(?:-\d+)+$/.test(ticket.selection) && ticket.odds_min > 0));

  assert.equal(model.paid - model.settledStake, model.profit, model.id);
}
const repeat = await request('day-process', saved.slice(0, 5).map((row) => row.id));
assert(repeat.reports.every((row) => row.saved && row.reused && !row.executed), 'Stored records were not reused');

const count = (key) => reports.filter((row) => row[key]).length;
const failures = {};
for (const row of reports.filter(({ error }) => error)) {
  failures[row.error] = (failures[row.error] ?? 0) + 1;
}
console.log(JSON.stringify({
  day, target: reports.length, card: count('card'), line: count('line'), acquired: count('acquired'),
  executed: count('executed'), inferred: count('inferred'), saved: saved.length,
  reused: count('reused'), reconciled: saved.filter((row) => row.resultStatus === 'confirmed').length,
  models: final.replayTotals.map(({ id, tickets, paid, settledStake, profit }) =>
    ({ id, tickets, paid, settledStake, profit })),
  failures,
}));
