# #1045 stage handoff: implementation stage (native import without the page walk)

Date: 2026-12-01. Session: the #1045 implementation session. Base: origin/main `9f6560517` (plan PR #1161 merged). Branch `claude/1045-impl`. PR: the implementation PR (`Refs #1045`). The plan-stage handoff this file replaces is in git history at `9f6560517`.

## Completed in this stage

- Code per `PLAN.md` r2 and amendments A1-A6 (sonnet-coder). Each amendment was met. A1 (MC-6456) is one closure, `prepareIndex(offerNative, walked)`, in `restoreFile`. It runs again with the native route off and the walk supplied, so the JS-route steps exist only once.
- Tests per the plan's list, plus T19e, and a decoy T19b variant after Gate 2 (test-warrior). The reproducers were shown failing on the base `9f6560517` in a scratch worktree. 24 of the plan's mutants were run in scratch and all were killed, plus the reviewer's G5 and G6 after the fixes. M3 was not run on its own: the base already has the M3 order, and T3/T4 fail on it, which Gate 2 ruled sufficient.
- Gate 2 (fresh opus-reviewer, contracts durability-commit-order and security-boundary): **[EDITORIAL]**, no substantive finding.
  - E1: the dead `crossCheckPage` was removed and the module contract line was fixed.
  - E2/E3: the tests were strengthened.
  - E4: MC-6481.
  - E5: the residual is worded in the PR body.
- Records: `Agents/mc/1045-impl.md`. MC-6480 records the maintainer's confirmation of MC-6453..6455. MC-6481 corrects the record of MC-6455's premise.

## Architectural decisions

See the plan-stage handoff and `PLAN.md`. Decisions made in this stage:
- The MEASURE cross-check is `firstIndexDifference(walk, listing)`. It compares offset, both lengths and the short names per entry, plus the count. Gate 2 ruled it equivalent to or stronger than `crossCheckPage` plus a names map.
- `nativeJob` is nulled after a plan refusal only when the close answered `closed` (A2).

## Changed files

`src/ts/drive/{backuplocal.ts, nativeImport.ts, nativeListingCheck.ts (new)}`, `util/checkReleaseDist.mjs`, the tests `src/ts/drive/tests/{nativeImportRoute.svelte.test.ts, nativeImport.test.ts, nativeListingCheck.test.ts (new), nativeImportFake.ts, nativeCopyVectors.ts, store2ShellStub.ts}`, `Agents/mc/1045-impl.md` and this file.

## Test results

The PR body has the counts. Native suites: 175/175. The repo-wide scan tests passed (166 files). svelte-check: 0 errors. `vite build` plus `checkReleaseDist` pass with the new marker.

## Unresolved

- Device and PC rows (lane A queues them; this session ran none). Detail is in `PLAN.md`, "Device and PC rows".
  - DV1: Note 9, MEASURE, knob `nowalk`, the 17,076-entry spike file, n=3. Record times from the pick to `native listed`, `native check` and the scale question, and the whole import. End state: assets 17,070, and tmp, missing and extras 0.
  - DV2: the same on the 150,070-asset D4 file. It includes the header-check cost (MC-6453): report to the maintainer if the check costs more than about 25 % of the walk it replaced.
  - DV3: knob `header`. Expected: the forced note, a walk and the JS copy, with no `copy started`.
  - PC1: the Windows path arm on the sandbox profile. `nowalk` should give a native commit; `header` should give the JS fallback.
  - The plan also lists DV4 (the MEASURE default gives `measure cross-check: agreed`) and DV5 (a reload during the scale question).
- Residual accepted by MC-6451: a Rust framing error at an unsampled long-named entry. This includes an over-reported body that swallows whole following entries (Gate 2 E5). The bound: the copy's per-header re-check stops it, unless the listing and the copy-time parse share the same deterministic bug.
- Merge order: #1131 stage A shares `backuplocal.ts`. Whichever merges second rebases, re-runs the native suites and `pnpm check`, and re-verifies P5. #1154 may touch `nativeImport.ts` later.
- The issue stays open for the device rows. Lane A closes it by hand after asking.

## Instructions for the next stage

There is no further code stage. Lane A queues DV1-DV3 and PC1 (and DV4/DV5 if wanted) through device sessions. If DV1/DV2 show the listing or the header check too slow, a Rust body-skip follow-up is the plan's named option.
