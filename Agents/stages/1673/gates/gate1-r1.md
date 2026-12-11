[REJECT]

# #1673 (T5) Gate 1 verdict, round 1 (opus-reviewer, fresh)

## Summary

- Plan reviewed: `%TEMP%\risu-b715\1673\PLAN.md`, sha256 prefix 22BEEE7CC57611C6 (I recomputed it and it matches). Source checked: worktree `C:\Projects\RisuAI\.claude\worktrees\1673`, branch claude/1673 at c0c77eb21. The only untracked file is `Agents/mc/1673.md`. Svelte resolved: 5.57.3.
- How I checked: by reading source only. I ran no tests and no mutants, because there is no implementation yet.
- The mechanism holds up against source on almost every load-bearing claim: the quiet restore core, the put-back nomination, the release-before-nominate order, the tick-request-mark order, the module slot replacement, the declined-lorebook correction and the 10 s Undo timeout. All six deviations are sound.
- Two findings are SUBSTANTIVE, and each needs a small plan amendment:
  - **S1.** The put-back wait (`waitRounds`) has no way out when saving stops, parks or keeps failing. The run then hangs and keeps its single-flight lock.
  - **S2.** The AssetGod `folders` shape is now known, and it includes a `__folders__` key holding an array. Neither the reader nor the empty-folder rule handles it. As specified, the reader would mark every owner with an empty AssetGod folder "plugin data unreadable" and import nothing for it.
- There are also nine EDITORIAL findings (E1 to E9). None of them blocks.
- Senior-advisor challenge: **no** (reason in the Questions section).

## Changed critical contracts reviewed

- **C1. Persisted writes into non-Studio owners (batch plan 2.3, residency write rule).**
  - Failure scenarios: a write onto a module stub fails every later save pass and makes the module unloadable; a write onto a character stub is dropped silently; Undo writes onto a stub.
  - Verdict: the plan's design holds, given E2 and E3.
- **C2. Put-back nomination.** New `nominateForPutBack` for characters; the merged `nominateModuleForPutBack` for modules.
  - Failure scenarios: memory grows with every restored owner; a nomination made before the commit wait swaps out unsaved work.
  - Verdict: the design holds. The second failure is in fact prevented by the residency verdict (see E1). The real exposure is liveness (S1).
- **C3. The commit wait before `done`.**
  - Covers: the A4/A5 mark ordering, the module verdicts including `blocked` (MC-10242), `isCharacterUnsavable`, `frozenSaveKeysStore` and `isSavingStopped`.
  - Failure scenario: `done` is set while a stub module's data was never read or never saved.
  - Verdict: `saveAndWait` holds. `waitRounds` does not (S1).

## Findings

### S1. SUBSTANTIVE (fix-in-this-PR). `waitRounds` has no stop, ceiling or cancel exit

**Where:** PLAN "Put-back wait", Stage 1 `commitWait.ts` and Stage 3 step 7.

**The defect.** `saveAndWait` is specified to end on `onSavingStopped` and after a 120 s ceiling. `waitRounds(deps, rounds, settled)` gets neither, and nothing in the plan says Cancel ends it. The plan's bound rests on "a request always yields a commit callback". Source contradicts that in several cases:
- `afterNextSaveCommit` callbacks fire only from `fireNextCommitCallbacks` when an iteration commits (`globalApi.svelte.ts:971-987`).
- `requestSaveNow` "does nothing in a read-only page" (`:857-869`).
- "A loop parked or holding keeps its state apart from that mark" (`:864-865`).
- A stopped loop never commits.
- A failing pass retries on its own wait (`showSaveFailure` returns `waitMs`, `:1430-1444`).

**When it bites.** Saving stops, the loop parks, or passes fail between the commit that covered the write and the end of the 3 rounds.

**Consequence.**
- `runPluginImport` never resolves.
- The module-level lock stays held, so a rerun and the Undo revert job (which "takes the run lock") cannot start for the rest of the page's life.
- The `alertWait` notice with Cancel stays up, and Cancel does nothing, because the awaited promise never settles.
- This turns a loud failure (saving stopped) into a silent hang of the feature.

