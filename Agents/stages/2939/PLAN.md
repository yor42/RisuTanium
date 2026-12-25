STATUS: PLAN READY

Plan r3 for #2939, Tier 2, critical contract (persisted read and write with two writers). It replaces r2 in full; the table "Changes from r2" lists every place that differs. Base `275817092`; every `file:line` is on it. Short paths: `ff/` = `src/ts/storage/store2/fastForward/`, `store2/` = `src/ts/storage/store2/`, `codec/` = `store2/codec/`, `ws/` = `src/ts/process/utility/workspace/`, `mcp/` = `src/ts/process/mcp/`, `T/` = `src/ts/storage/tests/store2/`.

Terms: *base* is the acknowledged encoding, *mine* this page's live list, *theirs* the peer's tree. To *park* is to stop saving with today's prompt and export. A *row* is one record in the existing conflict dialog. An *unread* file is one whose text could not be read at boot. A text *leaves a rule* when a deny rule covers the path at which a tab holds it and not the path it would get (S4 point 4).

## Summary
- The park for workspaces both pages changed becomes a three-way merge per workspace and per file. What does not overlap merges silently; the rest becomes rows.
- New in r3: a rename and an edit that would take a changed text out of a deny rule are asked, with a restore point as keep both (MC-16545, extended). What a rule still does not protect is stated in one table (S4).
- New in r3: a workspace that returns after a deletion here gets its texts from the store, and the merge refuses a result with a text missing.
- New in r3: the base record is kept in the map that already carries the record extras, not in a second one.
- Unchanged: path and text are decided separately (MC-16547), a rewrite with the same text is no change (MC-16549), the settings row names the parts that differ (MC-16546), files that meet at one path are one row (MC-16548).
- No format change, no migration. No edit to `commit.ts`, `saveLoop.ts` or `utilityConversation.svelte.ts`. Four new `en.ts` strings, 7 locales.
- The random model was extended with deny rules and case-only renames: 680,000 pairs, no failure.
- No product question is open.

## Changes from r2

| Place | Change | Finding |
|---|---|---|
| S1, P1, WU3, K14 | `objects.workspaces` holds the whole record; no `workspaceRecords`; the unchanged branch of the advance needs no edit | E-1, Simpler path |
| S3 step 1, step 4, I1, I3, WM1, K44 | "Changed" compares paths exactly; only "both changed, do they agree" uses the key | E-3 |
| S3 step 4 (last check), step 6, S4 points 4 to 6, I5, R6, R12, WM7, WM14, WM19, WL2, LV16, K40, K47 | The deny check for silent results, and what holds elsewhere | S-1 |
| S3 step 5, unread table, WM19 (e), K41 | An unread file does not take a text out of a rule under keep mine | S-1 (found while checking the other results) |
| S3 step 5, step 9, R13, WM3, WM20, WU6, K42, K43 | Returned workspace as a `need`; refusal of a missing text; what step 9 cannot see | S-2 |
| S3 step 7, R7, WM10 | The exception to the build's rule, and what the peer meets | E-2 |
| S3 step 9, WM16, K45 | A test for the second half of the oracle | Check 7 |
| S3 step 10, R10, WL10, K46 | An answer that keeps this page's text disarms an older entry for it | Non-blocking |
| Open items | The Orchestrator's note is folded in | |

## Requirements and scope
- In: MC-16540 to MC-16549 (all product rulings).
- Kept: edit wins over delete without a question (MC-15260), peer order (MC-14674), dialog rules (MC-2028, MC-2033, MC-2034), a workspace change does not wait for a running reply (MC-16349), a change only the peer made is taken whole (MC-16344).
- MC-16345 is a scope cut. This ticket lifts it, and its park goes away.
- Out: merging the text inside one file; merging parts of settings (rejected in MC-16543); a message about silent merges (MC-16540).

## Approach and stages
One PR. Order S1 to S5.

| Slice | Content | Files |
|---|---|---|
| S1 | Base record in memory | `codec/types.ts`, `codec/split.ts`, `store2/previousOfTree.ts`, `ff/advancePrevious.ts` |
| S2 | What this page's list encodes to, per file | `codec/split.ts`, `store2/saveEncoder.ts`, `store2/deferredPrevious.ts` |
| S3 | The merge | new `ff/workspaceMerge.ts`, `ff/prepare.ts`, `ff/index.ts`, `ff/records.ts` |
| S4 | Copy name, deny check | `ff/chatCopy.ts`, `ws/workspacePolicy.ts` |
| S5 | Dialog text | `store2/ui/peerUi.ts`, `en.ts`, 7 locales |

