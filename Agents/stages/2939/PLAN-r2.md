STATUS: PLAN READY

Plan r2 for #2939, Tier 2, critical contract (persisted read and write with two writers). It replaces r1 in full. Base `275817092`; every `file:line` is on it. Short paths: `ff/` = `src/ts/storage/store2/fastForward/`, `store2/` = `src/ts/storage/store2/`, `codec/` = `store2/codec/`, `ws/` = `src/ts/process/utility/workspace/`, `mcp/` = `src/ts/process/mcp/`, `T/` = `src/ts/storage/tests/store2/`.

Terms: *base* is the acknowledged encoding, *mine* this page's live list, *theirs* the peer's tree. To *park* is to stop saving with today's prompt and export. A *row* is one record in the existing conflict dialog. An *unread* file is one whose text could not be read at boot.

## Summary
- The park for workspaces both pages changed becomes a three-way merge per workspace and per file. What does not overlap merges silently; the rest becomes rows.
- New in r2: a file's path and its text are decided separately, so a rename and an edit merge (MC-16547). A rewrite with the same text is no change (MC-16549). The settings row names the parts that differ (MC-16546). A blocked file gets a restore point and no copy (MC-16545).
- Files that meet at one path are still decided as one group. The proof that no two files share a path is redone in S3 step 4 and was checked with a random model.
- The base record is kept in memory, so a collected base record changes nothing (P1).
- No format change, no migration. No edit to `commit.ts`, `saveLoop.ts` or `utilityConversation.svelte.ts`. Four new `en.ts` strings, 7 locales.
- No product question is open. Three readings of the rulings are listed under Open items.

## Requirements and scope
- In: MC-16540 to MC-16549 (all product rulings).
- Kept: edit wins over delete without a question (MC-15260), peer order (MC-14674), dialog rules (MC-2028, MC-2033, MC-2034), a workspace change does not wait for a running reply (MC-16349), a change only the peer made is taken whole (MC-16344).
- MC-16345 is a scope cut. This ticket lifts it, and its park goes away.
- Out: merging the text inside one file; merging parts of settings (rejected in MC-16543); a message about silent merges (MC-16540).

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

**1. What counts as a change (MC-16549)**
- A file has three parts that are decided apart: its **path**, its **text**, and its **unknown fields** (every field but `id`, `path`, `size`, `mtime`, `ref`, `text`). `size` goes with the text. `mtime` alone is never a change.
- Text is compared by digest. An unread file here counts as text not changed here. A file with text here and no digest in base counts as changed here.
- A file *changed* on a side when it is new, gone, or one of its three parts differs from base.
- A side that deleted a base file and holds a new one at exactly that path, with base's text and unknown fields, has rewritten it. The new entry stands for the base file, unchanged. This covers `delete_file` followed by `write_file`; imports write in place and keep the id.
- A side *changed* a workspace when `ws` differs by value, a file changed, or the record's extras differ. An equal record key is the quick "no".
- Base is known when `old.units` holds `ws:<id>` and the shape exists. Otherwise every difference between the sides counts as changed by both, and a file only one side holds stays. This is the fallback if a shape were ever missing: ask, never drop.

**2. Per workspace**

| Theirs | Mine | Result |
|---|---|---|
| Record key as in base | any | Mine: this page's own object, or its deletion |
| Changed or new | absent | Theirs. Absent here means deleted here, so it returns (MC-16542) |
| Only rewritten with the same content | deleted | Stays deleted |
| Gone | not changed (a rewrite included) | Removed, as today |
| Gone | changed | Mine, whole, no question (MC-16542) |
| Record key differs | held, record key as in base | Theirs, built as today |
| Record key differs | held, record key differs | Steps 3 to 5 |

**3. Settings.** Take the side that changed. Equal on both: theirs. Different on both: a row, see 6. `ws` is taken as one value, unknown fields included. The record extras come with `next`, because this page never edits them.

**4. Files**

*One file.*
- Held by neither side: gone. Gone on one side: it stays as the other side has it if that side changed it, else it is gone.
- Held by both: each part comes from the side that changed it, theirs when both agree. Paths agree by `workspacePathKey`. If both sides changed one part differently, the file *overlaps*.
- If the result has theirs' path, text and unknown fields, it is theirs' entry, `mtime` included. Otherwise it is this page's entry with the decided parts and the later of the two `mtime` values.

*Groups.* Join two different files when mine's path of one equals theirs' path of the other, by `workspacePathKey`. Most groups hold one file. Then per group:
- No file overlaps and all resulting paths differ: the results apply, no question. A rename chain (`a` to `b`, `b` to `c`) beside an edit of `a` merges this way.
- Two results share a path and have the same text and unknown fields: one file, the entry theirs has at that path.
- Anything else: one row for the whole group (MC-16541, MC-16548). An answer takes the group whole from one side: every file of it exactly as that side has it, a missing one included.

