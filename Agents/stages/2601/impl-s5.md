STATUS: DONE (stage 5 implemented; only localeParity is red, as expected)

## Summary
Stage 5 of #2601 is in the worktree, uncommitted. No amendment was needed. All edits are in the listed files; `runOnExceptionOf` and `src/lang/**` are untouched. `pnpm check` was not run (CI only).

## Changes
- `runCommands.ts`: `RunAuthorityInput.onException` takes `pause` plus optional `pauseHours`. `RunFields` gains both from `runPauseOf`. `applyRunEdit` and `buildRunItem` follow the "What a save writes" table.
- `scheduleToolHost.ts`: `pauseAvailable()` (Node store kind, then `schedulePauseCapable()`; any failure is false).
- `scheduledRunBoot.ts` (`bootNodeRunner` only): `pauses: () => createNodePauseSeams(tickets)`, with `nodePauses` imported lazily.
- `ScheduleRunCard.svelte`: the choice, the files-off line, the note, the hours select, the in-app line, the limits line by "in force", and the permission request in the radio's change handler.

## Choices the plan did not spell out
- The card asks `pauseAvailable()` only after `fileOperationsAvailable()` answered true, so a page without file operations makes no capability read.
- `ScheduledRunsSection.svelte.test.ts` mocks `scheduleToolHost` without `pauseAvailable`. The call sits inside a `then` with a `catch`, so it reads false there and the suite passes. Adding `pauseAvailable: async () => false` to that mock would be tidier; the file was not in my list.
- `pauseHours` is removed on any save whose choice is not `pause`, including a stored `deny` that still carries hours left by an older page (table row "another choice picked").
- "Hours changed" means the select was changed, also if it was changed back.
- T28 builds its fields with the real `readRunFields` (`vi.importActual`), so it fails on the base. This needed a partial `tauriByteTransport` mock, extra `globalApi` mock members, `isMobile` on the platform mock and a `pageCanNotify` mock in the card test.
- T30 plays the file write by calling the run's `approve` from the fake model request. The runner, the seams, `createNodePauseSeams` and the transport are real; the folder gate is not in that row.
- T18 row: now uses the real `createRun` over `buildWorld`, with an `appStore` mock over `scheduledRunRig` added to that file.

## Tests per id
- T25 RR, T26 NEW: `runCommands.test.ts`. T27, T28 RR, T29 (first test of `pauseNoticesPossible`): card test. T30: `nodeRunnerBoot.test.ts`, G1 rows replaced. T32: two rows in `unattendedPause.test.ts` (`folder_move` with `from`/`to`). Extra: `pauseAvailable` in `scheduleToolHost.test.ts`.

## Base failures (one source file replaced by `git show HEAD:`)
- RR-T25 (`runCommands.ts`): `T25 ... 5 hours` and `... 500 hours`, `AssertionError: expected { tools: true, ... } to deeply equal ...`.
- RR-T28 (`runCommands.ts`): `T28 ...`, `AssertionError: expected { tools: true, files: true, ...(1) } to deeply equal ...`. The first run failed with a TypeError (radio absent); I moved the authority assertion first and reran.
- T30 (`scheduledRunBoot.ts`): `expected [ [ 'deny', 'undefined' ] ] to deeply equal [ [ 'deny', 'function' ] ]`.

## Mutants (all killed on an assertion, restored)
| Mutant | Killed by |
|---|---|
| M32a / M32b (pause read as deny) | T25 / T28 |
| M33a (edit writes the read hours) | T25, 500 hours |
| M33b (card sends untouched hours) | T28, "writes the hours only when..." |
| M34 | T26 picking deny/skip/notify |
| M35 | T27 File operations turned off |
| M35b | T27 limits line, limit of one |
| M35c | T27 files off, stored pause without the feature |
| M36 | T29 opening a stored pause |
| M37 | T30 both rows |
| X-once, X-await, X-asking (once flag removed, request deferred, line shown while asking) | T29 |
| X-host (no Node check) | `pause check` row |
| X-T18 (hidden page never reads) | T18 created-through-createRun row |

Script and logs: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/pauseb2/mut/s5/` (`s5mut.py`, `results.log`, `results2.log`).

## Verification
All through `lightrun.mjs`, `--maxWorkers=2`, two queue runs at once.
- Run A: `runCommands*`, `scheduleToolHost`, `nodeRunnerBoot`, `scheduledRunBoot*`, `scheduleRunRule`, `pauseWatch`, `scheduleModuleGraph`, `runDormancy`: 15 files, 372 passed.
- Run B: card, `ScheduledRunsSection`, `RemindersSettings`, `UtilityScreen.schedule`, `utilityEagerGraph`, `stackMapperEagerGraph`, `unattendedPause`, six `toolApproval*.svelte` files, `localeParity`: 355 passed, 7 failed. All 7 failures are `localeParity` (ko, cn, zh-Hant, vi, de, es, ja).
- After the T28 reorder: the six changed test files, 279 passed. After the last edits (test types, one comment in the card): card and `nodeRunnerBoot`, 143 passed.
- `git status` shows only the 10 listed files; the diff holds no mutant. Working-tree line endings stay CRLF.

## Open points
- The 7 locales still lack the new keys (translator).
- Not run: `pnpm check`, build, the hand check on a local Node server (S1 to S7).
