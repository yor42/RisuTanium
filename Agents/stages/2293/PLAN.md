STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# D1-3c (#2293) plan, revision 0: assistant folder grant undo journal, undo-run API and grant-history clears (Tier 2, critical: persisted format + security)

Designer plan, 2026-12-19. Base: worktree `C:/Projects/RisuAI/.claude/worktrees/d13c`, HEAD `f220055ca` (origin/main), clean except the untracked `Agents/mc/d13c.md`. Inputs: sizing packet `%TEMP%/risu-b715/d13c/sizing.md`, D1-DESIGN sec. 9/11/12 + T12/M47-M50 rows, `Agents/mc/d13.md` (MC-13420..13425), `Agents/mc/d13c.md` (MC-13510..13514, binding), both stage handoffs (2284, 2292), `docs/workflow/ui-copy.md` + ui-copy skill. Source reopened as listed under Premises. Nothing run; no repository write.

## Summary

- One PR, ordered stages S1-S10. Journal index gains v2 (owner tag `{kind:'grant', sub}`, `ws: null`); one encoder picks v1/v2 from the entries, so a workspace-only journal stays v1 (MC-13510).
- `folderGrantWrite` keeps its export and folds into one private write core shared with `journaledWrite`; the last `holds()` check moves after the journal append, with no await before the native call (R2).
- Undo engine gets an owner (workspace id or grant subject) and an address (`canon` or `{handle}`). New grant entry points `precheckGrantFolderUndo` / `executeGrantFolderUndo`. The ticket stores the grant id, never a handle.
- `folderUndoRun.svelte.ts` gains `startGrant`, which opens and closes one undo run per pre-check and per execution. MC-13512 is met through a run-probe seam in `folderGrants.ts` that D2-1 fills. It is fail-closed by default.
- New `folderGrantHistory.ts` adds a clear that removes grant-owned journal entries with their blobs and grant audit entries. It runs as the `.bin` step after `folder-links` and as the `.rtb` page and boot step right after the folder clear. An unreadable or newer file makes the clear fail (MC-13513).
- A latent multi-root bug in `stepScope` extras gets fixed, because a grant run can hold several folders.
- Open: O1 (the existing `restoreScriptsClearFailed` text becomes inaccurate) blocks only the locale stage.

## Requirements and scope

In scope (MC-13511 cut line: engine + undo-run API + availability):
1. Journal index v2 codec, strict, read forward from v1 (MC-13423, MC-13510).
2. Session and Remember grant writes are journaled with the real journal mode. Once stays `off`. The client guard is relaxed for non-Once grants only (2292 handoff).
3. `resolveHeld` grant branch, run with the write's own handle (D-23, design sec. 11).
4. Undo engine owner and address threading, plus grant entry points. The ticket carries `{owner, grantId}`.
5. Availability: a live grant of the subject whose `folderRootKey(canon)` equals the entry's `rootKey`, state `ok` or `unchecked`, any duration (D-25).
6. `folderUndoRun`: a grant start and choose that open and close `openUndoRun`. The MC-13512 seam with its default.
7. The subject delete step drops the subject's grant-owned entries and never rejects.
8. `clearGrantAudit` and the combined grant-history clear: the `.bin` step (MC-13420/13424) and the `.rtb` page and boot steps (MC-13425), with MC-13513 failure semantics.
9. Locale: 2 new keys in 8 locales (translator writes 7, MC-058), plus O1.

Out (cut line): step-list, WorkspaceManager and folder-manager Undo for grant writes. `ToolStepUndo` stays `{id, ws, run}`. A grant listing (`listFolderUndo`-like) and `replyUndoAvailable` for grants go to D2-1/D1-4. The open-runs registry is D2-1 (MC-13501). No native change. Utility-task entries get no delete step (MC-13514). The launch pass stays binding-only (D-23).

## Changed contracts (each with the failure it guards)

- C1 Persisted format: `consent/folder-undo/index.json` is v1, or v2 when a grant entry is held. Guards two failures. (a) A rewrite that drops owner tags or writes `v:1` over grant entries would make grant entries undoable as workspace entries or lose them. (b) An always-v2 writer would turn Undo off for every folder on an older build.
- C2 Durability and commit order: grant write order becomes lock → `holds()` → resolve → hash check → append entry → `signal` → `holds()` → native call. Guards against a native write after the barrier stopped holding (seal or delete), and against an entry left behind for a write that never ran.
- C3 Security: undo-mode handles are opened only in `folderUndoRun.svelte.ts`, once per pre-check and once per execution, each closed in `finally`. The engine never stores a handle. Guards against a leaked right-free handle, and against reuse of a closed or foreign run.
- C4 Persisted GC and clear: the grant-history clear (journal entries + blobs + grant audit entries) runs in the `.bin` and `.rtb` clear sequences after the folder clear. A failure follows MC-13513. Guards against grant history surviving a profile replacement (MC-13420/13425), and against an MC-350 violation when a file is unreadable or newer.

## Approach and stages (one PR; order matters)

### S1 `folderUndoPlan.ts`: v2 codec and owner-aware selectors

