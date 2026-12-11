[REJECT]

# Gate 2, #1673 (T5) plugin data import, round 1

Reviewer: opus-reviewer, fresh context, read-only. Worktree C:\Projects\RisuAI\.claude\worktrees\1673, branch claude/1673, HEAD c0c77eb21 (= origin/main base) plus the uncommitted snapshot: 20 modified and 11 untracked paths, listed by `git status --porcelain`. That listing still showed the same 31 lines at the end of the review, so I changed nothing in the repository.
Authority: Agents/stages/1673/PLAN.md (v2 + B1-B7 + the B2 risk line), gate1-verdict.md, gate1-verdict-r2.md, Agents/mc/1673.md (MC-10240..10246), mc/1661.md, mc/1674.md.
This is the first Gate 2 round, so there are no earlier rebuttals to rule on.

## Summary

Most of the work holds: the core writers, put-back nomination, the commit wait, the cold-access refactor, clearImportMarker, the fileUnfiled intent, the locale work and the dynamic-import design. On the snapshot: 263 targeted tests pass, svelte-check reports 0 errors, and I ran mutant M10, which the implementer had not run. It is killed in both of its forms.

Three findings need correcting before merge:

- **F1 (blocks-merge).** Pressing Cancel while a module stub is loading makes `runPluginImport` throw. The run's final report is never posted.
- **F2 (fix-in-this-PR).** The Studio offer's Import can write a plan made for one owner into another if the component's owner changes while Import is running. The current mount tree prevents this, so it is latent.
- **F3 (fix-in-this-PR).** The planned "same synchronous stretch" between `liveFullOwner` and the write is not kept: an async return sits between them.

The editorial items follow them.

## Findings

### F1. SUBSTANTIVE, blocks-merge. Cancel during a module load: the run rejects and its report is lost (plan-level: no; PLAN error table "Cancel in any wait" and acceptance row 3)

- **Mechanism (source).** `cancelPluginImport` calls `activeRun?.abort()` with no reason. The production loader rejects every aborted caller with `signal.reason`: `loadModule` in src/ts/process/moduleLoader.ts, registered through bootDispatch `setModuleLoader(loadModuleOf)`. That reason is a DOMException AbortError.
  - `acquireOwnedModule` (src/ts/pluginImport/ownerAccess.ts) maps only `ModuleLoadError('edited')` and other `ModuleAcquireError`s. Any other error is passed on with `throw error`.
  - The error then propagates through `ownerPass`. Its finally block is fine: busy ends and the hold is released.
  - It continues through `folderPhase`/`assetGodPhase` into `runPluginImport`. There the lock is released in the `finally`, but `await finish(report, deps)` sits after the `try/finally`, so it is skipped and the function rejects.
  - `runDataAction` (src/ts/setting/dataSheets.svelte.ts) has only a `finally`, and `DataPluginImportRow.importPluginData` has no catch.
  - In a production page the rejection reaches bootstrap's `unhandledrejection` handler (src/ts/bootstrap.ts, `rejectHandler` calls `alertError(event.reason)`). That handler replaces the wait sheet with an error alert reading "signal is aborted without reason".
- **Effect.**
  - The person's own Cancel shows as a raw error.
  - The report of what landed in earlier owners, the "not reached" count and the Undo toast are never shown.
  - Data stays safe: what landed is kept, `done` is not set and the lock is released.
  - Without the global handler (any test or embedding without bootstrap), the wait sheet stays up. Its Cancel button then does nothing, because `activeRun` is already null.
  - The docstring of `runPluginImport`, "Everything else ends in the final notice", is false on this path.
  - Reaching this needs only a Cancel tap while a module stub is loading in the folder phase. A module load can be slow, for example a large unit or a flight that is waiting on a prompt.
- **Execution.** I ran scratch reproducer g2cancelLoad.svelte.test.ts on the real rig (importRig), with the production `loadModule` registered. Its loader wrapper calls `cancelPluginImport()` during the flight. Result on the snapshot, re-run at about 11:25:
  - `OUTCOME rejected AbortError: signal is aborted without reason | normal=[] | wait=[... "Importing plugin data: 1 of 2"] | running=false`
  - The test expects `resolved stop=cancelled` and fails.
  - I did not observe the error alert itself in a UI. That part comes from tracing bootstrap.ts and alert.ts.
- **Fix.** Two parts:
  1. In `acquireOwnedModule`, or in `ownerPass` around the acquire, treat `signal.aborted` (or an AbortError) as the cancelled outcome. The run should then stop with `cancelled` and nominate what it loaded.
  2. Make the final notice unconditional: wrap the phases in try/catch so that an unexpected error still reports what landed (finish plus `alertError` for the error), and keep `finish` out of reach of a thrown phase.
