STATUS: SIZED, 5 premises corrected, 4 product/design questions open (Q1-Q4)

# D1-3c (#2293) sizing packet

Worktree C:\Projects\RisuAI\.claude\worktrees\d13c at f220055ca (origin/main, merge of #2312 d13b). Read-only. Paths below are relative to that worktree. Evidence is source reading only; nothing was run.

## Summary

- D1-3c is not one clean stage. It carries one critical-contract change (the journal v2 codec, which touches every index writer), one security-adjacent path (the grant undo run) and two sets of clears (`.bin` import and `.rtb` restore) across 8 locales.
- Estimate: 15-18 source files, +600-800 source lines, +1000-1400 test lines, 2 new locale keys (16 lines).
- Recommended shape (option, not a decision): one PR, or 3c-i (journal v2 codec and writers, resolveHeld grant branch, grant writes journaled, subject delete step) and 3c-ii (undo run, availability, clears, locales). The clears depend only on the v2 index existing.
- The surprising finding is that undo is workspace-keyed from top to bottom. Today's undo scope and listing selectors need `ws`, and a grant entry has none (see premise 2).

## REFUTED / CORRECTED PREMISES

1. R-1a1's schedule clear is not in `deviceConsentClear.ts`.
   - `DEFAULT_IMPORT_CLEARS` holds exactly four steps (`src/ts/drive/deviceConsentClear.ts:35-40`). There is no schedule store.
   - The schedule clear (`disarmSchedulesForRestore`) is a separate fail-stop step called in `backuplocal.ts:3861` (boot) and `:3922` (page), BEFORE `clearDeviceConsentForImport` (`:3869`, `:3930`). Its seal is settled by `scheduleSealReleased` (`src/ts/process/utility/schedules/scheduleRestoreClear.ts:19`).
   - On the `.rtb` paths it is the first step before the four clears (`rtbRestoreInstall.ts:339`, `rtbBootRestore.ts:345`).
   - Consequence: there is no merge collision inside `deviceConsentClear.ts`. The remaining overlap with R-1a1 is only the reset blocks, the `RtbInstallDeps` and `RtbBootDeps` shapes and the shared test fixtures (`restoreClearsScheduleArms.test.ts` builds full deps with `clearScriptApprovals:` at 2 sites). R-1a1 is merged, so no serialization is needed.

2. The undo run is not "one flight on ws". Every engine entry is workspace-keyed.
   - `precheckFolderUndo(ws, canon, scope)` checks `boundTo(ws, canon)` through `getFolderConsent` (`folderUndo.ts:735-737,825-832`), and `visible` requires `target.ws === ws` (`:843`).
   - `replyScope` filters `entry.ws === ws` (`folderUndoPlan.ts:239`). `listFolderUndo` filters `entry.ws !== ws` (`folderUndo.ts:658`). `checkConsent` and `executeFolderUndo` re-check `boundTo(state.ws, state.canon)` (`:735,901`). Every backend call in observe/precheck/runAction addresses by `canon` (root string): `observePaths`, `seeHash`, `backend.list/readMany/write/delete` (`:747-774,1001,1039-1042`).
   - Consequence: a grant-owned undo needs (a) an `ownerOf(entry)` predicate for scope, listing and visibility, (b) a consent check that is a live-grant check, not `boundTo`, and (c) an address threaded through `PlanContext`, `TicketState`, `observePaths`, `runAction` and `runPlan`'s mark/audit writes. The design says only "take the address as an argument" (D1-DESIGN sec. 11) and does not size this. It is the largest source item. `runPlan` also writes `ws` on the undo and mark entries it appends (`:966,1027`), so those need the owner tag (and nullable ws) too.

3. "resolveHeld grant branch" is not a small branch. `resolveHeld(rootKey, canon)` takes a root string and uses `backend.checkRoot(canon)` and `listFolderBindings()` (`folderUndo.ts:394-399`), `seeHash(backend, canon, rel)` (`:414`) and `removeTemp(canon, ...)` (`:454`). Its `resolved` set is keyed by `rootKey` only. A grant-root pass and a workspace-root pass on the same folder share the key. The design has the grant pass use the run's handle for `checkRoot`, `seeHash`, `removeTemp` and replace the bindings check. `checkRoot` takes a root string today, so verify it accepts a `FolderAddress` (`folderBackend.ts`; `seeHash` already takes `string | FolderAddress` at `folderUndo.ts:340`).

4. The decoder strictness conflicts with "unknown members kept".
   - v1 is strict by design: unknown entry keys give `unreadable` (`folderUndoPlan.ts:68`, `ENTRY_KEYS` at `:57`), the top-level object must have exactly 2 keys (`:128`), and `decodeIndex` accepts `data.v > 1` as `newer` (`:125`).
   - The existing test `folderUndoPlan.test.ts:58-59` asserts that `v:2` decodes to `{kind:'newer'}`, so it must change.
   - The brief's phrase "unknown members kept (MC-350)" has no source in the v1 decoder. Q1 below asks whether the v2 decoder is also strict (recommended, matches MC-350 "unreadable and newer are never written") or lenient.
   - D1-DESIGN O-J ("verify decode leniency before adding the owner tag") is answered: the decoder is strict, and an older build reads a v2 file as `newer`, which disables every link and leaves the bytes untouched (`readIndex`, `folderUndo.ts:167-179`). That is the behavior MC-13423 wants.

5. `restoreKeepsFolderJournal.test.ts` states the opposite of MC-13425. It asserts the journal index and copies are byte-equal after a `.rtb` restore, on the page and the start-up path (`src/ts/drive/tests/restoreKeepsFolderJournal.test.ts:1-3`). MC-13425 clears grant-owned entries on restore, so the test must keep the byte-equality for workspace entries and add a grant-entry-removed row. It is a test to amend, not only to extend.

## FINDINGS

### 1. Journal index v1 today (CONFIRMED, source-read)

- Constants: `FOLDER_UNDO_DIR='consent/folder-undo/'`, `FOLDER_UNDO_INDEX_KEY=index.json`, blobs `consent/folder-undo/p-<id>` (`folderUndoPlan.ts:13-15,166-168`).
- Entry type `FolderUndoEntry` (`:23-47`): `id, at, state(pending|done), run, conv, ws:string (required), rootKey, op, rel, to?, preKey, preHash, postHash, mode, tmp, size, undoOf?`.
- Decoder `decodeIndex` (`:115-142`) is strict, as above. `ws` is required as a string (`:78`). Duplicate ids give `unreadable` (`:135`). Index type is `{v:1, entries}` and `encodeIndex` hardcodes `v:1` (`:49,144-146`).
- Writers: 8 `encodeIndex({ v: 1, ... })` call sites in `folderUndo.ts`: `appendLink` `:240`, `removeLink` `:268`, `doneLink` `:291`, `capsLink` `:314`, `resolveHeld` `:441`, `runPlan` marks `:974`, `removeWorkspaceFolderUndo` `:1096`, boot trim `:1131`; plus `readIndex`'s empty `{v:1}` (`:171`) and the boot trim's `kept` object (`:1125`). All go through `journalStep`, one FIFO queue (`:152-156`). A v2 writer must not downgrade: a rewrite of a v2 file as v1 would drop owner tags, and a v1 file that gains a grant entry must be written as v2. A cheap rule is to write v2 only when the entry list holds a grant entry, which keeps older builds working on workspace-only journals. That rule is a design choice for the designer (Q2).
- Blobs and GC: caps (`selectCaps`, `folderUndoPlan.ts:494-518`, 50 entries and 50 MiB), a 30-day trim (`selectTrim`, `:524-541`), the orphan-blob sweep (`selectSweep`, `:544-553`) after an hour. All are owner-agnostic pure functions over entries and need no change except where they read `ws`. They do not, so they are safe for grant entries. `selectSweep` and the caps keep working with nullable `ws`.
- Launch pass: `folderJournalAtBoot` (`folderUndo.ts:1111-1163`) trims, sweeps, then resolves pending roots only by iterating `listFolderBindings()`. Grant-root entries stay inert (D-23), matching the design. There is no code change there beyond type compatibility.
- Where `ws` is required: the `FolderUndoEntry` type (`:29`), the decoder (`:78`), the `journaledWriteHeld` candidate (`folderUndo.ts:507`), `runPlan` marks (`:966`) and undo entries (`:1027`), `removeWorkspaceFolderUndo` (`:1091`), `replyScope` (`:239`), `listFolderUndo` (`:658`), `precheckFolderUndo` (`:843`).
- Other `ws` readers: grep found only `folderUndo.ts` and `folderUndoPlan.ts` importing the codec (non-test). No other module reads the index.

### 2. resolveHeld, journaledWriteHeld, folderGrantWrite (CONFIRMED)

- `resolveHeld(rootKey, canon)`: described in premise 3 (`folderUndo.ts:388-460`). It has two callers, `journaledWriteHeld` (`:480`) and the launch pass `:1157`.
- `journaledWriteHeld(input, rootKey)` (`:477-554`): a model write, workspace roots only. `input.undo` is `keep | no-copy | off`; with `off` there is no entry (`:503`). It sets `ws: input.ws` and `rootKey` (`:507`). A grant path has no entry today.
- `folderGrantWrite({handle, rootKey, op, signal, holds})` (`:556-609`): no journal, no entry, no `resolveHeld`. It takes the root lock keyed by `input.rootKey` and checks `holds()` on entry and again right before the native call with no await in between (`:575,591`). It addresses by `{handle}`. It returns `{ok:true, entryId:null, settled:true}` (`:602`).
- Only caller: `folderclient.ts:507-509`. The client guard is `binding.undo !== 'off'` (`:475`) inside `writeTool`; the guard refuses any grant binding whose `undo` is not `off`.
- Gate side: `FOLDER_GRANT_JOURNAL_MODE = 'off'` (`folderApproval.ts:227`) and `folderGrantUndoMode(duration, mode)` (`:222-224`) return `off` for `once`, else the mode. The gate sets `undo: folderGrantUndoMode(entry.duration, FOLDER_GRANT_JOURNAL_MODE)` (`folderGate.ts:303-305`) and reads `folderJournalStatus()` only for root targets (`:290`). So a grant binding is always `off` now. Tests pin this: `folderTarget.test.ts:153-160`.
- Required changes: (1) set `FOLDER_GRANT_JOURNAL_MODE` from the journal status, or delete the constant and read `folderJournalStatus()` for grants (a `disabled` journal gives `off` as for roots, and a no-copy file gives `no-copy`); the `keep`/`no-copy` value needs the same `noCopy` logic as `folderGate.ts:305` (lines 268-277 compute `noCopy`). (2) relax `binding.undo !== 'off'` to "off, or the grant's duration is not once" (equivalently `binding.undo === 'off' || entry.duration !== 'once'`, so a Once binding that is not `off` stays refused). (3) fold the journaled path into `folderGrantWrite`: add the owner tag, `canon`-less `rootKey`, `ws:null`, the run's handle for `resolveHeld`, and the `holds()` double check before the native call. The journal link (`appendLink`) is awaited between the two `holds()` checks today there is no await, so the "no await between the last `holds()` and the native call" invariant must still hold after the entry is appended (append before the second `holds()`, not after).
- The result for the UI (`undo: { id, ws, run }` at `folderclient.ts:512-514`) is only set for root targets. `ToolStepUndo` is `{id, ws:string, run}` (`toolLoop.ts:164-166`), workspace-keyed. A grant step needs an owner-shaped undo ref (sub and grant id) or it stays unreachable until D2-1. D1-DESIGN says D1-3 is unreachable until D2-1 (point 8, Risks), so the surfaces can be left for D2-1 or D1-4. Q3.

### 3. folderUndoRun.svelte.ts and the undo UI (CONFIRMED)

- `start(ws, scope, from)` (`src/lib/Utility/folderUndoRun.svelte.ts:81-120`): `folderUndoBlocked(ws)` and the single `flight`; loads modules; `canon = consent.getFolderConsent(ws)`; if null shows `refusalLine('not-consented')`; `precheckFolderUndo(ws, canon, scope)`; on `choose` builds `panel` with the ticket; otherwise shows lines.
- `choose(choice)` (`:122-142`): `executeFolderUndo(open.ticket, choice)`, then clears the panel and `flight`.
- Callers: `ToolStepList.svelte:134,141` and `WorkspaceManager.svelte:467`, both workspace flows.
- `folderUndoBlocked(ws)` is true while a reply of that workspace runs, `conversation.workspaceId === ws` (`:45-51`). A grant-owned undo has no workspace, so what blocks it (the Q7 rule) is undefined. Q4 below.
- `folderUndoUi.ts` (exports listed at `:13-164`) has no availability logic. The availability rule exists only in D1-DESIGN sec. 11 and is new code. Natural home: `folderGrants.ts` (a function over `listFolderGrants()`), plus a journal query for the grant's entries.
- `openUndoRun(subject, grantId)`: `folderGrants.ts:341-343`. Gated by `gatedCall` (platform, seal, assistant accepts work, page reset). Returns `FolderResult<FolderRunOpened>` with `{run, handles:[{grant, handle, rights}], refused:[{grant, code}]}` (`:47-53`). The caller must close the run with `closeFolderRun(run)` even when every grant is refused (`:329`). The undo-open must answer from `handles[0].handle` or `refused[0].code`, and a refusal shows Undo unavailable.
- Design intent (sec. 11): `start()` opens `openUndoRun` before `precheckFolderUndo`, `choose()` opens a fresh one for `executeFolderUndo`, each closed in `finally`. `folderUndo.ts` never imports `openUndoRun` (a source-scan test for that is likely, like the `undo` source scan G2-E3 in the 2284 handoff).
- A ticket must carry the grant id, never a handle: the pre-check run is closed before the user answers the panel, so `TicketState` needs `{owner, grantId}`, not an address.

### 4. folderGrants.ts helpers (CONFIRMED)

- Live grants by subject and root key: no helper exists. `listFolderGrants()` returns `FolderGrantView[]` with `{id, subject, label, canon, rights, duration, state, at}` (`:29-38,305-310`). `state` is a free string on the TS side (`:36`, validated only as `string` at `:119`). The Rust enum is `ok | root-missing | identity-changed | unverifiable | protected | unchecked` (`src-tauri/src/folder_fs/grants.rs:248-260`); serde is kebab-case. Availability = `state === 'ok' || 'unchecked'` and `duration` any.
- Root key: `folderRootKey(canon)` is in `folderUndo.ts:324-327` (async sha256 of `folderRootFold(canon)`, imports `folderConsent` lazily). `folderGrants.ts` must not import `folderConsent` (`:21-22`), and it is imported by `folderConsent`. The availability helper therefore lives in `folderUndo.ts`, or a new module that imports both, not in `folderGrants.ts`.
- Subject delete step: `registerFolderGrantsDeleteStep` (`:501-526`), key `grants`, order 100, `remove(id)` calls `revokeFolderGrantsOfSubject` and never throws. A subject-journal-drop either extends this `remove` (it already never throws and runs after the native revoke) or is a new step. `AssistantDeleteStep.remove` throwing stops the whole delete (`assistantDeleteSteps.ts:15`), so the journal drop must never reject, like `removeWorkspaceFolderUndo` (`folderUndo.ts:1083-1102`). Utility-task subjects have no delete step; their grants are page-lived (`folderGrants.ts:424`), and their journal entries (if Session/Remember writes journaled for a utility-task subject) are removed only by the clears or the 30-day trim. Q5.
- `reconcileFolderGrantsAtBoot` revokes grants of absent assistants (`:427-472`) but does not drop their journal entries. With this change a boot-reconcile-revoked subject's grant-owned entries are inert (no live grant, so Undo unavailable) until trim. Acceptable, name it a limitation.

### 5. toolAudit.ts (CONFIRMED)

- Storage: `TOOL_AUDIT_KEY = 'consent/tool-audit.json'` (`toolAudit.ts:20`), file `{v:1, entries}`. The only writer is `writeGuarded(store, build)` (`:506-522`), used by `flushStep` (`:536`) and `clearAudit` (`:696`). It retries version conflicts up to 3 times and returns `unreadable` for a file that is not a v1 file (`decodeEntries`, `:382-393`, which checks `v === 1`).
- A newer or unreadable file puts the module in `unwritable` and shows a notice once (`markUnwritable`, `:500-503`); `clearAudit` returns false then (`:689-709`).
- Existing clear: `clearAudit()` empties the whole log (`:689`). There is no filter-clear. A new `clearGrantAudit()` (an exported chain step like `clearAudit`) is needed: `writeGuarded(store, (stored) => stored.filter(keep))`, where keep retains non-record elements (`StoredElement` is `unknown` and kept as parsed, `:379,425-426`) and every element that is not a grant entry, and must also drop this page's pending grant entries from `pending` (`:451`). Grant entry predicate: `isRecord(e) && typeof e.sub === 'string'`. The grant fields are written only on grant entries (`AUDIT_GRANT_KEYS`, `:100`; `sub` is `a:<id>`, `u:<id>` or `invalid`, `:57-61`), so `typeof sub === 'string'` also matches `invalid`.
- `AUDIT_ENTRY_KEYS` (`:774`) already includes the grant keys (done in D1-3a, `FIELD_KEYS` at `:102`). The design's "AUDIT_ENTRY_KEYS test updated in D1-3" is already done by 3a, so no change.
- Return value: a boolean like `clearAudit`; plus a "removed" count or boolean for the `.bin` `removed` flag (read from the file before the write, see Q6). A flush in flight when the clear runs is serialized by `runStep` (`:482-486`), so the clear sees a consistent file.
- The `appendAudit` writers for grant entries (D2-1) can race the clear; the seal prevents new grant runs at that point (`sealFolderGrants` is set by the folder clear before the history clear), so the clear after the folder clear is ordered correctly.

### 6. deviceConsentClear.ts and the `.rtb` sequence (CONFIRMED)

- `.bin` import. `clearDeviceConsentForImport(clears = DEFAULT_IMPORT_CLEARS)` (`:46-60`) runs steps in order, each awaited, never rejects, never stops on failure (a failure is recorded as `{state:'failed', detail, release}`; a throw becomes a failed store with a no-op release, `:54-57`). Store names: `ConsentStore = 'tool-approvals' | 'program-approvals' | 'folder-links' | 'script-approvals'` (`:20`). Step result type is `KeptSealedClear` (`{ok:true, release, removed, kept?} | {ok:false, detail, release}`, `toolGrants.ts:429-431`).
- `removed` is read from the byte store BEFORE the write, never from memo (`toolGrants.ts:443-445,459-466`; folder clear `folderConsent.ts:518-521,536-545`); a store this page could not read counts as removed. A new grant-history step must do the same: `removed = (index unreadable|newer ? ... ) || has grant-owned journal entries || has grant audit entries`.
- Seals: `settleDeviceConsent(clear, outcome)` (`:93-156`) releases per the outcome table and uses the store names via `nameOf` (`:72-83`, a `switch` over `ConsentStore`, exhaustive, so a new store forces a compile error until added). Notices: `notClearedPage/Boot(items)`, `clearedNotImported(items)`, `offUntilRestart`. A `failed` store appears in the "couldn't be removed" notice; a `cleared` store with `removed` appears in `clearedNotImported` on refused/cancelled outcomes (`:99,118-122`).
- A grant-history clear has no seal of its own today. The journal and audit have no seal (`appendLink`/`flushStep` do not consult one). Ordering is protected by the folder clear (`sealFolderGrants()`, `folderConsent.ts:528`), which sits before it and keeps grant runs from minting. So `release` for the new step is a no-op unless the designer adds a seal (Q7: keep it a no-op; an in-flight grant write that landed an entry after the clear is the only race, and handles are already revoked).
- Locale key family: `language.binImportConsent` at `src/lang/en.ts:5571-5583`: `toolApprovals`, `programApprovals`, `folderLinks`, `scriptApprovals` (store names) plus `notClearedPage`, `notClearedBoot`, `clearedNotImported`, `offUntilRestart`. A new store name key goes in this family. Existing English: "Workspace folder links". A new key such as `grantHistory` (copy to be ruled under ui-copy) in all 8 locale files (`cn de en es ja ko vi zh-Hant`; the count shows 4 keys of this family per file).
- `offUntilRestart` copy says "Saved approvals and folder links are off until you restart" (`en.ts:5582`); grant history is not an approval, so the copy stays accurate; no change.
- `.rtb` restore. Two parallel paths with the same shape: page `installRtbRestore` (`rtbRestoreInstall.ts:339-380`) and start-up `runRtbBootRestore` (`rtbBootRestore.ts:345-380`, inside `beforeFirstWrite`). Order: schedules, tool grants, stdio, folder, scripts, then plugin clear and staging, then the commit. Each failure stops with `keptStop('nothing-replaced', <cause>, language.<text>(detail))` on the page and sets `grantsText` and returns false on boot. Each clear has: a dep in `RtbInstallDeps`/`RtbBootDeps` (`rtbRestoreInstall.ts:94-103`, `rtbBootRestore.ts:80-89`), its `real*Deps` entry (`rtbRestoreInstall.ts:116-120`, `rtbBootRestore.ts:156-160`), a seal variable released in the `finally` (`rtbRestoreInstall.ts:425-432`, `rtbBootRestore.ts:477-500`), a cause in `RtbInstallCause` (`rtbRestoreInstall.ts:58-69`), and a failure text in `en.ts` (`restoreFolderClearFailed` at `:5606`, which also names "linked folders may need to be chosen again"; scripts at `:5607`; schedules at `:5608`). The new step goes immediately after `clearFolderConsent` and before `clearScriptApprovals`, per MC-13425 ("after the folder clear"). Its dep default is the new history clear in its default (non-keep-sealed) form.
- `rtbRestoreInstall.ts` header comment (`:48-54`) states the order and must be updated; it names "the folder links and then the script approvals".
- The restore-point path (`storeRestore.ts`) keeps consent by D-19; D1-DESIGN sec. 9 says own restore points keep the journal and grants. No change there. The settings-only `.rtb` touches no clears.
- Schedule clear placement in the `.bin` path: before, and independent (premise 1).

### 7. Test suites a new step must extend (CONFIRMED by grep; counts are file/line evidence)

Unit and `.bin` clear:
- `src/ts/drive/tests/deviceConsentClear.test.ts` (428 lines): `STORES` (`:57`), key map (`:50-55`), `clearOf`/`keepSealedCall` switches (`:102-147`), order and failure expectations (`:178-217`), U5b unreadable rows (`:274`), seal tables (`:360-425`). The largest extension. It also hosts the `removed` rows.
- `binImportConsentPage.test.ts` (665 lines): `ALL_NAMES` (`:193`), reset blocks (`:209-211`, `:542-544`), mocks with start/end events (`:161-164`).
- `binImportConsentBoot.test.ts` (542): same (`:153-156,174,189,207-209`).
- `binImportClearsConsentBeforeCommit.test.ts` (174): event-order mocks (`:140-143`).
- `backuplocalAssetExtensions.test.ts` (1657): reset block (`:562-564`).
- `storeImportBoot.svelte.test.ts` (639): consent files (`:261,278`). `storeRestore.svelte.test.ts` (1243): consent files (`:298,893`).
`.rtb`:
- `restoreScriptClearOrder.test.ts` (364), `restoreClearsScriptApprovals.test.ts` (235), `restoreClearsScheduleArms.test.ts` (357), `rtbBootRestore.test.ts` (640, deps at `:158`), `rtbRestoreSweepNode.svelte.test.ts` (628, deps at `:252,441`), `restoreKeepsFolderJournal.test.ts` (299; premise 5), `grantsNotExported.test.ts` (check that journal and audit stay out of the `.rtb`; already covers consent files).
Journal and undo:
- `folderUndoPlan.test.ts` (`:58-59` flips), `folderUndoJournal.test.ts` (519), `folderUndoChain.test.ts` (1022), `folderUndoEngine.test.ts` (409), `folderUndoExhaustive.test.ts` (410), `folderUndoHooks.test.ts` (158), `folderUndoRunImport.test.ts` (77, the import-restriction scan), `folderUndoDurable.test.ts` (90), `folderUndoUi.test.ts` (108), `bootstrap.folderJournal.test.ts`.
Gate/client:
- `folderTarget.test.ts:153-160` (pins `FOLDER_GRANT_JOURNAL_MODE === 'off'`), `toolGateFolderGrant.test.ts` (641), `mcpFolderClient.test.ts`.
UI (only if a surface changes): `ToolStepListUndo.svelte.test.ts` (522), `WorkspaceFolderUndo.svelte.test.ts`.
Locale: `localeParity`.
Existing "rig" names in the design: `folderUndoChain` rig, `folderUndoRun` rig, toolAudit rig, `folderWriteScenarios` rig (D1-DESIGN T11, T12a-g).

### 8. Blast radius and estimate

Source files (count by intended edit):
1. `src/ts/process/mcp/folder/folderUndoPlan.ts` (v2 types, decoder, encoder, owner-aware scope selectors; +90)
2. `src/ts/process/mcp/folder/folderUndo.ts` (owner on entries, 8 writer sites, resolveHeld grant branch, journaled `folderGrantWrite`, precheck/execute address threading, listing, subject drop, grant-history clear; +250-300)
3. `src/ts/process/mcp/folder/folderApproval.ts` (journal-mode constant; -5/+5)
4. `src/ts/process/mcp/folder/folderGate.ts` (journal status for grants; +10)
5. `src/ts/process/mcp/folderclient.ts` (guard relax, grant undo ref; +20)
6. `src/ts/process/mcp/folder/folderGrants.ts` (delete step extension; availability helper if placed here; +30-50)
7. `src/lib/Utility/folderUndoRun.svelte.ts` (open/close undo run in start/choose, grant owner arg; +50-70)
8. `src/ts/process/mcp/toolAudit.ts` (`clearGrantAudit`; +40)
9. `src/ts/drive/deviceConsentClear.ts` (store union, step, `nameOf`; +25)
10. `src/ts/drive/rtbRestoreInstall.ts` (dep, cause, seal, header; +25)
11. `src/ts/drive/rtbBootRestore.ts` (dep, seal, text; +25)
12. `src/ts/process/request/toolLoop.ts` (`ToolStepUndo` owner variant; +10, only if Q3 says yes)
13-14. UI surfaces `ToolStepList.svelte`, `WorkspaceManager.svelte` (only if Q3 says yes)
15-22. `src/lang/{en,cn,de,es,ja,ko,vi,zh-Hant}.ts` (2 keys each: a `binImportConsent` store-name key and a `.rtb` failure text; 16 lines)
Tools/docs: none. Rust: none (the native side shipped in D1-2/D1-3a; `folder_run_open` with `undo:true` exists, `folderGrants.ts:341-343`; the design's N21 tests are native and already merged).
Total: 15-18 files including 8 locale files; about +600-800 source lines; about +1000-1400 test lines, since the clear suites each need 2-6 rows and the undo engine suites need a grant rig.
Locale keys: 2 new keys x 8 = 16 lines (the translator writes the 7, MC-058). If the store name is the only new key (Q8), then 8 lines.

## LOAD-BEARING RISKS

- R1 Contract: index writers (8 sites). A v1-only writer that rewrites a file holding grant entries drops the owner tag, or writes `v:1` over `v:2`. Needs one `encode` that picks the version from the entries, plus a test per writer. M-mutant material: "writer hardcodes v:1".
- R2 Contract: `folderGrantWrite`'s no-await barrier. Appending a journal link adds an await between `holds()` and the native call unless ordered carefully (finding 2).
- R3 Security: `openUndoRun` mints handles that skip rights and the Once budget. The undo open must only happen from `folderUndoRun.svelte.ts`, never from the tool path (T12c), and never for a Once grant (no journal entry exists for it, but a Session entry whose grant became `once`... a grant's duration never changes, so none).
- R4 Resolution: `resolveHeld`'s `resolved` set is keyed by `rootKey`. A workspace pass and a grant pass on the same folder share the key. After one marks the root resolved, the other would skip (D-23 intends resolution per approved grant write, with the run's handle). Needs a decision: key the set by `rootKey` + owner, or let a grant write always re-resolve.
- R5 Ordering: the grant-history clear must run after the native revoke-all (`folderConsent` clear) so no grant can still be live; on the `.bin` path it is a separate step after `folder-links` (same ordered step set, MC-13420). A reordering would let a live grant write an entry after the clear.
- R6 MC-350: the clears can face an unreadable or newer journal index, and an unwritable or newer audit file. They must not write those (existing `unwritable` handling). See Q1/Q6.
- R7 Stale premise carried in the design: D1-DESIGN sec. 9 cites `rtbRestoreInstall.ts:306-370` and `rtbBootRestore.ts:177` for an earlier shape; current line numbers are above. A designer should not trust the design's line numbers.
- R8 Accepted limitation to keep: boot reconcile revokes absent subjects' grants without dropping their journal entries (finding 4).

## UNCERTAIN

- Whether native `folder_run_open({undo:true})` is exercised by a TS test today; only the wrapper exists (`folderGrants.ts:341`). The observation that settles it: run `src/ts/process/mcp/folder/tests/folderGrants.test.ts` or grep for `undo: true` expectations. Not needed for sizing.
- Whether `FolderBackend.checkRoot` accepts a `FolderAddress` (needed for resolveHeld's grant branch). Not read; `seeHash` and `hash` do (`folderUndo.ts:340`). Verify in `folderBackend.ts` before the plan.

## OPEN QUESTIONS (decision-critical; no design chosen)

- Q1 (design) v2 decoder: strict like v1 (an unknown entry key makes the whole index `unreadable`) or lenient for unknown members? The brief says "unknown members kept". Recommendation (labelled opinion): stay strict; MC-350 is satisfied by `unreadable` leaving bytes untouched, and leniency would let a rewrite silently drop an unknown member.
- Q2 (design) Version written: always v2 once the build ships, or v2 only when a grant entry exists. Always-v2 would make an older build see `newer` on workspace-only journals too (it disables the journal for them). MC-13423 says "bump to v2". Ask the maintainer or the designer to rule on workspace-only files. Opinion: write v2 only when a grant entry exists.
- Q3 (scope) Do the step-list and WorkspaceManager surfaces get a grant-owned Undo in D1-3c, or only the engine and `folderUndoRun` API (unreachable until D2-1, design Risk 8)? `ToolStepUndo` is `{id, ws, run}`.
- Q4 (product) What blocks a grant undo while a reply runs (the Q7 rule is `conversation.workspaceId === ws`; a grant has no workspace)? Options: block while any run of that subject is live, or no rule.
- Q5 (scope) Utility-task subjects: do their Session/Remember writes journal, and what drops their entries (no delete step)?
- Q6 (product) What `removed` reports and the failure text for the new clear when the journal index or the audit file is unreadable or newer (cannot be written, MC-350). Options: treat as `failed` (the `.rtb` restore stops and cannot proceed while that file stays unreadable), or report `kept` (the stdio precedent, `stdioApproval.ts` `kept`, notice `mcpStdioApprovalsNotCleared`). The `.rtb` failure-stop text for this step and its wording (`restoreGrantHistoryClearFailed`, a ui-copy item) are also unwritten. Suggested `removed` rule, matching the siblings: true when grant-owned journal entries or grant audit entries exist, or when either file could not be read.
- Q7 (design) A seal for the history clear, or none (no-op `release`)?
- Q8 (copy) The store-name wording in `binImportConsent` and whether `clearedNotImported`'s list ("These were already removed") reads correctly with it.

## Viable stage split (option, for the maintainer; MC-13422 already fixed D1-3c as one stage)

- 3c-i, journal and writes: items (a), (b), (c), subject delete step (e second half), grant audit predicate. About 9 source files, +350 source, +600 test. Critical contracts (format, durability). Opus Gate 1 and 2.
- 3c-ii, undo run and clears: (d), (e) audit clear, (f), locale keys. About 11 source files incl. locales, +300 source, +600 test. The clears and `folderUndoRun` need 3c-i only for the `FolderUndoEntry` owner type.
Single PR is feasible; the line counts fit the MC-13422 "three stages" budget only if Q3 stays out.

## Scratch artifacts

None. Only this file was written, outside the repository.
