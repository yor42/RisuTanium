# #1045 stage handoff: plan stage (native import without the page walk)

Date: 2026-12-01. Session: the #1045 ticket session (plan only). Base: origin/main `2cd9cd5ef`. Branch `claude/1045-plan`. PR: the plan PR (`Refs #1045`), documentation only, so CI skips it.

## Completed in this stage

- Maintainer rulings MC-6450..6452 and MC-6456 (AskUserQuestion), session readings MC-6453..6455, all in `Agents/mc/1045.md`.
- Designer plan r1 (`PLAN-r1.md`). Gate 1 round 1 (opus-reviewer): **[REJECT]**, four substantive findings: a plan refusal ran the JS pass with no walk (F1); the fixtures made the targeted set equal every entry (F2); a decode case could not be reached (F3); notes were hidden in release-mode tests (F4) (`gate1/gate1-report-1.md`).
- Designer plan r2 (`PLAN.md`, with a dispositions table for F1-F8). Gate 1 round 2 (fresh opus-reviewer): **[EDITORIAL], plan accepted** (`gate1/gate1-report-2.md`). Its six items are in `PLAN.md` as amendments A1-A6; A1 carries MC-6456.

## Architectural decisions (summary; `PLAN.md` holds the detail)

- On every native route (Android content link, desktop path arm; MC-6452), the Rust listing replaces `indexBackupEntries`. The listing runs where the walk runs today, before the encryption, end and database checks and the scale question. The page builds `backupEntries`/`backupNames` from the listing (headerLength = 8 + nameLength). No Rust change. No new en.ts key.
- Release keeps the identity check (size and 8 windows) plus a targeted header check in a new `nativeListingCheck.ts`: first and last, every short-named entry, every inlay part and 16 random entries (MC-6451, MC-6453). MEASURE builds also run the full walk and `crossCheckPage`. A new MEASURE knob `risu-measure-native-check` (`header`, `nowalk`) is added to the release-dist check.
- Any disagreement or refusal before the plan closes the job and runs today's JS route (full walk) over the same file (MC-6450). After the plan, a refusal runs the walk and compares the two indexes. If they are equal, the JS copy runs (MC-6454). If they differ, the restore is redone from the walk (MC-6456).
- Job lifetime: the existing restore `try` starts before the native open, so one `finally` closes the job on every exit before the point of no return (MC-6455).
- MC-081: no write before `lockCancel`. On the native route, freedom from the encryption marker rests on the listing reaching `end` over the whole file plus the re-read of every short name.

## Changed files (this PR)

`Agents/mc/1045.md`, `Agents/stages/1045/{PLAN.md, PLAN-r1.md, STAGE_HANDOFF.md}`, `Agents/stages/1045/gate1/{gate1-report-1.md, gate1-report-2.md}`. No application code.

## Test results

No code was changed, so the plan's tests were not run. The repo source-scan tests were run on this branch (see the PR body). The plan's reproducers are designed but not yet shown to fail; the implementation session shows each one failing on its base before the fix.

## Shared files and merge order

- #1131 (native export writer): stage A edits `backuplocal.ts` (export region), `lib.rs`, `native_import.rs` (`pub(crate)` only), `asset_batch.rs`, `bootstrap.ts` and `store2/maintenance.ts`. Stage B edits the Android URI arm, `lib.rs` and eligibility. The #1045 implementation edits `backuplocal.ts` (restore region), `nativeImport.ts`, the new `nativeListingCheck.ts`, `util/checkReleaseDist.mjs` and tests. The only file both edit is `backuplocal.ts`, in different regions.
- #1154 (copy slowdown, fix not yet planned) may touch `nativeImport.ts` (`runNativeCopy`) and Rust.
- Rule: neither waits for the other. Whichever merges second rebases, resolves by region, re-runs the plan's vitest files and `pnpm check`, and re-verifies premise P5 (the boot close, the `maintenance.ts` flag consumer, the `lib.rs` sweep hold), because #1131 A edits those lines.

## Unresolved

- Device and PC rows (lane A queues; this session ran none):
  - DV1: Note 9, MEASURE `nowalk`, the 17,076-entry spike file, n=3. Times from the pick to the scale question and for the whole import, compared with SP3 and D1.
  - DV2: the same on the 150,070-asset D4 file. It also measures the header check's cost (MC-6453).
  - DV3: knob `header`. Expected: the fallback runs the walk and the JS copy, and no `copy started` note appears.
  - A PC row for the desktop path arm.
  - Detail is in `PLAN.md`, "Device and PC rows".
- MC-6453..6455 are session readings the maintainer may veto.

## Instructions for the next stage (implementation)

1. Start a new worktree from the then-current origin/main. If #1131 A or a #1154 fix has merged, apply the merge-order rule above.
2. The brief is `PLAN.md` (r2) plus amendments A1-A6. The hand-back answers each amendment with met, not met or amendment requested.
3. Before any fix, show each reproducer failing on the base.
4. Tier 2 critical: durability-commit-order, plus security-boundary for the MC-081 gating. Gate 2 is the opus-reviewer. Mutants run in scratch copies only.
5. Closing keyword: `Closes #1045` only once the device rows have passed or lane A has split them off; otherwise `Refs #1045`.
