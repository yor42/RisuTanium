[EDITORIAL]

# #1673 (T5) Gate 1 verdict, round 2 (opus-reviewer, fresh)

## Summary

- Plan reviewed: `%TEMP%\risu-b715\1673\PLAN-v2.md`, sha256 prefix 1575BE8AD801CD74 (recomputed, matches). Round 1 verdict read: `gate1-verdict.md`, prefix 4FE9462748414A93 (recomputed, matches).
- Source: worktree `C:\Projects\RisuAI\.claude\worktrees\1673`, branch claude/1673 at c0c77eb21. `git status --short` shows only the untracked `Agents/mc/1673.md`.
- Method: source reading only. No tests, no mutants (there is no implementation). Every behavioural statement below is reasoning from the cited source.
- Both round 1 SUBSTANTIVE findings are fixed in source terms:
  - S1: `nextCommitOrExit` gives both waits the stop, abort and ceiling exits, and the lock sits in `finally`.
  - S2: the reader handles `__folders__`, empty folders are created and counted, and the order is stated.
- E1 to E9 are fixed. E6's fixture still needs one timing detail (R2-E3).
- No SUBSTANTIVE finding. Six EDITORIAL findings, R2-E1 to R2-E6. None of them changes a contract. Each is a plan-text correction the session can make before it seeds stage 3 or stage 4.
- Senior-advisor challenge: **no**. Same reasons as round 1. Revision 2 adds no format, unit, label-vocabulary or migration change.

## Changed critical contracts reviewed

- **C1. Persisted writes into non-Studio owners (batch plan 2.3, residency write rule).**
  - Failure scenarios:
    - a write onto a module stub fails every later save pass and makes the module unloadable;
    - a write onto a character stub is dropped silently;
    - Undo writes onto a stub.
  - Verdict: holds.
    - Characters write in place as `writeCharacterFolder` does (`studioSetters.ts:768-776`), then mark explicitly (`characterSaveMarks.ts:156`).
    - Modules replace the slot through the exported `buildWrittenModule` (`studioSetters.ts:935`). `AssetWriteExtras` has exactly `folder` and `retained` (`:659-662`), so the plan's call shape type-checks.
    - `liveFullOwner` requires exactly one holder and no stub. The module holder count comes before `acquireModule` (`assetSetters.ts:455-467`, which counts stubs). That closes round 1 E2: `acquireModule` returns a resident first holder unchecked (`moduleAcquire.ts:69-78`).
    - Undo goes through the same acquire, same-stretch re-find and `folderOpAtTarget` path.
- **C2. Put-back nomination.** New `nominateForPutBack`; the merged `nominateModuleForPutBack`.
  - Failure scenarios:
    - memory grows with every restored owner;
    - a nomination made before the commit wait swaps out unsaved work.
  - Verdict: holds on the main path.
    - Release and `busy.end()` come before the wait. Both fires defer on `isBusy()`: `characterPutBack.ts:211-215`, `modulePutBack.ts:215-218`.
    - A nomination before the commit is harmless: a `dirty` verdict marks and judges again (`characterPutBack.ts:259-282`).
    - Gap: one failure branch skips the release-before-wait rule (R2-E1). The character `settled` predicate dropped out of v2 (R2-E2).
- **C3. The commit wait before `done`.**
  - Covers: the A4/A5 order, module verdicts including `blocked` (MC-10242), `isCharacterUnsavable`, `frozenSaveKeysStore` and `isSavingStopped`.
  - Failure scenario: `done` set while a stub module's data was never read or never saved.
  - Verdict: holds.
    - `requestSaveNow` always yields an iteration while the scheduler is live: `onRequestNow` sets `changed` and `dirtySinceLastSave` (`globalApi.svelte.ts:1370-1374`).
    - A pass that writes nothing still fires the callbacks: `saved()` calls `fireNextCommitCallbacks` (`:1531-1537`), and `afterNextSaveCommit` documents "or it writes nothing because the store already holds the same blocks" (`:984-987`). So each put-back round normally ends on a commit, not on the 30 s ceiling.
    - The ceiling covers the cases the round 1 S1 named: stopped, parked, read-only, failing.
    - `moduleCommitVerdict` returns `saved | unsavable | blocked` (`:920-925`), as the plan maps it.

