STATUS: DONE (Stages A, B, C built; D-G not built)

# CODE-ABC, S4b (#2455), worktree C:\Projects\RisuAI\.claude\worktrees\nodes4b (base bd60c32da), nothing staged or committed

## Summary
Stages A (gate holder, caps field, bootstrap settle, shared predicate, four readers, override deleted), B (B1 stopRun mark on non-Tauri, B2 runner start on heartbeat with the E3/E4 dispositions) and C (C1 server `holder`, C2 transport, C3 note module with E5 seam and unknown rule, C4 pre-check, C5 copy, C6 Settings lines, C7 readme, C8 all 12 en.ts keys) are in the working tree. Stages D-G are not built. `pnpm check`: only the 2 expected rcbs/engine.ts errors. `localeParity` fails until the translator adds the 12 keys (expected, see below).

## Files changed
Source (new): `src/ts/process/utility/schedules/nodeRunnerGate.ts`, `.../nodeRunnerNote.ts`.
Source (edited): `src/main.ts`, `src/ts/bootstrap.ts`, `src/ts/storage/nodeStorage.ts` (NodeCaps.scheduleRunner), `src/ts/process/utility/utilityAvailable.ts` (`utilityAllowedIn`), `src/lib/Utility/utilityGate.ts`, `.../schedules/runCommands.ts` (runsSupported, `isTauriStore` for stopRun, `nodeUnpairedNow` pre-check in createRun/editRun/setRunPaused(false)/setScheduleSwitch(true), `unpaired` reason), `.../scheduleStateNode.ts`, `.../scheduledRunBoot.ts` (switchWatch, beat start), `.../nodeRunnerTransport.ts` (paired, holder), `.../runCopy.ts` (FAILURE_TEXT.unpaired, `nodeRunnerLines`, `nodeZoneLine`), `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, `util/checkReleaseDist.mjs`, `server/node/scheduleRunnerBinding.cjs` (status `holder`), `server/node/readme.md`, `src/lang/en.ts`.
Deleted: `nodeDevGate.ts`, `nodeDevOverride.ts`, `tests/nodeDevOverride.test.ts`.
Tests (new): `tests/nodeRunnerGate.test.ts` (T4-4a, T4-4b), `tests/nodeRunnerNote.test.ts` (T4-8 incl. E5 rows), `tests/runCommandsNode.test.ts` (T4-9, per E6), `src/ts/bootstrap.runnerGate.svelte.test.ts` (T4-4d).
Tests (edited): `scheduleModuleGraph.test.ts` (T4-13 part: gate imports nothing, note imports only the gate statically, stateNode imports `./nodeRunnerGate`), `scheduleToolHost.test.ts` (T4-15), `scheduleClaimNode.test.ts` (T4-5), `nodeRunnerBoot.test.ts` (T4-7, 7b-7e, a replaced-heartbeat row, T4-29 transport part is NOT built: it is Stage G; runnerGet row updated for `paired`/`holder`), `runCopy.test.ts` (T4-10), `ScheduledRunsSection.svelte.test.ts` (note stub + T4-11), `utilityGate.test.ts` (T4-4c), `utilityConversation.test.ts` (T4-14), `nodeCaps.test.ts` (T4-4e), `nodeScheduleRunnerBinding.test.ts` + `nodeScheduleRunnerRoutes.test.ts` (T4-12).
Line endings: every edited file was CRLF and stays CRLF (checked: no mixed files); new files are LF (index is LF, autocrlf).

## en.ts keys added (scheduledRuns), translator owed, 7 locale files untouched
nodeNoRunner, nodeUnpairedReload, nodeRunnerOffline, nodeNotHolder, nodeTimeZone(zone), nodeZoneUnknown(zone), nodeZoneUnsupported(zone, local), nodeKeyRefNote, switchConfirmNode, nodeUnpair, nodeUnpairConfirm, nodeUnpairFailed (all 12 of C8, including the Stage D/G ones, so the translator runs once). `src/lang/localeParity.test.ts` currently fails with exactly these missing keys in the 7 locales (7 failing tests); it goes green after the translator.

## Tests run (node node_modules/vitest/vitest.mjs run ...)
- Final sweep: `src/ts/process/utility/schedules`, `src/lib/Utility`, `src/lib/Setting`, the storage nodeCaps/binding/routes tests, utilityConversation, both bootstrap gate tests, and the 12 test files that mention checkReleaseDist/dev-gate markers: 398 files, 5877 passed, 5 failed. The 5 failures (SettingCheck.sound, IrisTurnCards, ScheduledRunsUndoDialog x2, UtilityScreen.autoRead, UtilityScreen.readAloud) are load timeouts of the big parallel run; those 5 files re-run alone: 5 files, 111 tests, all pass.
- `nodeRunnerBoot.test.ts` passes (28) but the T3-6 "control" row takes about 20 s cold and times out at the default 20 s under load; it is untouched by this change (viewer boot); I ran with `--testTimeout=60000`.
- Not run: T4-17 as a standalone script run (the marker removal is verified by `git grep` of the three marker strings: zero hits outside tests that were deleted), the PC live rows, T4-19..T4-36 (Stages D-G, not built), the full suite.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): 13046 files, 2 errors, both `@panpka/rapidcbs` in rcbs/engine.ts, 9 warnings all pre-existing (WindowedSegment harness, Hold*.svelte fixtures, tsconfig overwrite notes).

## Red before green (scratch base copy of HEAD under %TEMP%\nodes4b\base, node_modules junction, my tests copied in; the worktree was never reverted)
- T4-4c dev-override variant (stubEnv VITE_RISU_NODE_SCHEDULE_OVERRIDE=1, localStorage key, `__NODE__`, loadNodeDevGate): `utilityAvailable()` true, `utilityVisible(store2)` false: `AssertionError: expected false to be true` at the visible assertion.
- T4-5 variant (same override, page store2): `AssertionError: expected undefined to deeply equal { r1: { slot..., slotAt... } }` (cancels never written because runsSupported() is true).
- T4-7: `AssertionError: expected [] to have a length of 1 but got +0` (runner never created after the switch turns on). T4-7c also red on base. T4-7b/7d/7e/replaced pass on base as designed (compat guard / new rule that base satisfies by never starting).
- T4-12: `expected undefined to be false` (no `holder` field); T4-4e/nodeCaps and the runnerGet row red on base (no field).
- Mutants (scratch copy %TEMP%\nodes4b\mut of the final tree, restored after each): killed M1, M2 (nodeRunnerGate.test), M4, M5 (utilityGate.test + nodeRunnerGate.test), M7 (nodeRunnerGate.test + scheduleStateNode.test), M8 (bootstrap test, paired row), M9 (bootstrap test, runner-page row), M10 (scheduleClaimNode T4-5), M11a drop `started !== null` (T4-7, E3 halves: state reads and trigger), M11b never start (T4-7, T4-7c), M12 (`>=`), M13, M23, M24, M34 (nodeRunnerNote.test), M14, M14b, M15 (runCommandsNode.test), M16 (binding test), M16b (nodeRunnerBoot runnerGet row), M17, M18 (ScheduledRunsSection test), M31 (T4-7e only), M32 (T4-7c), M33 (T4-7b and T4-7d). Not run: M3 (rejecting reader, covered by T4-4a rows but no mutant executed), M6, M19-M30, M35-M49 (Stages D-G).

## Deviations from the plan
1. `nodeRunnerLines(note, localZone)` takes the device zone as a second parameter (plan: `nodeRunnerLines(note)`), so the module stays pure and tests never read the host zone. `nodeZoneLine(note, localZone)` is exported for Stage D's card line (D3a choice); the note's `no-runner`/`unknown`/`not-node` kinds give no lines (Settings shows `nodeNoRunner` itself).
2. The Settings note is stored together with the listing after both reads (`note` set beside `listing`), and the section decides "Node page" from `note.kind !== 'not-node'` for the switch confirm. On a page whose note read throws (not possible: the read never rejects) it would fall back to the desktop text.
3. `ScheduledRunsSection.svelte.test.ts` now stubs `readNodeRunnerNote` (default `not-node`): without the stub the added dynamic import of the store module made the existing 4-round `settle()` too short (53 failures), so the stub is the harness change, not a behaviour change.
4. T4-13 rows for `nodeStateRevision.ts` and `nodeRunnerNote` zone seams of Stage F are not added (module does not exist); the gate row and the note row are.
5. `stopRun` uses a local `isTauriStore()` (dynamic `appStore.getAppStoreKind()`, unreadable kind reads as not Tauri, so the Node mark is attempted and its `unsupported` answer is tolerated as before).
6. `readNodeRunnerNote` also clears `lastNodeRunnerZone` on `no-runner` (a closed gate), and does not record `not-node`; `unknown` neither advances the sequence guard nor touches caches (E5).
7. Added a Stage-A row not in the plan: a replaced (403) heartbeat starts no runner (nodeRunnerBoot).
8. `nodeRunnerGate.loadNodeRunnerGate` wraps the reader in `Promise.resolve().then(read)` so a synchronously throwing reader also settles closed (tested).

## Seams left for Stages D-G
- `nodeRunnerNote.ts`: `lastNodeRunnerZone()`, `lastNodeRunnerNote()`, `resetNodeRunnerNoteForTests()` ready; `defaultRunDeps().zone` still `localZone` (D1 not applied). `runCopy.nodeZoneLine` ready for the card.
- Settings: `note` state is in the section; Run now/Stop/Unpair gates ("note answered and not `not-holder`") can read it. `runnerUnpair`, `runNowPort`, `nodeStateRevision`, `nodeHeldRuns` not started.
- readme (C7) already describes (e) the server-zone checks and (f) Unpair as the final PR will have them; adjust if Stages D/G are cut.

## Open issues / notes for the orchestrator
- localeParity fails until the translator runs (12 keys x 7 locales); en.ts copy is the plan's proposed text pending the Opus ui-copy review (O2).
- Old fixture `routeFetch` in `nodeRunnerBoot.test.ts` does not send `holder`; the transport defaults it to true (covered by the runnerGet row).
- P4 (auth usable after `forageStorage.Init()` before the gate read) remains NOT VERIFIED beyond the bootstrap test, which stubs `nodeCaps`'s fetch/auth source; the PC live row L2 is the check. A failed caps read leaves the gate closed.
- No amendment requested.
