HQR2 implementation corrections before completed analysis/publication:
- The preparation data contained an extra original:all control (9 arms). This
  arm was never declared. Study excludes it explicitly; 8x8192 analyzed rows.
  The initial run aborted before any report was produced, and its partial gzip
  is retained under research-hqr2-aborted. All final184 experiments use the8
  declared arms. Python independently verifies source counts and exclusions.
- Equal-event comparison initially prioritized capture, contrary to protocol.
  Corrected to confirmation ROI, points, ID before any completed HQR2 result.
  Unit test covers it. Completed HQR2 and Python audit use corrected behavior.
  HQR1 remains its own preliminary failure, unchanged and not adopted.
- All money values are actual confirmed payouts,100yen/unit. No predicted
  probabilities, result-conditioned buy keys or new rider-mark definitions.
- HQR2 April-selected policy lost in May/June; adoption WITHHELD, reference-only
  per-race functionality, no guaranteed-value promotion. No retuning against
  May/June to fabricate a winner. Unknown pre-off outcomes must still accrue.