## Findings

### R2-E1. EDITORIAL. The `nominate: true` failure branch skips `busy.end()` before the put-back wait

**Where:** Stage 3, phase AssetGod folders, step 3 ("`nominate` means go to step 7 with `loadedHere = true`") together with step 5 and the line "Steps 2 to 8 sit in `try/finally`".

**Defect in the text.** The jump from step 3 to step 7 skips step 5. So on the declined-lorebook path the run's own `beginBusy('import')` entry is still open while `waitRounds` runs.
- `runFire` in `modulePutBack.ts:215-218` sees `isBusy()` and only re-arms.
- All 3 rounds end on commits without a verdict, and the module is reported "stayed loaded".
- It is put back later, at the next commit after `finally` ends the busy entry. So memory is reclaimed, but the report is wrong.
- T5-N24 asserts only "nominated", so it would not catch this.

**Correction.** State that every path reaching step 7 has already run `busy.end()` and every `release()`. For example, end busy before step 7 explicitly and keep the `finally` as an idempotent backstop. Extend T5-N24 to assert that the declined module is reported unloaded and is a stub after the run.

Follow-up: a plan wording correction before stage 3 is seeded. It changes no contract: step 5 already states the rule.

### R2-E2. EDITORIAL. The character `settled` predicate is no longer defined

**Where:** Stage 3 step 7 and Mechanism "Waits and their exits".

**What is missing.** v1 defined the predicate ("character: the sole holder is a stub again"). v2 defines only the module one ("a settled flag on the promise"). `nominateForPutBack` returns synchronously and `pending` is private (`characterPutBack.ts:94-117`), so stage 3 has no specified way to tell "unloaded" from "stayed loaded".

**Correction.**
- Restore the v1 predicate: `findChaIdHolders(chaId).length === 1` and that holder has `coldstorage`.
- Treat zero holders as settled ("gone").
- Note the `LARGE_BYTES` (1 MB, `characterPutBack.ts:67`) deferral to the quiet trigger (`:247-251`). A restored character over 1 MB stays loaded past the 3 rounds, is reported "stayed loaded", and keeps counting against the 64 MB budget until the quiet trigger runs. The budget stop bounds memory, and a rerun still makes progress, because owners already imported plan no ops.
- Add one line to Risks.

### R2-E3. EDITORIAL. T5-N22: when the test takes its hold

**The gap.** `loadedHere` is `isModuleStub(slot)` at the entry of `fullOwnerForWrite`.
- If the test takes its `acquireModule` hold and lets it resolve before the run reaches the module, the slot is already resident. `loadedHere` is then false, and the run neither nominates the module nor reports it.
- A correct implementation would then fail N22's "stayed loaded (in use)" assertion. Worse, a coder could "fix" that by nominating resident modules.