- **Test.** Add a reproducer that fails on this snapshot, like the scratch one: Cancel during a stub load leads to `stop === 'cancelled'`, `alerts.normal` holds the cancelled notice with the counts, `done` is unset and the lock is free. Also add a guard that an unexpected throw inside a phase still posts a final notice.

### F2. SUBSTANTIVE, fix-in-this-PR. Studio offer Import writes with the live `owner` prop a plan made from the tap-time `ref` (plan-level: no; PLAN E7 and acceptance row 5)

- **Mechanism.** `StudioPluginImportOffer.importNow()` captures `const ref = refOf()` and then awaits five dynamic imports plus `answerOf(ref)`. It then plans against `liveOwner(ref, ...)` but calls `service.assetFolder(owner, ...)` with the `owner` prop as it reads at that moment. After those awaits nothing checks the token or the owner.
- **Execution, live-instance switch.** In scratch G2OwnerSwitch.svelte.test.ts, test 1, I held the re-derivation open, switched the props from A to B and then released it.
  - Result: `labels(B)=[assetMove Faces 2, assetMove Hats 1, folderCreate Empty]` and `storedB` holds A's folders.
  - A's AssetGod plan was written into owner B as three Studio steps, so the test fails.
  - The component's own `$effect` keyed on `owner` and test N38 both treat a live owner switch as supported. N38 covers only a switch before Import, never one during it.
- **Production reachability: none in the current tree, so the defect is latent.**
  - StudioDetail.svelte mounts StudioDisplayForm and StudioModuleAssetForm inside `{#key ownerKey}`, so an owner switch remounts the list and the offer.
  - In the resolved svelte 5.57.3, `execute_derived` (node_modules/svelte/src/internal/client/reactivity/deriveds.js) returns the last value of a derived whose parent effect is DESTROYED. The destroyed offer therefore keeps reading A.
  - I executed this shape in scratch test 2: a key block, a wrapper with a defaulted `chaId` prop and a `$derived` owner, as in StudioAssetList. Output in keyed.out: `labels(A)=[] labels(B)=[] storedB=undefined`.
  - Nothing reached B. The folder steps did not land anywhere either, and only the thumbnail went to A, through its chaId.
- **Fix (a few lines).** Take the owner key once at tap, and use it for every `assetFolder` call. After the awaits, abort if the component's token or owner changed. Add the switch-during-Import case to N38.

### F3. SUBSTANTIVE, fix-in-this-PR. The "one synchronous stretch" write rule is not kept (plan-level: no; PLAN write rules "Then, in one synchronous stretch" and Commit wait step 1; critical contract 1)

- **The gap.**
  - `acquireLive` (src/ts/pluginImport/run.ts) reads `before = getMarkCount()` and `live = liveFullOwner(ref)`, then returns from an async function.
  - `ownerPass` resumes after `await acquireLive(...)`, one or more microtask turns later, and only then runs `build(live)` and `writeChange(live, ...)`.
  - The folder document is read live inside `build`, so "the app value wins" holds. It is only the holder identity and `before` that cross the await.
- **What covers the gap today.** Busy defers both the character put-back and the fast-forward, and the module hold makes module put-back answer in-use. So no failure is known or reproduced.
- **What the gap would cost.**
  - A queued microtask that replaces the holder object during the gap, for example a fold-back or merge on the save loop's chain, would send the write into a detached object.
  - The explicit mark would save the replacement without the change.
  - The commit would be judged saved and `done` would be set, so the import silently loses that owner.
- **Misleading comment.** The ownerAccess.ts header says "a write lands only through liveFullOwner read in the same synchronous stretch as the write". That is not true of how run.ts uses it.
- **Fix.** Have `acquireLive` return only the acquisition. In `ownerPass`, read `before`, call `liveFullOwner`, run `build` and `writeChange` with no await between them. Keep the retry for a null live owner. No new test is needed beyond the existing rows; a mutant that adds an `await` between the read and the write is not killable with microtask-free fakes, so record it as an equivalent-in-tests limitation.

### Editorial (EDITORIAL; known-limitation by the follow-up policy, recommended for the same remediation since the files reopen)

