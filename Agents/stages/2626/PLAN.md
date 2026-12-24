STATUS: PLAN READY

# #2626 plan: per-workspace caps for the Node Undo journal

Base fe7c041d2, worktree undocaps. F/ = `src/ts/process/mcp/folder/`. Read and traced only: no build, test or script was run. Every reproducer below is DESIGNED, NOT DEMONSTRATED.

## Summary
- Add one pure function, `selectWorkspaceCaps`, that splits the index by `ws` and runs today's `selectCaps` on each part. `selectCaps` itself is not edited, so desktop and Android cannot change.
- One helper in `folderUndo.ts` picks the function by `sharedJournal(store)`. Both callers (`capsLink`, `folderJournalAtBoot`) use it.
- No new index field, version, setting, total cap or server change.
- One help sentence changes in `en.ts` and 7 locales.
- No existing test asserts cross-workspace eviction on a Node store, so none is rewritten.
- About 35 lines of source, 8 string lines and 230 to 280 lines of tests.

## Requirements and scope
In scope:
- MC-16150: on Node, 50 changes and 50 MiB per assistant workspace. The 30 days already apply per entry, so `selectTrim` is unchanged.
- MC-16151: no server-wide total. Leftovers of deleted assistants go by the existing trim.
- MC-16153: the index version is not raised.

