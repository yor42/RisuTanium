STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

Plan r1 for #2939, Tier 2, critical contract (persisted read and write with two writers). Base `275817092`; every `file:line` is on it. Short paths: `ff/` = `src/ts/storage/store2/fastForward/`, `store2/` = `src/ts/storage/store2/`, `codec/` = `store2/codec/`, `ws/` = `src/ts/process/utility/workspace/`, `mcp/` = `src/ts/process/mcp/`, `T/` = `src/ts/storage/tests/store2/`.

Terms: *base* is the acknowledged encoding, *mine* this page's live list, *theirs* the peer's tree. To *park* is to stop saving with today's prompt and export. A *row* is one record in the existing conflict dialog.

## Summary
- The park for workspaces both pages changed becomes a three-way merge per workspace and per file. What does not conflict merges silently; the rest becomes rows.
- The base record is kept in memory beside the record extras that are already kept there. The store is never asked for it, so a collected base record changes nothing (P1).
- Files that meet at one path are decided together, one side per group. That rules out two files with one name for every choice, by construction (P4).
- Settings are one row per workspace and are taken whole. Keep both uses the existing restore point.
- No format change, no migration. No edit to `commit.ts`, `saveLoop.ts` or `utilityConversation.svelte.ts`. Four new `en.ts` strings, 7 locales.
- Two open product questions. The plan is built on the recommended answers; each other answer changes one branch.

## Requirements and scope
- In: MC-16540 to MC-16544 (product rulings).
- Kept: edit wins over delete without a question (MC-15260), peer order (MC-14674), dialog rules (MC-2028, MC-2033, MC-2034), a workspace change does not wait for a running reply (MC-16349), a change only the peer made is taken whole (MC-16344).
- MC-16345 is a scope cut. This ticket lifts it, and its park goes away.
- Out: merging the text inside one file; merging parts of settings (MC-16543 rejects it); a message about silent merges (MC-16540).

## Approach and stages
One PR. Order S1 to S5.

| Slice | Content | Files |
|---|---|---|
| S1 | Base record in memory | `codec/types.ts`, `codec/split.ts`, `codec/scoped.ts`, `store2/previousOfTree.ts`, `ff/advancePrevious.ts` |
| S2 | What this page's list encodes to, per file | `codec/split.ts`, `store2/saveEncoder.ts`, `store2/deferredPrevious.ts` |
| S3 | The merge | new `ff/workspaceMerge.ts`, `ff/prepare.ts`, `ff/index.ts`, `ff/records.ts` |
| S4 | Copy name, deny check | `ff/chatCopy.ts`, `ws/workspacePolicy.ts` |
| S5 | Dialog text | `store2/ui/peerUi.ts`, `en.ts`, 7 locales |

