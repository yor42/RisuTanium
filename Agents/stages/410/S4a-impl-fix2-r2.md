# S4a-2 Gate 2 round 2 remediation (sonnet-coder)

STATUS: N1 fixed, E1 and E2 closed. Rust unchanged (cargo not run).

## Files
- src/ts/drive/sync/pullTree.ts: new `leafFrameStop` (frame stop, else damaged/invalid when the frame type, from decodeFrame or from the head above the cap, is the manifest or in PARENT_UNIT_TYPES).
- src/ts/drive/sync/syncPull.ts: `checkLeaves` judges with `leafFrameStop`; module-doc line wrapped (E2).
- src/ts/drive/sync/tests/syncPullRows.test.ts: S4a-LEAFTYPE (4 rows: arm 1, arm 2, manifest at a leaf position, head path above the cap).
- Agents/stages/410/PLAN-S4a.md: amendments section appended (E1: N1 rule, S1 rule, MA110-112, rows, unreachable guards, K10 note).

## MC-329 table
| Closure condition | Status |
|---|---|
| fetched leaf of manifest/parent type stops before pull_begin, nothing written (damaged/invalid, ordinary close) | met |
| kind-1 object of leaf type at parent position stays a leaf | met (unchanged path; the whole suite passes) |
| arm 1 and arm 2 rows fail on the pre-fix snapshot (prepared) and pass after | met: 4 of 4 failed "Expected a stop, got prepared" before, 4 pass after |
| mutant dropping the type check killed | met: MA112 (condition replaced by false): 4 failed |
| plan records the rule | met (PLAN-S4a.md appended section) |
| E1 | met (plan); E2 | met |
| A1 (MY21), A2, A3 advisories | not addressed (advisory, as allowed) |

## Verification (executed)
- vitest src/ts/drive/sync + store2 rtb + frame suites: 33 files, 1057 passed, 9 skipped.
- S4-RESTORE guards with localStorage file, no file parallelism: 119 passed.
- pnpm check: 0 errors, 9 warnings.
