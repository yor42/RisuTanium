[EDITORIAL]

# Gate 2 remediation re-check, #1673 (T5) plugin data import, round 2

Reviewer: opus-reviewer, fresh context, read-only on the repository (MC-3767 re-check). Worktree C:\Projects\RisuAI\.claude\worktrees\1673, branch claude/1673, HEAD c0c77eb21 plus the uncommitted snapshot. `git status --porcelain` showed 31 lines (20 modified, 11 untracked) at the start and again at the end, so I changed nothing in the repository. Locale files other than en.ts were ignored, as the brief asked.
Inputs: the prior verdict (gate2-verdict.md: F1, F2, F3, E1-E5) and Agents/stages/1673/PLAN.md. I did not read the coder's report.
Pre-fix base: the prior reviewer's scratch copy g2scratch\wt. I diffed it against the worktree (`git diff --no-index --ignore-cr-at-eol`) for run.ts, ownerAccess.ts, StudioPluginImportOffer.svelte, CharacterMetaImportOffer.svelte, characterMeta.ts and the three changed test files.

Token mapping: the brief asked for [ACCEPT] or [REJECT]. By the review doctrine, line 1 is [APPROVE], [EDITORIAL] or [REJECT]. **[EDITORIAL] here means ACCEPT: nothing blocks.** The findings below are wording and report-count items, recommended for the same remediation because they touch the same lines.

## Summary

- **F1 is fixed and the fix is proven.**
  - What changed: Cancel during a stub load is now the run's `cancelled` stop. A fault inside a phase no longer rejects the run: the lock is released, `finish` runs and the error is shown.
  - Both new tests fail on the pre-fix code on the intended defects. Each one is killed by its own mutant of the fix.
- **F2 is fixed.**
  - What changed: Import takes the owner key and token at tap and checks `stale()` after the awaits. The folder loop that follows is synchronous. Folder steps go to `tapOwner`.
  - The new N38 test kills removal of the stale check.
  - Replacing `tapOwner` with the live `owner` prop survives, because `stale()` already guards it. So that test's title names the wrong mutant (E-R2).
- **F3 is fixed.**
  - `ownerPass` now reads the mark count, calls `liveFullOwner`, builds and writes with no await between them.
  - A mutant that adds an await there survives, which is the equivalent-in-tests limitation the prior verdict accepted.
  - The ownerAccess header is corrected.
- **E1-E4 are done.**
- **No regression** in the order of stop, notice, lock, nomination and `done` (traced below).
- **Four editorial items:**
  - E-R1: on a fault, the error alert replaces the final notice in the single-slot alert store.
  - E-R2: two test titles name the wrong mutant or function.
  - E-R3: a load cancelled mid-way leaves its owner out of "not reached", and the new test asserts the undercount.
  - E-R4: the put-back nomination after a cancelled load has no test.

## Findings

### E-R1. EDITORIAL, known-limitation (recommended in this PR). On a fault, the error alert replaces the final notice it follows

- **Source.**
  - `runPluginImport` (src/ts/pluginImport/run.ts) runs `await finish(report, deps)` and then, when `fault !== null`, `alertError(...)`.
  - `finish` calls `alertNormal(describeRun(report))`.
  - In src/ts/alert.ts, `alertNormal` and `alertError` (the non-reply branch) both call `alertStoreImported.set(...)`, a single-slot writable. The error therefore replaces the notice as soon as `finish`'s awaits (the dynamic `import('./undo')` and `postUndo`) have run, usually before the person can read it.
- **What survives.** The Undo toast is on the separate toast host, so it stays, together with its "Imported ..." counts. The lock is released and nothing is lost.
- **What is lost.** The skip, kept and not-reached lines of the report on that path.
- **Why the test passes anyway.** The guard test "still posts the final notice ..." passes because its alert mock records every call in an array; it does not model the single slot.
- **False claims.** The run.ts header ("the final notice still reports what landed and the fault is shown as an error") and the `runPluginImport` docstring therefore overstate what the person sees.
- **Classification.** This is new behaviour on an unexpected-fault path. It is not an acceptance row, and it is better than the pre-fix unhandled rejection. EDITORIAL.
- **Suggested fix.** Post one alert that carries both: for example, append the error message to `describeRun(report)` in `alertNormal`, or show the error first and the notice after it. Then make the test assert the single visible alert.

### E-R2. EDITORIAL. Two new test titles name a mutant that does not turn them red

- **cancelDuringLoad.svelte.test.ts, test 1.**
  - The title says "(removing the abort mapping in acquireOwnedModule turns it red)".
  - acquireOwnedModule (ownerAccess.ts) is unchanged apart from the header. The mapping is in `acquireHeld` in run.ts.
  - Removing it there does turn the test red (MF1-no-abort-mapping, below). Rename the function in the title.
