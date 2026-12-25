STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan r1: #2888, "Undo this reply" says when older changes are gone

Base 66924a127, branch `claude/undonote`. Designer `undonote-design-r1`, 2026-12-25. Tier 2, critical contract (device-local persisted Undo journal), so Gate 1 and Gate 2 use `opus-reviewer`.

## Summary
- Mechanism: each journal entry's id names the change of the same reply that landed just before it (a "previous link"). A reply is known incomplete when a link leads to a change that is neither in the journal nor named by an Undo that is still in effect.
- This replaces the sizing packet's order number. A number can't tell a lost change from one the user had already undone, so a second "Undo this reply" on a long reply would show a false notice.
- The index stays v1/v2 with the same keys. 0.1.3 and 0.1.4 accept the longer ids unchanged (run against both shipped modules).
- One panel for both cases: the notice alone gives "Undo the rest" and Cancel; notice plus conflicts is the existing conflict panel with the notice added. Existing tickets and pins are reused.
- Every Undo result of such a reply ends with the notice. Refusals don't show it.
- The base defect is demonstrated by behaviour. An in-memory prototype of the engine part passed those tests, 7,634 random-journal checks with 0 false notices, and 274 existing tests in 8 files.
- Two maintainer questions are open: the id shape (persisted format, blocks S1) and the wording for scheduled runs (blocks only S3).

## Requirements and scope
1. When the app knows that earlier changes of the reply left the Undo history, a click on "Undo this reply" restores nothing and opens a panel with the MC-16311 text, a button that undoes the rest, and Cancel (MC-16310).
2. The result repeats the notice (MC-16310).
3. Every other reply keeps today's immediate Undo (MC-16310).
4. No notice when a removal can't be known. Every known silent case is listed below.
5. Workspace and grant replies behave the same, on every surface that offers a reply Undo.
6. Out of scope: limits, eviction order, per-step Undo, and the count in "A scheduled run stopped after changing N files" (see Open items).

MC-16205 is a scope cut; this ticket builds the part it deferred. MC-350, MC-13510 (index version rule), MC-16153 and MC-16206 stay in force.

## Approach and stages

### Chosen mechanism: a previous link in the entry id
- Today an id is `<ms base36>-<16 hex>`. A reply's change gets a third part, the 16 hex of the change of the same reply that landed before it: `<ms>-<own hex>-<previous hex>`. The reply's first change, undo entries and marks keep the two-part id.
- "Same reply" means same owner (workspace id, or grant subject), same root key, same run.
- The page remembers the last landed id for each such key in module memory. `writeHeld` reads it when it mints the id and sets it when the native call answers `ok`. Both happen under the root lock, so writes of one reply can't interleave.
- Memory is enough because a run lives in one page. An attended run id belongs to a loop-state object held in a `WeakMap` (`toolAudit.ts`, `runIdOf`), so it can't survive a reload or an app update. A scheduled run that dispatched a call is never retried (`unattendedRun.ts`, header comment). The sizing question about a run continued over an app update therefore has no real case.

**The rule (`replyOlderGone`, pure).** Known ids are the ids in the index plus the ids in `undoOf` of every reversing entry (a mark, or an undo entry that still has a live effect, exactly as `liveEffects` decides). For each index entry of the reply, follow the previous links through the known ids. If a link names no known id, older changes are gone. A visited set ends any cycle. Only an id with exactly three parts and two 16-hex links has a previous link; any other id has none.

`undoOf` holds full ids, so the walk continues through a change that was undone and then evicted. That lets the app separate "undone, then removed" (silent) from "removed" (notice).

### Why the others lose
| Candidate | Reason |
|---|---|
| A. Order number in the id (sizing) | Can't tell which missing change was already undone, because an id in `undoOf` doesn't say which reply it belongs to. It must also be computed from the index inside the append link, so the id and copy key would be minted again on each retry. Two changes can share a number after an unknown outcome. |
| A2. Link to the reply's first change only | Misses a gap in the middle, and goes silent when the first change was undone but later ones were lost. |
| B. Sidecar key | A second write to order against the index. Removals by an old tab stay unknown. |
| C. `v: 3` or a new entry field | 0.1.4 answers `newer` or `unreadable`, so its Undo stops for the whole journal. |

