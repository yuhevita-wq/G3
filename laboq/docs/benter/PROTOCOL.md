# Benter 1994 -> Keirin reproduction, fixed before any fits/results
Source read: public primary PDF Computer Based Horse Race Handicapping and
Wagering Systems: A Report, pp183-198, equations1-9. Library copy inaccessible;
identity requested, public PDF SHA25663f88205b1009f1c753a9d96139c2fcba935537480602eb1ab758bc2ec0a223c.
Never modify original HaruQ Site or its theory/marks. Baseline source75/commit
b8f0380... stays byte-identical. Add probability/price/allocation layer only.

Fundamental: conditional multinomial logit using existing4 HaruQ axes' marks
(4 onehot + missing + log1p starts/5 + first/top2/secondThird rates per axis)
and3 original seed position membership flags (39features). No odds/results
in features. Train January-February2026, weak fixed L2=.01 in summed NLL.
Rank2/3 powers fit on the same training set, explicitly training only.
Unratable races excluded from fitting; market fallback is labelled at inference.

Market: normalize reciprocals of ALL offered valid trifecta prices to joint
q(i,j,k). Marginal first-place q_i replaces unavailable win market. No assumed
fixed take, no guessed missing quotes. Complete trifecta market required.
Canonical adaptation: c_i proportional f_i^alpha*q_i^beta, coefficients ML on
March only using fundamental estimates from Jan-Feb frozen model (OO sample).
Fit gamma/delta conditional-rank correction on March calibration only.
Keirin joint extension: c_ijk proportional f_ijk^alpha*q_ijk^beta; separate2
coefficients fit March only, same Eq1 finite-outcome structure, explicitly NOT
claimed verbatim win-only paper. All gamma/delta refitted, no imported .81/.65.
Compare fundamental, raw market, calibrated market, canonical, joint without choosing by evaluation ROI.

April diagnostic and May-June evaluation; ALL historically known, final odds,
not pristine unknown/pre-off proof. Freeze model March31, no policy/parameter
retuning after April/May/June. All8192 races same available-data universe;
missing/unknown cannot become losses. Fit rejects non-single outcomes, evaluation
settles all official winnings/refunds if present. Current data has no ties.

Project the same joint distribution into all7 markets. Wide overlaps, sum3,
never normalize wide tickets as a mutually exclusive distribution. Frame mapping
published only. Own market odds used to price each vehicle; 3T q anchors market
probability; show origin. No pooling all7 reciprocal odds. Canonical and joint
both retained; joint primary for within-race dependence, canonical comparison.

Scopes: original HaruQ-derived tickets (3T exact seed, existing other6 conversions)
and full offered keys (paper-style). Both compared, UI explicit, no scope mixing.
Default remains HaruQ-derived scope; full market selectable. Show all positive
EV at100yen each; reference argmax still shown if all negative, no forced buy.
Add a March-fitted market-only temperature baseline to distinguish simple market recalibration from independent fundamental value. Five probability models x2 scopes =10 prespecified strategies. This benchmark was added before any model fit or performance calculation. Compare metrics,
monthly, ex-max return, drawdown, calibration bins, disagreement subset, logloss,
pseudoR2 and deltaR2. Store all failures and per-race ticket ledgers.

Fractional Kelly: solve joint expected log wealth with overlapping7-market
payoffs under price-taking assumption; fraction1/3 fixed before results. Price
impact/pool capacity unverified because pool sizes absent. No auto voting or
profit guarantee. References stay visible even if allocation is zero. Fit and
ledger audited independently; theory files unchanged. New model/record identity,
preserve all older assets, snapshots, backups, audience; publish only Laboq.