- Types (`:23-49`): `FolderUndoOwner = { kind: 'grant', sub: GrantSubject }` (type-only import from `folderGrants`). `FolderUndoEntry` = the current base keys plus a union: `{ ws: string, owner?: undefined } | { ws: null, owner: FolderUndoOwner }`. The compiler then enforces "ws null ⇔ owner present". `FolderUndoIndex = { v: 1 | 2, entries }`.
- Decoder (decision Q1: **strict**). `v > 2` → `newer`. `v === 1` keeps today's checks exactly: an `owner` key or a null `ws` is `unreadable`. `v === 2` is the same top-level check (exactly 2 keys). Entries accept `owner` in addition to `ENTRY_KEYS`. `owner` must be a record with exactly `{kind:'grant', sub}`, and `sub` exactly `{kind:'assistant'|'utility-task', id: non-empty string}`. `owner` present requires `ws === null`; `owner` absent requires `ws` to be a string. Any other shape makes the whole index `unreadable`. A v2 file with zero grant entries decodes `ok`.
  - Justification: MC-350 is met by `unreadable` leaving the bytes untouched (`folderUndo.ts:22`). A lenient decoder would let a later rewrite silently drop a member this build does not know.
- Encoder (decision R1): `encodeIndex(entries: readonly FolderUndoEntry[])` writes `v: 2` iff some entry has `owner`, else `v: 1`. The signature change makes every `encodeIndex({ v: 1, ... })` call site a compile error, so no writer can keep a hardcoded version. The 8 sites are `folderUndo.ts:240,268,291,314,441,974,1096,1131`; `:1125`'s `kept` object stays an index for `selectCaps`. A journal whose last grant entry leaves is written back as v1. That is lossless, since a v1 entry and a v2 workspace entry have the same keys, and it is MC-13510's rule.
- Owner helper: `ownsEntry(entry, owner: string | FolderUndoOwner)`. A string means a workspace id and matches `entry.owner === undefined && entry.ws === owner`. A grant owner matches `entry.owner` with the same `sub.kind` and `sub.id`.
- `replyScope(entries, owner, rootKey, run)` (`:233-244`): replace `entry.ws === ws` with `ownsEntry`. Existing string callers and tests stay valid.
- `stepScope` extras (`:259-266`): add `newer.rootKey === entry.rootKey`.
  - Latent defect: a run holding two grants can touch the same `rel` in two folders. Today another folder's entry is listed in `undoOf`, and `liveEffects` (`:207-224`, keyed `path\0id`) then marks that entry reversed.

### S2 `folderUndo.ts`: one write core, journaled grant writes, resolveHeld grant branch

- Decision R2: **fold**. A private `writeHeld(spec, rootKey)` replaces the body of `journaledWriteHeld` (`:477-554`). `spec` = `{ at: string | {handle}, resolveAt, owner, holds: (() => boolean) | null, conv, run, op, undo, signal }`.
  - `journaledWrite(input)` (`:472`) passes `at = canon`, owner = `ws`, `holds = null`. Its call order and wire calls stay exactly today's (compatibility guard T5).
  - `folderGrantWrite(input)` (`:571`) keeps its export. Its input gains `undo`, `run`, `conv`, `sub`. It takes the same lock on `input.rootKey`.
  - Order for a grant: `holds()` on entering the lock → `resolveHeld` (grant) → `seeHash({handle})` and compare → image check (`keep`) → `appendLink` (with `capsLink`) → `signal` check (remove entry, `stopped`) → **last `holds()`**, which on failure runs `removeLink` and returns `grant-expired` → native call.
  - Nothing is awaited between the last `holds()` and the `backend.write/delete/move` call expression.
  - The entry is `{ ..., ws: null, owner: {kind:'grant', sub}, rootKey: input.rootKey }`. Settle, remove and `unknown` handling is shared, so a grant `unknown` result returns its `entryId` and stays pending and in flight.
  - Why fold: the hash, image, append, settle and remove logic is about 60 lines that a second journaled path would duplicate. The shared tail is already proven by the journal suites.
- `resolveHeld(rootKey, at)` (`:388-460`), where `at = {kind:'root', canon} | {kind:'grant', handle, holds}`.
  - Grant: `holds()` replaces the `listFolderBindings()` check (`:397-400`). `checkRoot`, `seeHash` and `removeTemp` use `{handle}`.
  - The abort-code list (`:415`) gains `grant-expired`, `bad-handle`, `no-right`, `identity-changed`. Without these, a grant code maps to `blocked`, and the verdict would wrongly promote the entry to `done`. Root codes are unchanged.
  - Decision R4: **keep the `resolved` set keyed by `rootKey`**. Resolution is physical: the verdict depends only on the folder's observed files, `rootKey` is the folded canon, and the snapshot filter (`:404`) is owner-agnostic. Whichever pass resolves a root first resolves every previous-launch pending entry there. This launch's entries are protected by `inFlight`.
- Launch pass (`:1146-1159`): unchanged (`{kind:'root'}`).

### S3 `folderApproval.ts`, `folderGate.ts`, `folderclient.ts`: switch journaling on