- **StudioPluginImportOffer.svelte.test.ts, the new N38 test.**
  - The title says "(using the live owner prop for the steps turns it red)".
  - Executed: replacing both `service.assetFolder(tapOwner, ...)` with `(owner, ...)` **survives** (MF2-owner-prop-in-steps: 9/9 pass). The `stale()` check returns before any step, and the step loop is synchronous, so in that loop `owner === tapOwner`.
  - What actually kills it is removing `|| stale()` (MF2-no-stale-check: red), or removing both (MF2-both: red, with B receiving three steps).
  - Retitle it to name the stale check.

### E-R3. EDITORIAL, known-limitation (recommended in this PR, a one-line fix). A load cancelled mid-way leaves its own owner out of "not reached"

- **Source.**
  - On a cancelled load, `ownerPass` returns `{kind:'stop', stop:'cancelled', value:null}`.
  - `folderPhase` then adds `targets.length - at - 1` to `notReached`.
  - The cancelled owner received nothing, so it is counted nowhere: not imported, not skipped and not "not reached".
- **The test.** cancelDuringLoad test 1 uses 2 targets and cancels during the load of target 0. It asserts `notReached === 1`, although neither owner received anything.
- **The plan.** PLAN error table "Cancel (in any wait or between owners) -> cancelled, not reached", and T5-N7 counts every owner with nothing landed as not reached.
- **Effect.** The notice undercounts by one. A rerun still completes, so this is a report-label difference of the same class as the M-B2 item the prior verdict accepted.
- **Suggested fix.** Count the current target when a stop carries `value === null` and the stop is `cancelled`, and assert 2.

### E-R4. EDITORIAL, known-limitation. The put-back nomination after a cancelled load has no test

- **The gap.** `track.loadedHere ||= ref.kind === 'module'` in the cancel branch of `acquireHeld` can be deleted and all 115 tests under src/ts/pluginImport still pass (MF1-cancel-not-nominated).
- **Why it matters little.**
  - Per `loadModule`'s contract in src/ts/process/moduleLoader.ts, an aborted caller detaches, and "a flight nobody waits for is dropped before it installs". The nomination therefore usually answers `not-loaded`. It matters only for a flight that another caller shares.
  - A side effect: that `not-loaded` answer is counted as "unloaded" in the Modules line, for a module the import never loaded. This is a report label only.
- **Classification.** No data or residency risk. Record it as a test gap.

## Rebuttals from the previous round

None were submitted; the remediation took up every finding. There is nothing to rule ACCEPTED or NOT ACCEPTED.

## Per-finding verification

### F1: FIXED

- **Cancel during the load.** `acquireHeld` catches around `fullOwnerForWrite`. When `signal.aborted` is set it returns `{ok:false, cancelled:true}`; any other error is rethrown. Then:
  - `ownerPass`'s `finally` ends busy and releases the hold (null here, because `acquireModule` releases on its own throw).
  - `settlePutBack(..., nominateOnly=true)` nominates and waits for nothing.
  - The pass returns a `cancelled` stop. `folderPhase` sets `report.stop` and returns, and `assetGodPhase` skips `markDone` because `stop !== null`. `runPluginImport` releases the lock in `finally` and calls `finish`.
  - The order is the same as every other stop. `done` is unset, the notice is posted and the lock is free.
- **Character acquire.** It takes no signal. Any error thrown while the signal is already aborted is also treated as Cancel and is not surfaced. Acceptable, because Cancel was pressed.
- **A resident module.** `acquireModule` returns synchronously without awaiting the loader (src/ts/storage/store2/moduleAcquire.ts), so the abort branch, and its `loadedHere`, is reachable only from a stub load. That is correct.
- **Unconditional final notice.** `try { phases } catch { fault } finally { releaseRunLock }`, then `await finish`, then `alertError`. The phases cannot skip `finish`; E-R1 covers what the person sees. A rejection inside `finish` itself (from `postUndo`) would still propagate. It is outside this finding and is not new.
- **Undo** (undo.ts `revertFolders`) also goes through `ownerPass`. The new `cancelled` stop is handled by its existing stop branch. Cancel cannot reach it in practice: the run's wait-alert Cancel targets `activeRun`, and Undo shows no cancel.

### F2: FIXED

- **The change.**
  - `tapOwner = owner` and `tapToken = token` are taken at tap, with `stale = token !== tapToken || owner !== tapOwner`.
  - `stale()` joins the early return after all the awaits. The folder loop that follows contains no await, and both `assetFolder` calls use `tapOwner`.
  - The thumbnail uses the tap-time `ref`, and the final `offer = next` is guarded too.
- **Why the guard holds.**
  - `OwnerKey` is a template-literal string type (src/ts/studio/history/ownerPhase.ts), so the identity compare is sound. Its source, StudioAssetList's `owner = $derived(...)`, does not change identity for an equal value.
  - The `$effect` that increments `token` depends only on `owner` and `editable`, and its cleanup also increments it on unmount. A destroyed offer (the production `{#key}` remount) is therefore stale as well.

### F3: FIXED

