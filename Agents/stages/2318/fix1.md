APPLIED

## Summary
F1, E1, E2, E3, E6 done. E4 and E5 untouched (known limitations). runCommands.ts changed only in the header comment.

## Changes
- runCommands.ts: header comment now says create leaves "no new item (an orphan arm, harmless)" and edit leaves "the old definition reading Needs confirmation".
- tests/runCommands.test.ts:
  - T-E2p (editRun pre-read: sealed, state-unreadable, store-refused via failRead on the first state read). Asserts list identity, item unchanged, no state write after the seal clear.
  - T-L1 floor row: createdAt 3 days before, arm.at = NOW; expects active and nextAt = today 13:00.
  - T-C6c: once run, failWrite advances clock past the slot during the arm write; expects too-soon or past, list unchanged.
  - T-G1 block and the unused node:fs/node:path imports removed.
- tests/runDormancy.test.ts (new): GUARDED list of 4 files (runCommands.ts, runCopy.ts, WeekStrip.svelte, ScheduleRunCard.svelte; add a file = one line). Scanner covers static imports, `export ... from` / `export * from`, dynamic import; skips `import type`/`export type`, line, block and HTML comments. Probe test covers each form.

## Verification (executed, worktree)
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules`: 41 files, 937 tests passed.
- `pnpm check` (NODE_OPTIONS max-old-space-size=8192): exit 0, COMPLETED 11833 FILES 0 ERRORS 9 WARNINGS (pre-existing). The earlier ScheduleRunCard error is gone.

## Mutants (temporary Edit, reverted; cmp against pre-mutant copy IDENTICAL; no `if (false)` left)
- X-edit-preread (editRun non-ok pre-read ignored): T-E2p FAILED (1 failed, 68 passed).
- X-floor (always createdAt): T-L1 floor row FAILED.
- X-recheck-fields (post-arm checkFields ignored in createRun): T-C6c FAILED.
- Scanner: injected `import { dueRunSlot } from './scheduledRun'` -> runDormancy T-G1 for runCommands.ts FAILED (got ['./scheduledRun']); injected `export * from './scheduledRunBoot'` -> FAILED (got ['./scheduledRunBoot']). Both reverted.

## Notes
- T-L1 floor row first used an edited createdAt only; the arm hash covers createdAt, so the row rewrites the arm for the edited item with at = NOW.
- Line endings CRLF kept (new file too). No git writes.