- `folderApproval.ts:226-227`: delete `FOLDER_GRANT_JOURNAL_MODE`. `folderGrantUndoMode` stays (Once → `off`).
- `folderGate.ts:289-305`: read `folderJournalStatus()` for both target kinds. A grant gets `folderGrantUndoMode(entry.duration, status === 'disabled' ? 'off' : noCopy ? 'no-copy' : 'keep')`. Update the comment at `:289`.
- `folderclient.ts:475`: refuse when `binding.undo !== 'off' && entry.duration === 'once'` (`ToolLoopGrantEntry.duration`, `toolLoop.ts:130`). Every other check stays.
- `folderclient.ts:509`: pass `undo: binding.undo`, `run`, `conv: toolLoop.conversation?.key ?? null`, `sub: entry.sub` to `folderGrantWrite`.
- The success tag stays root-only (`:512-514`, MC-13511). Update the doc comment `:456-462`.

### S4 `folderUndo.ts`: owner and address through the undo engine

- `TicketState` (`:105-113`): `{ owner: string | {kind:'grant', sub, grantId}, at: string | null, rootKey, scope, entries, observed, used }`. For a grant `at` is `null`: no canon and no handle are kept.
- `PlanContext` (`:924-932`): `owner`, `at: string | {handle}`, `holds`, `grantId`.
  - `observePaths`, `runAction` and the `readMany`/`write`/`delete` calls (`:747-774,1001,1038-1042`) take `at`.
  - `runPlan` marks (`:965-968`) and `runAction` entries (`:1026-1031`) carry `ws`/`owner` from the owner.
  - For a grant, `runAction` checks `holds()` right before its native call. On failure it removes its entry and stops `failed/blocked`. Marks are skipped when `holds()` is false.
  - `auditRestored` (`:1056-1078`) takes the owner. A grant passes `folderGrant: {subject: sub, grant: grantId, rights: null, duration: null}`, so the entry carries `sub` and `ws: null` and the history clear can find it.
- `checkConsent` (`:735-744`): a grant uses `holds()`, then `checkRoot({handle})`. The codes `not-consented|grant-expired|bad-handle|no-right|identity-changed` map to refusal `not-consented`; other codes map to `root-missing`. `observePaths` refuses on the same grant codes.
- New exports, sharing a private `precheckAt` and `executeAt` with today's functions:
  - `precheckGrantFolderUndo(at: {sub, grant, handle, rootKey, holds}, scope)`. `visible` and `replyScope` use `ownsEntry(…, {kind:'grant', sub})` and `at.rootKey`.
  - `executeGrantFolderUndo(ticket, choice, at: {sub, grant, handle, holds})` refuses `not-consented` unless the ticket is a grant ticket with the same `sub` and `grantId === at.grant`.
  - `precheckFolderUndo(ws, canon, scope)` and `executeFolderUndo(ticket, choice)` keep their signatures. `executeFolderUndo` on a grant ticket refuses `not-consented` and drops the ticket.
- Availability (decision: lives in `folderUndo.ts`, because `folderGrants.ts` must not import `folderConsent`, `:21-22`, and `folderRootKey` imports it lazily, `:324-327`): `findFolderUndoGrant(sub, rootKey): Promise<string | null>`.
  - Lazy `listFolderGrants()`. Returns the first grant with the same subject, state `ok` or `unchecked`, and `await folderRootKey(canon) === rootKey`. A failed list answers `null`.
  - `folderUndo.ts` never names `openUndoRun`; the existing U1(a) scan already enforces this.
- `removeGrantFolderUndo(sub): Promise<void>`: a copy of `removeWorkspaceFolderUndo` (`:1083-1102`) with `ownsEntry(entry, {kind:'grant', sub})`. Never rejects.
- `clearGrantFolderUndo(): Promise<{ok:true, removed:boolean} | {ok:false, detail}>`: one `journalStep`. `readIndex` disabled → `ok:false` with `folder undo index: unreadable or newer`, no write. No grant entries → `ok:true, removed:false` with **no write**. Otherwise it writes the rest (back to v1 when none remain), then deletes the removed blobs; pinned and in-flight entries are included. A throw → `ok:false` with its message.

### S5 `folderGrants.ts`: run-probe seam and delete step

- MC-13512 seam: `setFolderGrantRunProbe(probe: ((subject: GrantSubject) => boolean) | null)` and `folderGrantSubjectRunning(subject): boolean`, which returns `true` while no probe is set.
  - **Default fail-closed**: a page that cannot tell whether the subject has a live run treats it as running, so a grant undo waits. D2-1 registers the registry's probe; carry this to the D2-1 handoff as an acceptance row.
  - `resetFolderGrantsForTests` clears the probe.
  - The names avoid `undo:`/`undo =` tokens so U1(c) (`folderUndoRunImport.test.ts:65-76`) still holds.
- Delete step `remove` (`:510-524`): after the revoke `try`, and outside the `grantsAvailable()` early return, `await (await import('./folderUndo')).removeGrantFolderUndo({kind:'assistant', id})` in its own `try`. It never throws; the revoke runs first, so no live grant can append afterwards.

### S6 `folderUndoRun.svelte.ts` (and a one-line `FolderUndoPanel.svelte` change)