Out of scope: operator-settable limits (#2879, MC-16152, scope cut), cleanup of leftovers, desktop and Android rules, the 5 MiB copy limit, #2611, #2612, #2613.

## Approach and stages
One stage, one PR.

### 1. Pure selector (`F/folderUndoPlan.ts`)
`selectWorkspaceCaps(index, protectedIds): string[]`:
- Put the entries in a `Map` keyed by `entry.ws` (`string | null`), keeping index order inside each group.
- Call `selectCaps({ v: index.v, entries: group }, protectedIds)` for each group and collect the ids.
- Return the ids in index order, as `selectCaps` does.

### 2. The Node branch (`F/folderUndo.ts`)
- A private helper `capsOf(store, index, guard)` returns `sharedJournal(store) ? selectWorkspaceCaps(index, guard) : selectCaps(index, guard)`.
- `capsLink` and `folderJournalAtBoot` call it where they call `selectCaps` now. Nothing else in either link moves.
- `sharedJournal` is the right test because the rule belongs to the journal, not to the page. `conditionalWrites` is true only in `nodeHttpStore.ts` and false in `tauriFilesStore.ts`. `nodeFolderPage()` would add a second definition of the same fact.

### 3. Grouping key: `ws`

| Key | Verdict |
|---|---|
| `ws` | Chosen. It is the identity the list (`ownsEntry`) and the assistant delete (`removeWorkspaceFolderUndo`) already use. |
| `rootKey` | Same groups on Node, but it is a hash of the canon and is not what the delete selects by. |
| `owner` | Workspace entries have none, so it cannot separate assistants. |

- One to one on Node, checked in source: `resolveNodeRunFolder` sets `workspaceId` to the assistant scope and keeps the run's virtual workspace apart in `policyWorkspaceId`. `folderclient.ts` passes that `workspaceId` as `ws`, and the canon comes from the same id.
- Grant entries on a shared journal (`ws: null`) form one group with today's caps. Node pages do not write them (`grantsAvailable` needs the desktop transport). If a v2 index holds some, they stay bounded and cannot evict an assistant's entries. Splitting them by subject would add a rule nobody uses.

### 4. How the existing rules behave per group

| Rule | Per group |
|---|---|
| An undo entry stays while a step it reverses remains | Unchanged: the undo entry and its steps share a `ws`, so both are in the same group. |
| Protected ids (in flight, pinned) | The whole page set goes to every group. Ids of other groups match nothing. |
| Pending entries | Neither counted nor evicted, as today. |
| Orphan marks | Judged inside the mark's own group. |

Can `undoOf` cross groups? Not on Node:
- `replyScope` filters by owner, and a `stepScope` step must pass `ownsEntry`.
- The `extras` of `stepScope` filter by run and `rootKey` but not by owner. On Node one `rootKey` means one `ws`, so they stay inside the group.
- If a crossing reference ever existed, its target would count as gone and the undo entry could be evicted earlier. No file and no other assistant's entry would be touched.

### 5. Version conflict
- `capsLink` and the boot link read the index and select inside the `retryOnConflict` attempt. A re-run therefore selects again over the fresh index, including entries another page added. This must stay so (T4).
- Copies are deleted only after the index write succeeds. Unchanged.
- Another page's pins and in-flight ids are still unknown here. A scheduled run can still evict a copy an open page pinned, but now only for the same assistant.

### 6. Cost
- Today: each victim costs about three passes over the whole index, two of them building sets.
- New, 100 full workspaces (5,000 entries): one grouping pass, then `selectCaps` on groups of about 50. A normal write has one victim in one group, so the total is a small constant number of passes over 5,000 entries. No optimization of `selectCaps` is needed.
- The larger cost is transport. A write at the cap reads the index 4 times and writes it 3 times (append, settle, evict). At about 600 bytes per entry (estimate) the index is about 3 MB, so about 9 MB up and 12 MB down per change when all 100 assistants are full. This comes from the ruled caps, not from the selector.

### 7. Text
New English for `utility.manager.nodeWorkspaceHelp` (first two sentences unchanged):

> Gives this assistant its own folder on this server to read and change files in. Turning it off ends its file access; the files stay. Undo copies are shared with this assistant's scheduled runs and the oldest are removed first, so Undo may not be available for older changes.

- Only the false phrase changes. No numbers and no 30 days, because ui-copy asks for no new caveats and the old text had neither.
- Meaning for the 7 locales (cn, de, es, ja, ko, vi, zh-Hant): (a) the copies are shared only between this assistant and its own scheduled runs, not with other assistants; (b) the oldest go first; (c) so Undo may be missing for older changes. Keep each locale's existing words for Undo copy and scheduled run, its key style and CRLF.

Other statements searched in `src`, `server`, `docs` and the README:

| Place | Result |
|---|---|
| `autoUndo` (en.ts, "shared by all folders") | Stays true: desktop grants only |
| `runUndoGoneSub`, `replyUndoGone`, `heldRunChanges.svelte.ts`, `bootstrap.ts` comment | Stay true |
| `docs/wiki/Hybrid-Folder-Tools.md` | Names no cap; stays true |
| `server/node/readme.md` | Does not mention Undo; no edit |
| Comments on `sharedJournal` and `capsLink` in `folderUndo.ts` | Extend: caps on a shared journal are per workspace |
| `FOLDER_UNDO_CAPS` in `folderUndoPlan.ts` | Add one line: per journal, or per workspace on a shared journal |

Release note (PR body; I found no changelog file in the repository): "On a self-hosted server, each assistant now keeps its own Undo history: 50 changes, up to 50 MiB, for 30 days. Undo copies can therefore use more disk space. Reload open tabs after updating; a tab on the old version can still trim Undo history to the old shared limit."

## Expected files

| File | Change |
|---|---|
| `F/folderUndoPlan.ts` | New function, one comment (about +22) |
| `F/folderUndo.ts` | Helper, two call sites, comments (about +12, -4) |
| `src/lang/en.ts` and 7 locales | One string each (locales by the translator role) |
| `F/tests/folderUndoPlan.test.ts` | P1 to P4 |
| `F/tests/folderUndoShared.test.ts` | T1 to T4 |
| `F/tests/folderJournalBootNode.test.ts` | T5 |
| `src/lib/Manager/tests/ManagerAssistantNodeWorkspace.svelte.test.ts` | T6 |
| `Agents/mc/undocaps.md`, `Agents/stages/2626/STAGE_HANDOFF.md` | Records |

`ManagerAssistantNodeWorkspace.svelte` needs no edit. The source files are CRLF; keep that.

## Invariants and compatibility
- I1: on a shared journal, a caps pass for one workspace never selects another workspace's entry.
- I2: if `selectCaps` selects nothing for an index and protected set, `selectWorkspaceCaps` selects nothing either. A group over a cap means the whole index is over it, and an entry eligible in a group is eligible in the whole. So a journal the old rule left alone loses nothing to the caps.
- I3: a store without conditional writes gets exactly `selectCaps`, whose code is untouched.
- I4: an unreadable or newer index is never written (MC-350). Both links still return before selecting.
- I5: the encoding is unchanged, and a workspace-only index stays v1 (MC-13510).
- Upstream: `.bin` and `.rtb` are untouched. The journal is device or server state under `consent/`, and no export, import or restore code changes.
- An old build can read the new journal, but its first caps pass trims to 50 in total (accepted, MC-16153). Rolling the server back does the same.

## Acceptance scenarios
- A1: assistant X passes 50 changes; X loses its oldest, and Y keeps its entry, copy and working Undo.
- A2: a page load over several full workspaces removes nothing.
- A3: the 50 MiB cap counts one workspace only.
- A4: a caps pass that meets another page's write selects again and keeps that page's entries.
- A5: the first load on an old-rule journal changes nothing.
- A6: desktop and Android keep the shared caps on write and at start.
- A7: the help text no longer says the copies are shared by every assistant.

## Required tests
RR = regression reproducer (red on fe7c041d2). CG = compatibility guard (green before and after). NEW = new-rule unit test; its export is missing on the base, which does not count as a reproducer, so its proof is the mutant.

| Id | Scenario | Class | Base result | Fixture |
|---|---|---|---|---|
| T1 | A1 | RR | Y's entry is the oldest of 51 done and is evicted: `entryOn(index, 'y.md')` is undefined | Real server, W2-T10 style, two new assistant ids with the switch on. Y replaces one file through `journaledWrite`. Plant 50 done X entries after it with `encodeIndex`, then one real X write. Assert Y's entry and blob exist, X has 50, X's oldest is gone, and Y's reply undo restores 1 file |
| T2 | A2 | RR | 50 of 100 entries are evicted | Real server store. Plant X 50 and Y 50, `at` near server time. Boot. Index bytes are identical |
| T3 | A3 | RR | Y's older small entry goes before X's | Plant Y 1 KiB (oldest), then X 26 MiB twice (`size` field only, small real blobs). Boot. Only X's first entry and its blob are gone |
| T4 | A4 | RR | X's fourth-oldest entry is evicted too | Plant X 50; page A writes to X. Hold A's index write that drops X's oldest (`holdStore` with `when`). Meanwhile page B's store adds 2 done X entries and 1 done Y entry with a conditional write. Release. X has 50, its 3 oldest are gone, the fourth stays, Y stays |
| T5 | A6 | CG | Green | Memory store, `desktop: () => true`: ws1 has 25 done and ws2 has 26, `at` = now (the `entryOf` default is over 30 days old). Boot evicts exactly the oldest |
| T6 | A7 | RR | The text says "every assistant" | Component test: the help text does not contain "every assistant" and contains "this assistant's scheduled runs" |
| P1 | Two groups over the cap | NEW | n/a | X 51 and Y 52, interleaved: exactly X's oldest and Y's two oldest, in index order |
| P2 | Rules inside each group | NEW | n/a | X: an undo entry at the head whose step remains stays, a protected oldest entry stays, pending entries are not counted. Y: a mark goes with its evicted step; a mark whose step stays is kept |
| P3 | Grouping key | NEW | n/a | 51 grant entries of two subjects plus 50 of X: only the oldest grant entry goes. 51 entries of one `ws` over two `rootKey` values: the oldest goes |
| P4 | A5, I2 | NEW | n/a | Seeded random indexes (several `ws`, sizes, pending, undo entries and marks within one `ws`, a protected set). Apply `selectCaps`; `selectWorkspaceCaps` on the result with the same protected set is empty |
| D1 | Cost | Diagnostic | n/a | 100 groups of 50 plus one extra: print the time of `selectWorkspaceCaps`. No threshold; may be a scratch script |

Existing tests on a Node store that touch the caps (traced, not run):
- `folderUndoShared` "the caps link": all 52 planted entries belong to `wsS`, so that group is still over the cap and the held write still happens. Stays unchanged and green.
- `folderUndoShared` "W2-T22 the caps selection" (2 rows): call `selectCaps` with one `ws`. Unchanged.
- `folderUndoShared` "W2-T22 the pending entry of another page survives": unchanged.

Existing desktop guards that must stay unedited: `folderUndoJournal` "the caps (J2)" (a) to (e), where (c) pins that another workspace's entries count; the `folderUndoPlan` caps rows; `folderUndoGrant` "every writer keeps a grant entry".

Also run `localeParity.test.ts` and `pnpm check`. Parity cannot judge meaning, so the copy reviewer reads all 7 strings.

## Mutants to kill

| Id | Change | Must fail |
|---|---|---|
| M1 | `capsLink` calls `selectCaps` directly | T1 |
| M2 | The boot link calls `selectCaps` directly | T2, T3 |
| M3 | `capsLink` always uses `selectWorkspaceCaps` | `folderUndoJournal` J2 (c) |
| M4 | The boot link always uses `selectWorkspaceCaps` | T5 |
| M5 | Group by `rootKey` | P3 |
| M6 | Skip the `ws: null` group | P3 |
| M7 | Stop after the first group that is over | P1 |
| M8 | Pass an empty protected set to the groups | P2 |
| M9 | Select once, before `retryOnConflict`, and reuse the result | T4 |
| M10 | Restore the old help sentence | T6 |

## Live checks
A scratch folder as the server's working directory (it reads `dist` and `save` from there), own port, `HOST=127.0.0.1`, synthetic assistants, a local mock model that returns folder tool calls. No runner, no Docker. `server.cjs` is unchanged, so old and new differ only in `dist`.

| Row | Steps | Expect |
|---|---|---|
| L1 | Base build. Quiet replaces 1 existing file, then Busy makes 49 changes over several replies | 50 entries; keep a copy of `save` |
| L2 | On that copy, base build, Busy makes 1 more change (control) | Quiet's Undo is gone |
| L3 | On the original, new build, load the page | Index file hash unchanged, every copy present |
| L4 | Busy makes 2 more changes (51) | Busy lists 50; its oldest entry and any copy are gone; Quiet still lists its change |
| L5 | Reload, then undo Quiet's change | Nothing removed by the reload; the file has its old content |
| L6 | Open the workspace switch in English and one other language, desktop and narrow width | New sentence, no overflow |

Not covered live: a paired scheduled runner, and an old tab beside a new one (accepted, MC-16153).

## Risks and trade-offs
- Disk use can grow from 50 MiB to about 4.9 GiB with 100 full assistants, plus leftovers for up to 30 days (accepted, MC-16151). The release note names the growth.
- Leftovers of a deleted assistant are no longer pushed out by newer work.
- A larger index makes each link slower and widens the window for version conflicts. After five conflicts an append fails, and a change that promised an Undo copy is refused as today. This matters only with many full assistants and concurrent pages.
- A missed caller would silently keep the shared rule. There are two callers, covered by T1 and T2.
- Review route: `opus-reviewer`, because this changes which persisted copies are deleted.

## Premises
REOPENED in source:
- The cap logic, both callers, the retry scope and `sharedJournal`.
- The `ws`, canon and `rootKey` mapping.
- The owner filters of `replyScope` and `stepScope`.
- Store capabilities, `grantsAvailable` and the help text's only display place.
- The 4 reads and 3 writes per change at the cap.

INHERITED FROM SIZING: `MAX_ASSISTANTS` enforcement, the 600-byte entry estimate, the 100 MiB body limit, the restore behavior (MC-14766).

Packet check: no claim is wrong. Two precisions:
- "The old rule already held the server within 50 / 50 MiB" also has an exception for protected entries and for undo entries whose steps remain, not only for pending ones. I2 covers both.
- An old-rule journal can still lose entries at the first load through the 30-day trim, exactly as before the update.

## Open items
- No maintainer question.
- For the Orchestrator: carry the release note into the PR body and to lane A for the next release.