*Why no two files of a result can share a path.* Every result path of a file is mine's or theirs' path of that same file, in the silent case and in a row. Take two files with one path in the result.
- Same group, silent: checked above. Same group, answered: both paths come from one side, which has each path once.
- Different groups: two paths of one side differ. One of mine and one of theirs that are equal would have joined the files into one group.
- A copy's name is free in both tabs' lists and among the other copies (S4), so it meets nothing.

**5. Building a merged workspace**
- Settings as decided, then theirs' files in theirs' order. A file only this page keeps goes after its nearest kept predecessor. The workspace list is ordered by the same rule.
- Theirs' text comes from the source. If the unit's key is base's, the text comes from this page's file when that text is unchanged. If base has no digest for it, this page could not read it and the file stays unread. Otherwise the unit is a `need`: a file deleted here and renamed there, or a row whose keep theirs would need base's text. Needs are collected before asking, so nothing is asked that could not be applied.
- An unread file here takes theirs' text whenever theirs has a new one, also under keep mine.

**6. Rows**

| | File group | Settings |
|---|---|---|
| Record id | `workspace:<id>:file:<smallest member id>` | `workspace:<id>:settings` |
| Label | `workspaceFile`: workspace name, the paths of the group, mine's first | `workspaceSettings`: workspace name, the parts that differ |
| Keep mine, keep theirs | That side's state | That side's `ws` |
| Keep both, `copy` | Theirs' state, plus a copy of each file this page changed in the group | not used |
| Keep both, `restore-point` | Mine's state, and the peer's tree as restore point, when a copy would escape a deny rule or a file has no text here (S4) | Mine, and the peer's tree as restore point |
| Preselected | both | both |
| Fingerprint, each side | Per member: path, text digest or "unread", unknown fields, or absent; and which kind of keep both is offered | `valueFingerprint(ws)` |

- **Workspace name.** The name this tab shows, that is mine's, also when the tabs disagree. If it is blank: theirs' name, then the id. A name that differs is itself listed under the parts.
- **Parts (MC-16546)** compare the two tabs with each other, not with base. They are found by the raw keys of `config`: name, `enabledSkills`, `enabledMcp`, `denyTools`, `denyPaths`, `hooks`, `scripts`, `memory`, `presetId`. Everything else is "Other settings": `v`, `instructions`, `folder`, an unknown key, any other field of `ws`. The values are never interpreted, so a newer or damaged `hooks` block still reads "Hooks". A config that is not an object counts as having no keys, and "Other settings" is added; so the other tab's rules are still named. The list is never empty, because a row exists only when the two `ws` differ.
- A copy gets a fresh id, the name of S4 and every other field of this page's entry. It always gets the "(Copy)" marker, also when the name itself is free (MC-16548). It stands directly after the last file of its group. A file already in theirs' state under the same path with the same text gets no copy.
- `legacy` is `workspaces`, so a page that cannot ask parks as today.

**7. What `next` lacks.** A kept workspace or file the peer deleted is no longer in `next`. The next save would then drop the record extras, and it could not store an unread file. In that case the result carries its own copy of `next` with those extras and those old units added. `ready` gains an optional `next`, and `run` adopts that one. The units added have no digest, so they are only ever carried, never reused for new content.

**8. Apply.** One `Reflect.set` of a new array with undo and verify, as today. Workspaces the peer did not change keep this page's object by reference.

**9. Oracle.** After the apply, `readWorkspaces(db, next)` must answer, and each workspace taken whole must have the key `next` holds. This proves the list can be saved over the peer's tree, unread files included. When this page changed nothing, today's full `workspacesMatch(db, next)` stays.

**10. Guard B.** One entry with base's digest for each `wsf:` unit of base that has a digest, that `next` holds under another key or not at all, and that the result either lacks or holds with theirs' text, where that text is not base's. The last condition is new. A file whose text in the result is this page's own gets no entry: nothing was taken from the peer, and an entry could stop the page for base's text that it keeps itself.

**11. After.** `replaced(id, before, after)` runs for every workspace whose object was replaced or removed, with this page's config before and the merged one after.

### S4: copy name and deny check
1. `workspaceCopyPath(path, held)` in `ff/chatCopy.ts` keeps the folder. The extension is the text after the last dot, if the dot is not first and the extension is at most 32 bytes. An existing `(Copy)` or `(Copy N)` is removed from the stem and the first free one is added: `notes.md` gives `notes (Copy).md`, then `notes (Copy 2).md`.
2. "Free" is judged by `workspacePathKey` over the paths of **both tabs' lists** and the names given to earlier copies, in row order. So the name does not depend on the answers, and the deny check sees the final name before the question.
3. The stem is cut by code points until the segment is at most 255 bytes and the path at most 1,024. If the folder leaves no room, the copy goes to the workspace root. The result must pass `normalizeWorkspacePath`; if it does not, the name is `(Copy)` at the root, numbered as above. It never parks.
4. **Deny rules (MC-16545).** `copyEscapesDeny(config, from, to)` in `workspacePolicy.ts` uses the existing `policyViewOf` and `denyPathMatches`: `from` is denied and `to` is not. The workspace seam carries it, so the merge imports no page module. It is asked with both tabs' settings, for this page's path and the peer's path of the file.
5. If it answers yes for one file of the group, or a file to copy is unread here, the row's keep both is the restore point for the whole group. A deny rule that arrives while the dialog is open changes the kind, so the fingerprint asks again.
6. Hooks need no such check: their conditions are tools, classes, modes and text, never paths.