- Modules: add a lazy `folderGrants` import to `loadFolderUndoModules` (`:22-39`).
- `folderGrantUndoBlocked(sub)`: `modules === null || grants.folderGrantSubjectRunning(sub)`.
- `FolderUndoPanel` (`:59-65`) gains `owner: {kind:'workspace', ws} | {kind:'grant', sub, grantId}`; `ws` becomes `string | null`. New `folderUndoPanelBlocked(panel)`. `FolderUndoPanel.svelte:15` calls it instead of `folderUndoBlocked(open.ws)`. This is a no-op for workspace panels and adds no grant UI surface.
- `startGrant(sub, rootKey, scope, from)`:
  1. Run the blocked and flight checks as in `start`, then `findFolderUndoGrant`. `null` shows `refusalLine('not-consented')`.
  2. `openUndoRun(sub, grantId)`. A failure, or no handle for `grantId`, shows the same refusal line.
  3. `precheckGrantFolderUndo`, with `holds = () => grants.folderGrantSubjectHolds(sub)`.
  4. `closeFolderRun(run)` in `finally`, awaited, failures logged; this applies whenever the open succeeded, including when every grant was refused.
  5. On `choose`, the panel gets the grant owner.
- `choose` on a grant panel: run the blocked check by `sub`, open a fresh `openUndoRun(sub, grantId)`, call `executeGrantFolderUndo`, and close in `finally`. A refused open calls `cancelFolderUndo(ticket)` and shows the refusal line.
- `start(ws, …)` is unchanged.

### S7 `toolAudit.ts`: `clearGrantAudit`

- `clearGrantAudit(): Promise<{ok:true, removed:boolean} | {ok:false, detail}>`. It first awaits `Promise.all([...inflight])`, so entries still resolving their server name join, then does one `runStep`:
  - `mode === 'unwritable'` → `ok:false` (`tool audit: unreadable or newer`).
  - `readFresh` `unreadable` → `markUnwritable()`, then `ok:false`, with the bytes kept.
  - The grant predicate is `isRecord(e) && typeof e.sub === 'string'` (`:57-61,100`).
  - `removed` = the fresh read holds grant elements, or `pending` holds grant entries.
  - If neither, no write (`ok:true, removed:false`). Otherwise `writeGuarded(store, (stored) => stored.filter(not grant))`; non-record elements are kept. `'unreadable'` → `ok:false`. Then `pending` is filtered the same way.

### S8 new `src/ts/process/mcp/folder/folderGrantHistory.ts`

- `clearGrantHistoryForRestore()` returns `ToolGrantsClear`; with `{onFailure:'keep-sealed'}` it returns `KeptSealedClear` (overloads as in `toolGrants.ts:447-449`).
- It runs `clearGrantFolderUndo` and then `clearGrantAudit`, **both always attempted**. Either failure gives `ok:false` with the details joined by `; `. Otherwise `removed = journal.removed || audit.removed`. It never rejects.
- Decision Q7: **no seal; `release` is a no-op.** Grant entries come only from grant writes and grant undo runs. The preceding folder clear's `sealFolderGrants()` (`folderConsent.ts:528`) makes `holds()` false. Because S2 and S4 check `holds()` after the append and before the native call, any entry appended after this clear is removed by its own writer. A write already past its last check had appended before the clear, so its later `doneLink` on a missing id is a no-op (`folderUndo.ts:287-289`).

### S9 `.bin` and `.rtb` sequences

- `deviceConsentClear.ts`:
  - `ConsentStore` (`:20`) gains `'grant-history'`.
  - `DEFAULT_IMPORT_CLEARS` (`:35-40`) inserts `{store:'grant-history', clear: () => clearGrantHistoryForRestore({onFailure:'keep-sealed'})}` between `folder-links` and `script-approvals`.
  - `nameOf` (`:72-83`, exhaustive switch) gets the `grantHistory` case. Update the header comment ("four stores").
- `rtbRestoreInstall.ts`:
  - Dep `clearGrantHistory(): Promise<ToolGrantsClear>` (`:94-103`) and its real entry (`:116-120`).
  - Cause `'grant-history-unwritable'` (`:58-69`).
  - The step goes right after `folderSeal = folder.release` (`:371`). On failure: `keptStop('nothing-replaced', 'grant-history-unwritable', language.restoreGrantHistoryClearFailed(detail))`.
  - Store `historySeal` and release it with the others on `stopped` (`:426-431`). Update the header (`:51-54`).
- `rtbBootRestore.ts`: the same dep (`:80-89`, `:156-160`), the step after `:373` setting `grantsText`, and the seal released with the others (`:477-500`).

### S10 Locales

- `en.ts` `binImportConsent` (`:5571-5583`): `grantHistory: "Assistant folder undo and log history"`.
- `en.ts` after `:5606`: `restoreGrantHistoryClearFailed: (detail: string) => \`The backup was not restored. The undo and log history of assistant folders could not be cleared (${detail}), and a restore must clear it first so that changes made through the old folder access can't be undone after the restore. The saved "always allow" approvals for workspace tools and workspace server programs were already cleared, and so were the folder links of your workspaces and the folder access of assistants, so folders may need to be chosen again. Nothing else in your current data was changed. You can try again.\``
- The copy follows the sibling restore texts' detail level: a critical restore string, so the risk-proportionality exception applies. The translator writes the 7 non-English locales. `localeParity` must pass. See O1 and O2.

## Expected files

