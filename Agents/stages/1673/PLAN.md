STATUS: PLAN READY

# #1673 (T5) one-time plugin data import: ticket plan and required tests, revision 2

Pre-fix base: origin/main c0c77eb21 (worktree `C:\Projects\RisuAI\.claude\worktrees\1673`, branch claude/1673). Revises PLAN.md (sha prefix 22BEEE7CC57611C6) after the Gate 1 round 1 [REJECT] (gate1-verdict.md, sha prefix 4FE9462748414A93). Citations are current source on that snapshot unless marked INHERITED. Nothing was run: this is a plan.

## Summary

- The plan imports CMv5 memos and thumbnails, and AssetGod folders (including AssetGod's empty folders) and thumbnails, once. Plugin data is never written (MC-9966). The app's own value wins, and every skip and every folder not created is counted (MC-9969.11).
- Three entry points: a CMv5 offer in `CharacterMemoDialog.svelte` (MC-10240); an AssetGod offer in `StudioAssetList.svelte`, with one Studio Undo step per folder (MC-10246); and a Settings > Data row "Import plugin data" for the whole library, with progress and Cancel (MC-9969.8, .21).
- The library run handles one owner at a time: acquire, write in one synchronous stretch, confirm the commit, release, nominate for put-back, then wait at most 3 rounds. Every wait ends on a save stop, on Cancel, or on a ceiling. Revision 2 adds this exit (S1).
- `done` is kept per source. Only read, load or save failures, Cancel and the memory stop withhold it (MC-10241). A module verdict `blocked` stops the run (MC-10242). The import writes no change-log rows (MC-10243). A declined lorebook repair counts as "could not be loaded" (MC-10244). The Settings row stays visible when saving is off (MC-10245).
- Four serial stages, one PR. Each stage section stands alone for a fresh Sonnet coder. The PR's Gate 2 is opus-reviewer over all four stages (E5).
- Two files fall outside the batch plan, both cleared by lane A: `assetSetters.ts` `fileUnfiled` (reuses the `assetMove` label) and `characterMeta.ts` `clearImportMarker`.

## Gate 1 round 1 response

| Finding | Disposition | Where |
|---|---|---|
| S1 `waitRounds` has no exit | FIXED. `saveAndWait` and `waitRounds` share one exit helper, `nextCommitOrExit`. It ends on `onSavingStopped`/`isStopped()`, on the run's `AbortSignal`, and on a ceiling (120 s for a write's commit, 30 s per put-back round). A put-back wait that ends `stopped` stops the run through the save-stop path; one that ends `cancelled` takes the Cancel path; `timeout` is recorded as "stayed loaded". The lock, the busy entry and the holds are released in `finally`. | Mechanism "Waits"; Stage 1 `commitWait.ts`; Stage 3 run steps 6 to 8 and "Run lifetime"; T5-N34, N35; mutants M-S1a to M-S1c |
| S2 AssetGod `folders` shape | FIXED. `__folders__` is a reserved key read as an optional string array. Empty folders are created through `createFolder` in the library run, and through the existing `create` intent in the Studio offer (orchestrator decision following MC-9966). A folder whose members are all filed elsewhere is not created, and its members are counted "kept". Every folder not created is counted. Folder order follows first appearance in the own-key walk, then `__folders__` order. | Mechanism "Sources"; Stage 2 `assetGod.ts`; Stage 4 Studio offer; error table; T5-N3, N27, N36; mutants M-S2a, M-S2b |
| E1 probably equivalent mutants | FIXED. C2 is reworded. "Nomination before the commit wait" and "drop `await tick()`" are listed as probably equivalent, and their result is recorded, not cited as proof. The A4 no-growth check is stated as detecting only a loop that is not live. | Invariants C2, C3; Mutants "Recorded, not proof" |
| E2 twin module ids | FIXED. For modules, `fullOwnerForWrite` counts holders with `moduleSlotsWithId` before `acquireModule`. Two or more holders give a permanent "shared ID"; zero give a permanent "deleted". A quiet character `refused` with reason `ambiguous` also maps to "shared ID". | Stage 1 `ownerAccess.ts`; error table; T5-N14 fixture |
| E3 `AcquireFailure`, lorebook check, re-acquire | FIXED. `AcquireFailure` carries `nominate: boolean`. The lorebook check runs only when `loadedHere`. The re-acquire releases the first hold and starts a new stretch with a fresh `before`. | Stage 1 `ownerAccess.ts`; Stage 3 step 4; T5-N24, N37 |
| E4 character write precedent | FIXED (adopted). The write is in place, as `writeCharacterFolder` does it (`studioSetters.ts:768-776`), followed by the explicit `markCharacterForSave`. | Mechanism "Write rules" |
| E5 review route | FIXED. The PR's Gate 2 is opus-reviewer over all four stages. | Summary; Approach "Routing" |
| E6 T5-N22 fixture | FIXED. The `in-use` fixture is another caller's open hold, taken through `acquireModule` and not released, which is a state production produces. | T5-N22 |
| E7 offer follows its owner | FIXED. The Studio offer re-derives its state when `owner` changes, drops a stale result, and plans against the live view when Import is tapped. | Stage 4; T5-N38 |
| E8 skip notice format | FIXED. The notice gives counts per reason, plus names (at most 10, then "and N more") for the transient "try again" reasons, for in-use modules and for "not undone". | Strings; Stage 3 "Final notice" |
| E9 T5-G2 scope | FIXED. G2 also asserts that the `gone` branch with the holder still archived posts no alert, and that the `ready` path is unchanged. | T5-G2 |

## Requirements and scope