### S1: base record in memory
1. `objects.workspaces` keeps its type (workspace id to plain object) and changes its content: from the record's unknown top-level fields to the **whole record without `v` and without each file's `ref`**, unknown fields included. In memory only, as today. It now has an entry for every workspace and is absent only when there is none.
2. One helper builds the entry from a record. Three places fill the map today and use it: `previousOfTree`, `registerWorkspaces` in `advancePrevious` (an unchanged record keeps base's entry), and `emitWorkspaces`, which now stores the record it wrote instead of the extras it read.
3. A workspace held whole because it could not be read keeps the previous entry, as the extras do today.
4. **Why one map.** The map has one reader of its content, `emitWorkspaces`. It spreads the entry beneath `v`, `ws` and `files`, which always win, and the record is written as canonical JSON with sorted keys. So a whole record there writes the same bytes as the extras alone. Every other place only passes the map on: the unchanged branch of the advance, the rekey in `codec/scoped.ts`, `finishTree`, `withoutDigests`. A second map would have to be added to each of them, and the one r2 forgot would have made every page ask about everything. Leaving out `ref` keeps the plain copy in the rekey correct, because refs change there.
5. The cost: five assertions on the content of the map in two tests of `T/workspaceBoot.test.ts` ("the boot previous holds the extras", "the record the next pass writes keeps the extras") change to the new content. The test that an extra named like a known field never wins stays as it is and now guards point 4.

### S2: per-file answers from the encoder
`codec/split.ts` exports `readWorkspaces(db, against, options)`. It runs the pass `workspacesMatch` runs today and returns, per workspace, the plain record, its record key, and per file the fields, text, key and digest; `null` on any fault. `workspacesMatch` becomes a compare over it and keeps its signature. `SaveEncoder` and `deferredPrevious` expose it with the workspace memo and adopt nothing. The cost is that of today's compare.

### S3: the merge (`ff/workspaceMerge.ts`)
`workspaceStep` moves here. The input is `db`, `old`, `target`, `next`, the seam, both encoder functions, `collect`, `answers`, `newId`. The result is park, need, conflict or ok, as for conversations. It runs only when the peer's record list differs.

**1. What counts as a change (MC-16549)**
- A file has three parts that are decided apart: its **path**, its **text**, and its **unknown fields** (every field but `id`, `path`, `size`, `mtime`, `ref`, `text`). `size` goes with the text. `mtime` alone is never a change.
- Paths are compared exactly here, so a rename that changes only the case is a change.
- Text is compared by digest. An unread file here counts as text not changed here. A file with text here and no digest in base counts as changed here.
- A file *changed* on a side when it is new, gone, or one of its three parts differs from base.
- A side that deleted a base file and holds a new one at exactly that path, with base's text and unknown fields, has rewritten it. The new entry stands for the base file, unchanged. This covers `delete_file` followed by `write_file`; imports write in place and keep the id.
- A side *changed* a workspace when `ws` differs by value, a file changed, or the record's extras differ. An equal record key is the quick "no".
- Base is known when `old.units` holds `ws:<id>` and the map of S1 has its entry. Otherwise every difference between the sides counts as changed by both, and a file only one side holds stays. This is the fallback if an entry were ever missing: ask, never drop.

**2. Per workspace**

| Theirs | Mine | Result |
|---|---|---|
| Record key as in base | any | Mine: this page's own object, or its deletion |
| Changed or new | absent | Theirs. Absent here means deleted here, so it returns (MC-16542), with every text (step 5) |
| Only rewritten with the same content | deleted | Stays deleted |
| Gone | not changed (a rewrite included) | Removed, as today |
| Gone | changed | Mine, whole, no question (MC-16542) |
| Record key differs | held, record key as in base | Theirs, built as today |
| Record key differs | held, record key differs | Steps 3 to 5 |

**3. Settings.** Take the side that changed. Equal on both: theirs. Different on both: a row, see 6. `ws` is taken as one value, unknown fields included. The record extras come with `next`, because this page never edits them.

**4. Files**

*One file.*
- Held by neither side: gone. Gone on one side: it stays as the other side has it if that side changed it, else it is gone.
- Held by both: each part comes from the side that changed it, theirs when both changed it and agree. Two changed paths agree when they are equal by `workspacePathKey`: two renames that differ only in case give theirs' spelling. If both sides changed one part differently, the file *overlaps*.
- If the result has theirs' path, text and unknown fields, it is theirs' entry, `mtime` included. Otherwise it is this page's entry with the decided parts and the later of the two `mtime` values.

*Groups.* Join two different files when mine's path of one equals theirs' path of the other, by `workspacePathKey`. Most groups hold one file. Then per group:
- No file overlaps, all resulting paths differ and no changed text leaves a rule (next paragraph): the results apply, no question. A rename chain (`a` to `b`, `b` to `c`) beside an edit of `a` merges this way.
- Two results share a path and have the same text and unknown fields: one file, the entry theirs has at that path.
- Anything else: one row for the whole group (MC-16541, MC-16548). An answer takes the group whole from one side: every file of it exactly as that side has it, a missing one included.

*The deny check (MC-16545, extended).* It is asked only of a group that would otherwise apply silently. For each file of the result, and for each side that changed its text: does the text leave a rule between that side's path of the file and the path in the result? One yes makes the whole group one row, and its keep both is the restore point.
- Only a mix can say yes: one side's text under the other side's new name. A file that is as one side has it stays at that side's path. So a new file, a file or workspace kept against a deletion, and a file only one side touched never ask.
- A text neither side changed does not count (R6). A text both changed to the same counts for both.

*Why no two files of a result can share a path.* Every result path of a file is mine's or theirs' path of that same file, in the silent case and in a row. Take two files with one path in the result.
- Same group, silent: checked above. Same group, answered: both paths come from one side, which has each path once.
- Different groups: two paths of one side differ. One of mine and one of theirs that are equal would have joined the files into one group.
- A copy's name is free in both tabs' lists and among the other copies (S4), so it meets nothing.

**5. Building a merged workspace**
- Settings as decided, then theirs' files in theirs' order. A file only this page keeps goes after its nearest kept predecessor. The workspace list is ordered by the same rule.
- Theirs' text comes from the source. If the unit's key is base's, the text comes from this page's file when that text is unchanged. If base has no digest for it, this page could not read it and the file stays unread. Otherwise the unit is a `need`, because the first read skips every unit that has base's key: **every unchanged file of a workspace that returns after a deletion here**, a file deleted here and renamed there, a row whose keep theirs would need base's text. Needs are collected before asking, so nothing is asked that could not be applied.
- An unread file here takes theirs' text whenever theirs has a new one, also under keep mine. The one exception: when that text would leave a rule, keep mine and keep both leave the file unread under this page's name (step 7 carries its old unit).
- **Refusal.** Before anything is applied, every file of the result must have a text, except in two cases: it names base's unit and base has no digest for that unit; or this page's own entry has no text and base has no unit for it (a file an import flagged). Anything else throws, and the page parks with nothing written. The function that answers this is exported and tested alone (WU6), because with a correct step 5 it never fires.

**6. Rows**

| | File group | Settings |
|---|---|---|
| Record id | `workspace:<id>:file:<smallest member id>` | `workspace:<id>:settings` |
| Label | `workspaceFile`: workspace name, the paths of the group, mine's first | `workspaceSettings`: workspace name, the parts that differ |
| Keep mine, keep theirs | That side's state | That side's `ws` |
| Keep both, `copy` | Theirs' state, plus a copy of each file this page changed in the group | not used |
| Keep both, `restore-point` | Mine's state, and the peer's tree as restore point, when the deny check of step 4 made the row, a copy would leave a rule, or a file to copy has no text here (S4) | Mine, and the peer's tree as restore point |
| Preselected | both | both |
| Fingerprint, each side | Per member: path, text digest or "unread", unknown fields, or absent; and which kind of keep both is offered | `valueFingerprint(ws)` |

- **Workspace name.** The name this tab shows, that is mine's, also when the tabs disagree. If it is blank: theirs' name, then the id. A name that differs is itself listed under the parts.
- **Parts (MC-16546)** compare the two tabs with each other, not with base. They are found by the raw keys of `config`: name, `enabledSkills`, `enabledMcp`, `denyTools`, `denyPaths`, `hooks`, `scripts`, `memory`, `presetId`. Everything else is "Other settings": `v`, `instructions`, `folder`, an unknown key, any other field of `ws`. The values are never interpreted, so a newer or damaged `hooks` block still reads "Hooks". A config that is not an object counts as having no keys, and "Other settings" is added; so the other tab's rules are still named. The list is never empty, because a row exists only when the two `ws` differ.
- A copy gets a fresh id, the name of S4 and every other field of this page's entry. It always gets the "(Copy)" marker, also when the name itself is free (MC-16548). It stands directly after the last file of its group. A file already in theirs' state under the same path with the same text gets no copy.
- `legacy` is `workspaces`, so a page that cannot ask parks as today.

**7. What `next` lacks.** A kept workspace or file the peer deleted is no longer in `next`. The next save would then drop the record extras, and it could not store an unread file. The same holds for an unread file that step 5 keeps against theirs' new text: `next` names the new unit. In these cases the result carries its own copy of `next` with base's map entry and base's units for those files. `ready` gains an optional `next`, and `run` adopts that one. The units added have no digest, so they are only ever carried, never reused for new content.

This is a deliberate exception to a rule of `CommitRequest.build` (`commit.ts`): a commit may name an existing unit only if a manifest in the commit key names it, or garbage collection may delete it. Such a unit may be named by the old base only. It is accepted because only a file without a text here is carried this way, so its unit was missing or damaged when this page booted. Collection takes a unit on its third sighting, each at least a day apart. The most it can cost is bytes that already did not read. R7 says what the peer meets.

**8. Apply.** One `Reflect.set` of a new array with undo and verify, as today. Workspaces the peer did not change keep this page's object by reference.

**9. Oracle.** After the apply, `readWorkspaces(db, next)`, with the `next` the result adopts, must answer, and each workspace taken whole must have the key `next` holds. This proves the list can be saved over the peer's tree, unread files included. It does not prove that a text is there: a file without one is encoded by its old unit and gives the same key. That is what the refusal in step 5 is for. When this page changed nothing, today's full `workspacesMatch(db, next)` stays.

**10. Guard B.** One entry with base's digest for each `wsf:` unit of base that has a digest, that `next` holds under another key or not at all, and that the result either lacks or holds with theirs' text, where that text is not base's. The last condition is new. A file whose text in the result is this page's own gets no entry: nothing was taken from the peer, and an entry could stop the page for base's text that it keeps itself.

An entry of an **earlier** take can still be armed for such a file. When a file row was answered and the result keeps this page's text under its id, the result names that identity with its digest. After arming, `run` asks `guard.check` with exactly those and disarms the unit entries that hit. `guard.ts` stays as it is. This covers answered rows only: in a silent merge the old text may come from a stale writer, which is what the entry is there to stop.

**11. After.** `replaced(id, before, after)` runs for every workspace whose object was replaced or removed, with this page's config before and the merged one after.

### S4: copy name and deny check
1. `workspaceCopyPath(path, held)` in `ff/chatCopy.ts` keeps the folder. The extension is the text after the last dot, if the dot is not first and the extension is at most 32 bytes. An existing `(Copy)` or `(Copy N)` is removed from the stem and the first free one is added: `notes.md` gives `notes (Copy).md`, then `notes (Copy 2).md`.
2. "Free" is judged by `workspacePathKey` over the paths of **both tabs' lists** and the names given to earlier copies, in row order. So the name does not depend on the answers, and the deny check sees the final name before the question.
3. The stem is cut by code points until the segment is at most 255 bytes and the path at most 1,024. If the folder leaves no room, the copy goes to the workspace root. The result must pass `normalizeWorkspacePath`; if it does not, the name is `(Copy)` at the root, numbered as above. It never parks.
4. **Deny rules (MC-16545).** `leavesDenyRule(config, from, to)` in `workspacePolicy.ts` uses the existing `policyViewOf` and `denyPathMatches`: `from` is denied and `to` is not. The workspace seam carries it, so the merge imports no page module. It is asked with this tab's settings and with the other tab's, each alone; one yes is enough. The settings of the result are not used, so whether a file is asked never depends on another row's answer (R12). It has two users:
   - the silent results of step 4: from the path of each side that changed the text, to the path in the result;
   - a "(Copy)" name: from this page's path and from the peer's path of the file, to the copy's path.
5. If a copy says yes for one file of the group, or a file to copy is unread here, the row's keep both is the restore point for the whole group. A deny rule that arrives while the dialog is open changes the kind of the row or creates it, so it is asked again or for the first time.
6. Hooks need no such check: their conditions are tools, classes, modes and text, never paths.

**What each answer gives** when one tab moved `keys.txt` to `config/keys.txt` and the other blocked `keys.txt` and wrote a new text in it. The settings are the blocking tab's, because only that tab changed them.

| Answer | On the tab that moved the file | On the tab that wrote the text |
|---|---|---|
| Keep mine | `config/keys.txt` with the old text; the new text is dropped | `keys.txt` with the new text, blocked; the move is dropped |
| Keep theirs | `keys.txt` with the new text, blocked | `config/keys.txt` with the old text |
| Keep both | As keep mine; the new text is in the restore point | As keep mine; the move is in the restore point |

No answer puts the new text under a name the rule does not cover. The old text under `config/keys.txt` was already readable in the tab that moved it.

**The other results, and what holds there**

| Result | Can the assistant read a text it could not read before? |
|---|---|
| Silent mix of name and text | No, step 4 asks |
| Copy | No, point 5 |
| Answered file row | No name and text are mixed. The unread file of step 5 is the one case that would, and it does not |
| New file; file or workspace kept against a deletion; workspace taken whole | The text stays at its tab's own path, and a returned workspace has its own rules |
| Rule against a move of a file whose text did not change | Yes, silent: the text stands under the new name, where the other tab could already read it (R6) |
| Rule removed in one tab, text changed in the other | Yes, silent: only one tab changed the settings and the person removed the rule there (MC-16540) |
| Settings row answered with the version that lacks the rule | Yes. A file the other tab wrote under its rule is then uncovered, also when that file has no row of its own. Keep both, the preselection, does this when the rule is the other tab's. MC-16543 takes settings whole, and the row names "Denied paths" for this reason (MC-16546) |
| Restoring the restore point | No, it brings the rules of that save back with its files |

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
| Unread and renamed | text changed | Silent: this page's name, theirs' text. If that text would leave a rule: row; keep theirs is theirs' name and text, keep mine and keep both leave the file unread under this page's name, and keep both has the restore point |
| Unread and renamed | renamed differently | Row. Keep mine has theirs' text if there is a new one and it does not leave a rule. Keep both is the restore point |
| Unread and renamed | file or workspace deleted | Stays under this page's name; the next save still names its old unit (step 7) |
| Unread and renamed onto a name theirs created | | Row; keep both is the restore point, because there is no text to copy |
| Unread and written again | not changed | This page's text |
| Edited | unread there, renamed or not | As a rename against an edit: the peer's unread file keeps base's unit, so its text is not a change |
| any | a unit the read or a `need` asks for is damaged or missing | Parks, as today |

## Answers to P1 to P17
- **P1 base record absent.** It cannot be: S1 holds it from the boot, every save and every take. The base text is never compared, only its digest. A unit whose key is base's is read only when theirs names it, so it is alive in the store.
- **P2 same path added on both.** Same text converges to one file, theirs. Different text is a row.
- **P3 rename against edit.** Silent: new name, new text (MC-16547), unless the text would leave a rule (MC-16545). Two different renames, or an edit on both sides, are a row.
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
- **P14 guard and oracle.** Steps 5 (refusal), 9 and 10.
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
- Code: the files of S1 to S5; `codec/index.ts` for exports; `codec/scoped.ts` only for its comment on the map.
- Tests: new `T/workspaceMerge.test.ts`; `T/workspaceFastForward.test.ts`, `T/ffConflictMulti.test.ts`, `T/conversationFastForwardLoop.test.ts`, `T/workspaceBoot.test.ts`, `T/workspaceMemo.test.ts`, `T/deferredPrevious.test.ts`, `T/peerUi.test.ts`, `ws/tests/workspacePolicy.test.ts`; `T/ffFixtures.ts` (the test host's workspace seam gets the real `leavesDenyRule`).
- Not touched: `commit.ts`, `saveLoop.ts`, `utilityConversation.svelte.ts`, `ff/read.ts`, `ff/guard.ts`, `PeerConflicts.svelte`, `workspaceModel.svelte.ts`, `server.cjs`.

## Invariants and compatibility
- **I1.** Every change of either page is in the result unless a row's answer drops it. "Change" is step 1's. One exception: of two renames of one file that differ only in case, theirs' spelling stands. An unanswered row writes nothing.
- **I2.** See P17.
- **I3, exactly what is claimed.**
  - After the second page has saved and the first has heard it, both hold the same list, byte for byte. The same holds for a third page.
  - Without a row, the two save orders give the same workspaces, settings and files (path, text, unknown fields); a path renamed by both may differ in case. Not claimed equal between the orders: position, `mtime`, and which id a file has that both created with equal text.
  - With a row, keep mine in one order equals keep theirs in the other. Keep both with a copy has every changed version in either order; who keeps the name follows who saved first (MC-16541). Keep both with a restore point gives, by ruling, the version of the page that saves second.
- **I4.** No stored shape changes. The map of S1 and the units of step 7 are in memory only. Utility data stays out of `.bin` (MC-774), and the fast-forward does not run on Android (MC-350).
- **I5.** The merge writes no approval and no grant. Approvals are looked up by workspace, script and content hash right before each run. Settings are never mixed, so a deny rule or hook is lost only with the version the person dropped, and the row names the part. No silent merge, copy or answer of a file row puts a changed text from a path a rule covers to a path that rule does not cover. It does not claim that a rule follows a file, or that a rule survives its removal or a settings answer: the table in S4 lists those cases.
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
- A17. A text written under a blocked path is never moved to an unblocked name by a merge without a question; both tabs' order gives the same row.
- A18. A workspace deleted in one tab and changed in the other returns with the text of every file.

## Required tests
Pre-fix base `275817092`. Every regression row is DESIGNED, NOT DEMONSTRATED. "Parks" means the result is `{ kind: 'park', reason: 'workspaces' }` although `collect` is true. "New path" is a guard of code that does not exist on the base, so there is no pre-fix claim. "Guard" may pass before and after.

Fixture **M** for `T/workspaceMerge.test.ts`: trees from the real encoder (`encodeWith`, `encodeScoped`), the lean peer source (`changedOnly`) and `advancePrevious`. A `need` is answered from the full store, as `attemptReading` does. Each table row runs in both save orders. A *follow* step then encodes this page's commit over the adopted encoding and lets a page still at the peer's tree take it: ready, no row, equal list. Edits go through the ops of `commitWorkspaceChange`.

| Id | Scenario | Class | Pre-fix failure | Fixture |
|---|---|---|---|---|
| WM1 | A1, table: two workspaces; two files; a file added on each side; file against settings; workspace added on each side; rename against edit of the same file; rename chain `a` to `b`, `b` to `c` against an edit of `a`; a move over `b` against an edit of the moved file; a rename that changes only the case, against no change and against an edit. Exact list with `mtime`, unchanged workspaces by reference, follow step | regression | parks | M |
| WM2 | A2, table: same text in both; two ids, one path, one text; a rename onto a name the other tab created with the same text; same settings. No row, one file, theirs' entry | regression | parks | M |
| WM3 | A3, table: file and workspace, each direction; the change is a text, a rename or a setting. The workspace holds a second file nobody changed, and every text of the result is compared | regression | parks | M |
| WM4 | A4, table: edit and edit; rename and edit against edit; two different renames; two new files under one path; paths differing only in case. Row fields, three answers, copy with fresh id, "(Copy)" also when the name is free, unknown fields kept, follow step | regression | parks | M |
| WM5 | A5, table: rename here onto a file created there; delete and create here against edit there; a move over `b` against an edit of `b`; a rename chain with one overlapping text. One row per group with all paths, three answers, all paths distinct; keep theirs gives the renamed file its old name back | regression | parks | M |
| WM6 | A6: deny rules here, hooks and a script there. Three answers: `ws` equals one side whole; `restorePoint` only for both. With a file row in the same workspace, each answer combination applies | regression | parks | M |
| WM7 | A8: an answer given before this page edits the file, before the peer does, before a new file joins the group, before a deny rule turns the copy into a restore point: asked again. A rule that arrives after a silent plan turns a rename against an edit into a row. A write to another file, or a rewrite with the same text: the answer holds and the write is in the result | regression | parks | M |
| WM8 | A10: this page deleted a file the peer only renamed, and both renamed a file this page also edited: `need` names the unit, then keep theirs and the silent result have the text. The full store lacks every unit only base names, base record included: WM1, WM3 and WM4 cases still give their results | regression | parks | M, base-only units removed |
| WM9 | No map entry in `old`: a difference becomes a row, a file only this page holds stays | new path | n/a | M, field deleted |
| WM10 | A10: every row of the unread table except the damaged unit; workspace, file and record extras; an unknown file field set there against an edit, a delete and another value here. A workspace kept against a deletion still writes its extras and names the unread file's old unit. For the rows whose kept file names a unit the peer's tree does not, the follow step is replaced: `readPeerTree` at the peer's encoding answers park `structure`, and the peer's list is untouched | regression | parks | M; `flaggedWorld` for the unread file |
| WM11 | Guard entries. (a) Workspace deleted there, setting changed here: the next plan writes unchanged files and does not hit. (b) File renamed here onto a name created there, its text edited there, keep mine: no hit. (c) After a rename and edit merged, a rewrite with the same text: no hit. (d) Edited on both, keep mine, then base's text typed here: no hit. (e) After a silent merge, base's text of a file the peer edited is put back: hit | regression | parks, so no guard exists | M, `createGuardB` |
| WM12 | A12: `replaced` gets this page's config and the merged one; a server only theirs turned off is reported for keep theirs and not for keep mine | regression | parks | M, `HostState.replaced` |
| WM13 | A11: 499 files in base, one added on each page: 501 kept. `commitWorkspaceChange` then refuses a new file and a longer text, and allows a shorter text and a delete. The same at 25 MiB with sizes set in the entries | regression | parks | M |
| WM14 | I1 and I3 as a property: 300 seeded pairs of edit sequences (write, same text again, delete, delete and create again, move, move over, a move that changes only the case, create, settings, deny rules added and removed), both orders, each answer, then a third page with its own edit. Distinct paths and ids; no changed name, text or field lost without an answer; no changed text at a path a rule does not cover when that rule covered every place it stood; adding rewrites changes neither rows nor content; equal pages | regression | parks | M, `mulberry32` |
| WM15 | A14: without `collect` WM1 cases merge, WM4 and WM6 cases park with the list untouched. Without the seam all park | regression for the first, guard for the others | parks | M |
| WM16 | A merged list that cannot be saved over the peer's tree parks as `oracle` with the list before: (a) the peer lists a workspace twice; (b) this page changed `w1`, and the peer's record of `w2` holds a stray `ws.files`, so `w2` taken whole does not encode to the key `next` holds | new path | n/a | as W-R9, the peer's record or manifest written by hand, with an own change |
| WM17 | A15, table, each direction: same text written again, and deleted then created again with it, against an edit, a delete, a rename and a deleted workspace. No row, the other tab's change applies. When only this page rewrote, the list is byte-equal to the peer's and the next plan is `unchanged` | regression | parks | M |
| WM18 | A6, the parts: one case per known key; `v`, `instructions`, `folder`, an unknown key and an unknown `ws` field give "other"; a part both tabs changed to the same value is not listed; a config of `v: 2`; a config that is a string on one side; a newer `hooks` block. The label has this tab's name when the names differ, theirs' when it is blank | new path | n/a | M |
| WM19 | A17, table, both orders: (a) rule and new text here or there, a move in the other tab: one row with both paths, keep both preselected and `restore-point`, no copy; the three answers as in S4. (b) The rule only in the settings of the tab that moved. (c) The same with a settings row beside it: the settings row names the denied paths, and each combination of answers applies. (d) A chain of renames with one such text: one row for the group. (e) An unread file renamed here, theirs a new text under a rule: keep mine and keep both leave it without a text and the next record names its old unit (follow step as in WM10), keep theirs has theirs' name and text. (f) Silent: a rule that covers both names, a text nobody changed, a new file, a rule neither path meets, a config that cannot be read in one tab | regression; (f) guard | parks | M |
| WM20 | A18: this page deleted a workspace of three files, one of them unread. The peer changed only its name, a setting, or one text. `need` names exactly the unchanged readable units; decided again, the workspace has every readable text and one unread file; the next plan is `unchanged`. The other order: the workspace stays by reference | regression | parks | M; `flaggedWorld` |
| WL1 | A1 in the real loop, two files, then a rename against an edit: `applied`, one own commit with both changes, no prompt, `resolve` never called | regression | the loop parks and today's prompt is asked | `T/workspaceFastForward`, `mergeWorld` |
| WL2 | A4 and A6, each answer, file row and settings row: nothing committed while the dialog is held; the first page then hears the commit: applied, no prompt, equal list. Settings keep both, and a rename against a blocked new text with keep both: the peer's tree is in `retained` | regression | `resolve` never called | `T/ffConflictMulti`, `handOver` |
| WL3 | A8, A3: a third page commits during the dialog, once to the row's file (asked again), once to another file (not asked again, both saved) | regression | `resolve` never called | `T/ffConflictMulti`, as C-L2 |
| WL4 | A9: a live run in the workspace. (a) Silent merge applies without a wait, a later write by the run is saved with both changes. (b) During the dialog the run writes another file: one dialog, the file is saved. (c) It writes the row's file: asked again | regression | parks | `T/conversationFastForwardLoop`, `startUtilityRun`, `commitWorkspaceChange` |
| WL5 | The own commit loses its race after keep both. File row: one copy, asked once. Settings row and blocked file row: the restore point is still asked for | regression | parks before any commit | `T/ffConflictMulti`, as C-L4 and RET8 |
| WL6 | A13: a forced failing last step after a merge: `check-a`, the same list object, the store still holds the peer's tree, today's prompt asked | new path | n/a | `forcedTake` pattern of `ffIdentity.svelte.test.ts` |
| WL7 | A7: rows for a file, settings, a conversation and a character in one dialog, one Apply | regression | parks | `T/ffConflictMulti` |
| WL8 | A12 with the real host and a memory byte store: script S approved with the hash of theirs. For each answer the approvals file is byte-equal and `lookupScriptApproval` is true only when the result holds exactly that version. A workspace that returns after its deletion has none | regression | parks | `T/conversationFastForwardLoop` |
| WL9 | A15 in the loop: this page rewrites `a.md`, the peer commits an edit of `b.md`: `applied` and no own commit. The peer page takes a commit of this page while it rewrote a file itself: no commit back | regression | the loop parks | `T/workspaceFastForward`, `mergeWorld` |
| WL10 | R10: a take armed an entry for a file; this page puts the old text back, the peer changes the file again before this page saves, and keep mine is answered: the own commit lands, no prompt. The control: the same with a silent merge (the peer changed another file) still parks as `ff-revert` | regression; the control is a guard | the loop parks at the second take | `T/ffConflictMulti`, `handOver` |
| WU1 | `workspaceCopyPath`: the examples of S4; `.env`; `a.tar.gz`; existing marker; a name held only by the other tab; 255-byte and multi-byte names; a folder with no room; every result passes `normalizeWorkspacePath` | new path | n/a | `T/workspaceMerge` |
| WU2 | A16. `leavesDenyRule`: an exact path leaves its rule, `secrets/**` and `*.txt` do not, a name that differs only in case does not, an unreadable config does not. Through the merge, with the rule in either tab's settings: `keepBoth` is `restore-point`, this tab's text keeps the name, `restorePoint` is set, no copy exists. With one blocked file in a group of two: the whole row is a restore point | new path | n/a | `ws/tests/workspacePolicy.test.ts`; M |
| WU3 | `objects.workspaces` after a boot, a scoped commit with a rekey, a pass that carried a faulted workspace, a take of a workspace change and a take that touches no workspace: equal to that of `previousOfTree` of the same tree, unknown fields included, no `ref` and no `v` in it, and unchanged when the live list is edited afterwards | new path | n/a | `T/workspaceBoot`; `expectSamePrevious` covers the advance |
| WU4 | `readWorkspaces` hashes only changed texts, adopts nothing, answers null for a faulted workspace; the deferred encoder forwards it | new path | n/a | `T/workspaceMemo`, `T/deferredPrevious` |
| WU5 | Labels and notes of all row kinds; every part name; the file row with `restore-point` has the workspace restore note; bidi characters; four paths; a name holding `{path}` or `{parts}` | new path | n/a | `T/peerUi` |
| WU6 | The refusal of step 5, called alone: a file without a text is reported when base has a digest for it, when it is new in theirs, and when it names another unit than base's; not when base's unit has no digest, nor for this page's own entry base has no unit for | new path | n/a | `T/workspaceMerge` |
| WG1 | Changes only the peer made: W-R3, W-R6 to W-R9, W-R12 to W-R19 | guard | n/a | existing |
| WG2 | Conversation, character and settings rows: the `ffConflict*` and `conversationFastForward*` files; `localeParity` | guard | n/a | existing |

Rows that flip by design: the two tests of `T/workspaceBoot.test.ts` named in S1 point 5, and in `T/workspaceFastForward.test.ts`: the five cases of W-R4 now merge. For "another order" the result is the peer's order, which no page can cause. W-R5 (base unit without a digest) is now ready, and that file is written again by the next save.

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
| LV16 | P blocks `keys.txt` and imports it again with a new text; Q's reply moves it to `config/keys.txt` | On Q one row with both paths and the restore note, keep both selected. Keep both: `config/keys.txt` has the old text on both. Keep theirs: `keys.txt` has the new text and the assistant cannot read it |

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
| K14 the map holds only the extras after an emit; after a take; the faulted carry drops the entry; the entry keeps `ref` | WU3 |
| K15 a missing map entry counts as "unchanged here" | WM9 |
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
| K29 the deny check of a copy asks only one tab's settings; it is skipped; it covers only the first file of a group | WU2 |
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
| K40 no deny check on silent results; it asks only this tab's settings, or only the other's; it checks only this page's changed texts; only the first file of a group; its row offers a copy | WM19 (a), (b), (a), (d), (a) |
| K41 an unread file takes theirs' text under keep mine although it leaves a rule; its old unit is not put into `next` | WM19 (e) |
| K42 an unchanged file of a returned workspace is built without a text instead of a `need` | WM3, WM20 |
| K43 the refusal accepts every missing text; accepts one whenever base has no unit | WU6 |
| K44 a path counts as changed only when its key differs | WM1, WM14 |
| K45 a workspace taken whole is not compared with the key in `next` | WM16 (b) |
| K46 the older entry stays armed after an answer; it is disarmed after a silent merge too | WL10 |
| K47 an unchanged text counts for the deny check | WM19 (f) |

## Risks and trade-offs
- R1. While the dialog is open this page's version is only in its memory, and today's automatic export does not run. Closing the tab loses it, as for every other row.
- R2. Keep mine and keep theirs drop a version without a restore point, as for conversations. A restore point is temporary: the list holds 20 and ordinary saves push the oldest out.
- R3. A running reply can write a whole file after the merge and replace the other tab's text, also right after keep both, when that text holds the name. MC-16349 accepts this for a take; I read it as covering the merge.
- R4. A reply that keeps writing the row's file makes the row ask again after each write. It ends when the reply does.
- R5. In a group of several files one answer covers them all (MC-16548), so keep mine can drop an edit of a second file, also one that did not overlap itself. The row lists the paths.
- R6. **What a deny rule does not protect in a merge.** (a) It does not follow a rename the other tab made at the same time when nobody changed the text since the last save both tabs share. That includes a text saved first and blocked afterwards. The same happens in one tab when the move comes before the rule. (b) A rule the person removed in one tab is gone for the other tab's text too. (c) A settings answer can drop it. S4 has the table.
- R7. An unread file kept under a unit the peer's tree does not name (step 7): if that unit is still damaged or missing, the peer parks when it reads the new commit. It may hold unsaved changes then; it gets today's stop with its export. This needs a file damaged at boot together with a delete, or with a blocked new text, in the other tab.
- R8. A copy of `AGENTS.md` or `SKILL.md` is an ordinary file. The model no longer gets it as instructions, only the version under the name.
- R9. The map of S1 keeps one copy of all settings and file entries without texts. The settings of one workspace are at most 64 KiB when written by the app; file entries are a few hundred bytes each. Not measured.
- R10. An entry of an earlier take stays armed for 5 minutes. If the person puts back the text from before that take, the page parks as `ff-revert` at its next save, as today. Only when the peer changes the file again first, and the person answers that row for this tab, is the entry removed (step 10).
- R11. A file created again with the same text is matched only at its old path and only with an equal text. Deleted, created with another text and renamed in the other tab gives two files. Nothing is lost.
- R12. The deny check can ask although nothing would be exposed: one tab removed the rule or replaced it by one for the new name, and moved the file, while the other changed the text. Judging by the settings of the result would avoid it, but the question would then depend on the answer of the settings row.
- R13. Base can lack the digest of a readable file in one state: Save mine ran while a workspace could not be encoded. If that workspace is later deleted here and changed in the other tab, its unchanged files return as unread until a reload. Their units stay named, so nothing is lost.

## Finding dispositions
The findings are those of `g1-r1.md`. The findings of `grill-r1.md` were all answered in r2 and nothing in them is reopened.

| Finding | Disposition |
|---|---|
| S-1 a silent merge takes a text out of a deny rule | ADDRESSED by the extended MC-16545. S3 step 4, S4 points 4 to 6 with the two tables, I5, R6, R12; WM19, WM14, WL2, LV16; K40, K47. Checking the other results found one more leak in r2: an unread file under keep mine. Closed in step 5; WM19 (e), K41 |
| S-2 a returned workspace without texts passes every check | ADDRESSED. Step 5 names it as a `need`; WM3 and WM20; K42. The stronger proposal is taken in a narrower form: "base has no digest" is also true for a file base has no unit for, so a new file of the peer without its text would pass. The refusal names the two allowed cases; WU6, K43. Step 9 says what it cannot see |
| E-1 the unchanged branch of the advance | ADDRESSED by the simpler path: one map, which that branch already passes on. S1 points 1 to 5; WU3 has the case |
| E-2 a unit the peer's tree does not name | ADDRESSED. Step 7 states the exception and its reason, R7 the peer's unsaved changes, WM10 what its follow step expects |
| E-3 "agree by `workspacePathKey`" | ADDRESSED. Step 1 compares exactly, step 4 uses the key only when both changed the path; exceptions in I1 and I3; WM1, WM14, K44 |
| MQ-1 remedy for S-1 | Answered by the maintainer: option a |
| Check 7, tests missing | ADDRESSED. S-1: WM19. S-2: WM20. Case-only rename: WM1. Second half of step 9: WM16 (b), K45 |
| Non-blocking: disarm an older guard entry | ADDRESSED, for answered rows only (step 10). In a silent merge the old text may be a stale writer's, and disarming would let that write through; WL10 has both sides, K46 |
| Simpler path, one map | ADDRESSED, taken (E-1) |

## Premises
All read by me on the base unless marked. "r1" and "r2" mark premises reopened for that plan and carried over; the first five were reopened for r3.
- REOPENED: the map `objects.workspaces` has one reader of its content, `keepWorkspaceExtras` in `emitWorkspaces` (`codec/split.ts:1281-1287`, `:1343-1344`). It is written in `emitWorkspaces`, `previousOfTree.ts:268-317` and `advancePrevious.ts:122-147`, and passed on in `advancePrevious.ts:252`, `codec/scoped.ts:909-912`, `split.ts:2461` and `saveEncoder.ts:740-746` (found by a search for `objects` and `workspaces` under `src/ts`). Units are written as canonical JSON (`format/canonicalJson.ts`). Tests that read its content: `workspaceBoot.test.ts:293-333`, `workspaceFastForward.test.ts` (whole `objects`, and entries put in by hand, which still encode).
- REOPENED: the read skips a file whose key is base's (`ff/read.ts:235`), today's builder then takes this page's text or none (`ff/prepare.ts:218-223`), and the encoder carries a file without a text by its unit (`split.ts:1323-1331`). Up to two further reads per run (`ff/index.ts:98`); all needs of a run go out together (`prepare.ts:1385`, `:1752`). A damaged unit asked for parks as `structure` (`read.ts:92-97`).
- REOPENED: deny paths compare without regard to case, by `denyPathKey`; an unreadable config denies every path (`workspacePolicy.ts`). The import does not ask them (`workspaceFiles.ts:87-118`). `moveTool` is the only producer of a workspace move (search for `kind: 'move'`). `move_file` to a name that differs only in case is allowed (`workspaceModel.svelte.ts:311-325`).
- REOPENED: `guard.check` returns the entries that hit, `disarm` removes by identity (`ff/guard.ts:66-97`).
- REOPENED: `withoutDigests` strips every digest for Save mine, and a faulted workspace's units are carried from that encoding as they are (`saveEncoder.ts:740-746`, `:1475`; `split.ts:1304-1323`), the state of R13. An assembled workspace drops a `files` field inside `ws` on the next encode (`assemble.ts:236-257`, `split.ts:1255`), the fixture of WM16 (b). The rule of `CommitRequest.build`: `commit.ts:215-219`.
- ACCEPTED from `g1-r1.md`, not repeated: the probe that a workspace without its texts passes `workspacesMatch`, and that the commit's carry check passes for added units.
- REOPENED, r2: the park and its compare (`ff/prepare.ts:1217-1238`); the whole take, which uses this page's text when the unit's key is base's (`:198-258`).
- REOPENED, r2: file entries hold every field but `text`, and unknown ones pass the parser (`codec/split.ts:1225-1258`, `format/schema.ts:829-851`). A file is keyed by its id, so a rename rewrites only the record; an unread file is stored only through base's unit under its identity or a `ref` field (`split.ts:1323-1341`); extras come from the previous encoding (`:1281-1287`).
- REOPENED, r2: a write to an existing path keeps the id, sets `mtime` and spreads the other fields; a move keeps the id; a delete and a later write give a new id (`workspaceModel.svelte.ts:254-343`). `move_file` with `overwrite` deletes the target first (`mcp/workspaceclient.ts`). Both imports send only writes, also for an equal text (`workspaceFiles.ts:111-122`, `workspaceZip.ts`).
- REOPENED, r2: `mtime` is read by no decision in the app, only listed by the file tools.
- REOPENED, r2: an equal text under the same identity keeps base's unit, by digest (`codec/reuse.ts`, `putText`).
- REOPENED, r2: an unchanged plan ends as saved without a commit (`saveLoop.ts:2259-2269`); the guard is asked right after that (`:2270-2279`) and matches an identity with its digest (`ff/guard.ts`); a new entry for an identity replaces the old one.
- REOPENED, r2: `restorePoint` sets `keepPreviousOwed` (`saveLoop.ts:2162-2163`, `:2280`); 20 restore points at most (`commitKey.ts:13`), one per 5 minutes from ordinary saves (`commit.ts:35`, `:308-318`).
- REOPENED, r2: answers, fingerprints and labels (`ff/records.ts`), `rowOf`, `shownName` (`store2/ui/peerUi.ts`); a row's label and note are plain text (`PeerConflicts.svelte`).
- REOPENED, r2: the config keys and which shapes are unreadable (`workspaceConfig.ts`, `classifyConfig`). No code writes `instructions`. The headings named in S5 exist in `en.ts`.
- REOPENED, r2: a `need` is read and decided again (`ff/index.ts:307-354`); undo, `check-a`, oracle, then the encoder moves (`:414-440`).
- REOPENED, r1: base holds no record body and the rekey copies `objects` field by field (`codec/scoped.ts:885-918`); the read loads a changed record and only the files whose key is not base's (`ff/read.ts:207-248`; read again for r2); answers persist across a partly answered set (`saveLoop.ts:1354-1371`); hooks have no path condition (`hookRules.ts`); the script approval is read right before the run by hash (`mcp/scriptTool.ts:135-150`); releases 0.1.4 (`5c72b686f`) and 0.1.3 (`e69ebe03e`) throw in the advance on any workspace change, neither was run.
- INHERITED FROM SIZING: `ws:` records never match Guard B; #2585 treats a merge as an ordinary commit; tool grants are bound to a definition hash. INHERITED from #2699 W6: no view holds a workspace object across an await.
- **The random model**, not repository code: r2's model of step 4 with deny rules (exact names and prefixes, added and removed on both sides), names that differ only in case, and copy names free in both lists. 680,000 pairs of edit sequences with three answers each, four seeds, about a minute. No failure. It checks what r2's did, and in addition:
  - no changed text stands at a path a rule does not cover when that rule covered every place it stood, in any result, copy or answer, in both orders. The check reads the result, not the merge's own decision;
  - as long as the result keeps the rules of the tab that wrote the text, the text stays covered;
  - the deny check adds a row only to a group that would have applied silently, and adds none elsewhere;
  - a rename that changes only the case survives when the other side left the path alone.
- It also ran 170,000 loops of two pages over one store with edits, rewrites, rule changes and random answers. After the last edit there were at most two commits and equal lists. Unread files are not part of the loops or of the two-order checks.
- Six controls fail as they must: no deny check, no check on copies, an unread file that takes the text under keep mine, "changed" judged by the key, no joining, no match of a re-created file. A seventh, without the one-file rule of K36, passes, as in r2: that rule only avoids a needless question.
- With keep both, in about 1.3% of the pairs the two orders differ in whether an unchanged or deleted text is also there.
- I ran no repository test.

## Open items
No product question is open. The Orchestrator confirmed three readings of the rulings for the build on 2026-12-25:
1. An unknown file field from a newer build is a change that is kept (P10).
2. Two files with the same name and the same text after a rename become one file without a question.
3. Keep both on an unread file is a restore point.

For the reviewer: the settings row can uncover a file the other tab wrote under its rule, under the preselected keep both as well (table in S4). I read MC-16543 and MC-16546 as settling this and raise no question.

For the records: MC-16345 should be marked as lifted by this ticket.

Artifacts: this file; throwaway scratch in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/wsconflict/design-scratch-r3/` (`sim3.mjs`, the patch scripts and run outputs, `build.mjs`). Nothing in the repository was changed.

# Implementation checklist (orchestrator, after Gate 1 round 2 [EDITORIAL], `g1-r2.md`)

These items win over the text above where they differ. Each coder answers the items of its stage one by one.

- **C1 (E-1).** S3 step 7: base's map entry is added to the adopted `next` only for a workspace that `next` lacks. Otherwise `next`'s own entry stays, and only the units of the kept unread files are added or replaced. WM19 (e), and the WM10 row with a file the peer deleted, also let the peer change a record extra and rename another file; they assert that the next record has the extra and that the adopted map entry equals `next`'s. **K48**: always using base's entry fails both.
- **C2 (E-2).** Known limitation: an answer for an unread file can be asked again when this page's commit loses its race to a peer commit in the same workspace. Nothing is lost.
- **C3 (E-3).** The deny check also asks when both tabs wrote the same new text and one of them moved the file. Accepted, the safe direction. No comment may say that only a mix can ask.
- **C4 (E-4).** WM19 (f) and the control of WL10 are regression or new-path rows: the base parks for `workspaces` before it reaches them.
- **C5.** In WM19 (d) and WU2 the file under the rule is not the first of its group, so that the "first file only" mutants die.
- **C6.** LV16: Q must not hear P until P has done both steps.
- **C7.** Comments state invariants and consequences: no history, no finding numbers, no line numbers.

Stages, one coder at a time: A = S1, S2, S4 with WU1, WU2 (unit part), WU3, WU4. B = S3 with fixture M, the WM rows, WU2 (merge part), WU6 and the flipped rows. C = S5 with WU5, the WL rows and `en.ts`. Then the translator for 7 locales.