- Source: `src/ts/process/mcp/folder/{folderUndoPlan,folderUndo,folderApproval,folderGate,folderGrants}.ts`, new `folderGrantHistory.ts`; `src/ts/process/mcp/{folderclient,toolAudit}.ts`; `src/lib/Utility/folderUndoRun.svelte.ts`, `src/lib/Utility/FolderUndoPanel.svelte` (one line); `src/ts/drive/{deviceConsentClear,rtbRestoreInstall,rtbBootRestore}.ts`; `src/lang/{en,cn,de,es,ja,ko,vi,zh-Hant}.ts`. That is 20 files, about +650 source lines.
- Tests:
  - New: `folder/tests/folderUndoGrant.test.ts`, `src/lib/Utility/tests/folderUndoRunGrant.svelte.test.ts`, `src/ts/drive/tests/grantHistoryClear.test.ts`.
  - Amended: `folderUndoPlan.test.ts`, `folderTarget.test.ts`, `folderUndoRig.ts` (`putIndex`/`readIndexOf` to the new `encodeIndex`), `toolGateFolderGrant.test.ts`, `folderUndoJournal.test.ts`, `toolAuditStore.test.ts`, `deviceConsentClear.test.ts`, `binImportConsentPage.test.ts`, `binImportConsentBoot.test.ts`, `binImportClearsConsentBeforeCommit.test.ts`, `backuplocalAssetExtensions.test.ts` (reset block), `restoreKeepsFolderJournal.test.ts`, `restoreScriptClearOrder.test.ts`, `restoreClearsScriptApprovals.test.ts`, `restoreClearsScheduleArms.test.ts`, `rtbBootRestore.test.ts`, `rtbRestoreSweepNode.svelte.test.ts`, `assistantDeleteGrants.svelte.test.ts`.
  - Every suite that builds full `RtbInstallDeps`/`RtbBootDeps` or mocks the four clear modules gains the new dep or mock (sizing sec. 7).

## Invariants and compatibility

- I1 MC-350: an index or audit file that is unreadable or newer is never written, trimmed, swept or cleared. The history clear then fails (MC-13513) and leaves the bytes equal.
- I2 No downgrade: a file holding a grant entry is never written as v1, and an owner tag never leaves a surviving entry. A file without grant entries is written as v1 (MC-13510); an older build keeps workspace Undo, and reads a v2 file as `newer` and leaves it untouched (`folderUndoPlan.ts:125`, `folderUndo.ts:174`).
- I3 Grant entries are invisible to every workspace path: listing (`:658`), `replyUndoAvailable` (`:718`), precheck `visible` (`:843`) and `removeWorkspaceFolderUndo` (`:1091`) all compare `ws`, which is `null` on grant entries.
- I4 Workspace write, undo and resolve order and wire calls are unchanged (T5).
- I5 No await between a grant's last `holds()` and its native call, for writes and for undo actions.
- I6 Only `folderUndoRun.svelte.ts` names `openUndoRun` (U1). Each opened undo run is closed in `finally`. Tickets hold no handle.
- I7 Order: `.bin` steps are tool → stdio → folder-links → **grant-history** → scripts. `.rtb` (page and boot) runs schedules → tool → stdio → folder → **grant-history** → scripts, each stopping on failure. The clear never sits inside `commitStore2Import` (T18).
- I8 Once grants: never journaled; the client refuses a Once binding whose undo is not `off`.
- I9 MC-175/223: nothing in `.bin`/`.rtb` formats changes. Journal and audit stay out of `.rtb` (`grantsNotExported.test.ts` unchanged). A restore point keeps the journal (D-19).

## Acceptance scenarios

- A1 A Session or Remember grant write with an `ok` journal leaves one done v2 entry `{owner:{kind:'grant',sub}, ws:null}` with a blob for replace/delete/move. A Once write leaves none.
- A2 A workspace-only journal stays v1 through every writer. A grant entry turns the file v2. Removing the last grant entry returns it to v1.
- A3 A grant write resolves an earlier launch's pending entry at its root with its own handle and no binding. A grant-expired handle leaves the entry pending.
- A4 A seal or delete that lands during the journal append stops the native write and leaves no entry.
- A5 Grant undo of a step or a reply restores through an undo handle. The run is opened and closed twice when a conflict panel is answered. The tool-loop handle is never used. A mismatched grant id is refused.
- A6 Availability holds for a live grant of the same subject and folder, in state `ok` or `unchecked`, of any duration. It is lost after a revoke or on another subject.
- A7 A grant undo waits while the subject's run probe says running, and while no probe is registered.
- A8 Deleting an assistant drops its grant entries and blobs, keeps other subjects' and workspace entries, and never rejects.
- A9 A `.bin` import removes grant entries, blobs and grant audit entries, and keeps workspace history. Its `removed` flag is read fresh. An unreadable or newer journal or audit file lists the store under "couldn't be removed".
- A10 A `.rtb` restore (page and boot) clears grant history right after the folder clear. A failure stops it with nothing replaced and with the new text.

## Required tests