### S1: base record in memory
1. `PreviousObjects` gains `workspaceRecords`: by workspace id, the record's `ws` object and its file entries in order, without `ref`. It is in memory only, like `workspaces` (the extras) next to it. The extras map stays as it is.
2. One helper builds the shape. It is filled in four places: `previousOfTree`, `registerWorkspaces` in `advancePrevious` (an unchanged record keeps base's shape), `emitWorkspaces`, and `finishTree`.
3. A workspace held whole because it could not be read keeps the previous shape, as `keepWorkspaceExtras` does for the extras.
4. The rekey in `scoped.ts` rebuilds `objects` field by field (`:905-912`), so it must copy the new field. Leaving `ref` out of the shape is what makes a plain copy correct there: refs change at the rekey.

### S2: per-file answers from the encoder
`codec/split.ts` exports `readWorkspaces(db, against, options)`. It runs the pass `workspacesMatch` runs today and returns, per workspace, the plain record, its record key, and per file the fields, text, key and digest; `null` on any fault. `workspacesMatch` becomes a compare over it and keeps its signature. `SaveEncoder` and `deferredPrevious` expose it with the workspace memo and adopt nothing. The cost is that of today's compare.

### S3: the merge (`ff/workspaceMerge.ts`)
`workspaceStep` moves here. The input is `db`, `old`, `target`, `next`, the seam, both encoder functions, `collect`, `answers`, `newId`. The result is park, need, conflict or ok, as for conversations. It runs only when the peer's record list differs.

**1. Definitions**
- A side *changed* a workspace when its record key differs from base's. It changed the settings when `ws` differs by value. It changed a file when the file is new, gone, or differs in any field or in text. Text is compared by digest, or by key where a unit has no digest.
- Two versions have the *same content* when all but `mtime` is equal, as the conversation merge ignores `at` and `updatedAt`.
- Base is known when `old.units` holds `ws:<id>` and the shape exists. Otherwise everything both sides hold counts as changed by both. This serves an id two pages hold without a base record, and it is the fallback if a shape were ever missing: ask, never drop.

**2. Per workspace**

| Theirs | Mine | Result |
|---|---|---|
| Unchanged | any | Mine: this page's own object, or its deletion |
| Changed or new | unchanged or absent | Theirs, built as today. Absent here means deleted here, so it returns (MC-16542) |
| Deleted | unchanged | Removed, as today |
| Deleted | changed | Mine, whole, no question (MC-16542) |
| Changed | changed | Steps 3 to 5 |

**3. Settings.** Take the side that changed. Equal on both: theirs. Different on both: a row, see 6. `ws` is taken as one value, unknown fields included. The record extras come with `next`, because this page never edits them.

**4. Files.** Join two different ids into one group when mine's path of one equals theirs' path of the other, compared by `workspacePathKey`. Most groups hold one file. Then per group:
- no file changed there: mine's state for the whole group;
- no file changed here: theirs' state for the whole group;
- both changed, same content: theirs' state;
- a group of one file, deleted on one side: the side that still holds it (MC-16542);
- anything else: one row.

A *state* of a group is every file of it exactly as that side has it, a missing one included. No two files of a result can share a path. Two from the same side would have to share it on that side. One from each side would have joined their groups, and a group takes one side.

**5. Building a merged workspace**
- Settings as decided, then theirs' files in theirs' order. A file only this page keeps goes after its nearest kept predecessor. The workspace list is ordered by the same rule.
- Theirs' text comes from the source. If the unit's key is base's, it comes from this page's file when that one is unchanged. If base has no digest for it, this page could not read it at boot and the file stays without text. Otherwise the unit is a `need`. Needs are collected for rows too, so nothing is asked that could not be applied.
- Mine's text is this page's. A file this page holds without text takes theirs' text when theirs has a new unit.

**6. Rows**

| | File group | Settings |
|---|---|---|
| Record id | `workspace:<id>:file:<smallest member id>` | `workspace:<id>:settings` |
| Label | `workspaceFile`: workspace name (its id if blank), the paths of the group, mine's first | `workspaceSettings`: workspace name |
| Keep mine, keep theirs | That side's state | That side's `ws` |
| Keep both | Theirs' state, plus a copy of each file this page changed in the group | Mine, and the peer's tree as restore point |
| `keepBoth` | `copy`, or `restore-point` when no copy can be made (S4) | `restore-point` |
| Preselected | both | both |
| Fingerprint, each side | Per member: path, text digest, unknown fields, or absent | `valueFingerprint(ws)` |

A copy gets a fresh id, the name of S4 and every other field of this page's entry. It stands directly after the last file of its group. A file of this page that is already in theirs' state under the same path with the same text gets no copy. `legacy` is `workspaces`, so a page that cannot ask parks as today.

**7. What `next` lacks.** A kept workspace or file the peer deleted is no longer in `next`. The next save would then drop the record extras, and it could not store a file without text. In that case the result carries its own copy of `next` with those extras and those old units added. `ready` gains an optional `next`, and `run` adopts that one. The units added have no digest, so they are only ever carried, never reused for new content.

**8. Apply.** One `Reflect.set` of a new array with undo and verify, as today. Workspaces the peer did not change keep this page's object by reference.

**9. Oracle.** After the apply, `readWorkspaces(db, next)` must answer, and each workspace taken whole must have the key `next` holds. This proves the list can be saved over the peer's tree, unread files included. When this page changed nothing, today's full `workspacesMatch(db, next)` stays.

**10. Guard B.** One entry with base's digest for each `wsf:` unit of base that has a digest, that `next` holds under another key or not at all, and whose text in the result is not base's text. The last condition is new. Without it, a kept file whose text did not change would be written again with base's digest and stop the page.

**11. After.** `replaced(id, before, after)` runs for every workspace whose object was replaced or removed, with this page's config before and the merged one after.

### S4: copy name and deny check
1. `workspaceCopyPath(path, held)` in `ff/chatCopy.ts` keeps the folder. The extension is the text after the last dot, if the dot is not first and the extension is at most 32 bytes. An existing `(Copy)` or `(Copy N)` is removed from the stem and the first free one is added: `notes.md` gives `notes (Copy).md`, then `notes (Copy 2).md`. "Free" is judged by `workspacePathKey` over the whole merged list and earlier copies.
2. The stem is cut by code points until the segment is at most 255 bytes and the path at most 1,024. If the folder leaves no room, the copy goes to the workspace root. The result must pass `normalizeWorkspacePath`; if it does not, the name is `(Copy)` at the root, numbered as above. It never parks.
3. **Deny rules.** Denied paths are patterns. `keys.txt` does not cover `keys (Copy).txt`, so a copy would let the model read a text a rule blocks (I5). `copyEscapesDeny(config, from, to)` in `workspacePolicy.ts` answers this with the existing `policyViewOf` and `denyPathMatches`. The workspace seam carries it, so the merge imports no page module. It is asked with both tabs' settings, for this page's path and the peer's path of the file.
4. When the answer is yes, or when the file has no text here, no copy is made. The row's keep both is then the restore point: this page's version stays under the name. See OQ1.
5. Hooks need no such check: their conditions are tools, classes, modes and text, never paths.

### S5: dialog text
`conflictLabelText` gains two cases. `rowOf` picks the note by label kind, and for a file row by `keepBoth`. `PeerConflicts.svelte` is unchanged.

| Key (`store2Boot`) | Text |
|---|---|
| `peerRecordWorkspaceFile` | `Workspace {workspace}: {path}` |
| `peerRecordWorkspaceSettings` | `Workspace {workspace}: settings` |
| `peerKeepBothWorkspaceFile` | `The other tab's version keeps the name, and this tab's version is added as a second file with "(Copy)" in its name.` |
| `peerKeepBothWorkspaceSettings` | `This tab's settings stay, and the other tab's version is kept as a restore point. Restoring that point reverts everything saved after it. Deny rules and hooks that only the other tab has will not apply.` |

Reused: `peerKeepBothRestorePoint` for a file without a copy, the title, the choices, Apply. A group with several paths shows up to three, then `+N`. Names go through `shownName`, in one replace pass as for side chats.

## Answers to P1 to P17
- **P1 base record absent.** It cannot be: S1 holds it from the boot, every save and every take. The base text is never needed, only its digest. A unit whose key is base's is read only when theirs names it, so it is alive in the store.
- **P2 same path added on both.** Same content converges to one file, theirs. Different content is a row.
- **P3 rename against edit.** One file, both changed, so a row. Keep both: the peer's file stays, and this page's version is a copy named after this page's name.
- **P4 collisions.** Step 4. See OQ2 for the cases MC-16541 does not name.
- **P5 copy name.** S4 points 1 and 2.
- **P6 files without text.**

| Case | Result |
|---|---|
| Unread here, only the peer changed it | As today: the new text, or still without text |
| Unread and renamed here, new text there | Row. Keep mine has this page's name and the peer's text. Keep both adds a restore point |
| Unread here, the peer deleted its workspace, this page changed another file | The workspace stays; its old unit is still named by the next save |
| Unread on the peer's page | Same key as base, so not a change |
| The peer's changed unit is damaged or missing | Parks in the read, as today |

- **P7 settings and files.** Independent rows in one dialog, answered together. Nothing is applied until all are answered. The restore point is the peer's whole tree, so its note says that restoring reverts everything.
- **P8 delete against change.** Steps 2 and 4. A restored workspace has its settings whole, deny rules and hooks included. Its approvals were removed by the deleting page and are not restored.
- **P9 order.** The page that merges writes the list and the other page takes it, so both have the same order. Which of two additions comes first depends on who saved first. No code reorders workspaces or files, so an order change of this page's own cannot exist.
- **P10 unknown data.** Workspace fields travel with the settings, file fields with the file, extras by S1 and step 7. A record of a newer build parks in the read.
- **P11 the dialog and a running reply.** Fingerprints cover exactly the row's data. A write to a file of the group asks that row again. A write elsewhere is picked up by the next pass and the answer holds. A rewrite with the same text does not ask.
- **P12 third page.** Each page merges against its own base. While the dialog is open, a third commit re-asks only rows whose peer side changed.
- **P13 limits.** The merge checks none. `commitWorkspaceChange` already refuses only growth, and allows shrinking and deleting.
- **P14 guard and oracle.** Steps 9 and 10.
- **P15 `workspaceReplaced`.** Settings from theirs, or a removal: servers enabled here before and not after are cut off. Settings from mine: nothing changes. A workspace that returns after a deletion here had no live config, so there is no call; runs that lost its servers stay without them.
- **P16 older builds.** 0.1.3 and 0.1.4 have no workspace take (advance throws). Beside this build they park on any workspace commit, as today. This build takes or merges theirs. The merge writes no new shape.
- **P17 failure at each step.**

| Step | Outcome |
|---|---|
| Read fails | Retry; damaged or newer: park |
| Decision throws | Park, nothing written |
| Dialog open | Nothing written; the peer's version is in the store, this page's in its memory (R1) |
| Apply fails halfway, verify or oracle fails | Journal undone, park with today's export |
| Own commit loses its race | The next pass merges again over the newer tree. Copies are already in the list and are not made twice; an owed restore point stays owed |
| Own commit fails | Retried from the merged list |

## Expected files
- Code: the files of S1 to S5; `codec/index.ts` for exports.
- Tests: new `T/workspaceMerge.test.ts`; `T/workspaceFastForward.test.ts`, `T/ffConflictMulti.test.ts`, `T/conversationFastForwardLoop.test.ts`, `T/workspaceBoot.test.ts`, `T/workspaceMemo.test.ts`, `T/deferredPrevious.test.ts`, `T/peerUi.test.ts`, `ws/tests/workspacePolicy.test.ts`; `T/ffFixtures.ts` (the test host's workspace seam gets the real `copyEscapesDeny`).
- Not touched: `commit.ts`, `saveLoop.ts`, `utilityConversation.svelte.ts`, `ff/read.ts`, `PeerConflicts.svelte`, `workspaceModel.svelte.ts`, `server.cjs`.

## Invariants and compatibility
- **I1.** Every change of either page is in the result unless a row's answer drops it. An unanswered row writes nothing.
- **I2.** See P17.
- **I3, exactly what is claimed.**
  - After the second page has saved and the first has heard it, both hold the same list, byte for byte. The same holds for a third page.
  - Without a row, the two save orders give the same workspaces, settings and files (path, text, unknown fields). Not claimed equal between the orders: position, `mtime`, and which id a file has that both created with equal text.
  - With a row, keep mine in one order equals keep theirs in the other. Keep both has every changed version in either order; who keeps the name follows who saved first, by MC-16541. For settings, keep both is by ruling the settings of the page that saves second.
- **I4.** No stored shape changes. `workspaceRecords` and the added units of step 7 are in memory only. Utility data stays out of `.bin` (MC-774), and the fast-forward does not run on Android (MC-350).
- **I5.** The merge writes no approval and no grant. Approvals are looked up by workspace, script and content hash right before each run. Settings are never mixed, so a deny rule or hook is lost only with the version the person dropped, and the note says so. A copy never leaves a deny rule (S4 point 3).
- **I6.** Answers apply only while both fingerprints match (`answerFor`).
- **I7.** P6 and P10.
- The merged list is one `Reflect.set`, and every pass encodes the workspaces, so no dirty dependency changes.

## Acceptance scenarios
- A1. Different workspaces, different files, or files against settings: no message, no prompt; both tabs show the same list.
- A2. The same edit or the same new file in both tabs: no question, one file.
- A3. A file or workspace deleted in one tab and changed in the other stays, whichever saves first.
- A4. The same file changed, or two files made under one path: one row, keep both selected. Each answer gives what MC-16541 says, on both pages.
- A5. Files that meet at one path by a rename give one row, and no answer leaves two files with one name.
- A6. Settings changed in both: one row; the result is one version whole; keep both leaves a restore point.
- A7. Rows for files, settings, a conversation and a character are answered with one Apply.
- A8. A change on either side while the dialog is open asks again for that row only.
- A9. A running reply delays nothing, and what it wrote before or during the dialog is in the result.
- A10. A store without the base record, a file unread at boot and unknown fields lose nothing.
- A11. A merge over a limit is kept whole; afterwards new or larger files are refused.
- A12. No outcome adds an approval, opens a denied file or keeps a server open that the result turned off.
- A13. A failed apply leaves this page's list as it was and shows today's prompt with its export.
- A14. A page that cannot ask still merges silently and parks on a conflict.

## Required tests
Pre-fix base `275817092`. Every regression row is DESIGNED, NOT DEMONSTRATED. "Parks" means the result is `{ kind: 'park', reason: 'workspaces' }` although `collect` is true. "New path" is a guard of code that does not exist on the base, so there is no pre-fix claim. "Guard" may pass before and after.

Fixture **M** for `T/workspaceMerge.test.ts`: trees from the real encoder (`encodeWith`, `encodeScoped`), the lean peer source (`changedOnly`) and `advancePrevious`. A `need` is answered from the full store, as `attemptReading` does. Each table row runs in both save orders. A *follow* step then encodes this page's commit over the adopted encoding and lets a page still at the peer's tree take it: ready, no row, equal list.

| Id | Scenario | Class | Pre-fix failure | Fixture |
|---|---|---|---|---|
| WM1 | A1, table: two workspaces; two files; a file added on each side; file against settings; workspace added on each side; rename of one file against edit of another. Exact list, unchanged workspaces by reference, follow step | regression | parks | M |
| WM2 | A2, table: same text with other `mtime`; two ids, one path, one text; same settings. No row, one file | regression | parks | M |
| WM3 | A3, table: file and workspace, each direction; the change is a text, a rename or a setting | regression | parks | M |
| WM4 | A4, table: edit and edit; two new files under one path; paths differing only in case; rename and edit. Row fields, three answers, copy with fresh id and unknown fields kept, follow step | regression | parks | M |
| WM5 | A5, table: rename here onto a file created there; delete and create here against edit there; a chain of three files. One row per group, three answers, all paths distinct; keep theirs gives the renamed file its old name back | regression | parks | M |
| WM6 | A6: deny rules here, hooks and a script there. Three answers: `ws` equals one side whole; `restorePoint` only for both. With a file row in the same workspace, each answer combination applies | regression | parks | M |
| WM7 | A8: an answer given before this page edits the file, before the peer does, and before a new file joins the group: asked again. A write to another file, or the same text with a new `mtime`: the answer holds and the write is in the result | regression | parks | M |
| WM8 | A10: this page deleted or edited a file whose text the peer only renamed: `need` names that unit, then the result has the text. The full store lacks every unit only base names, base record included: WM1, WM3 and WM4 cases still give their results | regression | parks | M, base-only units removed |
| WM9 | No shape in `old`: a difference becomes a row, a file only this page holds stays | new path | n/a | M, field deleted |
| WM10 | A10: the P6 table except the peer's damaged unit; workspace, file and record extras. A workspace kept against a deletion still writes its extras and names the unread file's old unit | regression | parks | M; `flaggedWorld` for the unread file |
| WM11 | Guard entries. (a) Workspace deleted there, setting changed here: the next plan writes unchanged files and does not hit. (b) Edited there, renamed here, keep mine: no hit. (c) After a silent merge, base's text of a file the peer edited is put back: hit | regression | parks, so no guard exists | M, `createGuardB` |
| WM12 | A12: `replaced` gets this page's config and the merged one; a server only theirs turned off is reported for keep theirs and not for keep mine | regression | parks | M, `HostState.replaced` |
| WM13 | A11: 499 files in base, one added on each page: 501 kept. `commitWorkspaceChange` then refuses a new file and a longer text, and allows a shorter text and a delete. The same at 25 MiB with sizes set in the entries | regression | parks | M |
| WM14 | I1 and I3 as a property: 300 seeded pairs of edit sequences (write, delete, move, create, settings), both orders, each answer, then a third page with its own edit. Distinct paths and ids, no changed text lost without an answer, equal pages | regression | parks | M, `mulberry32` |
| WM15 | A14: without `collect` WM1 cases merge, WM4 and WM6 cases park with the list untouched. Without the seam all park | regression for the first, guard for the others | parks | M |
| WM16 | A merged list that cannot be saved over the peer's tree parks as `oracle` with the list before | new path | n/a | the peer's record lists a workspace twice (W-R9), with an own change |
| WL1 | A1 in the real loop: `applied`, one own commit with both changes, no prompt, `resolve` never called | regression | the loop parks and today's prompt is asked | `T/workspaceFastForward`, `mergeWorld` |
| WL2 | A4 and A6, each answer, file row and settings row: nothing committed while the dialog is held; the first page then hears the commit: applied, no prompt, equal list. Settings keep both: the peer's tree is in `retained` | regression | `resolve` never called | `T/ffConflictMulti`, `handOver` |
| WL3 | A8, A3: a third page commits during the dialog, once to the row's file (asked again), once to another file (not asked again, both saved) | regression | `resolve` never called | `T/ffConflictMulti`, as C-L2 |
| WL4 | A9: a live run in the workspace. (a) Silent merge applies without a wait, a later write by the run is saved with both changes. (b) During the dialog the run writes another file: one dialog, the file is saved. (c) It writes the row's file: asked again | regression | parks | `T/conversationFastForwardLoop`, `startUtilityRun`, `commitWorkspaceChange` |
| WL5 | The own commit loses its race after keep both: file row: one copy, asked once. Settings row: the restore point is still asked for | regression | parks before any commit | `T/ffConflictMulti`, as C-L4 and RET8 |
| WL6 | A13: a forced failing last step after a merge: `check-a`, the same list object, the store still holds the peer's tree, today's prompt asked | new path | n/a | `forcedTake` pattern of `ffIdentity.svelte.test.ts` |
| WL7 | A7: rows for a file, settings, a conversation and a character in one dialog, one Apply | regression | parks | `T/ffConflictMulti` |
| WL8 | A12 with the real host and a memory byte store: script S approved with the hash of theirs. For each answer the approvals file is byte-equal and `lookupScriptApproval` is true only when the result holds exactly that version. A workspace that returns after its deletion has none | regression | parks | `T/conversationFastForwardLoop` |
| WU1 | `workspaceCopyPath`: the examples of S4; `.env`; `a.tar.gz`; existing marker; 255-byte and multi-byte names; a folder with no room; every result passes `normalizeWorkspacePath` | new path | n/a | `T/workspaceMerge` |
| WU2 | `copyEscapesDeny`: an exact path escapes, `secrets/**` and `*.txt` do not, an unreadable config does not. Through the merge, with the rule in either tab's settings: keep both is the restore point and no copy exists | new path | n/a | `ws/tests/workspacePolicy.test.ts`; M |
| WU3 | The shape after a boot, a scoped commit with a rekey, a pass that carried a faulted workspace, and a take: equal to that of `previousOfTree` of the same tree, no `ref` in it | new path | n/a | `T/workspaceBoot`; `expectSamePrevious` covers the advance |
| WU4 | `readWorkspaces` hashes only changed texts, adopts nothing, answers null for a faulted workspace; the deferred encoder forwards it | new path | n/a | `T/workspaceMemo`, `T/deferredPrevious` |
| WU5 | Labels and notes of all row kinds; blank name; bidi characters; four paths; a name holding `{path}` | new path | n/a | `T/peerUi` |
| WG1 | Changes only the peer made: W-R3, W-R6 to W-R9, W-R12 to W-R19 | guard | n/a | existing |
| WG2 | Conversation, character and settings rows: the `ffConflict*` and `conversationFastForward*` files; `localeParity` | guard | n/a | existing |

Rows that flip by design in `T/workspaceFastForward.test.ts`: the five cases of W-R4 now merge. For "another order" the result is the peer's order, which no page can cause. W-R5 (base unit without a digest) is now ready, and that file is written again by the next save.

### Live check rows
One scratch Node server on this PC, synthetic data, mock model; the #2699 setup. Pages P, Q, R.

| Row | Do | See |
|---|---|---|
| LV1 | P and Q each let a Hybrid reply write a different file, neither idle | No message; both list both files |
| LV2 | P adds a workspace, Q renames another | No message; same list on both |
| LV3 | P and Q change `notes.md` | On Q one row "Workspace W: notes.md", keep both selected; P shows nothing |
| LV4 | Apply | Both have `notes.md` with P's text and `notes (Copy).md` with Q's; same after reload |
| LV5 | Repeat with keep mine and keep theirs | Both pages show the chosen text; no second file |
| LV6 | P adds a deny rule, Q a hook; keep both | Q's settings on both pages; a restore point holds P's |
| LV7 | An approved script changed on both; keep theirs, then keep mine | It asks for approval unless that exact version was approved |
| LV8 | P deletes W while Q edits a file in it, then the other way round | W stays on both pages, no question |
| LV9 | LV3 while Q's reply still writes: once another file, once `notes.md` | One dialog in the first case; asked again in the second |
| LV10 | P, Q and R each change `notes.md` | Q asks, then R asks; no text is lost with keep both; all three equal |
| LV11 | R changes another file while Q's dialog is open | Apply works at once; all three have it |
| LV12 | A 0.1.4 page beside Q | The 0.1.4 page stops with today's prompt; its export works |

## Mutants to kill
| Mutant | Must fail |
|---|---|
| K1 both changed still parks | WM1 |
| K2 a workspace both changed is taken whole from one side | WM1 |
| K3 `mtime` counts as a difference in the same-content test | WM2 |
| K4 the delete wins, for a file; for a workspace | WM3 |
| K5 ids that meet at one path are not joined; the compare is by exact path | WM5; WM4 (case) |
| K6 keep theirs keeps this page's name of a renamed file | WM5 |
| K7 a preselection is applied without an answer | WM4, WL2 |
| K8 keep both puts this page's text under the name; reuses the id; copies known fields only | WM4 |
| K9 settings are merged field by field | WM6 |
| K10 settings keep both sets no restore point; a file row with a copy sets one | WM6; WM4 |
| K11 the fingerprint of mine is constant; of theirs; leaves out members of the group | WM7 |
| K12 the fingerprint covers the whole workspace | WM7, WL3 |
| K13 a text under base's key is taken from an edited file here instead of `need` | WM8 |
| K14 the rekey drops the shape; the faulted carry drops it | WU3 |
| K15 a missing shape counts as "unchanged here" | WM9 |
| K16 the kept workspace's extras, or its unread file's unit, are not added to `next` | WM10 |
| K17 an unread file becomes an empty text | WM10 |
| K18 guard entries ignore the result's text | WM11 (a), (b) |
| K19 no guard entries after a merge | WM11 (c) |
| K20 `replaced` gets theirs' config whatever the answer | WM12 |
| K21 the merge parks or drops files over a limit | WM13 |
| K22 files only this page added are appended in id order, or lost | WM1, WM14 |
| K23 a page that cannot ask applies the preselection | WM15 |
| K24 no oracle after a merge | WM16 |
| K25 the merge waits for a running reply | WL4 |
| K26 the copy is made again after a lost race | WL5 |
| K27 the list is edited in place, so the undo restores nothing | WL6 |
| K28 a copy drops the folder or extension, is not checked against the list, or exceeds the limits | WU1 |
| K29 the deny check asks only one tab's settings; it is skipped | WU2 |
| K30 the settings row uses the general note | WU5 |

## Risks and trade-offs
- R1. While the dialog is open this page's version is only in its memory, and today's automatic export does not run. Closing the tab loses it, as for every other row.
- R2. Keep mine and keep theirs drop a version without a restore point, as for conversations.
- R3. A running reply can write a whole file after the merge and replace the other tab's text, also right after keep both, when that text holds the name. MC-16349 accepts this for a take; I read it as covering the merge.
- R4. A reply that keeps writing the row's file makes the row ask again after each write. It ends when the reply does.
- R5. In a group of several files one answer covers them all, so keep mine can drop an edit of a second file. The row lists the paths.
- R6. An added deny rule does not follow a rename the other tab made at the same time. The same happens in one tab when the rename comes first.
- R7. An unread file in a workspace the peer deleted and this page kept: if its unit is still damaged, the peer parks when it reads the new commit. Nothing is lost.
- R8. A copy of `AGENTS.md` or `SKILL.md` is an ordinary file. The model no longer gets it as instructions, only the version under the name.
- R9. `workspaceRecords` keeps one copy of all settings and file entries without texts. The settings of one workspace are at most 64 KiB when written by the app; file entries are a few hundred bytes each. Not measured.

## Premises
All read by me on the base unless marked.
- REOPENED: the park and its compare (`ff/prepare.ts:1217-1238`); the whole take (`:198-258`).
- REOPENED: base holds no record body (`codec/types.ts:171-209`), and the rekey copies `objects` field by field (`codec/scoped.ts:885-918`).
- REOPENED: a file without text is stored only through base's unit under its identity or a `ref` field (`codec/split.ts:1323-1341`); extras come from the previous encoding (`:1281-1287`). Hence step 7.
- REOPENED: the read loads a changed record and only the files whose key is not base's (`ff/read.ts:207-248`); a missing or damaged unit parks (`:68-101`).
- REOPENED: a `need` is read and decided again, at most twice (`ff/index.ts:98`, `:312-350`). Workspace needs are all known in the first decision, together with those of conversations.
- REOPENED: undo, `check-a`, oracle, then the encoder moves (`ff/index.ts:414-440`).
- REOPENED: answers persist across a partly answered set (`saveLoop.ts:1354-1371`); the restore point stays owed until a commit lands (`:2162-2163`, `:2280`).
- REOPENED: a plan that writes base's digest under an armed identity parks (`ff/guard.ts`, `saveLoop.ts:2269-2278`).
- REOPENED: the only writers of the list and of `files` are create, delete and `commitWorkspaceChange` (`workspaceModel.svelte.ts:134`, `:229`, `:341`); the last refuses only growth (`:325-339`).
- REOPENED: hooks have no path condition (`hookRules.ts`, `EVENT_RULES`); deny paths are patterns (`workspacePolicy.ts`).
- REOPENED: the script approval is read right before the run by hash (`mcp/scriptTool.ts:135-150`).
- REOPENED: releases 0.1.4 (`5c72b686f`) and 0.1.3 (`e69ebe03e`) throw in the advance on any workspace change. Neither was run.
- INHERITED FROM SIZING: `ws:` records never match Guard B; #2585 treats a merge as an ordinary commit; tool grants are bound to a definition hash. INHERITED from #2699 W6: no view holds a workspace object across an await.
- Checked by a scratch model, not by repository code: the group rule of step 4, with ids, paths and texts only. 400,000 random pairs of edits, both orders, three answers, then the first page and a third page. No path or id used twice, no changed text lost without an answer, keep mine and keep theirs mirror each other. Without the joining, two files got one path at once. With keep both, in about 0.5% of runs the orders differ in whether an unchanged text also appears under a second name.
- I ran no repository test.

## Open items
**OQ1. A file a deny rule blocks, changed in both tabs.** MC-16541 makes a "(Copy)" file, but an exact rule such as `keys.txt` would not cover it, so the assistant could read it.
- a. Recommended, and planned: for such a file keep both keeps this tab's version and saves the other tab's as a restore point, as settings do. No text is lost, no rule is bypassed, no rule is written.
- b. Make the copy and add it to the denied paths. The merge then edits settings, against "never mixed", and it fails when the list is full or the path is over 256 characters.
- c. Make the copy without protection.

Proposed Kind: product ruling.

**OQ2. A file renamed in one tab onto a name the other tab used.** MC-16541 names a file both changed and two files created under one path. This is neither.
- a. Recommended, and planned: the same row. Keep theirs also gives the renamed file its old name back, so no file disappears.
- b. No question: keep both files and add "(Copy)" to this tab's one. A file is then renamed without a message.

Proposed Kind: product ruling.

**For the Orchestrator**
- MC-16345 should be marked as lifted by this ticket when the records are written.
- If OQ1 is answered b, S4 and WU2 change and the deny-list limits need a rule. If OQ2 is answered b, only the group rule for more than one file changes.

Artifacts: this file; throwaway scratch in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/wsconflict/design-scratch/` (`sim.mjs`, `sample.mjs`, `nojoin.mjs`). Nothing in the repository was changed.