- **E1. `answerOf` catches everything.** It wraps both `import()` and `offerState(...)` in one `try { } catch { return 'hidden' }`.
  - A load failure meaning "hidden" is acceptable, and so is the lazy load itself.
    - The cause is verified: avatarThumb.ts reads `readImage` at module load (`let currentReadImage: ReadImageFn = readImage`). It is reached through the statically imported cores, and the 15 StudioAssetList suites mock globalApi without `readImage`.
    - The pattern has precedent: StudioAssetList already lazy-loads alert, and studioImport lazy-loads globalApi.
  - But a runtime fault in `offerState` or the planners also turns silently into "no offer". Narrow the try to the `import()`, or `console.error` in the catch.
  - CharacterMetaImportOffer has the same shape.
- **E2. `clearImportMarker` contradicts a header comment.** It is a second root writer next to `editCharMeta`, whose header in src/ts/characterMeta.ts says "Every writer is an editCharMeta call with one operation, so there is one root writer". Its behaviour is fine:
  - it writes through the live reactive DBState;
  - an unknown source is left byte-equal;
  - an unreadable meta is untouched (clearImportMarker.test.ts passes).
  Update the header, or route the function through `editCharMeta`.
- **E3. N12's test title overclaims.** The test is named "the next pass writes the documents of both", but it checks the character only in memory (`page.db.characters`); only the module is read back from storage. The stored character unit is covered by N11/N16/N17/N19/N10b in runPutBackReal. Retitle N12, or read the character back.
- **E4. Copy (ui-copy skill: American English, consistent terms).**
  - `pluginImportCancelled` "Import cancelled." should be "canceled". Every other en.ts string uses "canceled".
  - `pluginImportSaveUnconfirmed` says "What was imported stays and will be saved". That is untrue when the save stopped or the character is frozen or unsavable. Say it stays in this session, or drop "will be saved".
  - The source is "CMv5" in `pluginImportReasonCmv5First` but "Character Manager" in `pluginImportOfferCmv5`. Pick one.
  - `pluginImportOfferDoneFolders(n, 0)` produces "... and 0 thumbnails", and keyed.out shows `(0, 1)` producing "Imported 0 folders and 1 thumbnail". Drop the zero clause.
  - The locales keep the interpolations (checked in ko, de and ja), and localeParity passes.
- **E5. Reporting gaps (known-limitation).**
  - An archived group copy that carries AssetGod data is skipped without a "group" count.
  - M-B2 (zero holders counted as unsettled) survives. It is a report-label difference on a mid-run deletion.
  - `importThumb` can save a thumbnail asset that no slot then references; GC collects it.

## Critical contracts

1. **Persisted writes into non-Studio owners: FAIL as written (F3); otherwise PASS.**
   - The character is written in place and then `markCharacterForSave` is called. Mutant M16 is killed, and N11/N16 assert the stored unit on the real rig.
   - A module write replaces the slot through `buildWrittenModule`; `storedModule` read-back is asserted.
   - Writes never land on a stub or a copy: `liveFullOwner` returns only a live full slot, and N20/G1 pass.
   - Reactive DBState writes: PASS.
   - Undo goes through the same `ownerPass`: PASS (B4 killed).
   - The Studio-offer path is covered by F2.
2. **Put-back nomination: PASS.**
   - B1 is met: `busy.end()` and `hold.release()` run in the `finally` before `saveAndWait`.
   - The keep-set is respected: `nominateForPutBack` answers 'kept'.
   - The verdict is not bypassed. Deleting the `dirtyVerdicts` entry resets only the give-up counter, exactly as selection does in `collectStore2Candidates`; clean or dirty is still judged when it fires.
   - The budget stop is in place (M20 killed). The module side reads a synchronous answer through `Promise.race`.
3. **Commit wait before `done`: PASS.**
   - The order is tick, then `requestSaveNow`, then mark, then the stopped check, then the `mark <= before` check, then the loop.
   - 120 s is a total deadline (B5).
   - The already-stopped state is checked before subscribing, and every exit cleans up.
   - Verdicts: `blocked` maps to module-blocked (M25 killed), and frozen or unsavable maps to save-unconfirmed.
   - `done` is set only with no transient skip.
   - F1 sits in the acquire step, not in this wait.

## Other brief points

- **Cold-access refactor (T5-G2): PASS.** `restoreArchivedForWrite` keeps the old results for all six callers: StudioGroupForm, playgroundChat, v3.svelte, chatAltBridge, group.ts and risuaccess utils. Gone gives `{status:'gone'}`; a refusal or ambiguity gives the named alert plus its failure; ready gives the same fields. The fallback `failure ?? {failed,''}` is unreachable. The diff is set against HEAD; coldCharacterAccess.quiet.test.ts passes.
- **assetSetters `fileUnfiled`: PASS.** It reuses the `assetMove` label, and historyModel is untouched. Names are not checked against the owner's asset list; that only matters together with F2.
- **Plugin data never modified (MC-9966): PASS.** G1 passes and M35 is killed.
- **Dynamic import: acceptable, with E1.**
- **M10: adequate, and now executed.** offerNoScan.svelte.test.ts spies on the real `readColdCharacterCopy`, `restoreColdCharacter` and `acquireModule` over a real page store, and logs every store read. I applied two mutants to a scratch copy of offer.ts:
  - M10a: an archived holder calls `readColdCharacterCopy`;
  - M10b: a module stub calls `acquireModule` and releases it.
  The test kills both ("expected vi.fn() to not be called at all, but actually been called 1 times"). The file was restored, and its hash matches the worktree.
