STATUS: PLAN READY

# Plan r1: an Undo takes no room in the Undo history (#2983)

Base d62b8090d. Designer: undoroom-design-1. Short names: **N** = limit on entries, **B** = limit on bytes. **Change** = an entry without `undoOf`. **Undo entry** = a done entry with `undoOf` that is not a mark. **Redo** = an Undo entry that names another Undo entry ("Undo of an Undo").

## Summary
- Only the counting in `selectCaps` changes. The order of removal, protection, marks, age trim, commit order and saved format stay as they are.
- While a change is kept, the Undo entries that reverse it take no slot, and their copies are not counted. When the change has left, its Undo entry stands for the pair and takes the one slot.
- All copies together, free ones included, stay within 2 x B.
- On any index the new rule removes a prefix of what today's rule removes. So it never removes something today's rule would keep. An "own edit" copy (MC-8008 item 2) never leaves earlier than today.
- Bound with nothing protected: at most 2N entries plus one per kept move (never over 3N), and at most 2 x B of copies. Default: 100 entries (150 if all 50 changes are moves) and 100 MiB.
- The Undo list drops its number limit and shows every kept change.
- No format change, no user-facing string becomes false. One wiki line and one line of the server readme do.
- Prototype run: sizing reproducer 4 of 4 pass, and 8 existing assertions in 3 files need new values. No open product question.

## Requirements and scope
- MC-16830: undoing a reply on a full history removes no other reply's Undo. Growth to about twice the limits is accepted, also on a Node server. A redo counts as a normal change. New AI changes still push out the oldest.
- Kept: MC-16630 and MC-16631 (open panel), MC-8008 item 2 (own content is saved first), MC-350 (format, unreadable index).
- Out of scope: the age limit's meaning, page-local protection between two Node pages, any new UI text.

## Approach and stages
One stage.

### 1. The counting rule (`folderUndoPlan.ts`)
A small helper returns three numbers over the entries that stay. Marks and pending entries are left out, as today.

| Entry | Slot | Bytes against B | Bytes against 2 x B |
|---|---|---|---|
| change | 1 | its copy | its copy |
| Undo entry, at least one change it names is still kept | 0 | 0 | its copy |
| Undo entry, everything it names has left | 1 for all entries with the same `undoOf` list | its copy | its copy |
| redo whose Undo entry is still kept | 1 | its copy | its copy |

The history is over the limits when slots > N, or counted bytes > B, or all bytes > 2 x B.

The victim stays today's: the oldest done, unprotected entry that reverses nothing that remains. The loop, `orphanMarks` and `selectWorkspaceCaps` stay.

Working prototype: `drafts/folderUndoPlan.prototype.ts`, functions `roomTaken` and `selectCapsPair`. It contains test switches and other rules, so it is a reference, not a patch.

**Bytes when the two copies differ (question 1).** While the change is kept, the pair counts as the change's copy, whatever the size of the Undo's copy. So an Undo adds 0 to both counts. This matters for a created file: its change has no copy and its Undo holds the whole file. After the change leaves, the Undo's copy counts.

**Exception.** An Undo can push out the oldest entries only when all copies together would pass 2 x B. By default that needs over 50 MiB of Undo copies. It is there because MC-16830 names "about 100 MiB". Without it the worst case is 100 Undo copies of 5 MiB, about 500 MiB.

**Why the bound holds.**
- *Bytes:* the third condition states it.
- *Entries, the loop:* with nothing protected or pending, the oldest done entry can always leave. So the loop ends with slots <= N.
- *Entries, Undo entries of kept changes:* assign each to one kept (change, path) it reversed. A change has one path, a move has two. An Undo names only effects that are live. So before a second Undo entry can name the same (change, path), a redo must have named the first one. One Undo run writes one entry per path, so each redo names exactly one entry. That redo cannot leave while the entry it names stays, and it takes a slot of its own.
- *Entries, sharers of a gone change:* the same argument gives at most one extra per slot, plus one per redo.
- *Sum:* total <= 2 x slots + kept moves <= 3N.
- *Pressing Undo and redo many times:* 400 presses in the prototype gave at most 100 entries while an Undo was running, and 50 at rest, with N = 50.
- *While an Undo runs*, its own protected entries can be over the limits, as today. The next pass corrects that.

