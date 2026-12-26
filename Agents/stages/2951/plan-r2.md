STATUS: PLAN READY

# Plan: #2951 + #2938 (base 5d45c6e31, revision 2, before Gate 1)

## Summary
- #2951: a waiting changed-files panel reserves nothing (MC-16630). The answer checks the history again. If a change it needs is gone, it restores nothing and says so (MC-16631, MC-16632).
- **New rule for grill A4:** the history index alone decides the words. A change missing from the index: "Nothing was restored. Changes this Undo needs are no longer kept." Every change still listed, but a copy can't be read: "Nothing was restored."
- **Changed order:** the answer reads the copies first and checks the index after that. This also closes the gap that the first plan accepted (another page removes a created file's change while the copies are read).
- #2938: one neutral wording for the model, two Android texts (MC-16634, MC-16635), and the `toolLoop.ts` sentence, which is now a normal stage.
- The scratch prototype passes. All 12 engine mutants were killed. In the existing undo suites exactly the three expected rows fail.
- No format change, no native change, no wiki change.
- One derived rule needs the orchestrator's confirmation (Open items 1). It does not block Gate 1.

## Requirements and scope
1. No file content is ever lost.
2. The answer never acts on something the panel did not show.
3. An Undo that can no longer be done is said so, in words that are true.
4. While a panel is open on a full history, a reply that makes up to a full limit of changes keeps the Undo of all of them.
5. A running Undo stays protected from its own entries.
6. Releases 0.1.3, 0.1.4 and 0.1.5 read and keep whatever is written (MC-350).
7. No model text about the linked folder names a computer or device, on any platform.
8. An Android pick that fails with `io` or `unverifiable` shows a true text.

**Decisions, all `Kind: product ruling`:** MC-16630, 16631, 16632, 16634, 16635.

**Out of scope:** the limits, the eviction order, the older-changes notice, native code, the desktop pick texts, and an Undo whose own entries push other replies' changes out (MC-16633, scope cut, follow-up #2983).

**Critical contract: yes, for #2951.** It changes which entries of the saved Undo history (`consent/folder-undo/`) the limits may delete, and when an answer may act on them. Gate 1 and Gate 2 need `opus-reviewer`. #2938 changes no critical contract. The change is easy to reverse, so no `senior-advisor` challenge is needed.
- Failure if the hold goes without the check: "Restore anyway" writes a version of the file that is neither the current one nor the one before the reply, and reports success.
- Failure if a running Undo loses its protection: its own entries remove the copies it restores from, so that Undo can't be undone.

## Approach and stages
One coder does stages 1 to 3 in one pass. The translator does stage 4. Merge `main` first: it has changed all 8 language files since the base, and none of the other files here.

### Why the panel holds nothing
- Holding entries without counting them would let the history grow past its limits, on phones and on servers with operator limits (#2879).
- It would still fail on a Node server. Another page does not see the hold and removes the entries anyway.
- It would need this same check as well.

### Stage 1: engine, `folderUndo.ts`
**Pre-check (`precheckAt`)**
1. It protects its scope while it runs. It always removes that protection when it returns, also for `choose`. The `keepPins` flag goes.
2. The ticket gets one new field, `copies`: the keys of the copies the pre-check could read and verify.

**Answer (`executeTicket`)**, under the folder lock, after the unchanged consent and root check:
1. Read and verify the copies of the scope (`readBlobs`, unchanged).
2. Run one journal link. It reads the index and decides in this order:

| Order | State | Answer | Words |
|---|---|---|---|
| a | The index is unreadable or newer | `journal-disabled` | "Nothing was restored." |
| b | At least one step of the ticket is not in the index (by id) | `changes-gone` | "Nothing was restored. Changes this Undo needs are no longer kept." |
| c | All steps are listed, but a copy in `copies` was not read in step 1 | `copy-unreadable` | "Nothing was restored." |
| d | Otherwise | Protect the scope in this same link, then go on | |

3. In a to c nothing is written, and the ticket is used up.
4. Classify with `copies` from the ticket, not with what can be read now. A file the panel listed as "undo copy can't be read" therefore stays skipped.
5. The rest is unchanged: same plan, and each file is compared again right before its write.

**Cancel (`cancelFolderUndo`)** drops the ticket only. It never touches the protection of a running answer.

`FolderUndoExecuted` gets three new refusals: `journal-disabled`, `changes-gone`, `copy-unreadable`.

**Why this order tells the states apart**
- Every removal (limits, boot trim, workspace or grant removal, a write taken back) writes the index first and deletes the copy after it.
- So if a copy is missing because its change was removed, the index read that follows can't list the change any more. Rule b answers. Two pages on a Node server follow the same order.
- If every change is still listed, the missing copy was not removed by the limits. It is a failed read, a damaged copy or a deleted file. "No longer kept" would be a guess, so rule c uses the sentence that is true in all three.
- `verifiedBlob` needs no change. It does not have to tell a failed read from a missing copy.

**The states in question**

| State at the answer | Answer | Next press of Undo |
|---|---|---|
| Copy gone, change still listed (T5) | `copy-unreadable` | The panel lists the file with "undo copy can't be read" |
| Copy damaged | `copy-unreadable` | Same |
| Copy could not be read once | `copy-unreadable` | Works again |
| Another page removes a change before or while the copies are read | `changes-gone` | What is left can be undone |
| The same, for a created file, which has no copy | `changes-gone` | Same |
| One change is gone and another copy can't be read | `changes-gone` | Same |
| Another page removes a change after the check | The Undo goes on. The copies are already in memory, so it writes the right versions | |

**Why ids are enough.** An entry never changes its content under the same id. If another surface undid a step meanwhile, the file changed, and the existing "a file changed" stop catches it. A single-step Undo checks only its own step.

**After the panel.** An answered Undo is protected to its end, then the next change trims as today. After Cancel or a close there is nothing to do.

**Comments to correct in this stage:** on `pins`, `TicketState`, `precheckFolderUndo`, `executeFolderUndo` and `cancelFolderUndo` in `folderUndo.ts`; on `cancel` in `folderUndoRun.svelte.ts`; on the panel in `FolderUndoPanel.svelte`. Those that say a ticket or an open panel keeps pins are wrong afterwards.

### Stage 2: words for the refusals, `folderUndoUi.ts` and `en.ts`
- New key `folderUndoChangesGone`: "Nothing was restored. Changes this Undo needs are no longer kept."
- `UNDO_REFUSAL_KEY`: `changes-gone` uses the new key. `copy-unreadable` uses `folderUndoNothingRestored`. The grant table inherits both.
- `ExecuteRefusal` and `UndoRefusalKey` grow to match.
- The controller needs no new logic. It shows the line, closes the panel and lists again.
- What stays pressable: if changes are left, their Undo buttons stay. "Undo this reply" then usually shows the older-changes notice with "Undo the rest". If nothing is left, there is no button.
- A refused answer shows no older-changes sentence (`executeLines` ignores `notice` on a refusal). That is right, because nothing was undone.

### Stage 3: #2938, texts
**a. Tool descriptions, `folderclient.ts`.** In all seven, replace "the real folder on this computer" with "the real folder you work in". Nothing else in the sentences changes. Two code comments quote "Real folder on this computer" and follow.
- The same seven texts go to a desktop folder, an Android folder and a Node server folder. So no place is named.

**b. Android pick texts, `folderShare.ts` and `en.ts`.**
- `io`: keep the key `folderStoreReadRetry`, new text "Couldn't link a folder. Try again."
- `unverifiable`: new key `folderPickNoAccess`, "Couldn't get read and write access. Try again or choose a different folder." Add the word to `AndroidPickWords` and a case to `androidPickRefusal`.
- `workspacePickRefusal` (desktop) keeps the network text. `WorkspaceManager.svelte` needs no change.
- Assistant folder grants also use the desktop table, but they exist on desktop only (`folderGrants.ts`).
- All other codes a phone pick can return were checked in the first plan. None names a computer or a network.

**c. `toolLoop.ts`, `folderMissingToolContent` only.** "can't be found on this computer" becomes "can't be found", in the text and in the comment above it. The two pinned lines in `toolGateFolder.test.ts` follow. Lane A allowed exactly this and nothing else in that file.

### Stage 4: locales, late and small
The translator adds `folderUndoChangesGone` and `folderPickNoAccess` and changes `folderStoreReadRetry` in the 7 other languages. `localeParity.test.ts` fails until this is done. Keep the CRLF line endings of all touched files.

## Expected files
- `src/ts/process/mcp/folder/folderUndo.ts`, `folderUndoUi.ts`, `folderShare.ts`
- `src/ts/process/mcp/folderclient.ts`
- `src/ts/process/request/toolLoop.ts`: one function and its comment
- comments only: `src/lib/Utility/folderUndoRun.svelte.ts`, `src/lib/Utility/FolderUndoPanel.svelte`
- `src/lang/en.ts` and `cn`, `de`, `es`, `ja`, `ko`, `vi`, `zh-Hant`
- tests in `src/ts/process/mcp/folder/tests/`: `folderUndoEngine`, `folderUndoJournal`, `folderUndoShared`, `folderUndoUi`, `folderShare`, `folderclient`, `folderTarget`
- tests elsewhere: `src/lib/Utility/tests/ToolStepListUndo.svelte.test.ts`, `ScheduledRunsUndoDialog.svelte.test.ts`, `WorkspaceFolderSection.svelte.test.ts`; `src/ts/process/utility/tests/advertisedFor.test.ts`; `src/ts/process/mcp/tests/toolGateFolder.test.ts`
- not touched: `folderUndoPlan.ts` (limits and format), native code, wiki, server readme

## Invariants and compatibility
- **I1** Only a pre-check in progress, a running answer and a write in progress protect entries.
- **I2** An answer writes nothing unless all its steps are listed and all copies the pre-check could read were read again.
- **I3** The copies are read before the index check. The check and the protection are in one journal link, with no await between them after the index read.
- **I4** "No longer kept" is said only when a change is missing from the index.
- **I5** An answer never restores a file the panel listed as not restorable.
- **I6** An index this build can't read is never written (MC-350).
- **I7** No format change. Fields, ids and codec are not touched. In the first design run the released decoders of 0.1.3, 0.1.4 and 0.1.5 read the history an answered Undo left. 0.1.4 and 0.1.5 also wrote it back byte for byte. The entries written now are the same, so this was not repeated.
- **I8** Mixed versions on a Node server: a tab on an older version keeps its old behaviour.
- **I9** The desktop pick texts and the grant tools' texts don't change.

## Acceptance scenarios
- **A1** History full, a panel open, another reply makes a full limit of changes: all of them keep their Undo.
- **A2** The same with the byte limit.
- **A3** The panel of A1 is answered: nothing is written, the MC-16632 text shows, the panel closes and the lists refresh.
- **A4** Another page removed one needed change before the answer, or while the copies are read: as A3. No in-between version, no deleted file.
- **A5** The answer runs on a full history: its own copies stay to the end.
- **A6** One change's Undo works although other changes of the reply are gone.
- **A7** A file changed after the panel opened is still a stop.
- **A8** The history can't be read at the answer: "Nothing was restored.", nothing written.
- **A9** A copy can't be read at the answer, its change is still listed: "Nothing was restored.", nothing written. After a read that failed once, the next Undo works.
- **A10** A file the panel listed as "undo copy can't be read" is not restored, even if its copy can be read again.
- **A11** No folder tool text names a computer, device, phone or server, for any kind of folder. The missing-folder answer names no computer.
- **A12** A phone pick with `io` or `unverifiable` shows its new text. The desktop texts are unchanged.

## Required tests
RR = regression reproducer on base 5d45c6e31. CG = compatibility guard, passes before and after. UPDATE = a changed or new expectation that is no reproducer.
DEMONSTRATED = failed on the base for the intended defect in a scratch copy, and passed on the prototype.

Shared fixtures for the engine rows (`folderUndoEngine.test.ts`, rig of `folderUndoRig.ts`, entries by the real `journaledWrite`):
- **chain**: `a.md` = `v0`, one reply edits it to `v1` and then `v2`, the person writes `mine`, pre-check of the reply gives the panel.
- **evictElsewhere(id)**: write the index without the entry, then delete its copy. This is the order of the real removal.

| Id | Scenario | Class | Failure on the base | Fixture and expectation |
|---|---|---|---|---|
| T1 | A1, A3 | RR, DEMONSTRATED | keeps 1 of 50 | 50 creates (r1), `f0.md` = `mine`, panel, 50 creates (r2). All 50 of r2 listed. Then `skip`: `{ refused: 'changes-gone' }`, no `folder_write`, `folder_delete` or `folder_move` sent |
| T2 | A2 | RR, DEMONSTRATED | keeps 1 of 4 | 5 planted entries of 10 MiB size with small stored copies, then 4 edits (r2). All 4 listed |
| T3 | A4 | RR, DEMONSTRATED | file is `v1` | chain, evict the first edit, `restore-anyway`: `changes-gone`, file `mine` |
| T4 | A4, created file | RR, DEMONSTRATED | created file is deleted | Reply creates `c.md` and edits `a.md`, `a.md` = `mine`, panel, evict the create, `skip`: `changes-gone`, `c.md` still there |
| T5 | A9, copy gone | RR, DEMONSTRATED | file is `v1` | chain, delete only the copy of the first edit, `restore-anyway`: `{ refused: 'copy-unreadable' }`, file `mine`, nothing sent. A new pre-check lists `{ rel: 'a.md', reason: 'unrestorable' }` |
| T6 | A4, two real pages | RR, DEMONSTRATED | file is `v1` | `folderUndoShared`: page A opens the panel, 48 planted entries, page B's write removes the oldest. `changes-gone`, file `mine` |
| T7 | A8 | RR, DEMONSTRATED | a `copy-failed` stop instead of the refusal | Index `{"v":9,"entries":[]}`: `{ refused: 'journal-disabled' }` |
| T8 | A5, a cancel during a running answer | RR, DEMONSTRATED (engine only, the controller never does it) | 0 of 3 own entries kept | 3 edits plus 47 other entries, `folder_write` held, `cancelFolderUndo`, release. All 3 still listed |
| T9 | A5 | CG | none | Same without the cancel. 3 of 3 restored, own entries and copies kept, 50 entries listed |
| T10 | A6 | CG | none | Two edits, single-step panel for one, evict the other: restored 1 of 1 |
| T11 | A7 | CG | none | `a.md` changes again after the panel: stop `changed`, file unchanged |
| T12 | A1 | UPDATE, `folderUndoJournal` J2 (d) | new expectation: 51 entries, base has 52 | Keep the in-flight half. New end: 51 entries, in-flight entry listed, `pinned[0]` gone, the other 49 listed. Rename: a waiting panel is not protected |
| T13 | A1 on a shared history | UPDATE, `folderUndoShared` "an entry pinned by an open Undo choice survives..." | base keeps the held entry | Turn around and rename. The entry and copy of `a.md` are gone. All 49 seeded entries and `b.md` are listed. The copy of `seeded[0]` exists |
| T14 | Words | UPDATE, `folderUndoUi.test.ts` | not a reproducer: the codes don't exist on the base | See below |
| T15 | A3 on the surface | RR, DESIGNED, NOT DEMONSTRATED | `b.md` is `b0`, the line says "Restored 1 of 1 file." | See below |
| T16 | A11 | RR, DEMONSTRATED | all 7 names listed for each kind of folder | See below |
| T17 | A12 | RR, DEMONSTRATED for the old words, literal new text to be written | shows "saved folders" and the network text | See below |
| T18 | A12, table | UPDATE | none | See below |
| T19 | Pins of the tool texts | UPDATE | none | `folderclient.test.ts`: `toContain('real folder you work in')`. `folderTarget.test.ts`: `not.toContain('real folder')` |
| T20 | A11, `toolLoop.ts` | RR, DESIGNED, NOT DEMONSTRATED | text ends with "on this computer." | See below |
| T21 | Locales | CG | none | `localeParity.test.ts` |
| T22 | A9, a read that fails once | RR, DEMONSTRATED | file is `v1` | chain, `rig.store.failRead` returns an error for the first edit's copy, `restore-anyway`: `copy-unreadable`, file `mine`. Clear `failRead`, new pre-check, `restore-anyway`: restored 1 of 1, file `v0` |
| T23 | A9, damaged copy | RR, DEMONSTRATED | the Undo runs instead of being refused | chain, overwrite the first edit's copy with other bytes: `copy-unreadable`, file `mine` |
| T24 | A4, removed while the copies are read | RR, DEMONSTRATED | file is `v1` | chain. `failRead` hook: at the read of the second edit's copy, call `evictElsewhere(first edit)` once and return null. `changes-gone`, file `mine` |
| T25 | The same for a created file | RR, DEMONSTRATED | `c.md` is deleted | T4's fixture. The hook at the read of the `a.md` copy evicts the create. `changes-gone`, `c.md` = `made` |
| T26 | One change gone, another copy unreadable | RR, DEMONSTRATED | the Undo runs instead of being refused | chain, evict the first edit, `failRead` for the second edit's copy: `changes-gone` |
| T27 | A10 | RR, DEMONSTRATED | restored 2 of 2, `b.md` = `w0` | Reply edits `a.md` (`v0` to `v1`) and `b.md` (`w0` to `w1`), `a.md` = `mine`. `failRead` for the copy of `b.md` during the pre-check only. `restore-anyway`: restored 1 of 1, skipped `b.md` as `unrestorable`, `a.md` = `v0`, `b.md` = `w1` |
| T28 | Removed after the check | CG | none | chain, `folder_write` held, wait for 3 entries, evict the first edit, release: restored 1 of 1, file `v0` |
| T29 | A9 on the surface | RR, DESIGNED, NOT DEMONSTRATED | `c.md` is `c0`, "Restored 1 of 1 file." shows | See below |
| T30 | Held-runs dialog, whole run gone | RR, DESIGNED, NOT DEMONSTRATED | the line also has "a.md: undo copy can't be read" | See below |

### Exact rows for the coder
**T14, `folderUndoUi.test.ts`.**
- N12 list becomes `['changes-gone', 'copy-unreadable', 'empty-scope', 'expired', 'journal-disabled', 'not-consented', 'root-missing', 'root-revoked', 'root-unopened']`.
- New row: for `executeLines` and for `grantExecuteLines`, `{ refused: 'changes-gone' }` gives one line with the text "Nothing was restored. Changes this Undo needs are no longer kept.", and `{ refused: 'copy-unreadable' }` gives one line "Nothing was restored." Write the texts as literals, not through the language object.

**T15, `ToolStepListUndo.svelte.test.ts`, describe "the conflict panel".**
- Setup: `twoEdits()`, open both steps, `settleList(root, 2, 1)`, `a.md` = `external`, press the reply Undo, wait for the panel.
- Then remove the entry of `a.md` and its copy as `evictElsewhere` does, with `readIndexOf` and `putIndex` of the rig.
- Press `folder-undo-skip`, wait until the panel is gone.
- Expect: status text exactly "Nothing was restored. Changes this Undo needs are no longer kept.", `a.md` = `external`, `b.md` = `b1`, then `settleList(root, 1, 1)`.

**T29, same file.**
- Setup: `twoEdits()` plus a third edit `c.md` (`c0` to `c1`), three steps, `settleList(root, 3, 1)`, `a.md` = `external`, open the panel.
- Set `rig.store.failRead` to fail for the copy of `b.md`. Press `folder-undo-skip`, wait until the panel is gone.
- Expect: status text exactly "Nothing was restored.", `b.md` = `b1`, `c.md` = `c1`, `settleList(root, 3, 1)`.
- Clear `failRead`, press the reply Undo, then `folder-undo-skip`. Expect "Restored 2 of 2 files."

**T30, `ScheduledRunsUndoDialog.svelte.test.ts`.**
- Setup: `edit('a.md', RUN_A)`, `edit('b.md', RUN_B)`, hold both, open the dialog, 2 Undo buttons, `a.md` = `external`, press Undo in row 1, wait for `folder-undo-restore-anyway`.
- Remove all entries of RUN_A from the index, then their copies. Press `folder-undo-restore-anyway`.
- Expect: row 1 `folder-undo-status` text exactly the MC-16632 sentence, `a.md` = `external`, no `scheduled-reply-undo-button` in row 1, still 2 rows. After `closeDialog()` the held runs are `[RUN_B]`.
- The harness writes no approval log, so "Undo is no longer available." does not show here. In the app both lines can show. Both are true.

**T16, `advertisedFor.test.ts`, `test.each` over three inputs.**
- Android: `{ mode: 'utility', workspace: { id: 'w1' }, folder: { workspaceId: 'w1', canon: 'saf:' + 'ab'.repeat(16) } }`
- Desktop: the same with the file's own `FOLDER` (canon `C:\\work\\root` in code).
- Node assistant: `{ mode: 'utility', workspace: null, assistantFolder: folder }` with the `folder` of `advertisedForNodeFolder.test.ts`.
- Expect 7 tools with `mcpURL` `internal:folder`. The names whose description matches `/computer|device|phone|server|\bPC\b/i` are `[]`.

**T17, `WorkspaceFolderSection.svelte.test.ts`, the T-S2e `test.each`.**
- Change row `io` to the literal "Couldn't link a folder. Try again."
- Add row `unverifiable` with the literal "Couldn't get read and write access. Try again or choose a different folder."

**T18, `folderShare.test.ts`, "the Android pick refusal texts".**
- Add `folderPickNoAccess: 'A'` to `literal`. `androidPickRefusal('unverifiable', literal)` is `'A'`.
- The distinct-texts row gets the new word: 7 texts, set size 7.
- The desktop guard row gets: `workspacePickRefusal('unverifiable', null, words)` is the literal "Can't confirm which network folder this is. Check that the network location is reachable, then choose it again."

**T20, `toolGateFolder.test.ts`, row F26a and the `test.each` over `root-missing` and `identity-changed`.**
- Both literals become "Tool folder_read was not run: this workspace's folder can't be found."
- The "can't be opened right now." literal stays as it is.

### Runs in this revision
- New prototype, 18 engine rows (T1 to T5, T7 to T11, T22 to T28, plus an earlier variant of T5): 18 passed.
- Base, the same rows: 14 failed, 4 passed. The 4 are the guards T9, T10, T11 and T28.
- Existing suites with the new prototype: `folderUndoEngine`, `Grant`, `Journal`, `Chain`, `Ui`, `Saf`, `Hooks`, `ReplyState`: 249 passed, 2 failed (T12 and the N12 list of T14). `folderUndoShared` with T6 added: 43 passed, 1 failed (T13). Six surface suites in `src/lib/Utility/tests`: 132 passed.
- Not repeated, inputs unchanged: T16, T17, the old decoders, `folderUndoExhaustive`.
- Not run: the rest of the repository's tests, `pnpm check`.

## Mutants to kill

| Mutant | Must fail | Result in scratch |
|---|---|---|
| M1 a waiting panel keeps its protection | T1, T2 | killed |
| M2 no check of the entries | T3, T4 | killed (also T1, T24 to T26) |
| M3 no check of the copies | T5, T22, T23 | killed |
| M4 the answer protects nothing | T9 | killed (also T8) |
| M5 one remaining step is enough (`some` for `every`) | T3, T4 | killed (also T24 to T26) |
| M6 an unreadable index passes | T7 | killed |
| M7 Cancel removes the protection of a running answer | T8 | killed |
| M8 a single-step Undo checks every change of the reply | T10 | killed |
| M13 an unreadable copy answers `changes-gone` | T5, T22, T23 | killed |
| M14 the index is checked before the copies are read | T24, T25 | killed |
| M15 the copies are judged before the entries | T3, T24, T26 | killed |
| M16 a copy that can be read again is used | T27 | killed |
| M9a `changes-gone` uses `folderUndoNothingRestored` | T14, T15 | for the coder |
| M9b `copy-unreadable` uses `folderUndoChangesGone` | T14, T29 | for the coder |
| M10a `folder_move` keeps "on this computer" | T16 | for the coder |
| M10b `folder_move` says "on this device" | T16 | for the coder |
| M11 no `unverifiable` case in `androidPickRefusal` | T17, T18 | for the coder |
| M12 `workspacePickRefusal` answers `folderPickNoAccess` for `unverifiable` | T18, RR-TX1 | for the coder |
| M17 `folderMissingToolContent` says "on this device" | T20 | for the coder |

The first plan's own prototype was run against the same rows. It fails T5, T22, T23, T25 and T27. That is the reason for the new order.

## Risks and trade-offs
- **An open panel's answer can now be refused.** On one page that could not happen before. The maintainer was told (MC-16630). Another Undo can also cause it, for example when two panels are open and one is answered (#2983).
- **One unreadable copy stops the whole answer.** Today the other files are restored. In exchange, the answer does what the panel showed, or nothing. The next press works or names the file.
- **Extra presses after a refusal:** Undo, perhaps the older-changes notice, then the panel again.
- **The changed tool texts** make a cached prompt start new once.
- **PR body:** say that one cause of MC-16316 ends (an open panel that kept later changes), and that MC-16317's deferred part is built here.

### Phone checks
- **P1, Note 9, synthetic data (MC-1666):** answer a changed-files panel in a synthetic folder and see the restored file. I recommend an owed row, because the engine is the same code on every platform.
- **P2, the `io` text:** needs a picker that can't open, for example with the system file app turned off. That changes a system app. Ask first, or use an emulator. Otherwise it is an owed row.
- **`unverifiable`:** I know of no normal way to make Android's picker give less than read and write access. T17 covers the text.
- Nothing here needs the Tab S9 or the Fold 7.

## Finding dispositions

| Finding | Disposition |
|---|---|
| A1 may newer changes push a panel's changes out | ADDRESSED. MC-16630. Risks state that the answer can be refused |
| A2 what happens when the answer is too late | ADDRESSED. MC-16631. Stage 2 says what stays pressable, including nothing |
| A3 the lost change is one the answer would not restore | ADDRESSED. MC-16631: nothing is restored even if other files could be. T4 and T15 use "Skip" |
| A4 a copy that can't be read gets a false text | ADDRESSED. Rule c, I4, T5, T22 to T26, T29, M3, M13 to M15 |
| A5 the words | ADDRESSED. MC-16632. Read failures are kept out of it |
| A6 text for `io` | ADDRESSED. MC-16634 |
| A7 text for missing access | ADDRESSED. MC-16635 |
| A8 the model's words | ADDRESSED. "the real folder you work in", settled as a design detail |
| A9 a running Undo removes other changes | ADDRESSED as out of scope. MC-16633, scope cut, #2983. The two-panel case is in Risks |
| A10 should the panel react on its own | ADDRESSED. No sign before the press (MC-16630) |
| Editorial: what stays pressable | ADDRESSED, Stage 2 |
| Editorial: the lost one-page guarantee | ADDRESSED, Risks |
| Editorial: what a failed read means | ADDRESSED, Stage 1 table |
| Editorial: held-runs dialog shows two lines | ADDRESSED, T30 |
| Editorial: older-changes sentence dropped on a refusal | ADDRESSED, Stage 2 |
| Editorial: PR body and MC-16316 | ADDRESSED, Risks |
| Editorial: wiki and readme stay true | ADDRESSED. No edit. The Undo bullets of `Hybrid-Folder-Tools.md` were read again |
| Editorial: "the folder link" wording | ADDRESSED. MC-16634 fixes the words |
| Editorial: stage 4 as a follow-up | ADDRESSED. It is Stage 3c now |
| Brief: M8 to M12, T14, T15, T20 exact | ADDRESSED, "Exact rows" and the mutant table. M8 was run with the others |

## Premises
- REOPENED in source: pre-check, answer, cancel, `readBlobs`, `verifiedBlob`, every removal path and its order, the running-Undo path, `classifyFolderUndo`, `planFolderUndo`, scopes; the controller; the refusal words; `folderShare.ts` and its two callers; the seven descriptions; `folderMissingToolContent`; `replyUndoState` and the held-runs dialog.
- REOPENED by running: T1 to T11 and T22 to T28 on the base and on the new prototype. T6 ran on the new prototype only; its base failure is from the first run.
- INHERITED from the first plan: the causes behind the Android codes (Kotlin and Rust), the old decoders, the base failures of T6, T16 and T17.
- INHERITED FROM SIZING: which other sessions edit `src/lang`.
- CORRECTED: the first plan took a missing copy as proof that the change is no longer kept. It also accepted a gap for created files. Both are gone.
- Checked: `origin/main` (19a46a1cf, the local ref) changed only the 8 language files among the folder code, `src/lib/Utility`, `src/lang` and `toolLoop.ts`.

### Scratch artifacts
All in `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\design2\`:
- `fix\`: source copy with the new prototype. **It has a `node_modules` junction to the main checkout. Remove the junction first, never recursively.**
- `folderUndo.new.ts` (the engine), `proto2.py` (applies the change to the first prototype), `mut2.py`, `gen.py`, `run.sh`
- in `fix\src\ts\process\mcp\folder\tests\`: `ff2951.test.ts`, `ff2951p.test.ts` (T5, T22 to T28), `ff2951d.test.ts`, `zz_m*.test.ts`
- logs: `fix-run`, `mut-1`, `mut-2`, `suite`, `shared`, `lib`, `diag`

## Open items
1. **To confirm, does not block Gate 1.** MC-16631 speaks of changes that left the history. This plan uses the same "restore nothing" when a change is still listed but its copy can't be read. Reason: the panel did not show that, and today an in-between version can be written (T22 on the base). The alternative is to go on with the other files. That needs extra rules so that no in-between version is written. I recommend the plan as it is.
2. **Existing defect, not in this ticket.** If the oldest copy of a file is already unreadable when the panel opens, the panel lists the file as "undo copy can't be read". It can still offer "Restore anyway". Pressing it writes the in-between version `v1` and says "Restored 1 of 1 file." This was run on the prototype (`diag.log`). That path is the same code as on the base. I suggest a follow-up issue, `Kind: scope cut` if the maintainer agrees.