### S5: dialog text
`conflictLabelText` gains two cases. `rowOf` picks the note by label kind, and for a file row by `keepBoth`. `PeerConflicts.svelte` is unchanged.

| Key (`store2Boot`) | Text |
|---|---|
| `peerRecordWorkspaceFile` | `Workspace {workspace}: {path}` |
| `peerRecordWorkspaceSettings` | `Workspace {workspace}, settings that differ: {parts}` |
| `peerKeepBothWorkspaceFile` | `The other tab's version keeps the name, and this tab's version is added as a second file with "(Copy)" in its name.` |
| `peerKeepBothWorkspaceRestore` | `This tab's version stays, and the other tab's save is kept as a restore point. A restore point is temporary: newer ones replace it. Restoring it reverts everything saved after it.` |

- The last note serves the settings row and a file row without a copy.
- The part names are existing headings, so they cost no string: `utility.workspaces.nameLabel` and `.memoryHeading`, `utility.servers.workspace.heading`, `utility.library.skills.heading`, `.deny.toolsHeading`, `.deny.pathsHeading`, `.preset.heading`, `utility.hooks.heading`, `utility.scripts.heading`, and `settingsShellOtherSettings` ("Other settings"). They are joined with commas in this order: name, skills, servers, denied tools, denied paths, hooks, scripts, memory, preset, other.
- A group with several paths shows up to three, then `+N`. Names go through `shownName`, in one replace pass as for side chats.

## `mtime` and the two pages (MC-16549)
- `mtime` in each outcome: the taken side's when a file, a workspace or an answer is taken whole; theirs' when the content equals theirs'; the later of the two when the file mixes both sides or holds only this page's change; the original's for a copy.
- **Both pages end byte-equal.** Only the merging page writes the merged list. The other page then has no change against its base, or only a rewrite, and takes the record whole or file by file from theirs, `mtime` included.
- **No commit in turn.** If this page only rewrote files the peer's record also covers, every file is theirs' entry, the list equals `next`, and the plan is unchanged, so no commit follows. A page commits after a merge only when it contributes a change, or when it rewrote a file in a workspace the peer did not touch; the other page takes that and adds nothing. After the last edit each page commits at most once.
- **Guard B.** A rewrite after the merge writes the text the result holds. That is never base's digest under an armed identity, by step 10. A file created again gets a new id and matches no entry.

## Unread files

| This page | Theirs | Result |
|---|---|---|
| Unread | text changed, renamed or not | Theirs, readable again |
| Unread | only renamed | Theirs' name, still unread; `next` holds the unit |
| Unread and renamed | not changed | This page's name, still unread |
| Unread and renamed | text changed | Silent: this page's name, theirs' text |
| Unread and renamed | renamed differently | Row. Keep mine has theirs' text if there is a new one. Keep both is the restore point |
| Unread and renamed | file or workspace deleted | Stays under this page's name; the next save still names its old unit (step 7) |
| Unread and renamed onto a name theirs created | | Row; keep both is the restore point, because there is no text to copy |
| Unread and written again | not changed | This page's text |
| Edited | unread there, renamed or not | As a rename against an edit: the peer's unread file keeps base's unit, so its text is not a change |
| any | the changed unit is damaged or missing | Parks in the read, as today |

## Answers to P1 to P17
- **P1 base record absent.** It cannot be: S1 holds it from the boot, every save and every take. The base text is never needed, only its digest. A unit whose key is base's is read only when theirs names it, so it is alive in the store.
- **P2 same path added on both.** Same text converges to one file, theirs. Different text is a row.
- **P3 rename against edit.** Silent: new name, new text (MC-16547). Two different renames, or an edit on both sides, are a row.
- **P4 collisions.** Step 4.
- **P5 copy name.** S4 points 1 to 3.
- **P6 files without text.** The table above.
- **P7 settings and files.** Independent rows in one dialog, answered together. Nothing is applied until all are answered. The restore point is the peer's whole tree.
- **P8 delete against change.** Steps 2 and 4. A restored workspace has its settings whole, deny rules and hooks included. Its approvals were removed by the deleting page and are not restored.
- **P9 order.** The page that merges writes the list and the other page takes it, so both have the same order. Which of two additions comes first depends on who saved first. No code reorders workspaces or files.
- **P10 unknown data.** Workspace fields travel with the settings and extras by S1 and step 7. An unknown file field is a part of its own: it comes from the side that changed it, it keeps the file against a delete, and two different values are a row. No current build writes one, and this build copies them unchanged, so only a newer peer can cause this. A record of a newer format parks in the read.
- **P11 the dialog and a running reply.** Fingerprints cover exactly the row's data. A write to a file of the group asks that row again. A write elsewhere is picked up by the next pass and the answer holds. A rewrite with the same text does not ask.
- **P12 third page.** Each page merges against its own base. While the dialog is open, a third commit re-asks only rows whose peer side changed.
- **P13 limits.** The merge checks none. `commitWorkspaceChange` already refuses only growth, and allows shrinking and deleting.
- **P14 guard and oracle.** Steps 9 and 10.
- **P15 `workspaceReplaced`.** Settings from theirs, or a removal: servers enabled here before and not after are cut off. Settings from mine: nothing changes. A workspace that returns after a deletion here had no live config, so there is no call.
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
- Not touched: `commit.ts`, `saveLoop.ts`, `utilityConversation.svelte.ts`, `ff/read.ts`, `ff/guard.ts`, `PeerConflicts.svelte`, `workspaceModel.svelte.ts`, `server.cjs`.