**Why it is never worse than today.** Same scan order, same candidates, and a stop condition that today's rule implies (slots <= entries, counted bytes <= all bytes). So the victims are a prefix of today's victims.

### 2. Several changes, moves, partial Undo (question 2)
- One Undo entry for several changes of a file (`undoOf` with several ids, extras): it is free while any of them is kept.
- A move reversed by two entries: both are free while the move is kept. After it has left, they share one slot because their `undoOf` lists are equal.
- An Undo that stops halfway: the entries written so far are free. The rest of the change stays live and undoable.

### 3. What leaves, in which order (question 3)
- Oldest first, as today: the undone change, later its Undo entry at that entry's own age. Never an Undo entry while a change it reverses stays.
- An undone change that leaves frees no slot, because its Undo entry takes it over. The same pass goes on until a slot is free. In normal use one new AI change costs one other change its Undo.
- An Undo entry whose changes have all left still stays and still counts, as today. The person loses nothing: the redo and an own edit saved by "Restore anyway" stay as long as today or longer.

### 4. Passes (question 4)
- *During an Undo:* the pending entry is not counted (unchanged), the scope is pinned (unchanged). After it is settled, the entry is free because its change is pinned and kept. So both passes find the same counts as before the Undo.
- *A redo:* it takes one slot once settled, so it pushes out the oldest entry.
- *Tauri:* one set of limits over the journal, unconditional write. Unchanged.
- *Node:* the same helper per workspace, conditional write with retry. An Undo entry and the changes it names share a `ws`, so the pair is always in one group. A pass from another page counts the same way.
- `capsLink`, `pin`, `runPlan` and `runAction` need no code change.

### 5. The list (question 5, `folderUndo.ts`)
- Drop the `limit` parameter of `listFolderUndo`, `listGrantFolderUndo` and `listedItems`, and the `undoLimitsOf` read in `listFolderUndo`. List every kept entry.
- No caller passes a limit: `WorkspaceManager.svelte`, `ManagerAssistantWorkspaceUndo.svelte`, `ManagerFolderUndo.svelte`, `ToolStepList.svelte`, and no test. `ToolStepList` looks its steps up in the list, so a cut list would hide a step's Undo button.
- Cost: more rows. The first listing does not read more copies per pair, because an undone change has no live effect and its copy is not read.

### 6. Other versions (question 6)
0.1.4 (5c72b686f) and 0.1.5 (038304591) have the same limits code and index codec as the base (equal hashes of those functions).

| Case | Result |
|---|---|
| Old version opens a history of up to twice the limit | Reads it; the codec has no count limit. At launch or at the next change it removes the oldest entries down to N and B. Only Undo history is lost, no file. |
| Node server, a page or runner still on the old version | Its next pass does the same for every workspace. The readme already says to close old pages before raising a limit. One line in the PR body. |
| This version opens theirs | It keeps everything they kept. Undo entries whose change they removed count one slot. |

The saved format does not change.

### 7. Trim, launch, marks, `olderGoneRuns` (question 7)
- *Trim:* unchanged. A change can go by age while its younger Undo entry stays. The pair still takes one slot, so the launch pass does not remove others for it (also for moves).
- *Launch:* the first launch of this version removes nothing that the old version would have kept.
- *Marks:* not counted, and they go with their steps. Unchanged. A change undone by a mark has no Undo entry and counts 1.
- *"Older changes are gone":* `olderGoneRuns` is unchanged. It relies on the Undo entry staying longer than the change it names, and this rule keeps that order. In the simulation (about 1200 Undos per setting) a reply was named without a change of it leaving while still undoable 1 or 2 times, against 7 to 10 on the base.