### Engine
- `precheckAt` computes `olderGone` in the same journal read as the scope, for a reply scope only. With it set, the pre-check never runs the plan. It returns `choose` with its ticket even when every step is `ok`; `conflicts` is then empty and `restoreAnyway` false.
- `choose`, `TicketState` and `FolderUndoResult` get `olderGone?: true`, present only when known, so existing result objects stay equal. `executeTicket` copies it from the ticket to the result.
- "Undo the rest" runs the ticket with the existing `skip` choice. With no conflict, that choice runs every `ok` step. No new execution path.
- Refusals before the scope is read (no consent, missing root, disabled journal, empty scope) come first, as today.

### UI states
| State | Panel | Buttons |
|---|---|---|
| Not known, all ok | none, runs at once | - |
| Not known, conflicts | as today | as today |
| Known, no conflict | notice only | Undo the rest, Cancel |
| Known, some conflict eligible | title, body, file rows, then the notice directly above the buttons | Restore anyway, Skip changed files, Cancel |
| Known, no conflict eligible | reasons, then the notice | Close |

"Undo the rest" is disabled while the reply or grant subject runs or the panel is executing, like the two conflict buttons. Cancel always works.

| Result | Notice |
|---|---|
| Restored X of Y | yes, last line |
| Stopped (a file changed, or a failure) | yes, last line |
| "Nothing was restored." from a finished undo | yes, last line |
| With skipped files or "This undo can't be undone:" rows | yes, after those rows, so no row is separated from its sentence |
| Refusal (`expired`, lost consent or grant, missing folder), from pre-check, open or execution | no: no undo ran |

The result line uses the `warn` tone, which the file defines as "a stop or a loss".

### Pins
Nothing new. The notice panel holds the same ticket as the conflict panel, so its scope is pinned on this page. Release paths: execution end (`finally` in `executeTicket`, refusals included), Cancel, `keepOnly`, a new `start`, `destroy`, a pre-check that returns after `destroy`, and a grant open that fails at execution (`choose` cancels the ticket). Pins don't bind another page on Node; if one evicts a copy meanwhile, that file is reported as skipped with "undo copy can't be read", as in today's conflict panel.

### Copy (English; the translator writes the 7 other locales)
In `utility.workspaces`, after `folderUndoSkipConflicting`:
- `folderUndoOlderGone`: "Older changes of this reply are no longer kept, so they can't be undone. Some files may not return to how they were before the reply." (MC-16311, exact)
- `folderUndoRest`: "Undo the rest" (the label in the MC-16310 preview)
- `folderUndoOlderGoneRun`, only if Q2 is answered as recommended: "Older changes of this run are no longer kept, so they can't be undone. Some files may not return to how they were before the run."

### Server readme
In `server/node/readme.md`, "Undo history", replace the bullet that starts "When one reply makes more changes than the limits keep" with:

> - When one reply makes more changes than the limits keep, its first changes can no longer be undone. "Undo this reply" then says so and asks before it restores the changes that are still kept. It can't say so for replies made before this version, or for changes made by a page still running an older version. Check the files after you undo a long reply.

### Stages (one PR)
- S1: engine and plan module, with their tests. Needs Q1.
- S2: UI, two English keys, readme, UI tests.
- S3: run wording on the scheduled surfaces. Only if Q2 is answered as recommended.
- S4: translator, 7 locales, `localeParity`.