## Invariants and compatibility
- **I1.** Every change of either page is in the result unless a row's answer drops it. "Change" is step 1's. An unanswered row writes nothing.
- **I2.** See P17.
- **I3, exactly what is claimed.**
  - After the second page has saved and the first has heard it, both hold the same list, byte for byte. The same holds for a third page.
  - Without a row, the two save orders give the same workspaces, settings and files (path, text, unknown fields). Not claimed equal between the orders: position, `mtime`, and which id a file has that both created with equal text.
  - With a row, keep mine in one order equals keep theirs in the other. Keep both with a copy has every changed version in either order; who keeps the name follows who saved first (MC-16541). Keep both with a restore point gives, by ruling, the version of the page that saves second.
- **I4.** No stored shape changes. `workspaceRecords` and the added units of step 7 are in memory only. Utility data stays out of `.bin` (MC-774), and the fast-forward does not run on Android (MC-350).
- **I5.** The merge writes no approval and no grant. Approvals are looked up by workspace, script and content hash right before each run. Settings are never mixed, so a deny rule or hook is lost only with the version the person dropped, and the row names the part. A copy never leaves a deny rule (S4 point 4).
- **I6.** Answers apply only while both fingerprints match (`answerFor`).
- **I7.** The unread table and P10.
- The merged list is one `Reflect.set`, and every pass encodes the workspaces, so no dirty dependency changes.

## Acceptance scenarios
- A1. Different workspaces, different files, files against settings, or a rename against an edit of one file: no message, no prompt; both tabs show the same list.
- A2. The same edit or the same new file in both tabs: no question, one file.
- A3. A file or workspace deleted in one tab and changed in the other stays, whichever saves first.
- A4. The same text changed in both, or two files made under one path: one row, keep both selected. Each answer gives what MC-16541 says, on both pages.
- A5. Files that meet at one path by a rename give one row, and no answer leaves two files with one name.
- A6. Settings changed in both: one row that names the differing parts; the result is one version whole; keep both leaves a restore point.
- A7. Rows for files, settings, a conversation and a character are answered with one Apply.
- A8. A change on either side while the dialog is open asks again for that row only.
- A9. A running reply delays nothing, and what it wrote before or during the dialog is in the result.
- A10. A store without the base record, an unread file and unknown fields lose nothing.
- A11. A merge over a limit is kept whole; afterwards new or larger files are refused.
- A12. No outcome adds an approval, opens a denied file or keeps a server open that the result turned off.
- A13. A failed apply leaves this page's list as it was and shows today's prompt with its export.
- A14. A page that cannot ask still merges silently and parks on a conflict.
- A15. A file written again with the same text neither brings back a deleted file or workspace nor asks a question, and causes no exchange of commits.
- A16. Keep both on a blocked file makes no second file; the row says that the restore point is temporary and what restoring does.

## Required tests
Pre-fix base `275817092`. Every regression row is DESIGNED, NOT DEMONSTRATED. "Parks" means the result is `{ kind: 'park', reason: 'workspaces' }` although `collect` is true. "New path" is a guard of code that does not exist on the base, so there is no pre-fix claim. "Guard" may pass before and after.

Fixture **M** for `T/workspaceMerge.test.ts`: trees from the real encoder (`encodeWith`, `encodeScoped`), the lean peer source (`changedOnly`) and `advancePrevious`. A `need` is answered from the full store, as `attemptReading` does. Each table row runs in both save orders. A *follow* step then encodes this page's commit over the adopted encoding and lets a page still at the peer's tree take it: ready, no row, equal list. Edits go through the ops of `commitWorkspaceChange`.