### 8. Texts (question 8)
- Wiki, `docs/wiki/Hybrid-Folder-Tools.md`, Limits, first line: add "A change you undo and its Undo count as one change, so the list can show more than 50 entries and the copies can take up to about 100 MiB. Undoing an Undo counts as a change of its own."
- `server/node/readme.md`, "Undo history", first paragraph: add "An undone change and its Undo count as one change, so a workspace can keep about twice as many entries and up to twice the bytes."
- `src/lang/en.ts`: nothing becomes false. Checked: `nodeWorkspaceHelp` ("the oldest are removed first"), `folders.autoUndo` ("Each new file uses one of the 50 Undo slots"), `folderRemoveConfirm`, `folderUndoOlderGone`, `folderUndoChangesGone`.

### Simpler or different rules considered (measured in the prototype)
Scene: full history, the 20 oldest changes are undone, 30 changes of other replies are newer. "Others" = changes of other replies that can still be undone.

| Rule | After 1 new AI change, 20 edits undone | Same, 20 moves undone | Verdict |
|---|---|---|---|
| **Recommended** | 29 of 30 | 29 of 30 | |
| Without the shared slot for equal `undoOf` | 29 | **9** | One line less. It gives up moves: undo "sort my folder", and the next AI change costs 21 others. Not recommended. |
| Undo entry leaves together with its change | 30 | 30 | Rejected. The own edit saved by "Restore anyway" can go at the next AI change (against MC-8008 item 2). The false "older changes are gone" notice rises from about 10 to about 150 in the simulation, and fixing that needs saved data. |
| The pair is as old as its Undo (new order) | 29 | 29 | Rejected: no gain over the recommended rule, a new order, and about 60 to 80 false notices. |

## Expected files
| File | Change |
|---|---|
| `src/ts/process/mcp/folder/folderUndoPlan.ts` | helper, condition in `selectCaps`, comments of `FolderUndoLimits` and `selectCaps` |
| `src/ts/process/mcp/folder/folderUndo.ts` | list without a limit, its comments |
| `.../tests/folderUndoRoom.test.ts` | finish the reproducer (remove `console.log`, CRLF like its neighbours), new engine tests |
| `.../tests/folderUndoRoomModel.test.ts` | new, property test |
| `.../tests/folderUndoPlan.test.ts`, `folderUndoChain.test.ts`, `folderUndoEngine.test.ts` | new selector cases, changed values |
| `.../tests/folderUndoShared.test.ts`, `folderUndoGrant.test.ts` | one Node test, one list test |
| `docs/wiki/Hybrid-Folder-Tools.md`, `server/node/readme.md` | the lines above |

Keep each file's line endings (the source and existing test files here are CRLF).

## Invariants and compatibility
1. An Undo of a change adds nothing to slots or counted bytes.
2. An Undo entry never leaves while something it reverses stays. No eviction changes which kept changes are live.
3. New victims are a subset of today's victims, for every index and every protected set.
4. At rest: slots <= N, counted bytes <= B, all bytes <= 2 x B, entries <= 2N + kept moves.
5. The index leaves the store before a copy is deleted (unchanged code).
6. Index bytes, versions 1 and 2, ids and links: unchanged.
7. `days` still applies to each entry alone.

## Acceptance scenarios
- A1. Full history by entries: undoing a reply of any size removes nothing of other replies.
- A2. Full history by bytes: the same, also when the Undo's copy is bigger than the change's.
- A3. Two open panels: answering one leaves the other answerable.
- A4. The next AI change after an Undo costs one other change, also after 20 undone moves.
- A5. A redo costs one slot, the oldest entry.
- A6. After "Restore anyway" and further AI changes, the person's own text can still be brought back.
- A7. A launch keeps a history of 100 entries.
- A8. The Undo lists show every kept change.
- A9. The bound and "never more than today" hold over random use.
- A10. Node: per workspace, with an operator limit, across two pages.
- A11. No "older changes are gone" notice for changes that were undone and then left.

## Required tests
RR = regression reproducer, CG = compatibility guard. "Shown" = run in the scratch prototype with the base selector (RR fails, passes with the new rule). "Designed" = DESIGNED, NOT DEMONSTRATED. Pre-fix base for every RR: d62b8090d. The implementer shows each RR failing there.