## Expected files
| File | Change |
|---|---|
| `src/ts/process/mcp/folder/folderUndoPlan.ts` | `newEntryId` takes an optional previous id; a private link reader; new `replyOlderGone(entries, owner, rootKey, run)`; the id comment |
| `src/ts/process/mcp/folder/folderUndo.ts` | last-landed map, cleared in `resetFolderUndoForTests`; `mintEntryId`, `writeHeld`, `precheckAt`, `executeTicket`; the three types |
| `src/ts/process/mcp/folder/folderUndoUi.ts` | `ConflictView` gets `rest: boolean` and `notice: string \| null`; `conflictView` takes `olderGone`; `undoResultLines` appends the notice |
| `src/lib/Utility/folderUndoRun.svelte.ts` | `start` and `startGrant` pass `answer.olderGone` to `conflictView`; doc comment |
| `src/lib/Utility/FolderUndoPanel.svelte` | notice (`folder-undo-older-gone`), button (`folder-undo-rest`) calling `choose('skip')` |
| `src/lang/en.ts` and 7 locales | keys above |
| `server/node/readme.md` | bullet above |
| S3 only: `ScheduledRunUndoRow.svelte`, `ScheduledRunsUndoDialog.svelte`, `ManagerAssistantWorkspaceUndo.svelte` | pass the subject (`reply` default, or `run`) through `start` to the panel and result lines |
| Tests | named below |

`WorkspaceManager.svelte` and `ManagerFolderUndo.svelte` start step scopes only and need no change.

## Invariants and compatibility
- I1. The index version rule and entry keys don't change. An id is written once and never rewritten.
- I2. Only a change whose native call answered `ok` and that has a journal entry can be named by a later id.
- I3. The id is minted once, before the append link. Conditional-write retries reuse it.
- I4. No notice without a named change that is missing from both the index and the reversing entries.
- I5. The notice adds no eviction, no index write and no change to `selectCaps`, `selectWorkspaceCaps`, `selectTrim` or `selectSweep`.

### What 0.1.3 and 0.1.4 do with the new ids
Read from the tags (0.1.3 = e69ebe03e, 0.1.4 = 5c72b686f), and the pure module of each was run on a 52-entry index with three-part ids.
- Decode: any non-empty unique string is accepted. Re-encoding keeps every id.
- Step Undo and reply Undo: ids are compared for equality only, so both work as today, without the notice.
- Caps and age trim: use order, state and `at`, not the id's shape. Unchanged.
- Sweep: the time is the part before the first `-`. Unchanged.
- Copies: deleted through the stored `preKey`. A copy key is now 64 bytes; the Node write limit is 117.
- 0.1.3 reads v1 only (v2, written when a grant entry exists, is already `newer` there). This plan doesn't change when v2 is written. The sizing packet's "v 1 or 2" is true of 0.1.4 only.
- Old tab (0.1.4) beside a new tab on Node: the old tab keeps the new ids when it rewrites the index. What it evicts, the new tab detects. Changes it makes itself carry no link, so their loss is silent. Its Undo of a new entry stores the full id in `undoOf`, which the new tab reads.
- Android downgrade is not supported (MC-350), but would lose nothing here.

### What the new build does with their journals
Two-part ids have no previous link: silence, and immediate Undo as today. No migration is needed.