| Id | Scenario | Class | Pre-fix failure | Fixture |
|---|---|---|---|---|
| WM1 | A1, table: two workspaces; two files; a file added on each side; file against settings; workspace added on each side; rename against edit of the same file; rename chain `a` to `b`, `b` to `c` against an edit of `a`; a move over `b` against an edit of the moved file. Exact list with `mtime`, unchanged workspaces by reference, follow step | regression | parks | M |
| WM2 | A2, table: same text in both; two ids, one path, one text; a rename onto a name the other tab created with the same text; same settings. No row, one file, theirs' entry | regression | parks | M |
| WM3 | A3, table: file and workspace, each direction; the change is a text, a rename or a setting | regression | parks | M |
| WM4 | A4, table: edit and edit; rename and edit against edit; two different renames; two new files under one path; paths differing only in case. Row fields, three answers, copy with fresh id, "(Copy)" also when the name is free, unknown fields kept, follow step | regression | parks | M |
| WM5 | A5, table: rename here onto a file created there; delete and create here against edit there; a move over `b` against an edit of `b`; a rename chain with one overlapping text. One row per group with all paths, three answers, all paths distinct; keep theirs gives the renamed file its old name back | regression | parks | M |
| WM6 | A6: deny rules here, hooks and a script there. Three answers: `ws` equals one side whole; `restorePoint` only for both. With a file row in the same workspace, each answer combination applies | regression | parks | M |
| WM7 | A8: an answer given before this page edits the file, before the peer does, before a new file joins the group, and before a deny rule turns the copy into a restore point: asked again. A write to another file, or a rewrite with the same text: the answer holds and the write is in the result | regression | parks | M |
| WM8 | A10: this page deleted a file the peer only renamed, and both renamed a file this page also edited: `need` names the unit, then keep theirs and the silent result have the text. The full store lacks every unit only base names, base record included: WM1, WM3 and WM4 cases still give their results | regression | parks | M, base-only units removed |
| WM9 | No shape in `old`: a difference becomes a row, a file only this page holds stays | new path | n/a | M, field deleted |
| WM10 | A10: every row of the unread table except the damaged unit; workspace, file and record extras; an unknown file field set there against an edit, a delete and another value here. A workspace kept against a deletion still writes its extras and names the unread file's old unit | regression | parks | M; `flaggedWorld` for the unread file |
| WM11 | Guard entries. (a) Workspace deleted there, setting changed here: the next plan writes unchanged files and does not hit. (b) File renamed here onto a name created there, its text edited there, keep mine: no hit. (c) After a rename and edit merged, a rewrite with the same text: no hit. (d) Edited on both, keep mine, then base's text typed here: no hit. (e) After a silent merge, base's text of a file the peer edited is put back: hit | regression | parks, so no guard exists | M, `createGuardB` |
| WM12 | A12: `replaced` gets this page's config and the merged one; a server only theirs turned off is reported for keep theirs and not for keep mine | regression | parks | M, `HostState.replaced` |
| WM13 | A11: 499 files in base, one added on each page: 501 kept. `commitWorkspaceChange` then refuses a new file and a longer text, and allows a shorter text and a delete. The same at 25 MiB with sizes set in the entries | regression | parks | M |
| WM14 | I1 and I3 as a property: 300 seeded pairs of edit sequences (write, same text again, delete, delete and create again, move, move over, create, settings), both orders, each answer, then a third page with its own edit. Distinct paths and ids; no changed name, text or field lost without an answer; adding rewrites changes neither rows nor content; equal pages | regression | parks | M, `mulberry32` |
| WM15 | A14: without `collect` WM1 cases merge, WM4 and WM6 cases park with the list untouched. Without the seam all park | regression for the first, guard for the others | parks | M |
| WM16 | A merged list that cannot be saved over the peer's tree parks as `oracle` with the list before | new path | n/a | the peer's record lists a workspace twice (W-R9), with an own change |
| WM17 | A15, table, each direction: same text written again, and deleted then created again with it, against an edit, a delete, a rename and a deleted workspace. No row, the other tab's change applies. When only this page rewrote, the list is byte-equal to the peer's and the next plan is `unchanged` | regression | parks | M |
| WM18 | A6, the parts: one case per known key; `v`, `instructions`, `folder`, an unknown key and an unknown `ws` field give "other"; a part both tabs changed to the same value is not listed; a config of `v: 2`; a config that is a string on one side; a newer `hooks` block. The label has this tab's name when the names differ, theirs' when it is blank | new path | n/a | M |
| WL1 | A1 in the real loop, two files, then a rename against an edit: `applied`, one own commit with both changes, no prompt, `resolve` never called | regression | the loop parks and today's prompt is asked | `T/workspaceFastForward`, `mergeWorld` |
| WL2 | A4 and A6, each answer, file row and settings row: nothing committed while the dialog is held; the first page then hears the commit: applied, no prompt, equal list. Settings keep both: the peer's tree is in `retained` | regression | `resolve` never called | `T/ffConflictMulti`, `handOver` |
| WL3 | A8, A3: a third page commits during the dialog, once to the row's file (asked again), once to another file (not asked again, both saved) | regression | `resolve` never called | `T/ffConflictMulti`, as C-L2 |
| WL4 | A9: a live run in the workspace. (a) Silent merge applies without a wait, a later write by the run is saved with both changes. (b) During the dialog the run writes another file: one dialog, the file is saved. (c) It writes the row's file: asked again | regression | parks | `T/conversationFastForwardLoop`, `startUtilityRun`, `commitWorkspaceChange` |
| WL5 | The own commit loses its race after keep both. File row: one copy, asked once. Settings row and blocked file row: the restore point is still asked for | regression | parks before any commit | `T/ffConflictMulti`, as C-L4 and RET8 |
| WL6 | A13: a forced failing last step after a merge: `check-a`, the same list object, the store still holds the peer's tree, today's prompt asked | new path | n/a | `forcedTake` pattern of `ffIdentity.svelte.test.ts` |
| WL7 | A7: rows for a file, settings, a conversation and a character in one dialog, one Apply | regression | parks | `T/ffConflictMulti` |
| WL8 | A12 with the real host and a memory byte store: script S approved with the hash of theirs. For each answer the approvals file is byte-equal and `lookupScriptApproval` is true only when the result holds exactly that version. A workspace that returns after its deletion has none | regression | parks | `T/conversationFastForwardLoop` |
| WL9 | A15 in the loop: this page rewrites `a.md`, the peer commits an edit of `b.md`: `applied` and no own commit. The peer page takes a commit of this page while it rewrote a file itself: no commit back | regression | the loop parks | `T/workspaceFastForward`, `mergeWorld` |
| WU1 | `workspaceCopyPath`: the examples of S4; `.env`; `a.tar.gz`; existing marker; a name held only by the other tab; 255-byte and multi-byte names; a folder with no room; every result passes `normalizeWorkspacePath` | new path | n/a | `T/workspaceMerge` |
| WU2 | A16. `copyEscapesDeny`: an exact path escapes, `secrets/**` and `*.txt` do not, an unreadable config does not. Through the merge, with the rule in either tab's settings: `keepBoth` is `restore-point`, this tab's text keeps the name, `restorePoint` is set, no copy exists. With one blocked file in a group of two: the whole row is a restore point | new path | n/a | `ws/tests/workspacePolicy.test.ts`; M |
| WU3 | The shape after a boot, a scoped commit with a rekey, a pass that carried a faulted workspace, and a take: equal to that of `previousOfTree` of the same tree, no `ref` in it | new path | n/a | `T/workspaceBoot`; `expectSamePrevious` covers the advance |
| WU4 | `readWorkspaces` hashes only changed texts, adopts nothing, answers null for a faulted workspace; the deferred encoder forwards it | new path | n/a | `T/workspaceMemo`, `T/deferredPrevious` |
| WU5 | Labels and notes of all row kinds; every part name; the file row with `restore-point` has the workspace restore note; bidi characters; four paths; a name holding `{path}` or `{parts}` | new path | n/a | `T/peerUi` |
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
| LV6 | P adds a deny rule, Q a hook | The row names "Denied paths, Hooks". Keep both: Q's settings on both pages; a restore point holds P's |
| LV7 | An approved script changed on both; keep theirs, then keep mine | It asks for approval unless that exact version was approved |
| LV8 | P deletes W while Q edits a file in it, then the other way round | W stays on both pages, no question |
| LV9 | LV3 while Q's reply still writes: once another file, once `notes.md` | One dialog in the first case; asked again in the second |
| LV10 | P, Q and R each change `notes.md` | Q asks, then R asks; no text is lost with keep both; all three equal |
| LV11 | R changes another file while Q's dialog is open | Apply works at once; all three have it |
| LV12 | A 0.1.4 page beside Q | The 0.1.4 page stops with today's prompt; its export works |
| LV13 | P edits `draft.md`, Q's reply moves it to `final.md` | No message; both have `final.md` with P's text |
| LV14 | P deletes `spec.md`, Q imports the same `spec.md` again with replace | No message; `spec.md` is gone on both |
| LV15 | A rule blocks `keys.txt`; both change it; keep both | The note names the temporary restore point; no second file; Q's text under the name |