**Fix.**
- Give `waitRounds` the same exits as `saveAndWait`: end at once on `onSavingStopped` or `isStopped()`, on the run's abort signal, and on a per-round ceiling (reuse 120 s or a shorter soft value).
- Treat each of these as "stayed loaded / pending", never as withholding `done` by itself (MC-10241). A stop still stops the run through the next `saveAndWait`.

**Test.**
- Add a variant to T5-N20 (or a new N row): `savingStoppedReason` is set during the put-back wait, with a fake clock. The run ends promptly with the stopped notice, the lock is free, and a following `runPluginImport()` call is refused by the start check rather than queued forever.
- Mutant: `waitRounds` without the stopped/ceiling exit. The test must time out or fail.

### S2. SUBSTANTIVE (fix-in-this-PR). The AssetGod `folders` reader and the empty-folder rule do not match the known source shape

**Where:** PLAN Stage 2 `readAssetGod`/`planFolderImport`, Open item 1, the error table row "plugin data unreadable", and the Invariants line "every skip reported".

**The shape.** The brief supplies it (INHERITED from the scout): `extensions.assetGod.folders = { "<assetName>": "<folderName>", "__folders__": ["empty folder names"] }`, on characters and modules alike.

**What the plan says.** The reader returns `{ name, members }[]`, and "the reader rejects anything else as 'plugin data unreadable' (permanent)". `planFolderImport` drops every folder whose kept list is empty, "so the import creates no empty folders".

**Consequences against the real shape.**
1. A reader written to the plan's typing (string values only) sees `__folders__` as an asset whose folder is an array. It then rejects the whole value as unreadable. Every owner that has even one empty AssetGod folder is skipped "plugin data unreadable": its non-empty folders are not imported, and the skip is permanent, so `done` is still set. That is a whole class of owners lost for good.
2. The folders listed in `__folders__` are dropped without being counted. This contradicts "every skip reported (MC-9969.3)" in the plan's own invariants. It also cuts into MC-9966, which says AssetGod asset folders are imported.

**Fix (plan amendment).**
- The reader inverts the name→folder map and reads `__folders__` as an optional array of strings. `__folders__` is a reserved key, never an asset name.
- A non-string member value, or a `__folders__` that is not a list of strings, still makes the value unreadable.
- Decide the empty folders. My recommendation, which follows MC-9966:
  - Create them, with `createFolder` only, in the library run and in the Studio offer. `fileUnfiled` with zero names must then create the folder instead of returning `unchanged`; alternatively the offer uses the existing `create` intent for those.
  - A folder whose members are all filed elsewhere is still not created, and its members are counted "kept".
  - If the session sees creating empty folders as a product choice, ask the maintainer. Either way, a folder that is not created is counted.
- Folder order: derive it from first appearance in the object's key walk, and say so. JS puts integer-like asset names first.

**Tests.**
- Extend T5-N3 and T5-N28 with a `__folders__` entry and an asset named `__proto__`.
- Mutants:
  - "reader rejects `__folders__`": the owner's other folders must still import.
  - "empty AssetGod folder dropped without count".

### E1. EDITORIAL (known-limitation). Two named mutants are probably equivalent; record them, do not cite them as proof

- **"Nomination before the commit wait" (T5-N17, C2).**
  - The character put-back judges only after a commit. If that commit's snapshot predates the write, the verdict is `dirty`: it marks the character and judges it again at the next commit. The swap needs `clean` against the acknowledged encoding (`characterPutBack.ts:259-282`).
  - So an early nomination neither swaps out unsaved work nor changes N17's end state.
  - The real C2 guards are "no nomination" (N17), "keep-set ignored" (N31), "release after nomination" (N22) and the budget (N18).
  - The plan's C2 wording "nomination before the commit wait lets an unsaved owner be judged" is true but harmless. Reword it, and record the mutant as equivalent if it survives.
- **"Drop `await tick()`" (A5) is not the mutant N21 names, and it may well survive.**
  - Svelte 5.57.3 `tick()` is `await Promise.resolve(); flushSync()` (`node_modules/svelte/src/internal/client/runtime.js`, `tick`). So the tick does flush the modules effect before the request.
  - Without it, the save loop's snapshot normally comes after the microtask that flushes the effect anyway.
  - N21's named mutant (mark read before the flush and before the request) is killed only by the no-growth check.
  - Record the drop-tick mutant's result honestly. Keep the tick: it is the precedent (`assetClipboard.svelte.ts:233-238`), and it costs nothing.
