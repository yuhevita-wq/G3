# V9 joint study V2 (2026-11-07 JST)

Frozen before running this V9 search, but after the entire January–June period
had been used in earlier work. None of these periods is pristine unknown data.

- Inputs: 8,192 frozen races, five original item definitions and their unchanged
  ◎○▲△. No other seven items, new race gates or outcome-derived marks.
- All 31 nonempty item masks are evaluated. Inside each mask, regenerate the
  single/pair/triple item-mark relations, event candidates, deduplication,
  market competition and settlement. No global feature ranking precedes pruning.
- Twenty possible signals; singles are marginal controls. Pairs and triples
  distinguish identical riders, distinct riders and two-rider overlaps.
- Distinct pairs: ordered first/second, unordered top two, both in top three,
  and exact/unordered frames when the published frame map exists.
- Distinct triples: all six exact podium orders and unordered top three.
  Coincident signals: first/second/third/top two/top three; these are ability
  observations, not an invented win/place market. A third signal may supply
  the second distinct rider. Four or more signals are outside this V2 search.
- Field size and same/separate/unknown line relations are separate strata.
  Each feature predicts one event, giving the same candidate count per feature.
- Development: January–February. Probability uses only event outcomes, with
  two uniform-event prior observations. Prices are never training labels.
- Calibration: March. Candidate selection: April. Isotonic reliability calibration
  per market is fitted using March only, before any April purchase generation. Require development n≥200/hits≥10 and
  March calibration feature n≥50. Conservative bound is the minimum of the
  development Wilson bound and the calibrated block Wilson bound.
- Fixed research price threshold: lower probability × actual odds lower bound
  >1.10. This is an exploratory screening rule, not a validated profit claim.
- Compare A signal-based trifecta only; B each of seven markets separately;
  C one market per race (greatest sum of conservative expected net); D all
  qualifying markets. Dedupe kind+combination. One unit=100 yen, no point cap.
- Choose mask/strategy only on April net profit, then report May–June without
  retuning. Record every mask/strategy including failures and zero purchases.
- Main seven-market price comparison uses the identical cohort with every
  actually offered market fully observed and actual payouts verified. Seven-
  car frame non-sale is not treated as missing. Exclusions are documented.
- Cached HTML originally included hit-selected races. Do not interpret that
  sample as representative. Fetch the entire fixed target list, without
  conditioning on winners, before drawing any seven-market price conclusion.
- Historical final odds are post-event research prices. They never establish
  executable pre-off value. No candidate becomes a production recommendation
  without genuinely future, frozen-before-deadline evidence.
- Missing prices/payouts, cancellation and pending outcomes are unresolved or
  excluded consistently, never fabricated odds or losing tickets.
- Report monthly returns, drawdown, largest payout share, return excluding
  that payout, actual winning tickets and missed ≥10,000-yen winning events.
- The V8 four views are independent controls, not V9 candidate factories.

If the data/validation gate fails, retain all five pending evidence, preserve
V8 for comparison, and make the V9 production decision "skip / value unproven".
Persist that decision and the actually fetched market snapshot separately from
research simulations. No automatic wagering.

V1 preview (776 outcome-selected cached boards) was rejected: April calibration
was reused in April purchase generation. Its artifacts and code are preserved
in research-preview-776, and its profits are not adopted or reported as evidence.
V2 changes the training/calibration windows before the complete-cohort run.