## Mutants to kill

| Mutant | Must fail |
|---|---|
| K1 both changed still parks | WM1 |
| K2 a workspace both changed is taken whole from one side | WM1 |
| K3 `mtime` counts as a change: of a file; of a workspace | WM17 |
| K4 the delete wins over a change, for a file; for a workspace | WM3 |
| K5 ids that meet at one path are not joined; the compare is by exact path | WM5; WM4 (case) |
| K6 keep theirs keeps this page's name of a renamed file | WM5 |
| K7 a preselection is applied without an answer | WM4, WL2 |
| K8 keep both puts this page's text under the name; reuses the id; copies known fields only | WM4 |
| K9 settings are merged field by field | WM6 |
| K10 settings keep both sets no restore point; a file row with a copy sets one | WM6; WM4 |
| K11 the fingerprint of mine is constant; of theirs; leaves out members of the group; leaves out the kind of keep both | WM7 |
| K12 the fingerprint covers the whole workspace | WM7, WL3 |
| K13 a text under base's key is taken from an edited file here instead of `need` | WM8 |
| K14 the rekey drops the shape; the faulted carry drops it | WU3 |
| K15 a missing shape counts as "unchanged here" | WM9 |
| K16 the kept workspace's extras, or its unread file's unit, are not added to `next` | WM10 |
| K17 an unread file becomes an empty text; is copied without text; counts as a changed text | WM10 |
| K18 guard entries ignore the result's text; an entry is made for a text of this page | WM11 (a), (b); (d) |
| K19 no guard entries after a merge | WM11 (e) |
| K20 `replaced` gets theirs' config whatever the answer | WM12 |
| K21 the merge parks or drops files over a limit | WM13 |
| K22 files only this page added are appended in id order, or lost | WM1, WM14 |
| K23 a page that cannot ask applies the preselection | WM15 |
| K24 no oracle after a merge | WM16 |
| K25 the merge waits for a running reply | WL4 |
| K26 the copy is made again after a lost race | WL5 |
| K27 the list is edited in place, so the undo restores nothing | WL6 |
| K28 a copy drops the folder or extension, is checked against one tab's list only, or exceeds the limits | WU1 |
| K29 the deny check asks only one tab's settings; it is skipped; it covers only the first file of a group | WU2 |
| K30 a file row with a restore point, or the settings row, uses the general note | WU5 |
| K31 a rename against an edit is asked; its result has the old name; the old text | WM1 |
| K32 the paths of a silently merged group are not checked against each other | WM5 |
| K33 every group with more than one file is asked | WM1 (chain) |
| K34 a file deleted and created again with the same text counts as new | WM17 |
| K35 a file with theirs' content keeps this page's `mtime` | WM17, WL9 |
| K36 two results with one path and one text are asked | WM2 |
| K37 an unknown file field is ignored: lost in a mixed file; does not hold against a delete | WM10 |
| K38 the parts are compared with base; an unknown key is left out; a config that is no object hides the other tab's keys | WM18 |
| K39 the label takes the peer's workspace name | WM18 |