- **A4 "no growth".** `onRequestNow` always adds a mark while the scheduler is live (`globalApi.svelte.ts:1370-1374`). So `m <= before` detects only a loop that is not live. That is still the correct A4 check. State this, so nobody reads it as proof that the write itself was marked: that proof comes from the explicit character mark and the module slot effect.

### E2. EDITORIAL (fix-in-this-PR). Twin module ids: count holders before `acquireModule`

- `acquireModule` returns the first holder unchecked when that holder is resident. It throws `ModuleAmbiguousError` only when the first holder is a stub (`moduleAcquire.ts:69-81`).
- So with two resident holders, `liveFullOwner` ("exactly one holder") fails twice, and the owner lands as the transient "could not be loaded". `done` then never comes, which contradicts the table row "two holders → shared ID, permanent".
- Fix: `fullOwnerForWrite` counts holders first (`moduleSlotsWithId`, `assetSetters.ts:456`) and maps two or more to "shared ID".
- Likewise, state that a quiet character `refused` with reason `ambiguous` maps to "shared ID", not to "could not be loaded".
- T5-N14's fixture should cover twin residents and a stub-plus-resident pair.

### E3. EDITORIAL (fix-in-this-PR). Type and stretch details in `ownerAccess`

- **The `AcquireFailure` type has no field for the declined-lorebook case.** For that case the plan says "the module is still returned for nomination through `loadedHere`", but `AcquireFailure = { status: 'skip', reason, transient }` carries no ref and no `loadedHere`. Add a `nominate: boolean` field (or the ref), so N24's "nominated" is reachable.
- **Run the `lorebookRepairNeed(...) === 'ask'` check only when the module was loaded here.** A resident module that already carries a damaged lorebook is outside MC-10244. Checking it would make its owner a transient skip on every run.
- **The re-acquire in Stage 3 step 4 awaits, so the stretch must start again.** "One synchronous stretch ... `liveFullOwner` (one re-acquire on null)" cannot stay synchronous. After the re-acquire, take `before` again, call the first hold's `release()`, and use the new hold's `release`/`loadedHere`.

### E4. EDITORIAL (advisory). Character write: the Studio precedent is simpler

- Studio writes a character's folder document in place: `live.extentions ??= {}; live.extentions[ASSET_FOLDER_KEY] = doc` (`studioSetters.ts:768-776`).
- With the explicit `markCharacterForSave`, how far the hook tracks nested writes stops mattering either way.
- Replacing the whole `extentions` container is acceptable: it keeps the plugin keys' values and their order. But it detaches any reference another code path holds across an await.
- Prefer the precedent unless the session finds a reason not to. Either form must keep the explicit mark.

### E5. EDITORIAL. Review route for stage 2

- C4 (Studio step composition, part of the persisted history op content) and C5 (a new meta root writer) are named as changed critical contracts. Both are implemented in stage 2, yet the opus-reviewer route is stated only for stages 1 and 3.
- State that the PR's Gate 2 is opus-reviewer over all four stages, or route stage 2 to opus.

### E6. EDITORIAL. T5-N22's "stub module in the global list" is not a state the boot produces

- Modules enabled at boot are left loaded (MC-10014). A real `in-use` outcome for a module the run loaded comes from a selection that references it, Studio open on it, or another caller's open hold (`modulePutBack.ts:180-182`).
- Use one of these as the fixture, per MC-329.

### E7. EDITORIAL. The Studio offer must follow its owner

- `StudioPluginImportOffer` takes `owner` as a prop, but the plan specifies its state only "on mount" (that is for the memo offer). The Studio asset list may stay mounted across an owner switch.
- Derive `offerState` again when `owner` changes, and plan the folders against the live view when Import is tapped.

### E8. EDITORIAL. Skip notice format