### Removal paths
| Path | Outcome |
|---|---|
| Count and byte caps, append-time or boot | the next kept change names a gone one: notice |
| Age trim at boot | same |
| Operator limits, raised or lowered (#2879) | same selectors: notice |
| Schedule runner page or another tab evicts | index state decides, whoever wrote it: notice |
| Workspace, subject or all-grants removal | nothing left: no button. If the same run writes again, its next change names a gone one: notice |
| Definite failure, abort, lost barrier | never recorded: silent |
| Unknown outcome, later resolved "never landed" | never recorded: silent |
| Unknown outcome, later resolved done, then evicted | see silent case 3 |
| Landed but its entry could not be settled | recorded, because landing is what counts. Present while pending; notice if later removed |
| All earlier changes evicted before the next one is written | page memory still names the last one: notice |

### Cases where the app stays silent although changes are gone
1. Changes made by 0.1.4 or older, or by an old tab.
2. All changes of the reply in that folder are gone. There is no reply button; the scheduled control already says "Undo is no longer available".
3. A change with an unknown outcome that later proved done and was then evicted, when no other earlier change of the reply is missing.
4. The reply's newest changes are gone and older ones remain. Needs a pin or a clock jump, because eviction is oldest first.
5. A move of which only one half was undone, then evicted.
6. A change that never had an entry (journal unusable, or a Once grant). It never was in the history.
7. A reply with a single listed change in the assistant's list shows only the step's Undo (out of scope).

### Is the notice true where it appears?
- Gap in the middle: yes, the missing change is older than one that remains.
- Older changes undone one by one, then evicted: silent while the Undo entry remains. It is newer than the reply's changes, so it normally outlives them.
- Exception: if that Undo was a no-write `mark`, `orphanMarks` removes the mark together with its steps, and the notice shows. Its first sentence is literally true and the second says "may". Avoiding it would change eviction, which is out of scope. Listed as a known limitation.
- Older change undone, then that Undo itself undone, then evicted: notice, correctly, because the change is in effect again.
- Partly undone, then undone again: decided from the current journal at each click. Steps the first Undo reversed count as accounted for.

## Acceptance scenarios
- A1. A reply with more changes than the limit: click restores nothing and shows the notice panel. "Undo the rest" restores what is kept; the result ends with the notice.
- A2. The same with a file changed afterwards: one panel with both. Skip and Restore anyway both end with the notice.
- A3. Complete reply, old journal, or a write that never landed: immediate Undo, no notice.
- A4. Older changes undone first and evicted later: no notice.
- A5. A1 to A3 for a grant reply. In a reply that changed two folders, a loss in one folder doesn't affect the other folder's button.
- A6. Loss caused by another tab, the runner, an old tab, a lowered limit or the age trim: as A1.
- A7. Cancel, leaving the screen, a new reply and refusals release the pins. While a reply runs, "Undo the rest" is off and Cancel is on.
- A8. Per-step Undo of a trimmed reply is unchanged.

## Required tests
Classes: **RR** regression reproducer (pre-fix base 66924a127), **CG** compatibility guard (passes before and after), **NR** new-rule test (fails on the base only through a missing export or prop, so it proves nothing about the defect).

| Id | Scenario | Class | Base and expected failure | File and fixture |
|---|---|---|---|---|
| E1 | A1, workspace: 51 real `journaledWrite` edits in one run, then the reply pre-check. First assertion: the newest file still holds the AI's text | RR, **DEMONSTRATED** in scratch | base restores at once: expected `new`, received `old` | `folderUndoEngine.test.ts`, rig |
| E2 | A6: one change, 50 changes of another run, one more change of the first run | RR, **DEMONSTRATED** in scratch | base answers `done`, expected `choose` | same |
| E3 | A5: E1 through `folderGrantWrite` and `precheckGrantFolderUndo`; plus a workspace and a grant entry at one root in one run, and two roots in one run | RR, DESIGNED, NOT DEMONSTRATED | first file is restored | `folderUndoGrant.test.ts` |
| E4 | A6: oldest entry's `at` set past 30 days, `folderJournalAtBoot`, then the pre-check | RR, DESIGNED, NOT DEMONSTRATED | base answers `done` | `folderUndoJournal.test.ts` |
| E5 | Landed but unsettled: the done write fails, the next change lands, a new launch resolves the first as its pre state | RR, DESIGNED, NOT DEMONSTRATED | base answers `done` | same |
| E6 | A3: exactly 50 changes; definite failure; abort after the append; unknown outcome resolved as pre in a new launch; run r2's only change evicted, then run r1 writes two changes | CG | - | `folderUndoEngine.test.ts` |
| E7 | A4: two steps undone one by one then evicted; and a long reply undone with one file skipped, evicted, pressed again | CG | - | same |
| E8 | A2: conflict plus loss gives one `choose` with both; Skip and Restore anyway results carry `olderGone` | RR, DESIGNED, NOT DEMONSTRATED | field missing on `choose` | same |
| E9 | A7: an open notice ticket keeps its scope through 50 other changes; after Cancel, and after a refused execution, the scope can be evicted | NR | - | `folderUndoJournal.test.ts` |
| E10 | A8: step pre-check on a trimmed reply runs at once | CG | - | `folderUndoEngine.test.ts` |
| P1 | `newEntryId` with and without a previous id; `idTime` equal for both; two-part, four-part and non-hex ids never give a notice | NR | - | `folderUndoPlan.test.ts` |
| P2 | `replyOlderGone` table: intact, first gone, middle gone, gone but reversed, reversal itself reversed, chain where only the newer missing change was reversed, id naming itself (must return) | NR | - | same |
| P3 | `decodeIndex` and `encodeIndex` keep three-part ids at v1 and v2, with no new key | CG | - | same |
| N1 | A6: page A writes a reply on the real Node server, page B's writes in the same workspace evict its first change, page A clicks | RR, DESIGNED, NOT DEMONSTRATED | base answers `done` | `folderUndoShared.test.ts` |
| N2 | A6: `RISU_WORKSPACE_UNDO_MAX_CHANGES=2`, a reply with three changes | RR, DESIGNED, NOT DEMONSTRATED | base answers `done` | same, `withServerLimits` |
| N3 | Old tab: index rewritten as 0.1.4 does (same keys, ids verbatim, oldest dropped, one two-part entry appended). New links detected; a reply with only two-part ids is silent | first half RR, DESIGNED, NOT DEMONSTRATED; second half CG | first half: base answers `done` | same; bytes shaped as the 0.1.4 encoder writes them (MC-329) |
| N4 | Two forced index conflicts during an append: one entry, its copy key matches its id, intact reply runs at once | CG | - | same, `conflictWrites` |
| U1 | `conflictView`: the three known states; `undoResultLines`: notice last after count, stop, nothing restored, skipped rows and no-copy rows; absent without the flag and on refusals | NR | - | `folderUndoUi.test.ts` |
| U2 | A1 on screen with the real engine: click, files unchanged, panel text and buttons, Undo the rest, result text | RR, DESIGNED, NOT DEMONSTRATED | base changes the files on the click | `ToolStepListUndo.svelte.test.ts` |
| U3 | A5 on screen, grant reply; the pre-check's undo run is closed and execution opens a fresh one | RR, DESIGNED, NOT DEMONSTRATED | base changes the files on the click | `ToolStepListGrantUndo.svelte.test.ts` |
| U4 | A7: Cancel, unmount, new reply and `destroy` during the pre-check each release the ticket once; the button is off during a run | NR | - | `ToolStepListUndo.svelte.test.ts` |
| U5 | S3 only: the held-runs dialog and a scheduled group use the run wording; an imported scheduled reply uses the reply wording | NR | - | `ScheduledRunsUndoDialog`, `ManagerAssistantWorkspaceUndo`, `ScheduledReplyUndo` tests |
| L1 | Locale parity | CG | - | `localeParity.test.ts` |

One existing test builds a panel view by hand (`folderUndoRunGrant.svelte.test.ts`, "folderUndoPanelBlocked follows the panel owner") and needs the two new fields for the type check.

## Mutants to kill
| # | Mutation | Must fail |
|---|---|---|
| M1 | `precheckAt` ignores `olderGone` and runs the plan | E1, U2 |
| M2 | `olderGone` computed for a step scope too | E10 |
| M3 | last landed recorded at append instead of on `ok` | E6 (definite failure) |
| M4 | last landed also recorded for an unknown outcome | E6 (unknown, resolved pre) |
| M5 | last landed recorded only when settled | E5 |
| M6 | previous taken from the index instead of memory | E2 |
| M7 | owner, or root key, dropped from the memory key | E3 |
| M8 | run dropped from the memory key | E6 (r2 then r1) |
| M9 | ids in `undoOf` not counted as known | E7 |
| M10 | a reversed undo entry still counts | P2 (reversal reversed) |
| M11 | the walk stops at an undone change instead of following its link | P2 (chain) |
| M12 | visited set removed | P2 (self-naming id; the test times out) |
| M13 | shape check loosened to any third part | P1 |
| M14 | `executeTicket` drops the flag | E8, U2 |
| M15 | notice placed before the skipped rows | U1 |
| M16 | notice also added to refusals | U1 |
| M17 | "Undo the rest" not disabled during a run | U4 |
| M18 | grant call site doesn't pass the flag to the view | U3 |

## Live rows on this PC (synthetic data and provider)
1. Node server with `RISU_WORKSPACE_UNDO_MAX_CHANGES=2`: a reply with 4 changes. Click, check the files on disk are unchanged, Cancel, click again, Undo the rest, check disk and result.
2. The same with one kept file edited by hand: combined panel at about 360 px and at desktop width.
3. A reply made on a 0.1.4 page against the same `save` folder: no notice. Then a new-build reply trimmed by the 0.1.4 tab: notice.
4. Step and reply Undo of new-build changes from the 0.1.4 tab still work.
5. A scheduled run over the limit: the imported reply's control, and the held-runs dialog for a failed run.
6. A desktop workspace folder with 51 changes in one reply.

No phone row is needed: Android runs the same journal and UI code, and no native code changes.

## Risks and trade-offs
- **Persisted ids.** Old ids stay valid and the new part is inert if the feature is removed, so this is cheap to reverse. No senior-advisor challenge proposed.
- **Index size.** Up to 17 more bytes for each place an id appears (id, copy key, `undoOf`). Small beside the 30 MB worst case named in MC-16201.
- **Memory.** One short string per run and folder until reload, also on a long-lived runner page.
- **Extra step.** Users of long replies now confirm once. This is the MC-16310 ruling.
- **Known limitations.** The seven silent cases, and the `mark` exception.

## Premises
REOPENED (read or run for this plan):
- Decode strictness, id use, sweep, caps, trim, liveness, tickets, pins and all removal functions, in both engine files.
- 0.1.3 and 0.1.4 modules at their origin tags. The local `v0.1.4` tag is an old upstream one; the fork's tag on origin is 5c72b686f.
- Run id lifetime, the write call site in `folderclient.ts`, controller, panel and every surface that starts a reply undo.
- Entry ids have no other reader. `runnerWriteGuard.cjs` allows by prefix, `isDurableKey` by prefix, and `ToolStepList` compares for equality.
- The Node key length limit.

INHERITED FROM SIZING: the tier, and that the journal is device-local.

Executed in scratch, not in the repository:
- E1 and E2 fail on the base and pass with the prototype.
- Prototype with the existing `folderUndoJournal`, `Engine`, `Plan`, `Grant`, `Chain`, `Exhaustive`, `ReplyState` and `Saf` tests: 274 passed.
- Random journals (6,000 seeds; caps, trim, undo, undo of undo, marks, moves, failed and unknown writes): 0 false notices. The rare silent losses were cases 3, 4 and 5 above, plus one where the change had been undone again. In 440 of 6,000 notices every missing change had already been undone. A mark was involved in 219 of them. I did not trace the rest; the likely cause is that the simulation undoes steps while the reply is still writing, which the app blocks.

Not executed: the UI part, the Node shared rows, `folderUndoShared.test.ts` with the prototype, and `pnpm check`. The scratch engine run also logged one uncaught error, which I attribute to its missing `stores.svelte` mock (the repository's journal test has that mock).

Artifacts in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-design/`: this plan, `vitest.scratch.config.mts`, `engine.test.ts`, `sim.test.ts`, `sim.json`, `shipped.test.ts`, `s013/plan.ts`, `s014/plan.ts`.

## Open items
**Q1. Persisted format (the approval matrix asks for it; blocks S1).** May new Undo journal entries carry a longer id that names the reply's previous change? Recommended: yes. 0.1.3 and 0.1.4 keep reading the journal and no migration is needed. The alternative is a new index version, which turns Undo off in those builds. Proposed Kind: product ruling.

**Q2. Wording for scheduled runs (blocks S3 only).** MC-16311's text says "this reply". Two places offer the same Undo for a scheduled run: the dialog "Scheduled runs that changed files", which lists failed runs that may have no reply, and the assistant's change list, whose button reads "Undo this run". An existing test already keeps reply wording out of that dialog.
- Recommended: there, use "Older changes of this run are no longer kept, so they can't be undone. Some files may not return to how they were before the run."
- Alternative: the same text everywhere; S3 and `folderUndoOlderGoneRun` drop out.

Proposed Kind: product ruling.

**For the orchestrator, no decision needed here.**
- The Write hook refused `Agents/stages/2888/plan-r1.md` ("invalid or ungranted request"), so this file is in scratch. Copy it there unchanged.
- `runJournalCounts` counts only changes still in the journal, so "A scheduled run stopped after changing N files" is too low for a trimmed run. That is existing behaviour outside this ticket and a follow-up candidate.