## Risks and trade-offs
- R1. While the dialog is open this page's version is only in its memory, and today's automatic export does not run. Closing the tab loses it, as for every other row.
- R2. Keep mine and keep theirs drop a version without a restore point, as for conversations. A restore point is temporary: the list holds 20 and ordinary saves push the oldest out.
- R3. A running reply can write a whole file after the merge and replace the other tab's text, also right after keep both, when that text holds the name. MC-16349 accepts this for a take; I read it as covering the merge.
- R4. A reply that keeps writing the row's file makes the row ask again after each write. It ends when the reply does.
- R5. In a group of several files one answer covers them all (MC-16548), so keep mine can drop an edit of a second file, also one that did not overlap itself. The row lists the paths.
- R6. A deny rule does not follow a rename the other tab made at the same time, and that merge is now silent. The same happens in one tab.
- R7. An unread file in a workspace the peer deleted and this page kept: if its unit is still damaged, the peer parks when it reads the new commit. Nothing is lost.
- R8. A copy of `AGENTS.md` or `SKILL.md` is an ordinary file. The model no longer gets it as instructions, only the version under the name.
- R9. `workspaceRecords` keeps one copy of all settings and file entries without texts. The settings of one workspace are at most 64 KiB when written by the app; file entries are a few hundred bytes each. Not measured.
- R10. An entry of an earlier take stays armed for 5 minutes. If the person puts back the text from before that take and then answers keep mine for the same file, the page still parks as `ff-revert`. Today the same edit parks without any merge.
- R11. A file created again with the same text is matched only at its old path and only with an equal text. Deleted, created with another text and renamed in the other tab gives two files. Nothing is lost.

## Finding dispositions
The findings are those of `grill-r1.md`.

| Finding | Disposition |
|---|---|
| 1 blocked file, restore point expires | ADDRESSED. MC-16545; S4 points 4 and 5, the restore note, R2, WU2, WU5, LV15 |
| 2 rewrite with the same text counts as changed | ADDRESSED. MC-16549; S3 step 1, the `mtime` section, WM17, WL9 |
| 3 the settings row does not say what differs | ADDRESSED. MC-16546; S3 step 6, WM18, WU5 |
| 4 rename against edit is asked | ADDRESSED. MC-16547; S3 step 4, WM1, LV13 |
| 5 rename onto a used name | ADDRESSED. MC-16548; one row per group, "(Copy)" always, R5, WM5 |
| "Settled or no real choice", 11 entries | ADDRESSED, no change needed. One entry shifts: R6 now also covers a silent merge |
| Error 1: "No text is lost" is not true over time | ADDRESSED. The claim is gone; the note and R2 say it is temporary. The older rows (presets, loadouts, settings) keep their note; that text is outside this ticket |
| Error 2: "changed" counts `mtime`, the fingerprint does not | ADDRESSED. Both now use the same three parts, so a row exists only where both fingerprints differ from base |
| Error 3: the copy gets "(Copy)" even when its name is free | ADDRESSED. Now stated in step 6. MC-16548 asks for the marker, and WM4 fixes it |
| Error 4: which tab's workspace name labels a row | ADDRESSED. This tab's; blank: theirs', then the id (step 6, K39) |
| Uncertain: can a tool reach a denied path | Not traced. The plan needs only what it states: a copy is not made where a rule covers the name and not the copy |
| Uncertain: the live dialog with many rows | Not observed. LV3 to LV11 use few rows; "Same choice for all" exists |