All rows DESIGNED, NOT DEMONSTRATED. Base for every reproducer: `f220055ca`, with the base source in a scratch copy and the new tests applied. "NEW" means the row targets an export that is absent on base; a missing export is not a reproducer, so its evidence is the listed mutants.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | `decodeIndex` v2: grant entry ok; v1+owner, v2 owner+ws string, v2 ws null without owner, bad sub kind, extra owner key, unknown entry key → unreadable; v:3 → newer (replaces `folderUndoPlan.test.ts:58-59`) | reproducer | `{kind:'newer'}` instead of ok for the v2 rows | bytes from S1 `encodeIndex` |
| T2 | `encodeIndex` picks v from entries (grant last or first; none → 1); round trip keeps `owner` | reproducer | base `encodeIndex` writes `v:1` with the owner kept → version assertion fails | entries via rig `entryOf` + owner |
| T3 | every writer (append, remove, done, caps, resolveHeld, runPlan marks, removeWorkspaceFolderUndo, boot trim) on a file holding a grant entry: still v2, grant entry deep-equal | reproducer | base reads v2 as newer: workspace op leaves no entry / index unchanged | v2 index from a real `folderGrantWrite` (MC-329) |
| T4 | the same writers on a workspace-only journal: v1 after each (MC-13510) | compat guard (passes before and after) | n/a | real `journaledWrite` |
| T5 | workspace `journaledWrite`, `precheckFolderUndo` and launch resolve: wire command order and arguments unchanged | compat guard | n/a | existing journal/scenario rig |
| T6 | `stepScope`: same run, same `rel`, two `rootKey`s → no foreign extra; undo of root A leaves root B's effect live | reproducer | base lists B's id in extras | two v1 entries `rootKey` rk1/rk2, run r1 |
| T7 | `replyScope` with a grant owner selects only that subject's entries at that rootKey; a workspace id never selects grant entries | NEW (owner arg) | n/a | mixed entries |
| T8 | Session grant `folderGrantWrite` with `undo:'keep'` → done v2 entry + blob, `entryId` returned; `no-copy` → entry without blob | reproducer | base returns `entryId:null`, no index write | rig + fake `grant(handle)` |
| T9 | append hold: `holds()` flips false while the index write is held → zero native `folder_write`, no entry left, `grant-expired` | reproducer | base never appends, so the write runs once (it passed `holds()` before) → write count 1 | `store.hold(index)` + mutable holds |
| T10 | (T12d) pending entry from a prior launch at the grant's root, no workspace binding → grant write resolves it (done or removed, temp removed by handle) | reproducer | base leaves it pending | crash stub via `lostAfterStage`, `newLaunch()` |
| T11 | grant `checkRoot`/`hash` answers `grant-expired` or `no-right` → pending entry stays pending | compat guard (passes on base, since base never resolves; evidence is M19) | n/a | as T10 + `fake.expire` |
| T12 | gate: Session grant → `undo:'keep'`, large file → `'no-copy'`, disabled journal → `'off'`, Once → `'off'` (amend `folderTarget.test.ts:158-160`: delete the constant row) | reproducer | base `'off'` for Session | gate rig |
| T13 | client: Session binding `undo:'keep'` → written and journaled; Once + `'keep'` still refused (keep `toolGateFolderGrant.test.ts:376-382` and add a Once-specific reproducer row) | reproducer (Session row); Once row compat guard | Session row: base answers NOT_APPROVED | `forged(args,{undo:'keep'})` + entry duration |
| T14 | client: a grant write's step tag has no `undo` (MC-13511) | compat guard | n/a | as T13 |
| T15 | (T12a/b/f) `findFolderUndoGrant`: session/remembered/once ok; `unchecked` ok; revoked, other subject, other rootKey, `root-missing` → null | NEW | n/a | fw `folder_grants_list` replies |
| T16 | grant precheck/execute: step and reply scopes restore through `{handle}` only; undo/mark entries carry owner, `ws:null`; `undone` audit entries carry `sub`, `ws:null` | NEW | n/a | rig, undo handle = fake grant ALL rights |
| T17 | grant precheck ignores workspace entries at the same rootKey and another subject's entries (`empty-scope`) | NEW | n/a | mixed v2 index |
| T18 | `executeGrantFolderUndo` with another grant id → `not-consented`, no native call; `executeFolderUndo` on a grant ticket → `not-consented`; ticket holds no handle | NEW | n/a | rig |
| T19 | seal during an undo action's append → no native call, entry removed; marks skipped | NEW | n/a | store hold |
| T20 | (T12g) `startGrant` opens one undo run and closes it; on conflict `choose` opens a fresh one, closes it; refused open → refusal line, no precheck; close also after every-refused open | NEW | n/a | folderUndoRun rig: fw counts `folder_run_open{undo:true}`/`folder_run_close` |
| T21 | (MC-13512) no probe → `startGrant` sends nothing; probe true for `sub` → nothing; probe false → runs; `folderUndoPanelBlocked` follows the owner | NEW | n/a | `setFolderGrantRunProbe` |
| T22 | U1 scan (existing `folderUndoRunImport.test.ts`) still passes: `folderUndo.ts` never names `openUndoRun` | compat guard | n/a | source |
| T23 | delete step: grant entries + blobs of `a:x` gone; `a:y`, `u:x` and workspace entries kept; unreadable index → resolves, bytes equal | reproducer | base keeps `a:x` entries (index unchanged) | v2 index via real writer; `assistantDeleteGrants.svelte.test.ts` |
| T24 | `clearGrantAudit`: grant elements and pending grant entries removed, others and non-record elements kept; no grant → no write; unreadable or newer → `ok:false`, bytes equal | NEW | n/a | entries via real `appendAudit({folderGrant})` + `flushAudit` |
| T25 | `clearGrantHistoryForRestore` keep-sealed: removed flag (journal only, audit only, none); unreadable journal → failed with audit still cleared; newer audit → failed with journal still cleared | NEW | n/a | memory store |
| T26 | `.bin` default steps: five stores in order, `grant-history` after `folder-links`; failed history listed in `notClearedPage/Boot`; removed listed in `clearedNotImported` | reproducer | base has 4 stores | `deviceConsentClear.test.ts` STORES/keys/switches |
| T27 | `.bin` page and boot suites: event order includes the history clear before commit; reset blocks | reproducer | base event list lacks it | existing mocks + one new |
| T28 | `.rtb` page: history clear runs right after folder, before scripts; failure → `stopped/nothing-replaced/grant-history-unwritable` + new text; scripts not called; seals released | reproducer | base never calls the dep | `restoreScriptClearOrder.test.ts` |
| T29 | `.rtb` boot: same order and stop text | reproducer | base never calls the dep | `rtbBootRestore.test.ts` |
| T30 | `restoreKeepsFolderJournal`: workspace-only index and copies byte-equal (header reworded); new row: grant entry and blob removed, workspace entry and blob kept, file now v1 | compat guard (byte rows) + reproducer (grant row) | grant row: base reads v2 as newer, keeps it | v2 index via real encoder |
| T31 | `localeParity` with the 2 keys in 8 locales | compat guard | n/a | — |

