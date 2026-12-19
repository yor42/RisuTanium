STATUS: RESOLVED, with two deviations that need the orchestrator's decision (see Uncertain)

## Files
- src/lang/*.ts (8): the HEAD and main blocks were merged per locale. Main's four ClearFailed keys are kept, including main's new `restoreGrantHistoryClearFailed`. `toolGrantsClearFailed` is our line, because main never changed it. The reminders sentence ("turned off first ... Settings", extracted per locale from our own folder line) is inserted into the folder, scripts and history lines. localeParity passes.
- scheduleActions.ts: `ACTION_RULES.run = runRule` and `.remind = REMIND_RULE`; the table is frozen with a null prototype; both imports kept; the comment says run and remind.
- scheduleState.ts: main's `updateScheduleState` (decide/refusals/after/onEnd) is untouched. Both functions were named `updateScheduleState`, so ours is renamed `patchScheduleState`. It stays additive, patch-shaped, and refuses `v` and `arms`. The rename also covers remindStore.ts, remindArmsLocal.ts (comment), remindLedger.ts (comment) and tests/scheduleStateStep.test.ts. The header comments describe both steps.
- scheduleRestoreClear.ts: see Uncertain 1. It composes as follows.
  - The Node load starts first, as a promise.
  - Then `pending = clearScheduleArmsForRestore(); abortScheduledRunsForRestore(); state = await pending`.
  - If the state clear fails, `convertStrandedClaims()` is queued and the state result is returned.
  - Otherwise it awaits the load and runs the Node clear. A load failure or a throw counts as a Node failure.
  - There is ONE composed `release = lift + convertStrandedClaims`. A Node failure calls it and answers `{ok:false, detail}`.
  - The doc comment is updated.
- tests/scheduleList.test.ts: the shipped-table row asserts keys sorted equal ['remind','run'], a null prototype and a frozen table. The loop that reads `remind` and `run` aimed at a self target as inert is kept.
- Tests updated for the two-action table and the lazy import:
  - remindRule.test.ts
  - scheduleRunRule.test.ts
  - scheduleModuleGraph.test.ts: the dynamic imports of the restore step are now ['./remindArmsLocal'].
  - scheduleRestoreClearLoadFail.test.ts: see Uncertain 1.
- restoreClearsScheduleArms.test.ts: auto-merged, checked, passes unchanged.

## Verification (executed)
- Conflict markers: `Select-String` over src and Agents `*.ts`/`*.svelte`/`*.md` for `^<<<<<<< ` and `^>>>>>>> ` found none.
- Vitest over src/ts/process/utility/schedules, src/lang, all of src/ts/drive/tests, recoveryController, src/ts/settingsShell, src/lib/SettingsShell and src/lib/Setting: 603 files and 9451 tests passed, 1 skipped.
  - This run was made before the final type-only tweak below.
- After the tweak, schedules plus restoreClearsScheduleArms: 27 files, 574 tests passed.
- svelte-check: 0 errors, 9 warnings, all pre-existing.
- The first svelte-check run showed 4 errors from my own narrowing in scheduleRestoreClear.ts. I fixed them with `'error' in loaded`.
- CRLF: CR equals LF in every file I edited.
- Nothing was staged.

## Uncertain / needs the orchestrator
1. **Import-first ordering from the brief and E4 conflicts with B-1a's synchronous-seal contract.**
   - B-1a tests require the seal and the abort to happen synchronously inside the `disarmSchedulesForRestore()` call: scheduleClaimPort F1, `settle` seal, and scheduleClaimRelease "aborted synchronously, after the seal".
   - With an `await import()` first, 5 of those tests failed.
   - I chose B-1a's contract: the Node load starts first and is awaited after the state clear.
   - As a result, a failed Node load now answers `ok:false`, lifts the seal and queues the conversion, but the state file has already been cleared of arms.
   - That differs from E4's "import failure leaves the state file untouched".
   - I rewrote scheduleRestoreClearLoadFail.test.ts to match: seal lifted, state file `{v:1,arms:{}}`.
   - Restoring E4 exactly needs a new additive seal-only API in scheduleState (a main contract change). I did not make it.
   - Decide whether the weakened E4 is acceptable, or amend the plan and add that API.
2. **`updateScheduleState` rename.** PLAN-ERRATA S1 and the test names use our step's old name. The orchestrator may want to update the plan docs.
3. I added no new test row for "Node failure queues the conversion". scheduleRestoreClearNode.test.ts already covers the Node failure lifting the seal and answering `ok:false`. The conversion is covered only by B-1a's own release tests, not through the composed Node-failure path. I ran no scratch mutants.