In scope: MC-9966, MC-9969.7, .8, .11, .21, MC-10012, MC-10240 to MC-10246, plan 1661 sections 2.1, 2.3, 2.10, 3 and T5, amendments A1, A3, A4, A5. Out of scope: module-manager and plugin-manager data (T8, MC-9969.12), `GridCatalog.svelte`, the character event sites in `src/ts/characters.ts` (T3 #1671), the T3 log hook, `historyModel.ts`, and `src/ts/studio/assets/assetClipboard.svelte.ts`, which is read only (brief).

Settled defaults (adopted by the orchestrator; not open):
- An empty or absent app memo counts as no app value.
- A put-back outcome is awaited for at most 3 rounds, for characters and modules alike.
- CMv5 data goes into a private owner's meta without a gate. A private owner's AssetGod data is skipped as "restricted" (plan 2.10).
- Undo never touches `dismissed`.
- The "turn the plugin off" hint appears once, in the final notice, when anything was imported.
- AssetGod empty folders are created; a folder whose members are all filed elsewhere is not; every folder not created is counted (orchestrator, following MC-9966).
- The Studio offer records one Studio Undo step per folder and reuses the existing asset-move step. The saved history vocabulary does not change (MC-10246).

## Approach and stages

### Routing

- Stages 1 to 4 run serially in this worktree. Each stage is one fresh Sonnet coder (the controller's only implement route), seeded with this plan's Mechanism, error table and its own stage section.
- Gate 2 is opus-reviewer over the whole PR (all four stages). Changed critical contracts: C1 to C5 below.

### Mechanism (shared by all stages)

**Sources.** Shapes are INHERITED (scout of the plugin, supplied in the brief).
- CMv5 lives in pluginStorage under `cmv5_memos` `{ <chaId>: "text" }` and `cmv5_thumbs` `{ <chaId>: "data:image/jpeg;base64,..." }`.
- AssetGod lives on characters and modules: `<slot>.extensions.assetGod` or `<slot>.extentions.assetGod`. The reader tries `extentions` first (T5-D1 settles which spelling occurs).
  - `folders = { "<assetName>": "<folderName>", "__folders__": ["empty folder name", ...] }`.
  - `thumbnail` holds a raw, unresized data URL (characters).
- `__folders__` is a reserved key, never an asset name.
- Plain-object maps are walked with `Object.keys`. Each value is read through `Object.getOwnPropertyDescriptor(obj, key)?.value`, so an own `__proto__` key is an ordinary asset name. Results go into a `Map` or arrays, never into a record.

**Reading plugin storage.** `readPluginStorageValue(DBState.db, key, getResidency() !== null ? readPluginUnitFromDb(() => DBState.db) : readColdStorageItem)`. This mirrors the V3 wrapper (`v3.svelte.ts:1997`, INHERITED) without importing that cyclic module. Only read functions are called.

**Targets.**
- Meta `memo`/`thumb` go through the T2 writers in `characterMeta.ts`.
- A character's folder document goes in `extentions[ASSET_FOLDER_KEY]`; a module's in `module[ASSET_FOLDER_KEY]` (`assetOwnerKeys.ts`).
- Thumbnail bytes: `renderLibraryThumb` (`characterMetaThumb.ts`), then an awaited `saveAsset(bytes, '', 'thumb.jpg')`, then the path is set.

**The app value wins.** The caller reads `charMetaEntry` or the live folder document in the same synchronous stretch as the write. Names already in a Studio folder stay there and are counted "kept".

**Write rules (non-Studio owners, library run and Undo).**
- *Character.* Acquire with `fullOwnerForWrite`. Then, in one synchronous stretch:
  - get `liveFullOwner`, giving `{ index, holder }`;
  - `holder.extentions ??= {}; holder.extentions[ASSET_FOLDER_KEY] = doc`, the precedent of `writeCharacterFolder` (`studioSetters.ts:768-776`, a private function the coder copies the pattern of);
  - then `markCharacterForSave(chaId)` (`characterSaveMarks.ts:156`).
  The explicit mark makes nested-write tracking irrelevant.
- *Module.* Replace the slot with a copy, as Studio does: `DBState.db.modules[index] = buildWrittenModule(live, [], { folder: { kind: 'set', doc }, retained: null })` (`studioSetters.ts`, INHERITED from round 1, ruled sound by Gate 1). A slot replacement fires the modules slot effect.
- *Owner open in Studio (offer only).* `service.assetFolder(owner, intent)`, with the `fileUnfiled` intent (Stage 2) or the existing `create` intent for an empty folder.

**Commit wait (A4, A5).** One helper, `saveAndWait`, serves every T5 write.
1. `before = getSaveMarkCount()` is taken in the write's stretch, before the write.
2. The write.
3. `await tick()`, which flushes the modules partition effect and the root-key effect.
4. `requestSaveNow()`.
5. `m = getSaveMarkCount()`.
6. If `m <= before` or `isSavingStopped()`, return `no-mark` or `stopped` at once.
7. Otherwise loop on `nextCommitOrExit` until `getCommittedSaveMarkCount() >= m`.

This is the `assetClipboard.svelte.ts:233-247` order. Its private `watchCommit` (`:110-121`, not exported) is re-implemented inside `commitWait.ts`. Judging the result:
- Character: saved when `!isCharacterUnsavable(chaId)` and the chaId is not in `get(frozenSaveKeysStore)`.
- Module: `moduleCommitVerdict(id)`. `saved` means saved; `unsavable` is the generic stop; `blocked` is the MC-10242 stop (`globalApi.svelte.ts:920-925`).
- Meta root: covered and not stopped.

`onRequestNow` always adds a mark while the scheduler is live, so `m <= before` detects only a loop that is not live. That is the A4 check. Proof that the write itself is marked comes from the explicit character mark and the module slot effect, not from this comparison (E1).

**Waits and their exits (S1).** `nextCommitOrExit(deps, signal, ceilingMs)` resolves to the first of these:
- `'commit'`: an `afterNextCommit` callback fired;
- `'stopped'`: `onStopped` fired, or `isStopped()` was already true;
- `'cancelled'`: `signal` aborted, or was already aborted;
- `'timeout'`: the one-shot `setTimer(ceilingMs)` fired.

It settles once. It unsubscribes `onStopped`, clears the timer and removes the abort listener on every outcome. A later `afterNextCommit` callback finds the promise settled and does nothing. The callback set offers no removal (`globalApi.svelte.ts:985-987`), so one closure can stay registered until the next commit, or for the page's life on a stopped loop; this is accepted. Why the exits are needed: callbacks fire only when an iteration commits (`:971-982`); `requestSaveNow` does nothing on a read-only page or before the scheduler is live (`:857-869`); and a stopped or parked loop never commits.
- `saveAndWait(deps, before, signal, ceilingMs = ACK_CEILING_MS)` returns `'covered' | 'stopped' | 'no-mark' | 'timeout' | 'cancelled'`. The 120 s total ceiling is `saveAck.svelte.ts:32`.
- `waitRounds(deps, rounds, settled, signal, roundCeilingMs = ACK_BOUND_MS)` returns `'settled' | 'pending' | 'stopped' | 'cancelled'`. The 30 s per round is `saveAck.svelte.ts:30`, a soft value. Each round:
  - check `settled()`, then `isStopped()`, then `signal.aborted`;
  - `requestSaveNow()`;
  - `nextCommitOrExit`;
  - a `timeout` uses up the round.
  After the last round it checks `settled()` once more, else returns `pending`.
- The run maps the outcomes this way (MC-10241: the put-back outcome never withholds `done` by itself):
  - `settled` or `pending`: record the owner as unloaded or stayed loaded, and go on.
  - `stopped`: record the owner as stayed loaded, then stop the run with `pluginImportSaveUnconfirmed`. This is a save failure, so `done` is withheld.
  - `cancelled`: record the owner as stayed loaded, then take the Cancel path.

**Run lifetime.** `runPluginImport` takes a module-level single-flight lock and owns one `AbortController`; `cancelPluginImport()` aborts it. Every per-owner busy entry `end()` and hold `release()` (idempotent, `moduleAcquire.ts:62-64`), and the lock release, sit in `finally` blocks. A thrown error therefore cannot leave the lock held.

### Error and skip table

MC-10241: only read, load and save failures, Cancel and the memory stop withhold `done`.

| Case | Class | Count label |
|---|---|---|
| pluginStorage read throws | transient | could not be read |
| CMv5 value not a plain object of strings; AssetGod `folders` not a plain object; a member value not a string; `__folders__` present but not an array of strings | permanent | plugin data unreadable |
| CMv5 chaId held by no slot | permanent | character not found |
| app memo, thumb or Studio folder entry present; empty AssetGod folder whose name is already a listed folder | kept (not a skip) | kept your value |
| a non-empty AssetGod folder whose members are all filed elsewhere or missing | folder not created (counted); members counted kept or asset not found | folders not created |
| memo over 2,000 characters | imported, clipped (`clipMemo`) | shortened |
| image undecodable, `renderLibraryThumb` null, a data URL over 20 MB of text, or a thumbnail that is not a string | permanent | image can't be used |
| `saveAsset` rejects | transient | not saved |
| AssetGod thumbnail while a CMv5 thumbnail exists for that chaId | permanent | CMv5 first |
| group slot (`type === 'group'`) | permanent | group |
| `license === 'private'`, AssetGod only | permanent | restricted |
| twin chaId (holders > 1, or quiet `refused` with reason `ambiguous`); module id held by 2 or more slots (`moduleSlotsWithId`), counted before `acquireModule` | permanent | shared ID |
| no holder (character `gone` with `holderRemains: false`; module slot count 0) | permanent | deleted (A3) |
| `gone` with `holderRemains: true`; `acquireModule` null while one holder exists | transient | could not be loaded (A3) |
| quiet `refused` (any reason except `ambiguous`), `ModuleLoaderMissingError`, `ModuleLoadError` other than `edited`, `ModuleAmbiguousError` | transient | could not be loaded |
| `ModuleLoadError('edited')` | permanent | changed outside the app (A3) |
| declined lorebook repair (`loadedHere` and `lorebookRepairNeed(module) === 'ask'` after load) | transient, nominated | could not be loaded (MC-10244) |
| cold copy or module stub read fails during the scan | transient | could not be read |
| Studio folder document unreadable (`readFolderDoc(...).state === 'unreadable'`) | permanent | folder data unreadable |
| folder name refused by the codec (empty, "No folder"); a second AssetGod folder that folds like an earlier one | permanent | folder name not allowed |
| AssetGod member not in the owner's asset list | permanent | asset not found |
| `liveFullOwner` null after one re-acquire | transient | could not be loaded |
| character not saved, module `unsavable`, `stopped`, `no-mark`, `timeout` of `saveAndWait`; `stopped` from `waitRounds` | run stop | saving did not confirm |
| module `blocked` | run stop | another module blocks saving (MC-10242) |
| restored bytes over budget | run stop | memory stop, not reached |
| Cancel (in any wait or between owners) | run stop | cancelled, not reached |
| put-back outcome other than unloaded (`in-use`, `dirty`, `unprovable`, `not-running`, `pending` after 3 rounds) | never withholds `done` | stayed loaded; `in-use` names listed |

`done` is per source. `cmv5` is set when the CMv5 phase ends with no transient skip and no stop; `assetGod` likewise for the AssetGod phases. The phase order is: CMv5 memos, CMv5 thumbnails, AssetGod thumbnails, AssetGod folders. A stop in the AssetGod phases leaves an earned `cmv5.done` in place. Each `done` marker write is a meta write followed by `saveAndWait`. An unreadable meta root makes the meta writers return `unreadable`; the run then posts `announceCharMetaUnreadable` once, counts the meta items permanent, and writes no marker.

### Stage 1: access primitives, nomination and commit wait

Standalone context: source files `coldCharacterAccess.ts`, `characterPutBack.ts`, `moduleAcquire.ts`, `assetSetters.ts` (`moduleSlotsWithId`, read only), `moduleLorebookRepair.ts` (`lorebookRepairNeed`), `globalApi.svelte.ts` (the save API listed in the Mechanism), and `assetClipboard.svelte.ts:99-121` (pattern only; do not edit it).

Files:
1. Edit `src/ts/process/coldCharacterAccess.ts`.
   - Move the body of `restoreArchivedForWrite` (`:90-123`) into a private `restoreForWriteCore(chaId, report)`. `report` is called on the three alerting branches (ambiguous before, refused, ambiguous after).
   - `restoreArchivedForWrite(chaId): Promise<ColdWriteTarget>` keeps its signature and its alerts through `alertNamedRestoreFailure`.
   - New `restoreArchivedForWriteQuiet(chaId)`, returning:
     - `{ status: 'ready', character: Slot, index: number, restoredHere: boolean }`;
     - `{ status: 'gone', holderRemains: boolean }`;
     - `{ status: 'refused', reason: ColdRestoreFailure }`.
   - `holderRemains` is true for the branch at `:114-116`, and for an outcome `gone` while `findChaIdHolders(chaId).length > 0`.
   - `restoredHere`: the holder was a stub at entry and the result is `ready`.
   - The quiet export never calls `alertError`. `announceDroppedAlt` still posts (Risk 13, accepted). Defaults are applied as in the alerting path.
2. Edit `src/ts/process/memory/characterPutBack.ts`. Add `export function nominateForPutBack(chaId: string): 'nominated' | 'not-running' | 'gone' | 'not-loaded' | 'kept'`:
   - `not-running`: `getResidency() === null || !putBackMayRun()`.
   - `gone`: `findChaIdHolders(chaId).length !== 1`.
   - `not-loaded`: no `loadedRecordOf(holder)`.
   - `kept`: `putBackKeepSet().has(chaId)`.
   - Otherwise: `dirtyVerdicts.delete(chaId)`, `pending.add(chaId)`, `noteCandidate` under MEASURE, `arm()`, and return `nominated`.
   - The verdict, the swap and `collectStore2Candidates` are unchanged. The function requests no save.
3. New `src/ts/pluginImport/ownerAccess.ts`.
   - `type OwnerRef = { kind: 'character', chaId: string } | { kind: 'module', id: string }`.
   - `type Acquired = { ref: OwnerRef, release(): void, loadedHere: boolean }`. A character's `release` is a no-op.
   - `type AcquireFailure = { status: 'skip', reason: SkipReason, transient: boolean, nominate: boolean }`.
   - `fullOwnerForWrite(ref, signal): Promise<Acquired | AcquireFailure>`.
     - *Character:* the quiet helper; `ambiguous` maps to "shared ID".
     - *Module:* first `moduleSlotsWithId(DBState.db.modules, id)`: 0 holders is "deleted", 2 or more is "shared ID", both permanent. Then `loadedHere = isModuleStub(slot)` and `acquireModule(id, signal)`, with errors mapped per the table.
     - Only when `loadedHere`: `lorebookRepairNeed(held.module) === 'ask'` calls `release()` and returns the transient "could not be loaded" with `nominate: true`.
   - `liveFullOwner(ref)`, synchronous, returning `{ kind: 'character', index, holder } | { kind: 'module', index, slot } | null`. It requires exactly one holder, and `!holder.coldstorage` (character) or `!isModuleStub(slot)` (module).
4. New `src/ts/pluginImport/commitWait.ts`.
   - `interface RunCommitDeps extends CommitDeps { setTimer(fn: () => void, ms: number): number, clearTimer(handle: number): void }`, with a type-only import of `CommitDeps` from `assetClipboard.svelte.ts`.
   - `productionRunCommitDeps()` is built from the `globalApi.svelte.ts` exports and `setTimeout`/`clearTimeout`.
   - `nextCommitOrExit`, `saveAndWait` and `waitRounds`, exactly as in Mechanism "Waits and their exits".

Invariants: `restoreArchivedForWrite` behaves as before for its six callers (T5-G2). A nomination never bypasses the keep-set or the verdict. Every wait has the stop, abort and ceiling exits.

Tests owned: T5-G2, N31, N32, N35, and the module part of N14.

### Stage 2: pure import cores and the folder intent

Standalone context: `folderCodec.ts` (header rules `:1-24`, `createFolder`, `moveManyToFolder`, `applyFolderOps`, `folderOf`, `readFolderDoc`, `assetPoolKey`, `folderNameKey`), `assetSetters.ts:289-406`, `characterMeta.ts` (writers and `editCharMeta`), `characterMetaThumb.ts`, `pageStorageMode.ts`.

Files:
1. New `src/ts/pluginImport/cmv5.ts`.
   - `readCmv5()` returns `{ memos, thumbs }`, where each is a `Map<string,string>`, `'absent'` or `'unreadable'`; or `{ error: true }` when the read throws. It uses an own-key walk.
   - `planMemoImport(host, memos)` returns `{ write: [chaId, text][], kept, gone, shortened }`.
   - `applyMemoImport(host, plan)`: one `editCharMeta` batch that checks "app memo empty" again per entry.
   - `importThumb(host: () => CharMetaHost, chaId, dataUrl, deps, signal)` returns `'written' | 'kept' | 'unusable' | 'failed' | 'gone' | 'unreadable'`. Steps: decode to a Blob without `fetch`; `renderLibraryThumb`; `await deps.save`. Then, in one stretch: an app thumb now present gives `kept` (the saved file is left to reference GC); otherwise `setThumb`.
2. New `src/ts/pluginImport/assetGod.ts`.
   - `readAssetGod(slot)` returns `{ folders: AssetGodFolder[], thumbnail: string | null | 'unusable' }`, or `'absent'`, or `'unreadable'`. `AssetGodFolder = { name: string, members: string[] }`.
     - Walk `Object.keys(folders)`, skipping `__folders__`. Each value must be a string, or the whole value is `'unreadable'`. Group members by folder name.
     - A folder's place is the first appearance of its `folderNameKey` in the walk. JS lists integer-like keys first, ascending; the plan accepts that order.
     - Then append each `__folders__` entry whose `folderNameKey` is new, with `members: []`, in array order.
     - `__folders__` that is present and not an array of strings makes the value `'unreadable'`.
   - `planFolderImport(stored, assetNames, folders)` returns `{ ops: FolderOp[], created: string[], filled: string[], notCreated: string[], keptNames, keptFolders, refusedNames, missing, unreadable: boolean }`.
     - Fold asset names with `assetPoolKey`. For each folder, in order, keep the members that are in the asset list and show in "No folder" in the current view (`folderOf`).
     - *Non-empty folder* with an empty kept list: not created, and its name goes in `notCreated`. Otherwise `createFolder` (`nameTaken` means use the existing folder), then `moveManyToFolder`, each followed by `applyFolderOps` on the running value, as `buildAssetInsertPlaced` does (`assetSetters.ts:336-364`).
     - *Empty folder* (`members: []`): `createFolder` only. `nameTaken` counts the folder in `keptFolders`; a refused name counts it as "folder name not allowed".
     - An unreadable document gives `unreadable: true` and no ops.
   - `ownerAssetNames(owner)`: a character's `additionalAssets[*][0]`, a module's `assets[*][0]`.
3. New `src/ts/pluginImport/offer.ts`.
   - `offerState(source, owner)` returns `'hidden'` or `{ importable: OwnerImportPlan }`. It is hidden unless all of these hold: `getPageStorageMode().kind === 'store2'`, `!isSavingStopped()`, a readable meta, and a marker with neither `done` nor `dismissed`.
   - It reads only that owner's live slot and plugin storage; it never loads another owner (T5-N6).
   - `dismiss(source)` calls `setImportMarker(host, source, 'dismissed', Date.now())`.
4. Edit `src/ts/characterMeta.ts` (outside the batch plan, cleared by lane A). Add a self-contained batch method and export `clearImportMarker(host, source: ImportSource, key: 'done', ifAt: number): 'written' | 'unchanged' | 'unreadable'`, through `editCharMeta`.
   - It deletes `imports[source].done` only when that equals `ifAt`.
   - Unknown sources stay byte-equal.
   - A marker with no keys stays readable.
   - Keep it a separate block: T3 may add a constant in this file.
5. Edit `src/ts/studio/edit/assetSetters.ts` (outside the batch plan, cleared by lane A).
   - `FolderIntent` gains `{ kind: 'fileUnfiled'; folder: string; names: readonly string[] }`.
   - `buildFolderIntent` handles it as one placement of `buildAssetInsertPlaced`: `createFolder` unless `nameTaken`, then `moveManyToFolder` over only the names in "No folder" in the live view.
   - Label `{ kind: 'assetMove', count, folder }`, where `count` is the number of names moved.
   - Zero names, or nothing left to move, gives `unchanged` (no step). Empty folders use the existing `create` intent instead.
   - The step holds at most one `assetFolderOrder` (folderCodec rule `:15-19`).
   - `historyModel.ts` is not touched.

Tests owned: T5-N1, N3, N4, N8, N9, N28, N30, N36.

### Stage 3: library run, Undo and the Settings row

Standalone context: Stage 1 exports, Stage 2 cores, `coldCharacterRestore.ts` (`readColdCharacterCopy`), `Residency` (`moduleEntryOf`, `readModule`, `slotIsRecordedStub`), `modulePutBack.ts` (`nominateModuleForPutBack`, `:336-372`), `busyActions.ts` (`beginBusy('import')`), `restoredBytes.ts`, `alert.ts` (`alertWait`, `alertNormal`), `toastHost.svelte.ts` (`postUndoToast`; the `run` timeout of 10 s), `DataCleanUpRow.svelte`, `dataShellSettingsData.ts`.

Files:
1. New `src/ts/pluginImport/run.ts`: `runPluginImport(opts?: { budgetBytes?: number, deps?: RunDeps }): Promise<RunReport>` and `cancelPluginImport()`. The default budget is 64 MB (soft).
   - **Start refusal (A4, MC-10245).** A held lock returns `'busy'` and does nothing. Unless `getPageStorageMode().kind === 'store2'` and `!isSavingStopped()`, it shows `pluginImportSavingOff` once and returns without reading anything.
   - **Phase CMv5.** Apply the memos in one batch, then `saveAndWait`. Then the thumbnails one at a time, checking abort between them, then `saveAndWait`.
   - **Phase AssetGod scan (read only).** Library order, one owner at a time.
     - A live non-group character or a live module: read the live slot.
     - An archived character: `readColdCharacterCopy(stub)`, never `readArchivedCharacter`.
     - A module stub: `getResidency()`, `moduleEntryOf(`${id}#0`)`, `slotIsRecordedStub`, `readModule(handle)`.
     - Import the AssetGod thumbnail found there (meta only; skip private owners).
     - Run `planFolderImport` against the copy's folder document, and keep `{ ref, folders }` only when the plan has ops.
     - An owner with no ops is never restored, and its counts come from the scan plan. An owner that is written takes its counts from the write-time plan only.
     - Drop bodies before the next owner.
   - **Phase AssetGod folders.** For each kept owner, until abort:
     1. Budget: sum `restoredBytesOf` over the chaIds this run restored that are still loaded. Over budget is the memory stop.
     2. `const busy = beginBusy('import')`.
     3. `acq = await fullOwnerForWrite(ref, signal)`. On a failure, count it; `nominate` means go to step 7 with `loadedHere = true`.
     4. Stretch: `before = getSaveMarkCount()`, then `live = liveFullOwner(ref)`.
        - If `live` is null: `acq.release()`, then `acq2 = await fullOwnerForWrite(ref, signal)`, then a new stretch with a fresh `before` and `live`. Null again: transient skip "could not be loaded".
        - From then on, use the newest hold's `release`. `loadedHere = acq.loadedHere || acq2.loadedHere`.
        - In the stretch, with a live owner: `planFolderImport` against the live document, the write (Mechanism), and record `{ ref, ops }` for Undo.
     5. `busy.end()`, then `release()`. Both happen before any wait, or the put-back defers and module nomination answers `in-use` (`modulePutBack.ts:339-341`).
     6. `saveAndWait(deps, before, signal)` and the verdict (error table).
     7. If `loadedHere`: `nominateForPutBack(chaId)`, or `nominateModuleForPutBack(id)` with a settled flag on the promise. Then `waitRounds(deps, 3, settled, signal)`, mapped as in Mechanism.
     8. Record the owner as unloaded or stayed loaded, naming it when `in-use`.
     Steps 2 to 8 sit in `try/finally`, so `busy.end()` and `release()` always run.
   - **Notices.** Progress is `alertWait(text, cancelPluginImport)`, posted again per owner, because a lorebook question may replace it.
   - **Final notice.** `alertNormal` with these lines:
     - counts imported;
     - kept;
     - shortened;
     - folders not created;
     - skipped: counts per reason;
     - the names for transient reasons (at most 10, then "and N more");
     - modules unloaded and stayed loaded, with in-use names (same cap);
     - stop line;
     - the turn-off hint.
     When anything landed, one Undo toast through `postUndoToast`.
   - The run imports no `appendLog` (MC-10243).
2. New `src/ts/pluginImport/undo.ts`: `undoAction(record): UndoAction`.
   - `run()` reverts the meta items in one `editCharMeta` batch. A memo or thumb is cleared only when it still equals the imported value.
   - Then `clearImportMarker` for each `done` the run set.
   - Then it starts the folder revert job and returns `{ ok: true, text: pluginImportUndoStarted }` without awaiting the job, because of the 10 s toast timeout (`toastHost.svelte.ts:40,983-986`).
   - The revert job takes the run lock (when the lock is held, it is refused with `pluginImportUndoFailed`) and runs the same per-owner loop with the same exits:
     - acquire;
     - a same-stretch `liveFullOwner`;
     - the inverse ops in reverse, each applied only where `folderOpAtTarget` holds (`folderCodec.ts:527,541`);
     - `saveAndWait`;
     - nomination.
     Owners it cannot acquire go into one final notice, "Not undone: names".
3. New `src/lib/SettingsShell/data/DataPluginImportRow.svelte`, modelled on `DataCleanUpRow.svelte`.
4. Edit `src/ts/setting/dataShellSettingsData.ts`.
   - New item `data.pluginImport` (`labelKey: 'pluginImportRow'`, keywords plugin, import, memo, folder, CMv5, AssetGod).
   - New row `{ kind: 'shell', id: 'data.pluginImport', component: 'DataPluginImportRow' }` in `data.transfer`, with no `condition` (MC-10245).
5. Edit `src/lib/SettingsShell/DataShellPage.svelte`: add the row to the components map.
6. Update the Data row lists:
   - `dataShellSettingsData.test.ts`;
   - `settingsSearch.test.ts`;
   - `DataShellPage.svelte.test.ts`;
   - `SettingsShellPage.nativePages.svelte.test.ts`;
   - `tests/fixtures/schemeClassCensus.base.json`, only if the markup adds classes; reuse the `DataCleanUpRow` classes.
7. `src/lang/en.ts`, plus the 7 locales by the translator (MC-058, `localeParity`).

Tests owned: T5-N2, N5, N7, N10, N10b, N11 to N25, N29, N33, N34, N37, G1, G3.

### Stage 4: per-owner offers

Standalone context: Stage 2 `offer.ts`, `cmv5.ts`, `assetGod.ts` and the `fileUnfiled` intent; `CharacterMemoDialog.svelte`; `characterMetaMemo.ts` (`controller.blur()` commits typed text); `StudioAssetList.svelte:208,243,1296-1321` (`owner` is `$derived` from props, so the list stays mounted across an owner switch); `ownerHistory.svelte.ts` `assetFolder`.

Files:
1. New `src/lib/Others/CharacterMetaImportOffer.svelte`, rendered by `CharacterMemoDialog.svelte` between the textarea and the close row, only when `!unreadable`.
   - Props: `{ chaId, commitTyped: () => void, onMemo: (text: string) => void }`.
   - The state comes from `offerState('cmv5', chaId)`.
   - Import runs in this order: `commitTyped()` (typed text is stored and wins); the memo import; `onMemo(storedMemo)`; the CMv5 thumbnail; then a count toast with Undo. Undo calls `onMemo` while the dialog is mounted.
   - Not now writes only `cmv5.dismissed`.
   - No new `data-part` names (MC-10182).
2. Edit `CharacterMemoDialog.svelte`: the mount and the two callbacks, nothing else.
3. New `src/lib/Studio/assets/StudioPluginImportOffer.svelte`, props `{ owner, chaId, moduleId, editable }`. One line mounts it after `<StudioImportEntries .../>` inside `{#if present && !hidden}`.
   - It is shown only when `editable`.
   - **Owner switch (E7).** An `$effect` keyed on `owner` re-runs `offerState`. Each run takes a token; a result whose token is stale is dropped.
   - **Import.** Re-read the live view and plan with `planFolderImport` against it. Then, per folder:
     - a non-empty folder with names to move: `service.assetFolder(owner, { kind: 'fileUnfiled', folder, names })`;
     - an empty folder: `service.assetFolder(owner, { kind: 'create', name })`.
     Each is one Studio step. Then the character's AssetGod thumbnail, unless a CMv5 thumbnail exists for that chaId.
   - One count notice. The thumbnail gets an Undo toast; the folders are undone through Studio Undo.
   - Not now writes `assetGod.dismissed`.

Tests owned: T5-N6, N26, N27, N38.

## Strings

en.ts; the translator writes the 7 locales (MC-058). Follow the ui-copy skill; the coder handles plural forms as `studioStepAssetMove` does.

| key | English |
|---|---|
| pluginImportRow | Import plugin data |
| pluginImportSavingOff | Saving is off on this page, so plugin data can't be imported. |
| pluginImportScanning | Looking for plugin data... |
| pluginImportProgress(done, total) | Importing plugin data: {done} of {total} |
| pluginImportNothing | No plugin data to import. |
| pluginImportImported(memos, thumbs, folders) | Imported {memos} memos, {thumbs} thumbnails and {folders} folders. |
| pluginImportKept(n) | Kept your own value for {n} items. |
| pluginImportShortened(n) | {n} memos were cut to 2,000 characters. |
| pluginImportFoldersNotCreated(n) | {n} folders weren't created because their assets are already in folders or missing. |
| pluginImportSkipped(list) | Skipped: {list} ({list} is "reason count" pairs joined with ", ") |
| pluginImportReason* (one key each) | private character; group; shared ID; deleted; character not found; plugin data can't be read; folder data can't be read; folder name not allowed; asset not found; image can't be used; changed outside the app; CMv5 thumbnail used first; couldn't be read; couldn't be loaded; not saved |
| pluginImportTryAgain(names) | Try these again later: {names} |
| pluginImportMoreNames(n) | and {n} more |
| pluginImportNotReached(n) | {n} not reached. Run the import again to continue. |
| pluginImportCancelled | Import cancelled. What was imported is kept. |
| pluginImportSaveUnconfirmed | Saving didn't confirm, so the import stopped. What was imported stays and will be saved. Run it again later. |
| pluginImportModuleBlocked | Another module is blocking saves, so the import stopped. Fix that module, then run the import again. |
| pluginImportMemoryStop | The import paused to save memory. Run it again to continue. |
| pluginImportModules(unloaded, stayed) | Modules: {unloaded} unloaded, {stayed} stayed loaded. |
| pluginImportInUse(names) | Stayed loaded because they're in use: {names} |
| pluginImportTurnOff | If the plugin is still on, it may overwrite these changes. Turn it off. |
| pluginImportUndoStarted | Undoing the import... |
| pluginImportUndone | Import undone. |
| pluginImportNotUndone(names) | Not undone: {names} |
| pluginImportUndoFailed | Couldn't undo the import. |
| pluginImportOfferCmv5 | Character Manager has a memo or thumbnail for this character. |
| pluginImportOfferAssetGod | AssetGod has folders for these assets. |
| pluginImportOfferImport | Import |
| pluginImportOfferNotNow | Not now |

The Undo toast reuses the existing Undo label key. That makes about 32 new keys, counting the reason keys.

## Expected files

New:
- `src/ts/pluginImport/{ownerAccess,commitWait,cmv5,assetGod,offer,run,undo}.ts`
- `src/lib/SettingsShell/data/DataPluginImportRow.svelte`
- `src/lib/Others/CharacterMetaImportOffer.svelte`
- `src/lib/Studio/assets/StudioPluginImportOffer.svelte`
- tests under `src/ts/pluginImport/tests/`, with a shared `importRig.svelte.ts` built from the `modulePutBack.svelte.test.ts` helpers (`startStore2`, `createWorldKit`, `buildSmall`, `moduleStubOf`, `registerModuleLoader`)

Edited:
- `coldCharacterAccess.ts`, `characterPutBack.ts`
- `characterMeta.ts`* and `assetSetters.ts`*
- `CharacterMemoDialog.svelte`, `StudioAssetList.svelte` (1 line)
- `DataShellPage.svelte`, `dataShellSettingsData.ts`
- the 4 list tests and the census fixture
- `en.ts` and 7 locales

\* = outside the batch plan, cleared by lane A.

Read only: `assetClipboard.svelte.ts` (type import of `CommitDeps`), `saveAck.svelte.ts` (constants), `studioSetters.ts` (`buildWrittenModule`), `modulePutBack.ts`, `moduleAcquire.ts`, `moduleLorebookRepair.ts`, `folderCodec.ts`, `coldCharacterRestore.ts`, `pluginColdStorage.ts`, `globalApi.svelte.ts`, `ownerHistory.svelte.ts`, `characterMetaThumb.ts`, `pageStorageMode.ts`, `alert.ts`, `toastHost.svelte.ts`, `busyActions.ts`, `restoredBytes.ts`.

Not touched: `GridCatalog.svelte`, `src/ts/characters.ts`, `historyModel.ts`, `assetClipboard.svelte.ts` (no edit), the plugin storage writers.

## Invariants and compatibility

- Plugin data stays byte-equal: `pluginCustomStorage`, `_coldplugin`, and both `assetGod` spellings (T5-G1).
- An unreadable meta root or folder document is never overwritten (MC-350, folderCodec standing rules).
- Every non-Studio write goes through `fullOwnerForWrite` plus a same-stretch `liveFullOwner`, is explicitly marked or slot-replaced, and never lands on a stub (plan 2.3).
- One owner at a time. The commit covering the write is confirmed before the next owner. The busy entry ends and the hold is released before any wait.
- Every wait ends on a save stop, abort or ceiling. The lock is always released (`finally`).
- `done` is per source, under the table rules. Not now writes only `dismissed`; Undo never touches `dismissed`.
- No change-log rows (MC-10243).
- `.bin` and upstream are unaffected: there is no persisted shape change, no store2 format, unit type or `ASSET_REF_V` change, and the Studio history label vocabulary is unchanged (MC-175, MC-223, MC-350, MC-10246). The folder document key and the meta field already exist (MC-9967, MC-9968).
- No timers except the one-shot ceilings of the waits. No polling (MC-019).

Changed critical contracts (Gate 2 opus-reviewer):
- **C1, persisted writes into non-Studio owners.** Failure scenarios:
  - a write onto a module stub fails every later save pass;
  - a write onto a character stub is dropped silently;
  - a module write is never marked.
  Guards: T5-N12, N15, N16, N19, N21, N37.
- **C2, put-back nomination.** Failure scenarios:
  - a nomination that skips the keep-set unloads the selected character;
  - a missing nomination grows memory per restored owner;
  - a release after nomination answers `in-use`.
  An early nomination is harmless: the character verdict needs `clean` against the acknowledged encoding (`characterPutBack.ts`, INHERITED, Gate 1 E1). Guards: T5-N17, N18, N22, N31.
- **C3, commit order and liveness before the next owner and before `done`.** Failure scenarios:
  - a mark taken before the request accepts a commit without the write;
  - `done` set with a transient skip;
  - a wait that never ends holds the lock for the page's life (S1).
  Guards: T5-N2, N15, N20, N21, N23, N33, N34, N35.
- **C4, Studio folder step composition.** A step with two order ops corrupts replay and undo. Guards: T5-N27, N28.
- **C5, meta marker clear.** Clearing another run's `done`. Guard: T5-N30.

## Acceptance scenarios

1. CMv5 memos and thumbnails import with the app value winning, clipping, CMv5 thumbnails before AssetGod's, and an Undo.
2. A library run over live, archived and stub owners imports every owner's AssetGod folders, including empty folders, one owner at a time. Restored characters return to stubs and loaded modules are nominated. The report lists unloaded and stayed-loaded owners and folders not created. `done` is set per source.
3. Stops (Cancel, save not confirmed, a save stop during any wait, `blocked`, memory) keep what landed, set no `done`, free the lock and report "not reached". A rerun completes.
4. Skips are counted per the table, with names for transient reasons. Transient skips withhold `done`; permanent ones do not.
5. Not now, the offers (including an owner switch) and the Settings row behave per MC-9969.7, .8, MC-10240, MC-10245 and MC-10246.
6. The plugin data and the restore helper used by plugins are unchanged.

## Required tests

Every row is DESIGNED, NOT DEMONSTRATED. N rows are new-behaviour tests: no R row exists, because every behaviour is new on c0c77eb21 and no existing entry point carries a defect T5 fixes. An N row's evidence is its named mutant failing. G rows are compatibility guards.

Fixtures follow MC-329:
- pluginStorage through `writePluginStorageValue` plus `writePluginUnitToDb`.
- store2 trees through `codecFixtures`/`encodeWith` or `buildSmall`.
- Archived characters through the real archive path, or the put-back's own swap (`residency.stubFor`).
- Module stubs as the boot installs them (`moduleStubOf(entry)`), with the production `loadModule` registered.
- Studio folder documents through the folderCodec rules.
- AssetGod values built as the producer stores them: `JSON.parse` of a synthetic JSON text (so `__proto__` is an own key), placed in the spelling T5-D1 records. Data URLs are synthetic PNG bytes. No key-shaped literal.

| id | scenario | class | pre-fix base / expected failure | fixture |
|---|---|---|---|---|
| T5-N1 | CMv5 memos: app memo wins (empty counts as absent); unknown ids counted; over 2,000 clipped and counted | N | n/a (new) | pluginStorage producer |
| T5-N9 | CMv5 thumbnail before AssetGod's, in the run and in the Studio offer | N | n/a | both present for one chaId |
| T5-N4 | a data-URL thumbnail becomes a bounded asset; the path is set only after `saveAsset` resolves; an app thumb set during the save gives `kept` | N | n/a | 3 MB data URL; deferred save |
| T5-N3 | AssetGod folders in the run: names in Studio folders kept; a folder created; a `__folders__` empty folder created; an empty folder whose name exists counted kept; a folder with all members filed elsewhere not created and counted; refused names, missing assets and fold clashes counted; an asset named `__proto__` filed | N | n/a | Studio doc through folderCodec; AssetGod by `JSON.parse` |
| T5-N36 | `readAssetGod`: `__folders__` read as empty folders and never as an asset; order (integer-like names first, then insertion, then new `__folders__` names); a non-string member, or a `__folders__` that is not a string array, gives `unreadable`; the other owners still import | N | n/a | `JSON.parse` values |
| T5-N8 | an unreadable Studio doc (`{v:99}`) is skipped "folder data unreadable" and stays byte-equal; the next owner is done | N | n/a | 3 owners |
| T5-N13 | private owner: AssetGod folders and thumbnail skipped "restricted"; the CMv5 memo still imported | N | n/a | `license:'private'`, live and archived |
| T5-N14 | twin chaId, two resident modules with one id, and a stub-plus-resident pair: all "shared ID", permanent, `done` still set, nothing written | N | n/a | twins built by the real list shape |
| T5-N2 | a completed run sets `done` per source; the offer hides; a rerun changes nothing | N | n/a | full rig |
| T5-N33 | an AssetGod transient skip withholds only `assetGod.done`, and `cmv5.done` is set; the final notice shows counts per reason and the transient owner's name | N | n/a | one stub with a throwing loader |
| T5-N5 | Not now writes `dismissed` for that source only; the Settings run still imports | N | n/a | two sources, two owners |
| T5-N6 | the offer shows only with importable items; opening it loads no other owner | N | n/a | 3 owners, one archived; spies on `readColdCharacterCopy`, `restoreColdCharacter`, `acquireModule` |
| T5-N7 | Cancel after owner 1 of 3: owner 1 kept, no `done`, 2 not reached, lock free; a rerun completes | N | n/a | 3 owners including an archived one |
| T5-N10 | Undo reverts imported memos, thumbs, folder ops (including created empty folders) and `done`, except values changed after the import; `dismissed` untouched | N | n/a | import, edit one memo and one folder, Undo |
| T5-N10b | Undo after put-back: A restored again, ops reverted, the saved unit lacks the entries, no field ever on A's stub | N | n/a | archived A, archiving on, formatversion 5, real rig |
| T5-N29 | Undo `run()` resolves before the 10 s toast timeout while the reverts need commit waits; the revert job finishes and lists the "not undone" owners | N | n/a | fake clock, deferred commits |
| T5-N11 | archived character with folders: the stored unit holds the doc after the run; an archived owner whose plan has no ops is not restored; a refused quiet restore is one counted skip with no `alertError` | N | n/a | real archive path; spy on `alertError` |
| T5-N12 | a live non-selected character and a resident module: the next pass writes both units with the docs | N | n/a | real effects and save loop; Studio open on a third owner |
| T5-N15 | module stub. Load variant: the stored unit is written with no `StubRefusedError`. Skip variant (throwing loader): "could not be loaded", no `done`, the slot equals its recorded stub | N | n/a | encoded tree, `moduleStubOf(entry)`, production `loadModule` |
| T5-N16 | character put back between the scan and the write: no field on the stub; restored again; the unit holds the doc | N | n/a | real rig, swap through `residency.stubFor` between phases |
| T5-N17 | three archived characters: each nominated after its commit; the previous one is a stub before the next restore; all are stubs at the end and the units hold the docs | N | n/a | real rig, under 1 MB each |
| T5-N18 | budget below two owners' bytes, archiving off: stops after the crossing owner; the rest not reached; no `done` | N | n/a | stand-in residency rig, injected budget |
| T5-N19 | restored character with no `extentions`: the doc is written under a created `extentions` and saved | N | n/a | archived without `extentions` |
| T5-N20 | A4: a tap on a read-only or `unset` page shows one notice and reads nothing; saving stopped during a write's commit wait stops at once, not after 120 s | N | n/a | `setPageStorageMode`; `savingStoppedReason` set during the wait; fake clock |
| T5-N21 | A5: the module run completes with `done` over the real effects; the wait resolves only after the commit holding the module write | N | n/a | real rig |
| T5-N22 | MC-10012/10241: a stub module the run loaded is nominated after release and reported unloaded; a second loaded module held open by another caller (an unreleased `acquireModule` hold) is reported "stayed loaded (in use)" by name; `done` set | N | n/a | real rig; the hold taken by the test through `acquireModule` |
| T5-N23 | MC-10242: module verdict `blocked` stops with its own notice, no `done`; the write stays in memory | N | n/a | real rig, a second module that cannot encode |
| T5-N24 | MC-10244: declined lorebook repair on a module loaded here: "could not be loaded", not written, nominated (`nominate: true`), the next owner imported, no `done`. A resident module that already carries a damaged lorebook is imported normally | N | n/a | encoded module with `lorebook: {}`, `alertConfirm` answering false |
| T5-N25 | MC-10243: meta `log` arrays byte-equal after the run, the offers and Undo | N | n/a | entries with existing logs |
| T5-N26 | memo dialog offer: typed text committed first and wins; the imported memo fills the field and the store; the CMv5 thumbnail imported; Not now writes `cmv5.dismissed` only; hidden when `unreadable` | N | n/a | jsdom component test, mocked thumb deps |
| T5-N27 | Studio offer: one step per non-empty folder through `fileUnfiled` (label `assetMove`), one `create` step per empty folder; an existing empty folder makes no step and is counted kept; Studio Undo reverts the last folder; character thumbnail imported; module owner gets folders only; not shown when `!editable` | N | n/a | ownerHistory rig (`ownerHistory.assets.svelte.test.ts` style) |
| T5-N28 | `fileUnfiled` intent: creates the folder when absent; moves only unfiled names; at most one order op; label `assetMove`; refused on an unreadable doc; `unchanged` with zero names or nothing to move | N | n/a | `assetSetters.test.ts` style |
| T5-N30 | `clearImportMarker` clears only an equal `done`; unknown sources byte-equal; an unreadable value untouched | N | n/a | literal v1 values |
| T5-N31 | `nominateForPutBack` answers `not-running`/`gone`/`not-loaded`/`kept`; a nominated clean character swaps at the next commit; a selected character is never swapped | N | n/a | `characterPutBackStore2.svelte.test.ts` rig |
| T5-N32 | A3: a quiet `gone` with a holder left is transient; with none, permanent; an `edited` module is permanent | N | n/a | a stub whose holder still carries `coldstorage` after restore |
| T5-N34 | S1: `savingStoppedReason` set during the put-back wait. The run ends promptly with `pluginImportSaveUnconfirmed`, no `assetGod.done`, the lock free, and a following `runPluginImport()` refused by the start check (one notice, reads nothing). Variant: Cancel during the put-back wait resolves the run as cancelled with the lock free | N | n/a | real rig, archived character, fake clock; stop set after the covering commit |
| T5-N35 | S1 unit: `waitRounds` with commits that never come returns `pending` after 3 round ceilings; with a stop, `stopped` at once; with an abort, `cancelled` at once; `saveAndWait` with an abort gives `cancelled`; every outcome unsubscribes and clears its timer | N | n/a | fake `RunCommitDeps` and fake timer |
| T5-N37 | E3: `liveFullOwner` null at the first stretch: the first hold is released, the re-acquired hold's `release` is used, `before` is taken again, and the write lands. Null twice: transient skip, both holds released | N | n/a | injected `liveFullOwner` seam through `RunDeps`; a real `holdModule` count |
| T5-N38 | E7: the Studio offer's `owner` prop switches from A to B: the state is derived for B, A's late result is dropped, and Import plans against B's live view | N | n/a | jsdom component test, deferred `offerState` |
| T5-G1 | plugin data byte-equal after the run, Not now, Cancel and Undo | G, passes after; before n/a (no importer); not a reproducer | n/a | same |
| T5-G2 | `restoreArchivedForWrite` still alerts once by name on refused and ambiguous (before and after the restore) and returns `failed`; the `gone` branch with the holder still archived posts no alert; the `ready` path returns the same holder and index with defaults applied | G, passes before and after | n/a | `coldRestoreReadKinds.test.ts` style |
| T5-G3 | the Settings Data lists, search and census include the row and keep the existing rows | G (updated list tests), passes after | n/a | existing tests |
| T5-D1 | the AssetGod spelling through the fork's V3 `setDatabase`; unknown character and module keys, `__folders__` included, survive a store2 unit round trip | D | n/a | V3 seam, synthetic |
| T5-D2 | whether a store2 page ever reads pluginStorage through legacy cold units | D | n/a | `getResidency` paths |
| T5-D3 | Note 9 (synthetic, MC-1666): a run over 50 archived characters and 20 module stubs with folders; peak JS heap, run time, stayed-loaded count | D | n/a | synthetic profile |

## Mutants to kill

Each mutant breaks one rule, and the named test must fail.

| id | Mutant | Test |
|---|---|---|
| M1 | the plugin memo overwrites a non-empty app memo; an empty app memo is kept | T5-N1 |
| M2 | AssetGod thumbnail imported before CMv5 | T5-N9 |
| M3 | `setThumb` before `saveAsset` resolves; no app-thumb check after the await | T5-N4 |
| M4 | a filed asset moved into the AssetGod folder | T5-N3, T5-N27 |
| M-S2a | the reader treats `__folders__` as an asset (whole value unreadable) | T5-N36, T5-N3 |
| M-S2b | an empty AssetGod folder dropped without being created or counted | T5-N3, T5-N27 |
| M-S2c | a folder with all members filed elsewhere created empty | T5-N3 |
| M5 | an unreadable folder doc overwritten | T5-N8 |
| M6 | licence check removed | T5-N13 |
| M7 | the first resident twin written (`acquireModule` without a holder count); a twin counted transient | T5-N14 |
| M8 | `done` not written; one shared `done` for both sources | T5-N2, T5-N33 |
| M9 | Not now writes every source | T5-N5 |
| M10 | the offer dry run loads other owners | T5-N6 |
| M11 | `done` on Cancel | T5-N7 |
| M12 | Undo restores whole fields; Undo clears `dismissed` | T5-N10 |
| M13 | Undo writes the holder found before the await | T5-N10b |
| M14 | Undo `run()` awaits the revert loop | T5-N29 |
| M15 | doc written into the cold copy; every archived owner restored; the alerting reader used | T5-N11 |
| M16 | write into a `$state.snapshot` copy; routed through `ownerHistory` for a non-selected owner | T5-N12 |
| M17 | module written without `acquireModule`; `done` despite a transient skip | T5-N15 |
| M18 | `liveFullOwner` stub check removed | T5-N16 |
| M19 | no nomination | T5-N17 |
| M20 | budget check removed | T5-N18 |
| M21 | `extentions` not created | T5-N19 |
| M22 | no start refusal; no before-mark or stopped check in `saveAndWait` | T5-N20 |
| M23 | mark count read before `requestSaveNow()` (the no-growth check then stops the run) | T5-N21 |
| M24 | `release` after nomination; `in-use` counted transient | T5-N22 |
| M25 | `blocked` treated as saved | T5-N23 |
| M26 | a declined-repair module written; `nominate` ignored; the lorebook check run on a resident module | T5-N24 |
| M27 | `appendLog(..., 'import')` added | T5-N25 |
| M28 | the offer skips `commitTyped`; the CMv5 thumbnail omitted from the offer | T5-N26 |
| M29 | the offer writes directly instead of `assetFolder` | T5-N27 |
| M30 | `fileUnfiled` emits two order ops | T5-N28 |
| M31 | `clearImportMarker` ignores `ifAt` | T5-N30 |
| M32 | nomination ignores the keep-set | T5-N31 |
| M33 | every quiet `gone` permanent | T5-N32 |
| M-S1a | `waitRounds` without the stopped exit | T5-N34 (times out or fails), T5-N35 |
| M-S1b | `waitRounds` without the per-round ceiling | T5-N35 |
| M-S1c | `waitRounds` or `saveAndWait` without the abort exit | T5-N34 variant, T5-N35 |
| M-S1d | the lock not released when a wait ends `stopped` | T5-N34 |
| M-E3 | the first hold not released before the re-acquire | T5-N37 |
| M-E7 | a stale `offerState` result applied after an owner switch | T5-N38 |
| M34 | the quiet core used by `restoreArchivedForWrite` (no alert) | T5-G2 |
| M35 | the importer clears a plugin key | T5-G1 |

**Recorded, not proof (E1).** Each of these is run and its result recorded. If it survives, it is reported as equivalent and not cited as evidence:
- *Nomination before the commit wait* (T5-N17). Probably equivalent: the verdict judges at a commit, and an early judgement is `dirty`, which marks the character and judges it again later.
- *Drop `await tick()`* (T5-N21). Probably equivalent: Svelte 5.57.3 `tick()` is `await Promise.resolve(); flushSync()`, and the loop's snapshot normally comes after that microtask anyway. The tick stays, following the precedent.
- *Module leaf write instead of slot replacement* (T5-N12). Equivalent if the leaf write turns out to be marked.

## Risks and trade-offs

- Run time: the scan reads every archived unit once, because stubs carry no `extentions`. A 500-character library means 500 sequential reads. T5-D3 measures it; perf bars are soft.
- Creating AssetGod empty folders restores an archived owner that has only empty folders and no Studio document holding them. This is accepted under the orchestrator decision; the scan skips owners whose plan has no ops.
- A module loaded with a damaged lorebook raises the existing question mid-run (Risk 17). The progress notice is posted again after each owner.
- Studio Undo after an offer import takes N steps, one per folder (MC-10246).
- A thumbnail saved and then found `kept` leaves an unreferenced asset for reference GC.
- An `in-use` module stays loaded for the session and is reported by name.
- A put-back round that times out (30 s soft) leaves the owner loaded and reported. With a stalled loop, one owner can take about 120 s plus 90 s; Cancel ends it at once.
- One `afterNextCommit` closure per ended wait can stay registered until the next commit. It is harmless, because it checks its settled flag.
- If the plugin is still active, it may overwrite the import. The final notice hint covers this (Risk 3).
- The run writes owners open in Studio outside Studio history, which plan 2.3 tolerates. Later Studio steps refuse on a stale precondition.
- `announceDroppedAlt` may post once per affected archived character (Risk 13).

## Rewrite alternative

Not required. The Gate 1 "Simpler path" found no structural cause (MC-777). Its two simplifications are adopted: one shared exit helper for both waits, and `watchCommit` re-implemented once in `commitWait.ts`. The brief forbids editing `assetClipboard.svelte.ts`, so there is no export from there.

## Finding dispositions

See "Gate 1 round 1 response" near the top: S1, S2 and E1 to E9 are all FIXED, and none is REBUTTED. No finding is an open product question.

## Premises

| Premise | Status |
|---|---|
| `restoreArchivedForWrite` core, its branches and alerts (`coldCharacterAccess.ts:90-123`); `ColdRestoreFailure` includes `ambiguous` (`coldCharacterRestore.ts:47`) | REOPENED |
| `acquireModule`: first holder returned unchecked when resident; `ModuleAmbiguousError` only for a stub first holder; idempotent release (`moduleAcquire.ts:56-96`) | REOPENED |
| `moduleSlotsWithId` counts stubs (`assetSetters.ts:455-467`); `FolderIntent`/`buildFolderIntent` (`:369-406`); `buildAssetInsertPlaced` placement loop (`:306-367`) | REOPENED |
| `writeCharacterFolder` in-place precedent, private (`studioSetters.ts:768-776`) | REOPENED |
| Save API: `requestSaveNow` no-op cases, `moduleCommitVerdict`, `isSavingStopped`, `onSavingStopped`, `afterNextSaveCommit` with no removal, `fireNextCommitCallbacks` (`globalApi.svelte.ts:853-1004`) | REOPENED |
| `CommitDeps` exported, `watchCommit` private, tick-request-mark order (`assetClipboard.svelte.ts:99-121,233-247`) | REOPENED |
| `ACK_BOUND_MS` 30 s, `ACK_CEILING_MS` 120 s (`saveAck.svelte.ts:30-32`) | REOPENED |
| `nominateModuleForPutBack` outcomes, `inUse` (ref, hold, flight), release-first (`modulePutBack.ts:180-182,336-372`) | REOPENED |
| folderCodec composition rule, `__proto__`-safe pairs, exports (`folderCodec.ts:1-40` and its export list) | REOPENED |
| `StudioAssetList` `owner` is `$derived`, mount region (`StudioAssetList.svelte:208,243,1296-1321`) | REOPENED |
| Character put-back internals (`pending`, `arm`, keep-set, verdict needs `clean`); `characterMeta.ts` writers and `editCharMeta`; `characterMetaThumb.ts`; memo controller; `pageStorageMode.ts`; `alertWait`; the toast `run` 10 s timeout; `busyActions.ts`; `buildWrittenModule`; loader install after a declined repair; Data row pattern | INHERITED FROM v1 PLAN (reopened there on c0c77eb21; Gate 1 read the same source and ruled them sound) |
| Module slot effect marks (`dbChangeEffects.svelte.ts:209-240`); V3 wrapper (`v3.svelte.ts:1997`); `restoredBytesOf`, `frozenSaveKeysStore`, `Residency.moduleEntryOf`/`readModule`, `slotIsRecordedStub` | INHERITED FROM SIZING |
| Svelte 5.57.3 `tick()` = `await Promise.resolve(); flushSync()` | INHERITED (Gate 1 evidence) |
| CMv5 and AssetGod shapes, including `__folders__` and the raw data-URL thumbnail | INHERITED (scout, via brief); spelling UNCERTAIN (T5-D1) |

## Open items

1. **Plan-level, not a product question.** Empty folders in the Studio offer use the existing `create` intent, whose label `folderCreate` already exists. MC-10246 speaks of reusing the asset-move step for the imported folders. The alternative is `fileUnfiled` with zero names creating the folder under the label `{ kind: 'assetMove', count: 0 }`. Recommendation: `create`, because it gives a truthful label and no vocabulary change. The orchestrator confirms that this reading of MC-10246 is acceptable.
2. **Soft numbers.** Run budget 64 MB; data-URL cap 20 MB of text; put-back round ceiling 30 s (`ACK_BOUND_MS`). T5-D3 measures them.
3. **T5-D1 runs before the AssetGod fixtures are frozen to one spelling** (T5-N3, N11 to N17, N36).
4. **Not opened:** the plugin export, the community directories, Maintainer-Context, handoffs, the ledger, `Agents/mc/*.md` (MC text taken from the briefs), and the sizing packet beyond round 1's use.
5. **Artifacts:** this file only. No scratch files, and nothing written in any repository.

## Gate 1 round 2 amendments (orchestrator-carried, binding)

Gate 1 history: round 1 [REJECT] (S1 put-back wait without exits, S2 AssetGod `__folders__` reader; E1-E9), round 2 [EDITORIAL] (R2-E1..E6), both fresh opus-reviewer instances. Verdict files (scratch): `gate1-verdict.md` sha256 prefix 4FE9462748414A93, `gate1-verdict-r2.md` 25C7119153833165, under `%TEMP%\risu-b715\1673\`. The editorial items are carried here as a checklist; each coder's hand-back answers the ones in its stage as met / not met / amendment requested.

- **B1 (R2-E1, stage 3).** Every path that reaches step 7 (put-back wait) has already run `busy.end()` and every `release()`; end busy explicitly before step 7 and keep the `finally` as an idempotent backstop. T5-N24 also asserts the declined-lorebook module is reported unloaded and is a stub after the run.
- **B2 (R2-E2, stage 3).** Character `settled` predicate: `findChaIdHolders(chaId).length === 1` and that holder has `coldstorage`; zero holders = settled ("gone"). A restored character over 1 MB (`LARGE_BYTES`) waits for the quiet trigger, so it is reported "stayed loaded" and keeps counting against the budget; add that line to Risks.
- **B3 (R2-E3, stage 3 tests).** T5-N22 takes its `acquireModule(id)` hold while the slot is still a stub (joining the same load, not awaited before the run's acquire), or after the run's load and before its nomination (e.g. from an `afterNextSaveCommit` callback); the hold stays unreleased. Never "fix" N22 by nominating resident modules.
- **B4 (R2-E4, stage 3).** Undo `run()` checks the run lock synchronously first and returns `{ ok: false, text: pluginImportUndoFailed }` before reverting anything. Add to T5-N29.
- **B5 (R2-E5, stage 1/3).** `saveAndWait`'s 120 s is a total ceiling: pass the remaining time to a fixed deadline in each `nextCommitOrExit`. Check the already-stopped state before subscribing to `onSavingStopped` (the store calls its subscriber at once). On `cancelled` or `stopped` from `saveAndWait`, still call the nomination without waiting.
- **B6 (R2-E6, stage 2).** Do not import the private `clipMemo`; `planMemoImport` counts "shortened" with its own `text.length > 2000` test. `en.ts` is shared with T3 #1671: keep new keys in one block, resolve additively on rebase.
- **B7 (route).** The workflow controller has no Opus coder route (routing.md, MC-894/895): each stage is implemented by a fresh Sonnet `sonnet-coder`; the PR's Gate 2 is opus-reviewer over all four stages (E5).

- **Risk (B2, added at stage 3).** A restored character over 1 MB (`LARGE_BYTES`) is deferred by the put-back to the quiet trigger, so the run reports it "stayed loaded" after 3 rounds and it keeps counting against the 64 MB budget until the quiet trigger swaps it; the budget stop bounds memory and a rerun still progresses, because owners already imported plan no ops.