**Correction.** Specify the timing. The test must call `acquireModule(id)` while the slot is still a stub, joining the same load (not awaited before the run's acquire), or take the hold after the run's load and before its nomination, for example from an `afterNextSaveCommit` callback. Either way, the hold stays unreleased. This is still a production state: another caller's open hold (`moduleAcquire.ts:62-64,74`).

### R2-E4. EDITORIAL. Undo: the lock refusal comes after the meta revert

**The problem.** Undo `run()` reverts meta and clears `done`, then starts the job. The job refuses with `pluginImportUndoFailed` when the lock is held. In that case memos, thumbnails and markers are already undone, yet the notice says "Couldn't undo the import."

**Correction (either):**
- check the lock synchronously at the top of `run()` and return `{ ok: false, text: pluginImportUndoFailed }` before reverting anything; or
- word the refusal as a folders-only failure.

The first option is simpler. Add it to T5-N29.

### R2-E5. EDITORIAL. Details of `saveAndWait` and `nextCommitOrExit`

- **The total ceiling.** The plan calls 120 s a total ceiling, but step 7 loops on `nextCommitOrExit(…, ceilingMs)`. Pass the remaining time to a fixed deadline, not 120 s per iteration.
- **Order of the stop check.** `onSavingStopped` subscribes through a Svelte store, which calls its subscriber at once (`globalApi.svelte.ts:956-962`). The already-stopped check must come before the subscription; the plan's wording implies this. Otherwise the callback can run before the unsubscribe handle exists. State it.
- **Nomination on a stop.** On `cancelled` or `stopped` from `saveAndWait`, also call the nomination without waiting, so a restored owner is still put back at a later commit. Nomination requests no save and is harmless before the commit (E1). Without it, the owner waits for the next selection change (`collectStore2Candidates`).

### R2-E6. EDITORIAL. `clipMemo` is private; `en.ts` is shared with T3

- **`clipMemo`.** It is a private function (`characterMeta.ts:217`), and the memo writer clips through it (`:308`). `planMemoImport` counts "shortened" with its own `text.length > 2000` test. It must not import `clipMemo`.
- **`en.ts`.** T3's uncommitted worktree (`1671-t3`) edits `src/lang/en.ts` (+12 lines) and will add locale keys. The overlap is textual: both add keys. Whichever merges second rebases its key block. This is not a semantic conflict.

## Questions in the brief

**1. Deviation list.** All sound against source and the MCs.

| Deviation | Ruling |
|---|---|
| One Studio step per folder | Matches MC-10246. `fileUnfiled` makes one `createFolder` (one order op) plus set-only moves, so each step holds at most one `assetFolderOrder` (`folderCodec.ts:15-19`). |
| Shared module id as a permanent skip | Sound under MC-10241. The holder count before `acquireModule` reaches resident twins. |
| Lorebook decline detected after the load | Sound, limited to `loadedHere`. See R2-E1 for the busy order on that path. |
| Background Undo job | Required by the 10 s `undoRunTimeoutMs` (`toastHost.svelte.ts:40,983-986`). See R2-E4. |
| Per-source `done` | Consistent with plan 2.1 and MC-10241. |
| Character write in place plus explicit mark | Sound. This is the precedent at `studioSetters.ts:768-776`. |
| Module write as slot replacement with a copy | Sound (`studioSetters.ts:935-936`; the put-back tracks by id). |

On Open item 1 (an empty folder in the Studio offer uses `create`, label `folderCreate`): the reading satisfies MC-10246's binding parts. There is one step per folder, and the saved vocabulary does not change, because `folderCreate` already exists (`assetSetters.ts:383-386`). `assetMove` with count 0 would be an untruthful label. The orchestrator confirms, as the plan asks.

Note: `create` on a taken name is a `precondition` refusal, not `unchanged` (`assetSetters.ts:402-404`). The offer must therefore filter out existing empty folders from its live-view plan before it calls `create`. The plan does this through `keptFolders`.

**2. Files outside the batch plan.**
- `fileUnfiled`:
  - minimal: one union member and one switch case (`assetSetters.ts:369-406`);
  - the label is the existing `assetMove { count, folder }`, so the persisted history label vocabulary is untouched;
  - zero names gives `unchanged`.
  - T3's diff of `ownerHistory.svelte.ts` adds only `onPortraitChange` around the portrait intents. It does not touch `assetFolder`, so the pass-through stays as round 1 found it.
- `clearImportMarker`: minimal and safe. It goes through `editCharMeta` (`characterMeta.ts:243`), and a marker with no keys is still a subset of `MARKER_KEYS` (`:46,107`).

**3. Tests.**
- Classes are right: N rows for new behaviour, G1/G2/G3 correctly labelled as guards, no R row (nothing on c0c77eb21 carries a defect T5 fixes).
- Fixtures follow MC-329.
- The new rows N34, N35, N36, N37 and N38 and the mutants M-S1a to M-S1d, M-S2a to M-S2c, M-E3 and M-E7 cover the round 1 gaps.
- Remaining gaps, all editorial: the N24 extension (R2-E1), the N22 timing (R2-E3), and the N29 lock case (R2-E4).
- No R row is missing.

**4. GridCatalog and `characters.ts`.**
- The plan touches neither (Expected files, "Not touched").
- T3's worktree edits `GridCatalog.svelte`, `characters.ts`, `ownerHistory.svelte.ts`, `studioHistoryService.svelte.ts` and `en.ts`, among others.
- T5 only reads `ownerHistory`. The only shared file is `en.ts` (R2-E6).

**5. Senior-advisor challenge: no.**
- No persisted format, unit type, `ASSET_REF_V` or history-label change.
- Imported data uses existing shapes and stays valid if the code is reverted.
- Empty folders created in user data are undoable and are ordinary folders.

## Rebuttals from the previous round

None. Revision 2 rebutted no round 1 finding. All of S1, S2 and E1 to E9 are marked FIXED.

| Round 1 finding | Fixed in source terms? |
|---|---|
| S1 | Yes. The exits are listed and match the `CommitDeps` fields (`assetClipboard.svelte.ts:99-107`) plus a timer. The lock and holds sit in `finally`. Mapping to `done` follows MC-10241. |
| S2 | Yes. Reserved key, own-key walk through property descriptors, empty folders created and counted, order stated. |
| E1 | Yes |
| E2 | Yes (`moduleSlotsWithId` first) |
| E3 | Yes |
| E4 | Yes |
| E5 | Yes |
| E6 | Partly: the timing is missing (R2-E3) |
| E7 | Yes |
| E8 | Yes |
| E9 | Yes |

## Simpler path (advisory, MC-777)

None found that removes a failure class. The remaining edits are wording. The cost comes from the residency loop the maintainer chose (MC-9969.21), not from the plan's structure.

## Evidence

**Read on c0c77eb21:**
- `globalApi.svelte.ts` 840-1014, 1340-1559
- `characterPutBack.ts` 95-374
- `modulePutBack.ts` 160-384
- `moduleAcquire.ts` 40-97
- `coldCharacterAccess.ts` 60-124
- `assetSetters.ts` 280-474
- `folderCodec.ts` 1-40 plus the export list
- `assetClipboard.svelte.ts` 95-124
- `saveAck.svelte.ts` 25-34
- `studioSetters.ts` 659-662, 768-776, 935-949
- `StudioAssetList.svelte` (grep: 243, 281-284, 858, 1296, 1321)
- `pluginColdStorage.ts` 84-113 and `v3.svelte.ts:1994-1998`
- `characterMeta.ts` (grep: 27, 46, 107, 158, 217, 243, 308, 390, 414)
- `busyActions.ts` (grep: 93, 134-145, 205)
- `alert.ts:467`
- `toastHost.svelte.ts` (grep: 40, 983-986)
- `Agents/mc/1673.md` (MC-10240 to MC-10246)
- `Agents/stages/1661/PLAN.md` (grep: private/restricted, line 259 Studio hides the list for private owners)

**Commands:**

| Command | Result |
|---|---|
| `Get-FileHash` on the plan and the round 1 verdict | prefixes match the brief |
| `git log -1` / `git status --short` in the 1673 worktree | c0c77eb21; only `Agents/mc/1673.md` untracked |
| `git worktree list`; `git status --short`, `git diff --stat` and the `ownerHistory` diff in `1671-t3` | 17 modified files plus untracked log files; `ownerHistory` diff limited to `onPortraitChange` |

**Executed versus reasoned:** I ran only read-only commands. I executed no tests and no mutants.

## Artifacts

This file only: `%TEMP%\risu-b715\1673\gate1-verdict-r2.md`. Nothing was written in any repository.
