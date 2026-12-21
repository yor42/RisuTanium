# #2553 stage handoff (DV-13: the open conversation follows a scheduled run)

Branch `claude/openview`, base origin/main `baed75427`. PR body: `Closes #2553`, `Refs #2305, #2150`. Rulings MC-14570..14572 (`Agents/mc/openview.md`, all `Kind: product ruling`).

## Cause
The page had no way to see a native job run and no intake trigger fired when it ended while the page stayed visible (intake ran only on boot, visible, export, report); the B3.6 "Scheduled reply being written" line with Stop was designed but never built, for native or page runs.

## Changed
- Kotlin: read-only bridge op `liveRuns` (ids of `claims.liveKeys()`); `schedHost.schedLiveRuns`.
- `scheduleNativeRunWatch.svelte.ts` (new): polls `liveRuns` (2 s, soft) only while visible, probe open, not sealed/restoring, run items present and something watched; generation drops stale answers; `run-ended` intake trigger on live to not-live (T-a), on first empty answer after a session start (T-b), and busy retry (T-c). Hub: `IntakeTrigger 'run-ended'`, `IntakeCount.busy`. `bootNative` starts the watcher via lazy import (failure logged).
- `pageRunMirror.svelte.ts` (new) + `scheduledRun.ts`: registry conversation to schedule id for page runs.
- `UtilityScreen.svelte`: line + Stop (`stopRun` per id; native and page ids; hidden during the user's own send for page ids; disabled while stopping). en.ts key `scheduledRuns.replyBeingWritten` + 7 locales (translator; ko/vi/ja moderate confidence).

## Gates
Plan: designer r1, Gate 1 `g1-r1.md` [REJECT] F1, revision `PLAN-r2.md`, `g1-r2.md` [EDITORIAL] (E1-E4 in `AMEND.md`). Coders: S1 (Kotlin), S2+S3, S4, translator. Gate 2 (opus-reviewer) `g2-r1.md` [REJECT] F1 (T15 did not prove the own send survives Stop; mutant OWN1 survived): T15 now asserts `liveUtilityConversationIds()` contains the conversation; OWN1 re-executed by the orchestrator in-tree and killed (`expected [] to include 'c1'`), file restored. F3 (`const stretch = ((` spacing) and F4 (literal `\n` in a test comment) fixed. F2 accepted as a labelling point: T1/T4 fail on base only with the `afterEach` watcher import hidden from vite (then `expected [ 'boot' ] to deeply equal [ 'boot', 'run-ended' ]`); as committed they are guards that load only with the new modules; T7/T12 likewise guards with a demonstrated kill (UI branch disabled).

## Tests
`node node_modules/vitest/vitest.mjs run src/lib/Utility src/ts/process/utility src/ts/android src/ts/bootstrap src/lang src/ts/storage/tests/store2`: 803 files, 18,066 passed (before the final test-only remediation; the two touched test files re-run green). svelte-check 0 errors. **Kotlin was never compiled or run (no JDK): CI `android-jvm` is its first execution.** CI is the full run.

## Known limitations (PR body)
- Stop after the reply finished keeps the reply (the native record settles `done`; a terminal row takes no cancel mark).
- A busy hold whose cause ended before the pass finished, or a refused send that ends no run, while the poll chain is stopped, waits for the next trigger (E2).
- The Stop button has no `aria-describedby` (the shared Button has no such prop); the status line sits directly before it.
- Latency: up to one poll (2 s) plus one pass after the run lands.

## Device
DV-13 rerun on the Note 9 is OWED (needs the Wi-Fi window, #2428, a scratch APK build under %TEMP%, lease, one device-runner). Rows: open mid-run and watch to the landing (line within one poll, turn and reply once, one ARRIVE); Stop on the line (`failed: stopped`, no reply, no toast); a run for another conversation (no line); Send during the run.

## Leftovers
OWN2 (no single-in-flight guard mutant) survives as an advisory test gap (`g2-r1.md`).