- **Surviving or equivalent mutants: accepted as recorded equivalents, not as proof.**
  - M7: the scan-time twin check is redundant, because ownerAccess also maps a twin to `shared-id`.
  - Dropping `await tick()`: `requestSaveNow` counts a mark synchronously (`scheduler.requestNow` leads to `onRequestNow`, which increments `saveMarkCount`). The modules effect flush was queued at the write, before the loop's wake, so the snapshot sees it. In practice it is equivalent, and keeping the tick is defensive.
  - Nomination before the wait: a put-back fired by the commit carrying the write gives the same stored result. The tests cannot tell the two orders apart; this is a residual test gap.
- **N7 and N20/G1** run on a stand-in. N10b, N11, N16-N19, N34 and B2 run on the real rig and assert the stored unit (N18 checks memory with archiving off). Acceptable.
- **GridCatalog.svelte (src/lib/Others) and src/ts/characters.ts are untouched** (`git status --porcelain` is empty for both).
- **Code hygiene.**
  - Comments carry no repository line numbers.
  - No `any` in production code.
  - `unknown` appears only at real boundaries. The one `read.value as unknown as RisuModule` mirrors moduleLoader's boundary cast.
  - Line endings: `git diff --stat --ignore-cr-at-eol` matches the plain stat (20 files, +557/-23), so there is no line-ending churn. autocrlf=true; HEAD blobs are LF.

## Evidence (execution vs reasoning)

Snapshot: a scratch copy of the worktree taken at about 11:12 on 2026-12-11. It holds src, docs/design, patches, pnpm-lock and config, with node_modules as a junction to C:\Projects\RisuAI\node_modules. At about 11:20 I hash-checked offer.ts, run.ts, ownerAccess.ts, StudioPluginImportOffer.svelte and offerNoScan.svelte.test.ts against the worktree: all identical.

Runtime: node with vitest 4.1.12 and svelte 5.57.3 (resolved package.json).

- **EXECUTED: targeted vitest.** `node node_modules/vitest/vitest.mjs run` over src/ts/pluginImport, both offer tests, DataPluginImportRow, coldCharacterAccess.quiet, characterPutBack.nominate, DataShellPage, SettingsShellPage.nativePages, dataShellSettingsData, settingsSearch, localeParity and CharacterMemoDialog: 23 files, 263 tests passed (targeted.log).
- **EXECUTED: type check.** `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` in the real worktree, with NODE_OPTIONS=--max-old-space-size=8192. It is read-only and run with node, not through pnpm (the junction rule): 11186 files, 0 errors, 5 warnings, all in files this change does not touch (check.log).
- **EXECUTED: F1 reproducer** g2cancelLoad.svelte.test.ts. It fails on the snapshot with the output quoted under F1.
- **EXECUTED: F2 reproducer** G2OwnerSwitch.svelte.test.ts test 1, a live-instance switch. It fails on the snapshot with `labels(B)` = three steps.
- **EXECUTED: F2 production shape** (test 2 with G2KeyOuter.svelte and G2KeyWrapper.svelte). It passes; nothing reached B (keyed.out).
- **EXECUTED: M10a and M10b** on a scratch copy of offer.ts. Both are killed by offerNoScan, and the file was restored.
- **REASONING (source read): F1's production alert path** (bootstrap.ts `rejectHandler`, alert.ts `alertError`, AlertComp wait Cancel), F3's microtask gap, the equivalence arguments for the tick and nomination-order mutants, and the six cold-access callers.

## Artifacts (all outside the repository, under %TEMP%\risu-b715\1673\g2scratch\)

- code.diff: the snapshot diff
- wt\: the scratch copy
- wt\src\ts\pluginImport\tests\g2cancelLoad.svelte.test.ts: F1 reproducer
- wt\src\lib\Studio\assets\G2OwnerSwitch.svelte.test.ts, G2KeyOuter.svelte, G2KeyWrapper.svelte: F2 reproducer and the production-shape harness
- targeted.log, check.log, keyed.out