## Mutants to kill

- M1 `encodeIndex` always writes `v:1` → T2, T3.
- M2 `encodeIndex` always writes `v:2` → T4.
- M3 the version is taken from the first entry only → T2.
- M4 the v2 decoder accepts an unknown entry key → T1.
- M5 the v2 decoder accepts `owner` with a string `ws`, or a null `ws` without `owner` → T1.
- M6 the v1 decoder accepts `owner` → T1.
- M7 `v:2` stays `newer` → T1.
- M8 `stepScope` extras without the `rootKey` filter → T6.
- M9 `ownsEntry` for a grant compares only `sub.kind` → T7, T17.
- M10 `removeWorkspaceFolderUndo` also removes `ws === null` → T3 (removeWorkspace row).
- M11 the grant's last `holds()` moved before `appendLink` → T9.
- M12 a failed final `holds()` without `removeLink` → T9.
- M13 `folderGrantWrite` ignores `undo` (no entry) → T8.
- M14 a grant entry written without `owner` (with `ws: ''`) → T8, T1 round trip.
- M15 the client accepts Once with `keep` → T13 Once row.
- M16 the client still refuses non-Once grants whose undo is not `off` → T13.
- M17 the gate hardcodes `off` for grants → T12.
- M18 the gate ignores a disabled journal for grants → T12.
- M19 the grant abort list lacks `grant-expired`/`no-right` → T11.
- M20 the grant `resolveHeld` keeps the `listFolderBindings` check → T10 (design M50).
- M21 the grant `resolveHeld` addresses by root string → T10.
- M22 `findFolderUndoGrant` requires state `ok` → T15 (design M64).
- M23 availability ignores the subject or the `rootKey` → T15 (design M47).
- M24 `startGrant` omits the `closeFolderRun` `finally` → T20.
- M25 `choose` reuses the pre-check run or opens none → T20.
- M26 the engine accepts `at.grant !== ticket.grantId` → T18.
- M27 `executeFolderUndo` runs a grant ticket → T18.
- M28 `runAction` without the grant `holds()` check → T19.
- M29 undo or mark entries carry `ws`/no `owner` for a grant → T16.
- M30 `auditRestored` drops `folderGrant` → T16.
- M31 the probe default is `false` → T21.
- M32 `startGrant` ignores the probe → T21.
- M33 the delete-step journal drop is removed → T23.
- M34 the drop removes other subjects' entries → T23.
- M35 the drop rethrows → T23 (unreadable row).
- M36 the history clear removes workspace entries → T25, T30.
- M37 the history clear writes an unreadable or newer index → T25 (bytes).
- M38 an unreadable journal reported `ok` → T25, T26.
- M39 `clearGrantAudit` removes non-grant or non-record elements → T24.
- M40 `clearGrantAudit` keeps pending grant entries → T24.
- M41 `removed` hardcoded `false`, or computed after the write → T25.
- M42 no write skip when nothing is removed → T30 byte rows.
- M43 the `.bin` step is placed after `script-approvals` → T26.
- M44 the `.bin` step is missing → T26.
- M45 the `.rtb` page step comes before the folder clear, or a failure does not stop → T28.
- M46 the same for boot → T29.
- M47 `nameOf('grant-history')` returns another key → T26.
- M48 `folderUndoPanelBlocked` uses `ws` for a grant panel → T21.
- M49 `folderUndo.ts` imports or calls `openUndoRun` → T22 (U1a).

## Risks and trade-offs

