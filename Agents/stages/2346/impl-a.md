STATUS: STAGE A DONE (TS engine); Gate 2 and `pnpm check` not run by me

# #2346 stage A implementation report

Worktree `C:\Projects\RisuAI\.claude\worktrees\runnow`, branch `claude/runnow`, base `6bf8f100e`. Plan r1 A1-A6 and AMEND N1-N4.

## Files changed
- `src/ts/process/utility/schedules/scheduleLedger.ts`: `BY_YOU_REASON`, `RUN_NOW_SKIP_REASONS`, `isDoneByYou`, `isRunNowOutcome` (A1, still import-free).
- `scheduleClaimPort.ts`: port method `resolveByYou`, types `ResolveByYouArgs|Refusal|Result`, exported `resolveByYouInStateFile(args, now)` (A2, check order as plan; never `newEntry`; N4 doc comment).
- `src/ts/android/schedHost.ts`: `schedResolveByYou` (A3, reader requires a boolean `already`; N4 doc comment).
- `nativeClaimPort.ts`: option `now?`, `resolveByYou` (A4: not-offered, sealed, host call; only `absent` falls back to the state file; `not-owned` to `foreign`; `resolved|changed|busy` pass; unreadable codes; else `failed`).
- `scheduleRunNow.ts` (new): `RunNowTarget`, `RunNowIneligible`, `RunNowEligibility`, `RunNowRefusal`, `RunNowResult`, `runNowEligibility` (A5). Value import: scheduleLedger only.
- `runCommands.ts`: `runNow(target, send)` and the `runNowPending` set (A6), no `beginCommand`. N3: a post-send `resolved` is `{ok:false, sent:true, reason:'not-recorded', code:'resolved'}`.
- Tests: `scheduleLedger.test.ts` (T1), `scheduleResolveByYou.test.ts` (new; T2-T10 state-file side), `nativeClaimPort.test.ts` (T8, T9, T11, T12), `schedHost.test.ts` (T13), `scheduleRunNow.test.ts` (new; T14 pure), `runCommandsRunNow.test.ts` (new; T14 listing rows, T15, T15b, T16, T16b, T17-T21, S5-S7, S10). `runCommandsFixture.ts` and `scheduleClaimPort.test.ts` needed no change.
- All touched files are CRLF (checked: CR count equals LF count). Pre-existing edits: none touched. `node_modules` in the worktree is a junction to the main checkout's (ignored by git), created to run vitest.

## Red before green
- Command: `node node_modules/vitest/vitest.mjs run` on the six affected test files, before any implementation. Result: 2 suites failed to import `../scheduleRunNow`; 57 tests failed (`schedResolveByYou is not a function`, `port.resolveByYou is not a function`, missing ledger exports). Only the new tests failed: those are "new" tests (fail because the API is absent), not regression reproducers. T10 is a compatibility guard on the written entry; it fails pre-change only because the API that writes the entry is absent.
- After implementation: the same six files, 195 tests passed. Plus neighbours (`scheduleModuleGraph`, `scheduleClaimPort`, `runCommands`, `runCommandsNative`, `runCommandsParity`, `runCommandsStateFile`, `scheduledRunBootNative`, `scheduleReportStore`): 14 files, 449 tests passed, exit 0.

## Amendment checklist (AMEND.md)
- N1: T15b in `runCommandsRunNow.test.ts` (sent with `saved:false`, still recorded). Done.
- N2: T16b (retry after refused and throwing send), T20 (post-send port refusal `changed`, and a seal after the send, both `not-recorded`, no write), T11 also covers host `busy` and `changed` with no state-file fall-back. Done.
- N3: result `{ok:false, sent:true, reason:'not-recorded', code:'resolved'}` and T21 (S2 recorded `missed: busy` during the send; the entry stays S2). The UI wiring text ("sent, slot already settled elsewhere; not offered") belongs to the #2393 stage. Done for the engine.
- N4: doc comments on `resolveByYou` (port) and `schedResolveByYou`; the Kotlin op comment is stage B. T18/M11 kept.

## Mutants (scratch copy in %TEMP%, since deleted; script `%TEMP%\runnow-mutants.cjs`)
All 22 variants of M1-M15 expressible as quick edits were killed (exit 1): M1 (T7), M2 (T4), M3a (T2, T3), M3b (T2, T3, "stays at its place"), M4 (held-read seal test only; the start-seal case is also caught by `updateScheduleState` itself), M5 (T6), M6 (T5), M7a (T9), M7b (T1, T9, eligibility), M8a switch check (T2, S6), M8b day write ("missing day stays missing"), M9a any refusal falls back (T11, T12), M9b never falls back (T11), M10 (T12), M11 (T18), M12a (T16), M12b never remove the key (16 tests incl. T16b), M13 record before send (10 tests), M14 no fresh check (T17, S5), M15 (eligibility, listing rows), plus M16 record a refused send (T15, T16b). Not run: Kotlin mutants MK1-MK8 (stage B).

## Not done / caveats
- `pnpm check` not run (the orchestrator runs it); types checked by reading. Casts `as SendResult` on the refused literal in `runCommandsRunNow.test.ts` are redundant but harmless.
- `runNowEligibility` returns `unreadable` for a null `fields` or an inert view; a listing of a run that exists but whose ledger entry is opaque returns `no-entry` (tested).
- The native port's fall-back to the state file stays at `absent` only (O2/stage C note): a pre-flip entry resolved that way leaves no host row.
- Stage B (Kotlin op, bridge parse, bridge dispatch) is untouched; the TS native path needs it (an APK without it gives no reply, so `failed`).