- In `ownerPass`, `getMarkCount()`, `liveFullOwner(ref)`, `build(live)` and `writeChange` now run in sequence with no await, inside the retry loop.
- The retry for a null live owner is kept: it releases the hold and acquires once more. Its fallback is `could-not-be-loaded` with `transient: true`, the same as before.
- `build` is typed synchronous (`Built<T>`).
- The ownerAccess.ts header now matches.

### E1-E4: DONE

- **E1.** Both offers' `answerOf` now catch only the dynamic `import()`. A fault in `offerState` propagates: an unhandled rejection from the effect's `.then`, or from `importNow`, reaches the global error handler, so it is loud.
- **E2.** The characterMeta.ts header now names `clearImportMarker` as the second root writer.
- **E3.** N12 is retitled: "the live character holds its document in memory and the module reads back from its stored unit".
- **E4** (en.ts):
  - "Import canceled." (the run and runPutBackReal assertions are updated to match);
  - SaveUnconfirmed now says "stays in this session";
  - `pluginImportReasonCmv5First` now says "Character Manager thumbnail used first", matching `pluginImportOfferCmv5`;
  - `pluginImportOfferDoneFolders` drops a zero clause, and its caller never passes (0, 0).
- **E5.** This was a known-limitation and is unchanged, as expected.

## Evidence (execution vs reasoning)

Runtime: node, with vitest and svelte-check from C:\Projects\RisuAI\node_modules, reached through the worktree's junction. No pnpm was used.

- **EXECUTED: targeted suites** in the worktree. `node node_modules/vitest/vitest.mjs run src/ts/pluginImport src/lib/Studio/assets/StudioPluginImportOffer.svelte.test.ts src/lib/Others/CharacterMetaImportOffer.svelte.test.ts src/lib/SettingsShell/data/DataPluginImportRow.svelte.test.ts src/ts/process/coldCharacterAccess.quiet.test.ts src/ts/process/memory/characterPutBack.nominate.svelte.test.ts src/lib/SettingsShell/DataShellPage.svelte.test.ts src/lib/Others/CharacterMemoDialog` gave 20 files and 188 tests passed (recheck\targeted.log).
- **EXECUTED: the new F1 tests on the pre-fix code.** I copied g2scratch\wt to recheck\pre and added the current cancelDuringLoad.svelte.test.ts. importRig.svelte.ts is hash-identical between the two snapshots. Both tests fail (recheck\pre-cancel.log):
  - test 1: `AbortError: signal is aborted without reason`, the run rejecting;
  - test 2: the synthetic fault propagates.
- **EXECUTED: mutants** on recheck\wt, a scratch copy of the current worktree. Each file was restored and hash-checked against the worktree afterwards (both match). Logs are recheck\mut-*.log and mut-results.txt.

| Mutant | Tests run | Result |
|---|---|---|
| MF1-no-abort-mapping (drop the `signal.aborted` branch in `acquireHeld`) | cancelDuringLoad | KILLED: `expected null to be 'cancelled'` |
| MF1-finish-only-inside-try (`finish` moved into the `try` and removed after it) | cancelDuringLoad | KILLED, test 2: `expected '' not to be ''` |
| MF1-finish-inside-try (my first form kept the outer `finish`, so it was invalid) | cancelDuringLoad | survived, as it should; superseded by the row above |
| MF1-cancel-not-nominated (drop `loadedHere` in the cancel branch) | src/ts/pluginImport (115) | SURVIVED: E-R4 |
| MF2-owner-prop-in-steps (`tapOwner` replaced by `owner` in the steps) | Studio offer (9) | SURVIVED: equivalent given `stale()`; E-R2 |
| MF2-no-stale-check | Studio offer | KILLED (Undo toast called) |
| MF2-both | Studio offer | KILLED (`labels(B)` holds three steps) |
| MF3-await-in-stretch (`await Promise.resolve()` after `liveFullOwner`) | src/ts/pluginImport (115) | SURVIVED: the equivalent-in-tests limitation the prior verdict accepted |

- **EXECUTED: type check.** `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` in the worktree, with NODE_OPTIONS=--max-old-space-size=8192. Result: 11187 files, 0 errors, 5 warnings in 3 files (WindowedSegment harnesses and tsconfig), none of them touched by this change (recheck\check.log).
- **REASONING (source read):**
  - E-R1's alert overwrite (alert.ts `alertNormal` and `alertError`, single-slot `alertStoreImported`);
  - `loadModule` detaching aborted callers;
  - `acquireModule`'s resident path;
  - `OwnerKey` as a string type;
  - the stop, notice, lock and `done` ordering;
  - Undo's handling of the new stop kind.

## Artifacts (outside the repository, under %TEMP%\risu-b715\1673\recheck\)

- wt\: scratch copy of the current worktree (src, docs/design, patches, top-level config; node_modules is a junction)
- pre\: copy of the pre-fix g2scratch\wt plus the new F1 test (and importRig.new.svelte.ts for the hash comparison)
- mut.ps1, mut2.ps1: mutant drivers
- mut-*.log, mut-results.txt, pre-cancel.log, targeted.log, check.log