- R1 Folding the two write paths risks a workspace-path regression. It is guarded by T5 plus the existing journal, scenario and exhaustive suites unchanged. The trade is about 60 duplicated lines against one shared tail.
- R2 Strict v2: a future additive key needs v3. This is accepted (MC-350 precedent).
- R3 Fail-closed probe: grant undo stays blocked until D2-1 registers the probe, and nothing reaches grant undo before D2-1 anyway. If D2-1 forgets the probe, grant Undo never runs; the visible failure is preferred to an Undo that races a live run.
- R4 MC-13513 on Android: the audit file exists on every platform. On an older build, a newer or unreadable `consent/tool-audit.json` now stops every full `.rtb` restore, including on the MVP phone where no grant exists. The ruling covers it. It is named so the maintainer is not surprised (O3).
- R5 Unchanged texts: the `binImportConsent` wrappers say "saved approvals ... apply again" (`en.ts:5576-5579`), which reads loosely for history (O2).
- R6 The rootKey-keyed `resolved` set means a workspace pass may resolve grant-owned pending entries (and the reverse). This is correct by physical identity. A grant handle that resolves to another folder than its rootKey would break it, but the `rootKey` comes from the same grant view (D2-1 instruction, 2292 handoff).
- Known limitations:
  - L1 Boot reconcile revokes absent assistants' grants but leaves their journal entries inert until the trim or caps (R8).
  - L2 Utility-task entries are removed only by the trim, the caps or the clears (MC-13514).
  - L3 No grant Undo surface before D2-1/D1-4. The approval card shows undo for Session grant writes, which are unreachable until D2-1.
  - L4 Audit refusal entries recorded after the clear (caused by the seal itself) remain.
  - L5 The launch pass never resolves grant-root entries without a binding (D-23).
  - L6 The undo handle's rights skip is native (N21). The TS tests use the fake.

## Premises

- P1 v1 decoder is strict; `v>1` → `newer`; `newer`/`unreadable` disable every link. REOPENED (`folderUndoPlan.ts:111-146`, `folderUndo.ts:167-179`).
- P2 8 writer sites plus `readIndex`'s empty index plus boot `kept`. REOPENED (`folderUndo.ts:171,240,268,291,314,441,974,1096,1125,1131`).
- P3 `checkRoot`, `hash`, `list`, `readMany`, `removeTemp` accept `string | FolderAddress`. REOPENED (`folderBackend.ts:98,109-119`); sizing UNCERTAIN resolved.
- P4 Grant write lock key = `input.rootKey`, same key as `journaledWrite`'s `folderRootKey(canon)` for the same folder. REOPENED (`folderUndo.ts:473,573`); equality of values INHERITED FROM SIZING / 2292 handoff (D2-1 instruction).
- P5 Client guard and `ToolLoopGrantEntry.duration`. REOPENED (`folderclient.ts:475,507-515`, `toolLoop.ts:121-131`).
- P6 Gate grant undo mode and constant. REOPENED (`folderGate.ts:289-305`, `folderApproval.ts:221-227`).
- P7 `stepScope` extras have no rootKey filter. REOPENED (`folderUndoPlan.ts:250-270`).
- P8 `openUndoRun`, `closeFolderRun`, `folderGrantSubjectHolds`, seal, delete step. REOPENED (`folderGrants.ts:222-230,259-276,341-343,392-397,501-526`).
- P9 U1 scan scope. REOPENED (`folderUndoRunImport.test.ts:52-76`).
- P10 `clearAudit`/`writeGuarded`/`inflight`/`pending`. REOPENED (`toolAudit.ts:451-459,506-522,689-709`); grant keys (`:57-61,100`).
- P11 `.bin` steps, `nameOf`, settle table. REOPENED (`deviceConsentClear.ts:20-156`).
- P12 `.rtb` page and boot sequences, deps, seals, texts. REOPENED (`rtbRestoreInstall.ts:51-54,58-69,94-125,337-380,425-432`; `rtbBootRestore.ts:341-384`); boot seal release lines `:477-500` INHERITED FROM SIZING.
- P13 Journal, consent and audit share one `appStore.getAppStore()` at the boot-restore clear point. INHERITED FROM SIZING (same import in `folderUndo.ts:160-162`, `toolAudit.ts:375-377`; boot use evidenced by `restoreKeepsFolderJournal.test.ts` start-up rows).
- P14 `FolderUndoPanel.svelte:15` is the only `panel.ws` reader. REOPENED (grep over `src/lib`).
- P15 A grant id's canon never changes (narrow is a rights subset, D-05). INHERITED FROM SIZING / D1-DESIGN.
- P16 Test-suite list and reset blocks. INHERITED FROM SIZING sec. 7.

## Open items

- O1 (copy/scope, blocks S10 only) `restoreScriptsClearFailed` (`en.ts:5607`) lists what was already cleared. With the history clear before scripts it omits the cleared history and keeps "Nothing else in your current data was changed".
  - Recommended: reword the English in this PR to name "the undo and log history of assistant folders" as already cleared, and have the translator update all 7 locales.
  - Alternative: leave it and file a ui-copy follow-up.
- O2 (copy) Keep the shared `notClearedPage/Boot` wrappers for the history store (recommended; flag composition at the caller per ui-copy) rather than a dedicated notice.
- O3 (FYI, ruled by MC-13513) Android `.rtb` restore now stops on an unreadable or newer audit file (R4). No action unless the maintainer wants it narrowed to desktop.
- O4 (D2-1 carry-over, not a question) D2-1 must call `setFolderGrantRunProbe` with its registry, and add the acceptance row "grant Undo waits while that subject has an open run; available otherwise".

Artifacts: only this file (`C:/Users/yor42/AppData/Local/Temp/risu-b715/d13c/PLAN.md`). No scratch files, no repository writes.