- `pluginImportSkipped(list)` leaves open what goes into `{list}`.
- The batch common rule (plan 1661 section 5, "Skip-and-report") lists names with reasons. MC-9969.11 asks for counts.
- State which: for example, counts per reason, plus names for the transient "try again" reasons, as `pluginImportInUse` already does for in-use names.

### E9. EDITORIAL. T5-G2 scope

- The refactor sends all of `restoreArchivedForWrite` through the new core.
- Have G2 also assert that the `gone` branch (holder still archived after the restore) posts no alert, and that the `ready` path is unchanged, besides the two alerting branches.

## Questions in the brief

**1. Deviations.**

| Deviation | Ruling |
|---|---|
| (1) One Studio step per folder | Sound. The composition rule allows at most one `assetFolderOrder` per step (`folderCodec.ts:15-19`). The `assetMove` label holds one folder, so one step for several folders needs a new `StepLabel` kind in the persisted label vocabulary. Batch plan 3.3's "one Studio step" is a plan line, not an MC. |
| (2) Shared module id as a permanent skip | Sound under MC-10241 (not a read, load or save failure) and consistent with T5-N14. Needs E2 so that resident twins reach it. |
| (3) Lorebook decline detected after the load | Correct from source. `repairModuleLorebook` returns `changed: false` on a decline (`moduleLorebookRepair.ts:140-148`), and `loadInto` installs the body anyway (`moduleLoader.ts:142-146,187`). The decided module stays clean, because `hydrateModule(read)` keeps the digests (`:190`), so nominating it unloads it. Limit it to modules loaded here (E3). |
| (4) Background Undo job | Required. `undoRunTimeoutMs: 10000` (`toastHost.svelte.ts:40,983-986`). |
| (5) Per-source `done` | Consistent with the v1 shape `imports.<source>.done` (plan 2.1) and MC-10241. |
| (6) Character and module write forms | Sound. `buildWrittenModule` builds `{ ...live }`, keeps the `AssetList` and sets the folder key (`studioSetters.ts:935-1072`). A slot replacement fires the slot effect (`dbChangeEffects.svelte.ts:209-218`). The module put-back tracks by id, not by object identity (`modulePutBack.ts:185-197,342-372`), so the copy does not break nomination. For the character form see E4. |

**2. The two files outside the batch plan.**
- `clearImportMarker`: minimal and safe. It goes through the one root writer `editCharMeta` (`characterMeta.ts:243-380`). An empty marker `{}` stays readable, since its keys are a subset of `MARKER_KEYS`, and unknown sources are untouched.
- `fileUnfiled`: minimal. There is one switch to extend (`assetSetters.ts:378-406`), and `ownerHistory.assetFolder` passes the intent straight through (`ownerHistory.svelte.ts:1909`). It reuses `{ kind: 'assetMove', count, folder }`, so the persisted label vocabulary that `parseLabel` reads is unchanged.
- S2 changes the zero-names case of `fileUnfiled`, if the session adopts the recommendation to create empty folders.

**3. Tests.**
- The classes are right. Every behaviour is new on c0c77eb21, so no R row is needed, and G1 and G2 are correctly labelled.
- Coverage of each failure scenario:
  - C1: N15 (module stub), N16 (character stub), N10b (Undo onto a stub).
  - C2: N17, N18, N22, N31.
  - C3: N15 (skip variant), N20, N21, N23, N33.
- Missing: the S1 liveness row, the S2 `__folders__` rows, and the E2 twin-resident fixture.
- E1 names the mutants to record as probably equivalent.

**4. GridCatalog and `characters.ts`.**
- The plan avoids both.
- I read the T3 worktree's (`1671-t3`) uncommitted file list (status only, no writes). T3 edits `ownerHistory.svelte.ts`, which T5 only reads. It does not edit `characterMeta.ts`, `assetSetters.ts`, `CharacterMemoDialog.svelte`, `StudioAssetList.svelte` or the Settings files.
- No file overlap.

**5. Senior-advisor challenge: no.**
- No persisted format, unit type or `ASSET_REF_V` changes.
- The meta field and the folder document key already exist (MC-9967, MC-9968).
- The put-back edit is one additive export. The cold-access refactor keeps its signature for all six callers (StudioGroupForm, playgroundChat, v3, chatAltBridge, group, mcp utils).
- What the import writes into user data uses existing formats and stays valid if the code is reverted.