| Id | Test and file | Row | Class | Failure on the base | Fixture |
|---|---|---|---|---|---|
| T1-T3 | `folderUndoRoom`: the 20-file, ten 5-file and 4 MiB tests | A1, A2 | RR, shown | other replies keep 0 | real journal and write fake |
| T4 | `folderUndoRoom`: two open panels | A3 | RR, shown | `changes-gone` | same |
| T5 | `folderUndoRoom`: undo of the Undo costs one, the oldest | A5 | RR, shown | 50 entries instead of 51 after the first Undo | 49 + 1 edits |
| T6 | `folderUndoRoom`: 20 oldest moves undone, 30 others kept; then each of two AI changes costs one | A4 | RR, shown | 60 entries instead of 90 | real moves |
| T7 | `folderUndoRoom`: ten edits of one file, one Undo entry, others kept | A1 | RR, shown | 50 instead of 51 | real edits |
| T8 | `folderUndoRoom`: launch keeps 100 entries, the list shows 100 | A7, A8 | RR, shown | entries lost | 50 edits undone, new launch |
| T9 | `folderUndoRoom`: own text saved by "Restore anyway" on the oldest change is still kept and undoable after 3 AI changes | A6 | CG, shown (passes on both) | none | real panel answer |
| T10 | `folderUndoRoom`: an undone change that left gives no notice; another change of its reply stays | A11 | CG, shown (passes on both) | none | reply r edits a file, reply x edits one, r edits a second; undo r's first; 48 more |
| T11 | `folderUndoRoom`: `listFolderUndo` lists 60 planted entries | A8 | RR, shown | 50 | planted index |
| T12 | `folderUndoGrant`: `listGrantFolderUndo` lists 60 planted entries of one subject | A8 | RR, designed | 50 | planted grant entries, live grant |
| T13 | `folderUndoPlan`: selector cases, listed below | A2, A4, A5 | RR, designed: the cases pass with the new rule and fail under M2 to M5, but were not run against the base selector; the last case is a CG | other victims | hand-made entries, order as the engine writes them |
| T14 | `folderUndoRoomModel`: property test, below | A9 | RR for "an Undo removes nothing", CG for the rest | Undos remove entries | the real plan functions over a virtual disk |
| T15 | `folderUndoShared`: `RISU_WORKSPACE_UNDO_MAX_CHANGES=20`; page A undoes a 5-file reply in a full workspace, 15 others stay; page B's launch pass removes nothing; page B's next change removes exactly the oldest; a second workspace is untouched | A10 | RR, designed | page A's Undo removes others | real server fixture, two pages |

**T13 cases** (limits given as N, B; the entry order is the list order; `c` = change, `u` = Undo entry of the change with its number, `r` = redo; bytes in brackets):

| Input | Limits | Victims |
|---|---|---|
| c0, c1, u0(4), u1(4) | 9, 5 | none |
| c0, c1, c2, u0(4), u1(4), u2(4) | 9, 5 | c0, c1, c2, u0, u1 |
| ua and ub, both of a gone move, c, c | 3, 5 | none |
| ua and ub, both of a gone move, c, c, c | 3, 5 | ua, ub |
| c0, u0, r0, c1 | 3, 5 | none |
| c0, u0, r0, c1 | 2, 5 | c0, u0 |
| d0(3), c0(2), u0(4) | 9, 5 | none |
| d0(3), c0(3) | 9, 5 | d0 |

**T14.** A seeded random run: replies of edits, creates, deletes and moves; "Undo this reply" (sometimes stopped after one file); one-step Undo and redo; outside edits. The selector runs as the engine runs it: once with the new entry pending, once done, with the scope protected. Settings: N = 8, B = 40 and B unlimited, with and without outside edits, 60 seeds. Draft: `drafts/zzModel.test.ts`, about 3 s. Checks:
1. Every victim is also a victim of today's rule (a copy of it inside the test).
2. An Undo of a change removes nothing, unless all copies would pass 2 x B.
3. At rest: entries <= 2N + kept moves, copies <= 2 x B.
4. No eviction changes the live effects of an entry that stays.
5. The run reaches evictions, redos and more than N entries (counters), so it cannot pass empty.

### Existing tests whose value changes
All eight failed in the prototype for this reason. No other test of the folder undo, folder gate, folder client and Node Undo list suites changed (1023 passed).