## Premises
All read by me on the base unless marked. "r1" marks a premise I reopened for r1 and carried over.
- REOPENED: the park and its compare (`ff/prepare.ts:1217-1238`); the whole take, which uses this page's text when the unit's key is base's (`:198-258`).
- REOPENED: file entries hold every field but `text`, and unknown ones pass the parser (`codec/split.ts:1225-1258`, `format/schema.ts:829-851`). A file is keyed by its id, so a rename rewrites only the record; an unread file is stored only through base's unit under its identity or a `ref` field (`split.ts:1323-1341`); extras come from the previous encoding (`:1281-1287`).
- REOPENED: a write to an existing path keeps the id, sets `mtime` and spreads the other fields; a move keeps the id; a delete and a later write give a new id (`workspaceModel.svelte.ts:254-343`). `move_file` with `overwrite` deletes the target first (`mcp/workspaceclient.ts`). Both imports send only writes, also for an equal text (`workspaceFiles.ts:111-122`, `workspaceZip.ts`).
- REOPENED: `mtime` is read by no decision in the app, only listed by the file tools.
- REOPENED: an equal text under the same identity keeps base's unit, by digest (`codec/reuse.ts`, `putText`).
- REOPENED: an unchanged plan ends as saved without a commit (`saveLoop.ts:2259-2269`); the guard is asked right after that (`:2270-2279`) and matches an identity with its digest (`ff/guard.ts`); a new entry for an identity replaces the old one.
- REOPENED: `restorePoint` sets `keepPreviousOwed` (`saveLoop.ts:2162-2163`, `:2280`); 20 restore points at most (`commitKey.ts:13`), one per 5 minutes from ordinary saves (`commit.ts:35`, `:308-318`).
- REOPENED: answers, fingerprints and labels (`ff/records.ts`), `rowOf`, `shownName` (`store2/ui/peerUi.ts`); a row's label and note are plain text (`PeerConflicts.svelte`).
- REOPENED: the config keys and which shapes are unreadable (`workspaceConfig.ts`, `classifyConfig`). No code writes `instructions`. The headings named in S5 exist in `en.ts`.
- REOPENED: deny paths are patterns, and an unreadable config denies everything (`workspacePolicy.ts`).
- REOPENED: a `need` is read and decided again (`ff/index.ts:307-354`); undo, `check-a`, oracle, then the encoder moves (`:414-440`).
- REOPENED, r1: base holds no record body and the rekey copies `objects` field by field (`codec/scoped.ts:885-918`); the read loads a changed record and only the files whose key is not base's (`ff/read.ts:207-248`; read again for r2); answers persist across a partly answered set (`saveLoop.ts:1354-1371`); hooks have no path condition (`hookRules.ts`); the script approval is read right before the run by hash (`mcp/scriptTool.ts:135-150`); releases 0.1.4 (`5c72b686f`) and 0.1.3 (`e69ebe03e`) throw in the advance on any workspace change, neither was run.
- INHERITED FROM SIZING: `ws:` records never match Guard B; #2585 treats a merge as an ordinary commit; tool grants are bound to a definition hash. INHERITED from #2699 W6: no view holds a workspace object across an await.
- **The random model**, not repository code: step 4 with ids, paths, texts, unknown fields, unread files and `mtime`. 200,000 pairs of edit sequences (moves over a file included) with three answers each. No path or id twice; no changed name, text or field lost without an answer; both orders ask equally often and mirror each other; added rewrites change neither rows nor content; a page that only rewrote ends with the peer's list. The two-order checks leave out pairs with unread files.
- The model also ran 50,000 loops of two pages over one store with edits, rewrites and random answers. After the last edit there were at most two commits, one per page, and equal lists. Unread files were not part of the loops.
- Two controls failed as they must: without the joining two files got one path, and without the match of a re-created file a rewrite brought a deleted file back. A third, without the one-file rule of K36, passed: that rule only avoids a needless question.
- With keep both, in about 0.7% of the pairs the two orders differ in whether an unchanged or deleted text is also there.
- I ran no repository test.

## Open items
No product question is open. Three readings, for the Orchestrator to confirm or send on:
1. **Unknown file field.** MC-16549 says only a different text or name counts as a change. I read it as being about rewrites. An unknown field from a newer build is therefore treated as a change that is kept (P10), in line with MC-350. No current build can cause it.
2. **Same name and same text after a rename.** MC-16548 asks when different files want one name. If their texts are equal too, the plan keeps one file without a question, as for two equal new files.
3. **Unread file in a row.** Keep both is then a restore point, because there is no text to copy. MC-16545 names only blocked files.

For the records: MC-16345 should be marked as lifted by this ticket.

Artifacts: this file; throwaway scratch in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/wsconflict/design-scratch-r2/` (`sim2.mjs`, `one.mjs`). Nothing in the repository was changed.
