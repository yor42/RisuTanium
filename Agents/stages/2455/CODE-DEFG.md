STATUS: DONE (Stages D, E, F, G built, with F3-F4; C7/C8 needed no change)

# CODE-DEFG, S4b (#2455), worktree C:\Projects\RisuAI\.claude\worktrees\nodes4b (on top of 780bb237d), nothing staged or committed

## Summary
D (server zone), E (Run now on Node), F1-F4 (Stop for server-held runs, Settings and Utility line) and G (Settings Unpair) are in the working tree. No en.ts key was added: the 12 C8 keys the A-C coder wrote already cover D-G (nodeTimeZone, nodeZoneUnknown, nodeZoneUnsupported, nodeUnpair, nodeUnpairConfirm, nodeUnpairFailed, nodeNotHolder; Stop reuses `language.utility.stop`). No non-English file touched; localeParity still fails until the translator runs (expected). `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): 13052 files, 2 errors, both the expected `@panpka/rapidcbs` in rcbs/engine.ts, 9 pre-existing warnings.

## Files changed (source)
- `S/scheduleClaimPort.ts`: E1, exported `snapshotInStateFile(items)`; the state-file port's `snapshot` calls it.
- `S/scheduledRunBoot.ts`: E2 `runNowPort()` (active port, else Node snapshot/resolveByYou while the gate is open, else null); D2 prime in `bootNodeViewer` (`void readNodeRunnerNote()` when the gate is open). New static imports: `./nodeRunnerGate`, `./nodeRunnerNote`.
- `S/runCommands.ts`: D1 default zone `lastNodeRunnerZone() ?? localZone()`; E3 `runNow` uses `runNowPort()`.
- `S/scheduleLedger.ts`: E4 `runner-plugin-model` in `RUN_NOW_SKIP_REASONS`.
- `S/runCopy.ts`, `S/runNowAction.ts`: D4 optional `zone` on `formatRunWhen`, `nextLine`, `lastLine`, `lastRunLine`.
- `S/scheduleDue.ts`: D3b `wallFieldsAt(instant, zone)`.
- `S/nodeRunnerTransport.ts`: G1 `runnerUnpair()` (`UnpairResult`).
- `S/scheduleNoticeViewer.ts`: F1 calls `noteNodeStateRevision()` on a `changed` answer it acts on (after `lastRev`, before `onRevision`).
- New `S/nodeStateRevision.ts` (leaf, no imports), `S/nodeHeldRuns.svelte.ts` (F3).
- `src/lib/Utility/ScheduleRunCard.svelte`: D3 (zone line `schedule-run-zone`, defaults from `wallFieldsAt`, untouched-field follow rule via `oninput`).
- `src/lib/Utility/UtilityScreen.svelte`: F4 (`followNodeHeldRuns`, `writingIds` takes `nodeHeldRuns.shownIds`).
- `src/lib/Setting/Pages/ScheduledRunsSection.svelte`: D4 (zone for next/last lines), E5 (`nodeActionsOpen`), F2 (Stop, `stopping`, revision subscription), G2 (Unpair button).
(`S/` = `src/ts/process/utility/schedules/`.) Line endings preserved (CRLF files stay CRLF; the two LF test files stay LF; new files LF).

## Tests
New: `S/tests/nodeRunNow.test.ts` (T4-19, T4-21, 6), `S/tests/nodeRunStop.test.ts` (T4-33, 2), `S/tests/nodeHeldRuns.test.ts` (T4-35, 6), `src/lib/Utility/tests/openViewLineNode.svelte.test.ts` (T4-36, 3).
Edited: `runCommandsNode.test.ts` (T4-23, T4-24, localZone mocked UTC with a `beforeAll` guard, plus two extra rows), `ScheduleRunCard.svelte.test.ts` (T4-26 a-f, T4-28; note stub and `localZone` mock), `ScheduledRunsSection.svelte.test.ts` (T4-22, T4-28, T4-31, T4-32, T4-34 Settings; mocks gain `stopRun`, `runnerUnpair`, `lastNodeRunnerNote`, `lastNodeRunnerZone`), `runCopy.test.ts` and `runNowAction.test.ts` (T4-25), `scheduleDue.test.ts` (T4-27), `scheduleLedger.test.ts` (T4-20), `scheduleNoticeViewer.test.ts` (T4-34 viewer, 2 rows), `scheduleModuleGraph.test.ts` (T4-13: nodeStateRevision imports nothing), `nodeRunnerBoot.test.ts` (T4-29), `scheduledRunBootNode.test.ts` (D2 prime, 2 rows), `runCommandsRunNow.test.ts` (mock gains `runNowPort`).
Zone rows pin the page zone with `vi.mock('../remindRuntime', ... localZone: () => 'UTC')` and assert it in `beforeAll`; no row reads the host zone (this host is Asia/Seoul).

Sweep (`node node_modules/vitest/vitest.mjs run` over `src/ts/process/utility/schedules`, `src/lib/Utility`, `src/lib/Setting`, the nodeCaps/binding/routes storage tests, utilityConversation, `bootstrap.runnerGate`, `--testTimeout=90000`): 443 files, 6038 tests, all passed (includes the A-C files and the Stage F/G ones). Not run: full suite, PC live rows, localeParity.

## Red before green (scratch copy of HEAD 780bb237d via `git archive`, `%TEMP%\nodes4b\base2`, node_modules junction, my tests copied in; the worktree was never reverted)
Regression reproducers, failing on the pre-fix base:
- T4-23: `expected { ok: true, id: 'run1', armed: true } to match object { ok: false, reason: 'past' }` (Kiritimati once-run saved because the default zone ignores the note).
- T4-24: `expected 1780390800000 to be 1780358400000` (next run 09:00Z instead of 00:00Z).
- T4-26: `expected '22:00' to be '18:45'`, `expected '22:00' to be '13:00'` (host wall time, Seoul), once date `expected '2026-06-01' to be '2026-06-02'`; zone line absent.
- T4-19: `expected { ok: false, sent: false, ... } to deeply equal { ok: true, already: false }` (`not-ready`).
- T4-21: `expected { ok: false, reason: 'not-offered' } to match object { ok: true }` (`runner-plugin-model` not offered) and `expected null to match object { ok: true }`.
- T4-25: `expected '2026. 6. 1. 오후 9:00' to be '2026. 6. 2. 오전 2:00'`; lastRunLine `expected ... not to be ...`.
- T4-20: `expected false to be true` and the seven-reason list pin.
New rules with no base behaviour (fail on base only as a missing export: `runnerUnpair is not a function` T4-29, `wallFieldsAt is not a function` T4-27, scheduleNoticeViewer suite fails to load without `nodeStateRevision`): T4-22, T4-31, T4-32, T4-34, T4-35, T4-36 have no base counterpart (new modules or UI).
Not a reproducer at this base: T4-33 passes on HEAD because B1 (Stop marks on a Node page) was built in Stage B; it is an end-to-end guard here (runner-owner claim, viewer listing, mark, poll abort spy).

## Mutants (scratch copy `%TEMP%\nodes4b\mut`, restored after each; script `%TEMP%\nodes4b\mutate2.cjs`, results `mutants-defg.txt`/`mutants-run.log`)
Killed: M19, M20, M21, M22a (no zone line), M22b (default from page zone), M25, M26, M27, M28, M29, M30, M35, M36a, M36b, M36c, M37, M38, M39, M40, M41, M42, M43, M44, M45, M46, M47, M49, and mine: MX1 (unpair reads any 200 as removed), MX2 (next line without zone), MX3 (prime removed), MX4 (zone not carried to Settings lines), MX5 (unknown replaces last note), MX6 (no refresh after unpair), MX7 (state-file port snapshot broken; killed by `runCommandsRunNow.test.ts`, 19 rows), MX8 (stale held-run answer applied), MX9 (revision listener loop empty).
Survived first run, then fixed: M49 (a late note answer hid the wrong mount default) -> added row "fallback once date of an edited run is in the runner zone from the first paint" (readNote pending, cache set); re-run KILLED. MX7 was first run against files that never call `port.snapshot`; re-run against `runCommandsRunNow.test.ts` KILLED.
M48 (offer before a note answered) is an equivalent mutant: the section sets `note` and the listing in one step and renders nothing until the listing exists, so "before the note answers" cannot be shown; T4-22 pins that nothing renders while the note read is pending. M31-M34 and M1-M18 were the A-C coder's.

## Deviations and decisions
1. `note` in Settings: an `unknown` answer keeps `lastNodeRunnerNote() ?? answered` (E5), so Unpair/Stop/Run now stay for the last answered note; with none answered, `unknown` offers Run now and Stop but not Unpair (Unpair needs `paired`).
2. `nodeActionsOpen` = note kind in {paired, unpaired, unknown}; `no-runner`, `not-holder`, `not-node` offer none of Run now (Node), Stop and Unpair. A Tauri/Android row never gets Stop.
3. Settings Stop goes through the section's `run()` (busy guard, error line, refresh); the `stopping` map is `{ id: slot|slotAt }`, pruned on every listing.
4. `nodeHeldRuns.followNodeHeldRuns` wraps its sync part in `untrack`, so the screen's effect does not subscribe to the database.
5. D2 prime lives in `scheduledRunBoot.ts` with a static import of `nodeRunnerNote` (leaf; graph row unchanged and passing).
6. T4-19 "a failed openNodeBackend at boot does not keep it not-ready" is built as: no viewer boot at all in the test, a failed read gives a store refusal (not `not-ready`), the next tap succeeds.
7. T4-21 (a) ran against the real runner-owner port's `recordOutcome` (not a hand-written entry), (b) a later `claim` of the slot answers `resolved`, (c) the claim of the next slot during `send` gives `not-recorded`/`resolved` and the `runNowSentSettled` note.
8. Did not redo A-C. Only touched A-C-written test files to extend them (`nodeRunnerBoot`, `scheduleModuleGraph`, `scheduledRunBootNode`, `runCommandsNode`, section test).
9. `by-you` entry `at` is `Date.now()` (the plan's `resolveByYouInStateFile(a, Date.now)`); the test asserts `expect.any(Number)`.

## en.ts keys
None added in this pass (all 12 were in the A-C commit). Used by D-G: `scheduledRuns.nodeTimeZone`, `nodeZoneUnknown`, `nodeZoneUnsupported`, `nodeNotHolder`, `nodeUnpair`, `nodeUnpairConfirm`, `nodeUnpairFailed`; and `utility.stop`. Copy still pending the Opus ui-copy review (O2) before the translator.

## Open issues
- localeParity fails (12 keys x 7 locales) until the translator runs.
- The Settings and card behaviours and the supervisor path remain mocked-only: PC live rows L5, L6, L8-L10 are not run (CDP-only, a runner).
- No amendment requested.