| Test | New value | Reason |
|---|---|---|
| `folderUndoChain` J34 (a) | 51 entries; `filler[0]` stays | the Undo is free |
| J34 (b) | 53 entries | three free Undos |
| J34 (d) | 51 after the second reply Undo. After `x0`: 52, the move stays. After `x1`: 50; the move, `partial` and `filler[0]` are gone, `filler[1]` stays | both Undo entries share the move's slot |
| `folderUndoEngine` T9 (#2951) | 53 entries | as (b) |
| `folderUndoEngine` E7, first | Setup changes: only 46 other changes would remove `ids[2]` too, which is a true loss. Use T10's order (a change of another reply between the undone one and the kept one). Assertions stay. | undone changes free no slot |
| `folderUndoEngine` E7, "skipped" | same: put one change of another reply between `ids[1]` and `ids[2]`, then fill to 51 slots (this one was not run) | same |
| `folderUndoPlan` "an undo entry stays..." | 51 changes instead of 50, still `['e2']`; the second expectation is unchanged | the Undo entry is free |
| `folderUndoPlan` "the protected, undo, pending and mark rules..." | `['x1', 'y0', 'm1']`; the comment says 51 counted | same |

J34 (c) and the random test of `selectWorkspaceCaps` pass unchanged.

## Mutants to kill
Each was run in the prototype except M7 to M9.

| Mutant | Must fail |
|---|---|
| M1 an Undo entry counts a slot while its change is kept (today's rule) | T1, T2, T5, T14 |
| M2 the Undo's copy counts against B while its change is kept | T3, T13, T14 |
| M3 a redo is free | T5, T13, T14 |
| M4 no 2 x B condition | T13, T14 |
| M5 no shared slot for equal `undoOf` | T6, T13 |
| M6 the Undo entry leaves together with its change | T9, T10, T14 |
| M7 an Undo entry whose changes have left never counts (a near variant was run) | T6, T13 |
| M8 `listFolderUndo` cut at the entries limit | T11 |
| M9 `listGrantFolderUndo` cut at 50 | T12 |

## Risks and trade-offs
Known limitations, one line each in the PR body, no fix:
- Above 2 x B of copies an Undo can still push out the oldest entries. Rare with text files; never more than today.
- A history full by bytes, with undone creates of large files: when the creates leave, their Undo copies start to count, and one AI change can remove several entries. Rare; never more than today.
- Undo a whole reply, redo it file by file, and the reply is later the oldest: one AI change can end "Undo this reply" for several of its files at once. Each file can still be undone from its redo entry.
- Outside edits that turn redos into marks can add entries without a slot. Each needs an edit by hand and an answer in the panel. The copies stay within 2 x B.
- An old page on the same Node server applies the old count.
- A Node page does not see another page's running Undo. Unchanged.

Trade-off: the copies can take twice the space, as accepted in MC-16830.

## Premises
- REOPENED: `selectCaps`, `selectWorkspaceCaps`, `selectTrim`, `orphanMarks`, `liveEffects`, `replyScope`, `stepScope`, `olderGoneRuns`; `capsLink`, `pin`, `writeHeld`, `runPlan`, `runAction`, `executeTicket`, `folderJournalAtBoot`, `listedItems`; all callers of the two lists; `undoLimits.cjs`; the wiki and readme lines; the strings named above; the limits code and codec of both releases.
- REOPENED: the measurements of the sizing. The reproducer fails 4 of 4 with the base selector and passes 4 of 4 with the new one.
- INHERITED FROM SIZING: how likely a full history is; Tier 2.
- Limits of the evidence: the prototype ran in a scratch copy of d62b8090d with the journal and write fakes, on Windows. T12 and T15 were not run. Nothing was run on a device.

## Open items
- No product question. The removal order is today's, and MC-8008 item 2 settles that a saved own edit does not leave early.
- For the PR text: 100 entries is the bound for edits, creates and deletes. A history of 50 undone moves holds up to 150 entries, because undoing a move writes two small records. The bytes stay within twice the limit.
- Scratch artifacts: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undoroom/design/drafts/` (prototype selector, three draft tests, results). The scratch copy of the code was deleted.
