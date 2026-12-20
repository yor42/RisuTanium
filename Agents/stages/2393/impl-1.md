STATUS: IMPLEMENTED S1-S4 (S5 locales pending: localeParity and svelte-check fail only on the locale files until the translator lands)

## Summary
S1 to S4 of PLAN-r2 are done with AMEND E-a and E-b. Nothing committed. All files are in the exact grant. Existing files keep CRLF (Edit preserves it); the three new .ts files and two new tests are written with LF (git normalizes, index is LF).

## Files changed
- NEW src/ts/process/utility/schedules/scheduleRunnerStatus.ts (status state, onRunnerStatus, setRunnerStatus emitting runner-status after subscribers, reset)
- src/ts/process/utility/schedules/scheduledRunBoot.ts: runnerStatus()/setStatus delegate; reset delegates; local `status` removed
- src/ts/process/utility/schedules/scheduledRequestRest.ts: doc comment on PrepareRefusal only
- src/ts/process/utility/schedules/runCopy.ts: failNativeRefused mapping, outcomeHeadline, outcomesSummary, PrepareGroup, PREPARE_GROUP (Record<PrepareRefusal,...>, 26 of 26), prepareGroupOf (own-property check), prepareRefusedText/Summary, clockChangedText/Summary, runnerStatusText, noticeName
- NEW src/ts/process/utility/schedules/runNotices.ts (listener; E-a: flush snapshots and clears held before posting, each post in try/catch; fire-time visible re-check)
- src/App.svelte: one import, `installRunNotices()` after `installReplyNotifications()`
- src/lib/Setting/Pages/ScheduledRunsSection.svelte: live switch (bind:check, platform confirm, confirming flag, E-b early return), status line, onRunnerStatus subscription with re-read
- src/lang/en.ts: keys exactly as the plan proposes (no ui-copy change); `switchLockedNote` removed; failNativeRefused added
- Tests: scheduleRunnerStatus.test.ts (new), scheduledRunBoot.test.ts (+1), scheduleModuleGraph.test.ts (+2), runDormancy.test.ts (GUARDED +3), runCopy.test.ts, runNotices.test.ts (new, 31), App.runNotices.svelte.test.ts (new, 1), ScheduledRunsSection.svelte.test.ts (rewritten rows, + switch/status describes)

## Red-before-green (against unchanged production code; log: risu-schedswitch/red.txt)
Run before any production change (only the S1 seam existed, unused by the section):
- T9 App.runNotices: `AssertionError: expected false to be true` at the first `emitScheduleRunEvent(...)` (no listener)
- T1: `expected "vi.fn()" to be called 1 times, but got 0 times` (confirm never asked)
- T1b: `expected undefined not to be undefined` (keys absent); T1c: `expected false to be true`; E-b: setScheduleSwitch `called 1 times, but got 0`
- T2: `expected "vi.fn()" to be called with arguments: [ false ]`
- T3: `expected 'Couldn't complete that. Try again.' to be undefined` and `expected ... not to be 'Couldn't complete that. Try again.'` (native-refused row)
- T-W2 switch row (`expected true to be false`, box disabled), T-E3 (`expected true to be false`), T4 (`expected undefined to be 'status'`), N3 row (locked note still present)
12 failed, 63 passed; all assertion failures, no setup failures. After implementation: green.

## Mutants (scratch copy risu-schedswitch/mut, node_modules junction; worktree never mutated; script mutants.ps1, results mutant-results.txt)
Plan list: M1,M2,M3,M4,M5,M6,M7,M8,M9,M10(as M10a: attach on onScheduleRunEvent),M11,M12 (>=2 and >3),M13,M14,M15,M16,M17,M18,M19,M20,M21,M22,M23,M25,M26,M27 (a: reason only, b: failed only),M28,M29,M30,M31: all KILLED.
Extras: Ea (post error rethrown) KILLED; Eb (confirming guard removed) KILLED.
- First pass: M25, M17 targeted the wrong `if (!deps.visible())` occurrence (nth=2 was schedule(), not flush()); M27a survived. Corrected: M25 and M17 now KILLED on flush(); M27a KILLED after I added a `skipped: stopped` row to the T15 test.
- M32 (default nameOf without its try/catch): SURVIVED, equivalent by design: the listener wraps every `nameOf` call in its own try/catch, so the inner catch is defense in depth. M32c (outer wrapper removed, throwing injected nameOf) KILLED; M32b (inner catch returns a name) KILLED; the "db undefined" default test passes with either layer.
- M20 killed through the real default post: runNotices.test T6b and the App T9 fail on assertion.

## Test counts and checks
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/bootstrap src/ts/android src/lib/Setting src/App`: 510 files, 8050 tests passed (exit 0).
- `vitest run src/lang`: localeParity 7 of 7 fail, as expected until S5 (the 7 locales lack the new keys and still hold `switchLockedNote`).
- svelte-check (`node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --threshold error`): 6 ERRORS, all `switchLockedNote does not exist` in cn, de, ko, vi, zh-Hant, es (resolved by S5); 0 errors in my files. (ja not listed by the check; it is also a removal site per P11.)

## Deviations / judgement calls
- "kind" in "summarised per kind" read as the three buckets (outcome, refusal, clock); failed/skipped/missed outcomes share one "didn't complete" summary (plan I8).
- runNotices ignores outcome states other than failed/skipped/missed itself (defensive; showReport already drops done/claimed).
- No data-part, no new tokens; the status line uses text-textcolor2 / text-draculared per AMEND.
- En copy unchanged from the plan; not re-reviewed against ui-copy beyond that (Gate 2 reviews wording).
- K8: all 11 other App.*.svelte.test.ts files passed with the listener installed.

## Open items for the Orchestrator
- S5 translator: add the keys to ko, cn, zh-Hant, ja, vi, de, es and remove `switchLockedNote` from all 8 (en done). The new key list is the block after `switchLabel` in en.ts scheduledRuns plus `failNativeRefused` before `failGeneric`.
- Not run: the full suite (CI does).