## Simpler path (advisory, MC-777)

- **None found that removes a failure class.** The load→write→save→unload loop is the maintainer's choice (MC-9969.21, after Gate 1 round 2 rejected writing onto stubs), and its cost comes from how residency works, not from this plan.
- **Two small simplifications:**
  - Export and reuse `watchCommit` from `assetClipboard.svelte.ts` (or move it into the new `commitWait.ts` and import it from there), rather than keeping two copies.
  - Build `waitRounds` from the same exits as `saveAndWait`. That also closes S1.

## Rebuttals from the previous round

None. This is round 1 of this ticket's Gate 1.

## Evidence

**Read (decision-critical, current source on c0c77eb21):**
- `src/ts/process/coldCharacterAccess.ts` 1-124
- `src/ts/process/coldCharacterRestore.ts` 200-354 (`restoreOnce` quiet install, `retainOnLoad`, `announceDroppedAlt`, join path)
- `src/ts/process/memory/characterPutBack.ts` 1-376
- `src/ts/process/memory/modulePutBack.ts` 1-380
- `src/ts/storage/store2/moduleAcquire.ts` 1-97
- `src/ts/process/moduleLoader.ts` 95-205
- `src/ts/process/moduleLorebookRepair.ts` 1-150
- `src/ts/globalApi.svelte.ts` 840-1014, 1340-1519
- `src/ts/studio/assets/assetClipboard.svelte.ts` 95-264
- `src/ts/studio/edit/saveAck.svelte.ts` 1-80
- `src/ts/storage/dbChangeEffects.svelte.ts` 140-276
- `src/ts/studio/edit/studioSetters.ts` 768-776, 880-1073
- `src/ts/studio/edit/assetSetters.ts` 280-469
- `src/ts/studio/assets/folderCodec.ts` 1-40
- `src/ts/studio/history/historyModel.ts` 1630-1650
- `src/ts/characterMeta.ts` 228-428 plus the outline
- `src/ts/storage/pageStorageMode.ts`
- `src/lib/Others/CharacterMemoDialog.svelte`
- `src/lib/Studio/assets/StudioAssetList.svelte` 1289-1325
- `src/ts/plugins/apiV3/pluginColdStorage.ts` (outline), `v3.svelte.ts:1997`
- `src/ts/process/memory/busyActions.ts` (`BusyKind` includes `import`)
- `src/ts/toast/toastHost.svelte.ts` (grep: `undoRunTimeoutMs` 10000)
- `node_modules/svelte` 5.57.3, `runtime.js` `tick`

**Authority read:**
- `Agents/stages/1661/PLAN.md` sections 2.1, 2.3, 2.10, 3, 5 (common rules and T5), 7 (invariants, risks 13/16/17, R9) and amendments A1-A6
- `Agents/mc/1673.md` (MC-10240..10245)
- `Agents/mc/1661.md` (MC-9966, MC-9969 items 7, 8, 11, 21, 22)
- `Agents/mc/1674.md` (MC-10010..10015)
- I did not open the sizing packet beyond what the plan cites.

**Commands:**

| Command | Result |
|---|---|
| `Get-FileHash` on `PLAN.md` | prefix 22BEEE7CC57611C6 |
| `git log -1` / `git status --short` in the 1673 worktree | c0c77eb21; one untracked file, `Agents/mc/1673.md` |
| `git worktree list` and `git status --short` in `1671-t3` | file list above |
| Grep for `restoreArchivedForWrite(` | 6 callers outside its own definition (COMPLETE for non-test `src`) |
| Grep for `FolderIntent` / `intent.kind` | one `buildFolderIntent` switch and one `assetFolder` pass-through |
| Grep for `saveMarkCount` writers | 4 increments, including `onRequestNow` |

**Executed versus reasoned:** I executed no tests and no mutants. Every behavioural statement above is my reasoning from the cited source.

## Artifacts

Only this file: `%TEMP%\risu-b715\1673\gate1-verdict.md`. Nothing was written in any repository.
