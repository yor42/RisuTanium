STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan r2: #2888, "Undo this reply" says when older changes are gone

Base 66924a127, branch `claude/undonote`. Designer `undonote-design-r2`, 2026-12-25. Tier 2, critical contract (device-local persisted Undo journal), so Gate 1 and Gate 2 use `opus-reviewer`. This file replaces r1 in full.

## Changes from r1
- Decided: longer ids (MC-16312), run wording on two surfaces (MC-16313), the reply button for a reply with one change left (MC-16314), "at least N files" (MC-16315). All are in scope.
- The rule now answers for all runs of a folder at once (`olderGoneRuns`), because the change list needs it for every run.
- Smaller engine change: the notice text for the result comes from the open panel. `FolderUndoResult` and the ticket no longer carry a flag.
- New: the panel and the result lines come into view and take focus (grill D1).
- The untraced simulated notices are traced. One cause can happen in the app, on a Node server. It is the only open question (Q1) and blocks nothing.
- Grill D2, D3 and D5 are stated as accepted behaviour.

## Summary
- Each journal entry's id names the change of the same reply that landed just before it (a "previous link"). A reply is known incomplete when a link leads to a change that is neither in the journal nor named by an Undo that is still in effect.
- The index stays v1/v2 with the same keys. 0.1.3 and 0.1.4 accept the longer ids unchanged (run against both shipped modules).
- One panel for both cases: the notice alone gives "Undo the rest" and Cancel; with conflicts it is the existing conflict panel plus the notice. Tickets and pins are reused.
- The base defect is demonstrated by behaviour. An in-memory prototype of the engine part passes the new engine cases and 274 existing tests in 8 files. The UI part has not been run.

## Requirements and scope
1. When the app knows that earlier changes of a reply left the Undo history, its Undo button restores nothing at first and opens a panel with the notice, "Undo the rest" and Cancel (MC-16310, MC-16311).
2. The result repeats the notice (MC-16310). Every other reply keeps the immediate Undo.
3. The held-runs dialog and scheduled rows of the assistant's change list say "run" (MC-16313).
4. In that list, a reply or run with one change left keeps its own Undo button when older changes are known gone. The change keeps its own "Undo" (MC-16314).
5. "A scheduled run stopped after changing N files" says "at least N" in the same condition (MC-16315).
6. No notice when a removal can't be known.
7. When the panel or a result appears, the person can see it without searching.

Out of scope: limits, eviction order, per-step Undo. MC-16205 was a scope cut; this ticket builds its deferred part. MC-350, MC-13510, MC-13512, MC-16153 and MC-16206 stay in force.

## Approach and stages

### The previous link
- Today an id is `<ms base36>-<16 hex>`. A reply's change gets a third part, the 16 hex of the change of the same reply that landed before it: `<ms>-<own hex>-<previous hex>`. A reply's first change, undo entries and marks keep two parts.
- "Same reply" means same owner (workspace id or grant subject), root key and run.
- The page keeps the last landed id per reply in module memory. `writeHeld` reads it when it mints the id and sets it when the native call answers `ok`. Both happen under the root lock.
- Memory is enough because a run lives in one page. An attended run id belongs to a loop-state object in a `WeakMap` (`toolAudit.ts`, `runIdOf`). A scheduled run that dispatched a call is never retried (`unattendedRun.ts`, header comment).

### The rule: `olderGoneRuns(entries, owner, rootKey): Set<string>` (pure)
Known ids are the ids in the index plus the ids in `undoOf` of every reversing entry: a mark, or an undo entry that still has a live effect, as `liveEffects` decides. For each entry of the owner and folder with a run, follow the previous links through the known ids. If a link names no known id, that run has lost older changes. A visited set ends any cycle. Only an id with exactly three parts and two 16-hex links has a previous link.

`undoOf` holds full ids, so the walk continues through a change that was undone and then evicted. That separates "undone, then removed" (silent) from "removed" (notice).

### Why the others lose
| Candidate | Reason |
|---|---|
| Order number in the id (sizing) | An id in `undoOf` doesn't say which reply it belongs to, so a missing change that was undone looks lost. The number must be computed inside the append link, so the id and copy key would be minted again on each retry. |
| Link to the reply's first change only | Misses a gap in the middle, and goes silent when the first change was undone but later ones were lost. |
| Sidecar key | A second write to order against the index. Removals by an old tab stay unknown. |
| `v: 3` or a new field | Turns Undo off in shipped builds (rejected in MC-16312). |

### Engine
- `precheckAt` computes `olderGone` in the same journal read as the scope, for a reply scope only. When true it never runs the plan: it returns `choose` with its ticket even if every step is `ok`. `conflicts` is then empty and `restoreAnyway` false. `choose` gets `olderGone?: true`.
- "Undo the rest" executes the ticket with the existing `skip` choice, which runs every `ok` step.
- `listFolderUndo` adds `olderGone?: ReadonlySet<string>` (run ids), present only when not empty.
- `runJournalCounts` adds `olderGone?: true`, present only when known.
- Refusals before the scope is read come first, as today.

### UI states
| State | Panel | Buttons |
|---|---|---|
| Not known, all ok | none, runs at once | - |
| Not known, conflicts | as today | as today |
| Known, no conflict | notice only | Undo the rest, Cancel |
| Known, some conflict eligible | title, body, file rows, then the notice above the buttons | Restore anyway, Skip changed files, Cancel |
| Known, no conflict eligible | reasons, then the notice | Close |

"Undo the rest" is off while a reply or the grant subject runs and while the panel executes, like the conflict buttons. Cancel always works.

The notice is the last line of every finished undo that came from such a panel: restored, stopped, "Nothing was restored.", or with skipped or no-copy rows. It comes after those rows so that none is separated from its sentence. Refusals don't show it, because no undo ran. The line uses the `warn` tone ("a stop or a loss").

`conflictView` puts the notice text in the view; `choose` passes that text to `executeLines` or `grantExecuteLines`. `start` takes a last parameter `subject: 'reply' | 'run' = 'reply'`, which selects the text. `startGrant` is always `reply`.

### Pins
Nothing new. The notice panel holds the same ticket as the conflict panel, so its scope is pinned on this page. It is released at execution end (refusals included), Cancel, `keepOnly`, a new `start`, `destroy`, a pre-check that returns after `destroy`, and a grant open that fails at execution. Pins don't bind another page on Node; if one evicts a copy meanwhile, that file is reported as skipped, as today.

### Run wording (MC-16313)
| Surface | Subject |
|---|---|
| Chat steps, workspace and grant (`ToolStepList`) | reply |
| Imported scheduled reply in a conversation (`ScheduledReplyUndo`) | reply; its button says "Undo this reply" |
| Held-runs dialog (`ScheduledRunsUndoDialog`) | run |
| Assistant's change list (`ManagerAssistantWorkspaceUndo`) | run for scheduled groups, else reply |

`ScheduledRunUndoRow` gets a `subject` prop (default `reply`); the dialog passes `run`.

### One change left (MC-16314)
- `groupUndoByRun(items, olderGone = empty)` also makes a group of a run with one listed item when the run is in `olderGone` and that item is undoable. The existing group markup then shows "Undo this reply" or "Undo this run" above the row, and the row keeps its own "Undo".
- A one-item run stays a single row when older changes are not known gone, or when its item can't be undone. A reply button would have nothing to do there.
- Undo entries and entries without a run stay single rows.
- This list is the only surface that hides the button. The chat already offers it for one step. The desktop "Recent folder changes" lists offer step Undo only.

### "At least N files" (MC-16315)
`reportRunChanges` is the only caller of `runJournalCounts`. Its text reaches two surfaces: the row in the held-runs dialog, and the warning toast used when the undo copies are gone. The sticky notice and its announcement count runs, not files, and don't change.

| Counts for the run | Text |
|---|---|
| done 0, pending 0 | nothing, also when older changes are gone: what remains was undone, and "at least 0" says nothing |
| done 0, pending 1 or more | "A scheduled run stopped and may have changed files", as today |
| done 1 or more, pending 1 or more | the same "may have" text, as today. It has no number to be too low |
| done 1, pending 0, older gone | "... after changing at least 1 file" |
| done N, pending 0, older gone | "... after changing at least N files" |
| done N, pending 0, not known gone | as today |

"At least" is true even if a lost change touched a file that is still counted. The text is fixed when the run is reported, so a later eviction doesn't make it wrong.

### Panel and result visibility (grill D1)
All in `FolderUndoPanel.svelte`, so it covers conflict panels, notice panels and results on every surface.
- **When.** One effect compares the ticket and the `lines` array with the last ones it handled. It acts only on a new ticket, a new non-empty `lines` array, or a ticket that went away. A re-render, `executing` changing, or a panel kept for another try has the same ticket and does nothing.
- **What.** The panel, or the result block when there is no panel, gets `tabindex="-1"`. It calls `focus({ preventScroll: true })`, then `scrollIntoView?.({ block: 'nearest', behavior: 'instant' })`. Nothing animates, so reduced motion needs no separate path. `nearest` doesn't move a panel that is already visible.
- **Focus target.** The container, not a button, so a second Enter or Space can't confirm by accident. No phone keyboard opens.
- **No theft.** It acts only when focus is free: nothing focused, focus on the button that started the undo, focus inside the panel, or focus on an ancestor of the panel (the page body, or a dialog shell that caught lost focus, as `watchFocus` does). If the person moved to another control while the check ran, neither focus nor scroll happens.
- **Close.** After Cancel or Close, focus returns to the button that opened the panel, if it is still on the page and enabled and focus is free. After an execution, the result block takes focus, because that button often disappears with the refreshed list. When a new reply closes the panel, focus elsewhere stays put.
- **Opener.** `start` and `startGrant` store `document.activeElement` before their first wait and expose it as `controller.opener`. Where a browser doesn't focus a clicked button, there is no opener and Cancel leaves focus alone.
- **Screen readers.** The panel gets `aria-describedby` for the notice and the conflict body, so the text is read with the panel's name. The result keeps `role="status"`.

### Copy (English; the translator writes the 7 other locales)
| Key | Text |
|---|---|
| `utility.workspaces.folderUndoOlderGone` | "Older changes of this reply are no longer kept, so they can't be undone. Some files may not return to how they were before the reply." |
| `utility.workspaces.folderUndoOlderGoneRun` | "Older changes of this run are no longer kept, so they can't be undone. Some files may not return to how they were before the run." |
| `utility.workspaces.folderUndoRest` | "Undo the rest" |
| `scheduledRuns.runChangedFilesAtLeast(count)` | 1: "A scheduled run stopped after changing at least 1 file"; else "A scheduled run stopped after changing at least ${count} files" |

The first two texts are fixed by MC-16311 and MC-16313. "Undo the rest" is the label in the MC-16310 preview.

### Server readme
In `server/node/readme.md`, "Undo history", replace the bullet that starts "When one reply makes more changes than the limits keep" with:

> - When one reply makes more changes than the limits keep, its first changes can no longer be undone. "Undo this reply" then says so and asks before it restores the changes that are still kept. It can't say so for replies made before this version, or for changes made by a page still running an older version. Check the files after you undo a long reply.

### Stages (one PR)
- S1: plan module and engine, with tests.
- S2: notice panel, result line, run wording, focus and scroll, readme.
- S3: change list (MC-16314) and "at least" text (MC-16315).
- S4: translator, 7 locales, parity.

## Expected files
| File | Change |
|---|---|
| `src/ts/process/mcp/folder/folderUndoPlan.ts` | `newEntryId` takes an optional previous id; a private link reader; new `olderGoneRuns`; the id comment |
| `src/ts/process/mcp/folder/folderUndo.ts` | last-landed map (cleared in `resetFolderUndoForTests`), `mintEntryId`, `writeHeld`, `precheckAt`, `listFolderUndo`, `runJournalCounts`, their types |
| `src/ts/process/mcp/folder/folderUndoUi.ts` | `ConflictView` gets `rest: boolean` and `notice: string \| null`; `conflictView` takes `olderGone` and the subject; `executeLines` and `grantExecuteLines` take an optional notice |
| `src/lib/Utility/folderUndoRun.svelte.ts` | `subject`, `opener`, notice passed to the result |
| `src/lib/Utility/FolderUndoPanel.svelte` | notice (`folder-undo-older-gone`), button (`folder-undo-rest`), focus and scroll |
| `src/lib/Utility/ScheduledRunUndoRow.svelte`, `ScheduledRunsUndoDialog.svelte` | subject |
| `src/ts/process/utility/nodeWorkspace/nodeWorkspaceUndoList.ts` | `groupUndoByRun`, its comment |
| `src/lib/Manager/ManagerAssistantWorkspaceUndo.svelte` | passes `listing.olderGone` and the subject |
| `src/ts/process/utility/schedules/scheduleToolReport.ts` | chooses the text |
| `src/lang/en.ts`, 7 locales, `server/node/readme.md` | above |

`ToolStepList.svelte`, `WorkspaceManager.svelte` and `ManagerFolderUndo.svelte` need no change; they get focus and scroll through the shared panel.

## Invariants and compatibility
- I1. Index version rule and entry keys don't change. An id is written once and never rewritten.
- I2. Only a change whose native call answered `ok` and that has a journal entry can be named by a later id.
- I3. The id is minted once, before the append link. Conditional-write retries reuse it.
- I4. No notice, button or "at least" without a named change that is missing from both the index and the reversing entries.
- I5. No added eviction or index write, and no change to the cap, trim and sweep selectors.
- I6. Panel and result take focus once per appearance, and never from a control the person moved to.

### What 0.1.3 and 0.1.4 do with the new ids
Read from the origin tags (0.1.3 = e69ebe03e, 0.1.4 = 5c72b686f). Each pure module was run on a 52-entry index with three-part ids.
- Decode accepts any non-empty unique string; re-encoding keeps every id.
- Step and reply Undo compare ids for equality, so they work as today, without the notice.
- Caps and age trim use order, state and `at`. The sweep reads the time before the first `-`. Copies are deleted through the stored `preKey`. All unchanged.
- A copy key is now 64 bytes; the Node write limit is 117.
- 0.1.3 reads v1 only. v2, written when a grant entry exists, is already `newer` there. This plan doesn't change when v2 is written.
- An old tab beside a new one on Node keeps the new ids when it rewrites the index. What it evicts, the new tab detects. Changes it makes itself carry no link, so their loss is silent. Its Undo of a new entry stores the full id, which the new tab reads.

**Their journals in the new build:** two-part ids have no previous link, so the app stays silent and Undo is immediate as today. No migration.

### Removal paths
| Path | Outcome |
|---|---|
| Count and byte caps, age trim, lowered or raised operator limits | known |
| Runner page, another tab or an old tab evicts | known; the journal decides, whoever wrote it |
| Workspace, subject or all-grants removal | nothing left, so no button. If the same run writes again, known |
| Definite failure, abort, lost barrier | never recorded: silent |
| Unknown outcome, later resolved "never landed" | never recorded: silent |
| Landed but its entry could not be settled | recorded, because landing is what counts; known if later removed |
| All earlier changes evicted before the next one is written | known, from page memory |

### Cases where the app stays silent although changes are gone
1. Changes made by 0.1.4 or older, or by an old tab.
2. All changes of the reply in that folder are gone. There is no reply button; the scheduled control already says "Undo is no longer available".
3. A change with an unknown outcome that later proved done and was then evicted, when no other earlier change is missing.
4. The newest changes are gone and older ones remain. Needs a pin or a clock jump, because eviction is oldest first.
5. A move of which only one half was undone, then evicted.
6. A change that never had an entry (journal unusable, or a Once grant).
7. A reply with one change left that can't itself be undone: no reply button, so no notice.

### Notices where every missing change was already undone
Every such notice in a new simulation was traced to a cause (same event mix as r1, rewritten to log each step, so the counts differ from r1's 440). The simulation uses the real cap, trim and liveness functions with very small limits. Its rates say nothing about real use.

| Cause | Free order, 6,000 seeds | App order, one page, 20,000 seeds | Can it happen in the app? |
|---|---|---|---|
| The Undo was made while the reply was still writing, and its entry was evicted before the reply's later changes | 316 | 0 | Only on Node, see below |
| The Undo wrote nothing (a `mark`), and marks leave with their steps | 145 | 21 | Yes, rare (grill D4) |
| A change with an unknown outcome stayed pending while everything around it was evicted, then proved done | 0 | 3 (read in one log) | Very rare |
| That Undo was itself undone, so the change is in effect again | 18 | 0 | Yes, and the notice is right |
| All such notices, of all notices | 479 of 6,020 | 24 of 10,936 | |

False notices, with no missing change at all: 0 in every mode. A run with Undo allowed during a reply gave 407 of 439 for the first cause.

**The first cause in the app.** On one page, Undo waits while that workspace replies. That guard reads only the page's own conversation (`folderUndoBlocked`). On a Node server a person can therefore undo a change in one tab while another tab, or the schedule runner, is still writing the same reply. If the reply then makes more changes, and enough later changes evict the undone change and its Undo entry but not the reply's later changes, the notice appears although nothing is lost. Reproduced with the engine: change A, undo A, change B, then 49 other changes gives the notice; with 48 it doesn't.

The notice's first sentence is still literally true, its second says "may", and Undo still restores what is kept. A fix is possible for this cause only (Q1). The `mark` case can't be fixed without changing eviction.

### Accepted behaviour from the grill
- **D2, one kept file blocked or unreadable gives a Close-only panel.** Accepted. It is today's rule for every reply, and a different rule for trimmed replies would be inconsistent. The panel names the file, and per-step Undo still works for the others. The PR names this as the exception to MC-16310's button.
- **D3, a file edited while the notice panel is open.** Accepted. The undo stops without overwriting the edit and says so; a new click shows the conflict panel. This is what the conflict panel does today.
- **D5, "Restored X of Y files." counts only what is kept.** Accepted. The notice follows on the next line, as MC-16310 and MC-16311 settle.

## Acceptance scenarios
- A1. A reply with more changes than the limit: the click restores nothing and shows the notice panel. "Undo the rest" restores what is kept; the result ends with the notice.
- A2. The same with a file changed afterwards: one panel with both. Skip and Restore anyway both end with the notice.
- A3. Complete reply, old journal, or a write that never landed: immediate Undo, no notice.
- A4. Older changes undone first and evicted later: no notice.
- A5. A1 to A3 for a grant reply. A loss in one folder doesn't affect another folder's button.
- A6. Loss caused by another tab, the runner, an old tab, a lowered limit or the age trim: as A1.
- A7. Cancel, leaving the screen, a new reply and refusals release the pins. While a reply runs, "Undo the rest" is off and Cancel is on.
- A8. Per-step Undo of a trimmed reply is unchanged.
- A9. Scheduled run: "run" text in the dialog and the change list, "reply" text in the conversation.
- A10. One change left in the change list: with older changes gone, the reply or run button and the row's Undo both show, and the button asks first. Otherwise a single row.
- A11. A failed run over the limit says "at least N files" in the dialog and in the warning toast.
- A12. With a long list, the panel and the result come into view and take focus. Cancel returns focus to the button. A person typing elsewhere is not interrupted.

## Required tests
**RR** regression reproducer (pre-fix base 66924a127). **CG** compatibility guard (passes before and after). **NR** new-rule test (proves nothing about the base defect). RR rows are DESIGNED, NOT DEMONSTRATED unless marked. Component RR rows assert literal English text or test ids, so they fail by behaviour and not by a missing key.

| Id | Scenario | Class | Base failure | File |
|---|---|---|---|---|
| E1 | A1: 51 real edits in one run, then the reply pre-check; first assertion is that the newest file still holds the AI's text | RR, **DEMONSTRATED** in scratch | expected `new`, received `old` | `folderUndoEngine.test.ts` |
| E2 | A6: one change, 50 of another run, one more of the first run | RR, **DEMONSTRATED** in scratch | `done`, expected `choose` | same |
| E3 | A5: E1 through `folderGrantWrite`; a workspace and a grant entry at one root in one run; two roots in one run | RR | first file restored | `folderUndoGrant.test.ts` |
| E4 | A6: oldest `at` past 30 days, `folderJournalAtBoot`, then the pre-check | RR | `done` | `folderUndoJournal.test.ts` |
| E5 | Landed but unsettled: the done write fails, the next change lands, a new launch resolves the first as its pre state | RR | `done` | same |
| E6 | A3: exactly 50 changes; definite failure; abort after the append; unknown outcome resolved as pre in a new launch; run r2's only change evicted, then r1 writes two | CG | - | `folderUndoEngine.test.ts` |
| E7 | A4: steps undone then evicted; a long reply undone with one file skipped, evicted, pressed again | CG | - | same |
| E8 | A2: conflict plus loss gives one `choose` with both | RR | `olderGone` missing | same |
| E9 | A7: an open notice ticket keeps its scope through 50 other changes; after Cancel, and after a refused execution, it can be evicted | NR | - | `folderUndoJournal.test.ts` |
| E10 | A8: step pre-check on a trimmed reply runs at once | CG | - | `folderUndoEngine.test.ts` |
| E11 | A10, A11: with one change left, `listFolderUndo` names only the trimmed run, and `runJournalCounts` marks it and no other | NR | - | `folderUndoReplyState.test.ts` |
| P1 | `newEntryId` with and without a previous id; equal `idTime`; two-part, four-part and non-hex ids give nothing | NR | - | `folderUndoPlan.test.ts` |
| P2 | `olderGoneRuns` table: intact, first gone, middle gone, gone but reversed, reversal reversed, chain where only the newer missing change was reversed, an id naming itself, two runs of which one lost changes | NR | - | same |
| P3 | Codec keeps three-part ids at v1 and v2, no new key | CG | - | same |
| N1 | A6: page B evicts page A's first change on the real Node server | RR | `done` | `folderUndoShared.test.ts` |
| N2 | A6: `RISU_WORKSPACE_UNDO_MAX_CHANGES=2`, a reply with three changes | RR | `done` | same |
| N3 | Index rewritten in the 0.1.4 encoder's shape, oldest dropped, one two-part entry appended (MC-329): new links detected; a reply with only two-part ids silent | RR first half, CG second half | `done` | same |
| N4 | Two forced index conflicts during an append: one entry, copy key matches its id, intact reply runs at once | CG | - | same |
| U1 | `conflictView`: three known states, both subjects; result lines: notice last after every kind of result, absent on refusals | NR | - | `folderUndoUi.test.ts` |
| U2 | A1 on screen with the real engine | RR | files change on the click | `ToolStepListUndo.svelte.test.ts` |
| U3 | A5 on screen, grant reply; pre-check run closed, execution opens a fresh one | RR | files change on the click | `ToolStepListGrantUndo.svelte.test.ts` |
| U4 | A7: each release path releases once; the button is off during a run | NR | - | `ToolStepListUndo.svelte.test.ts` |
| U5 | A9: dialog and scheduled group say "run"; the imported reply says "reply" | NR | - | the three surfaces' test files |
| U6 | A12: a conflict panel opens: `scrollIntoView` called once with `nearest` and `instant`, and the panel has focus | RR | no scroll, focus not on the panel | `ToolStepListUndo.svelte.test.ts` |
| U7 | A12: an immediate Undo's result scrolls into view and takes focus | RR | same | same |
| U8 | A12: no second focus or scroll when `executing` changes, when a kept panel returns, or on a relist | NR | - | same, and `folderUndoRunGrant.svelte.test.ts` for the kept panel |
| U9 | A12: focus in a text field while the check runs stays there, with no scroll | NR | - | `ToolStepListUndo.svelte.test.ts` |
| U10 | A12: Cancel returns focus to the opener; execution moves it to the result; a removed opener causes no error | NR | - | same |
| U11 | A12 in the held-runs dialog, whose shell catches lost focus | NR | - | `ScheduledRunsUndoDialog.svelte.test.ts` |
| L2 | A10: `groupUndoByRun` with one item: gone and undoable, gone and not undoable, not gone, undo entry | NR | - | `nodeWorkspaceUndoList.test.ts` |
| L3 | A10 on screen over a real index: one kept change of a trimmed reply, and of a trimmed run, shows both buttons; the group button asks for the run | RR | no reply button | `ManagerAssistantWorkspaceUndo.svelte.test.ts` |
| R1 | A11 with linked ids and the first entry missing: 1 file, several files, copies gone (toast), pending mixed in, nothing left | RR for the numbers, CG for pending and nothing left | text without "at least" | `scheduleRunChanges.test.ts` |
| T1 | Parity, and a plural row for the new count string | CG / NR | - | `localeParity.test.ts`, `pluralCounts.test.ts` |

Fixtures: engine rows use the real writer. Where a test seeds an index by hand, the ids come from `newEntryId`. `folderUndoRunGrant.svelte.test.ts` builds a panel by hand and needs the new fields for the type check. The existing one-item tests in the list suites stay as guards.

## Mutants to kill
| # | Mutation | Must fail |
|---|---|---|
| M1 | `precheckAt` ignores `olderGone` | E1, U2 |
| M2 | `olderGone` computed for a step scope too | E10 |
| M3 | last landed recorded at append | E6 (definite failure) |
| M4 | recorded for an unknown outcome | E6 (resolved pre) |
| M5 | recorded only when settled | E5 |
| M6 | previous taken from the index instead of memory | E2 |
| M7 | owner, or root key, dropped from the memory key | E3 |
| M8 | run dropped from the memory key | E6 (r2 then r1) |
| M9 | ids in `undoOf` not counted as known | E7 |
| M10 | a reversed undo entry still counts | P2 |
| M11 | the walk stops at an undone change | P2 (chain) |
| M12 | visited set removed | P2 (self-naming id, times out) |
| M13 | any third part accepted | P1 |
| M14 | `choose` doesn't pass the notice to the result | U2, U3 |
| M15 | notice before the skipped rows, or on refusals | U1 |
| M16 | "Undo the rest" not disabled during a run | U4 |
| M17 | grant call site drops `olderGone` | U3 |
| M18 | dialog or scheduled group passes `reply` | U5 |
| M19 | effect keyed on the panel object instead of the ticket | U8 |
| M20 | the "focus is free" check removed | U9 |
| M21 | the ancestor case removed from that check | U11 |
| M22 | Cancel doesn't return focus | U10 |
| M23 | `groupUndoByRun` ignores `olderGone` | L2, L3 |
| M24 | a non-undoable single item is grouped | L2 |
| M25 | `runJournalCounts` flag true for every run | E11 |
| M26 | "at least" used when a write is pending, or with 0 files | R1 |

## Live rows on this PC (synthetic data and provider)
1. Node server with `RISU_WORKSPACE_UNDO_MAX_CHANGES=2`: a reply with 4 changes. Click, check the disk is unchanged, Cancel, click again, Undo the rest, check disk and result.
2. The same with one kept file edited by hand: combined panel at about 360 px and at desktop width.
3. Assistant's change list with a raised limit and more than 50 changes in one reply: after the click, the panel is on screen and focused; after Cancel, the button is.
4. The same list with one change of a trimmed reply left: both buttons, and the reply button asks first.
5. A failed scheduled run over the limit: "at least N files" and the "run" notice in the dialog. A completed one: the "reply" notice in the conversation.
6. A 0.1.4 page on the same `save` folder: its own reply gives no notice; a new-build reply trimmed by it does; step and reply Undo of new changes still work there.
7. Keyboard only: row 1 again, checking focus at each step.
8. A desktop workspace folder with 51 changes in one reply.

No phone row is needed: Android runs the same journal and UI code, and no native code changes.

## Risks and trade-offs
- **Persisted ids.** Old ids stay valid and the new part is inert if the feature is removed, so this is cheap to reverse. No senior-advisor challenge proposed.
- **Focus and scroll change today's conflict panel and results on all surfaces.** Intended by the ruling on D1. Existing UI suites must pass unchanged apart from added fields.
- **Listing cost.** One extra pass over the journal per list read. A 5,000-entry journal with 500 runs took under 200 ms in scratch on this PC, inside the test's limit.
- **Size.** Up to 17 more bytes wherever an id is stored, and one short string per run and folder in page memory.
- **Known limitations.** The seven silent cases, and the notices for already undone changes.

## Premises
REOPENED (read or run):
- Both engine files, the controller, the panel, and every surface that starts a reply undo.
- The shipped modules at their origin tags. The local `v0.1.4` tag is an old upstream one.
- Run id lifetime and the folder write call site.
- `reportRunChanges` as the only caller of `runJournalCounts`, and where its text goes.
- `groupUndoByRun`, `watchFocus`, the key length limit, and that no other code parses entry ids.

INHERITED FROM SIZING: the tier, and that the journal is device-local.

Executed in scratch only:
- E1 and E2 fail on the base and pass with the prototype.
- E11's cases, the 48 and 49 case, the simulations, and 274 existing tests in 8 engine files pass with the r2 prototype.

Not executed: every UI change, the Node shared rows, the report text, `pnpm check`. One scratch file still logs an uncaught error, which I attribute to its missing `stores.svelte` mock; the newer file has the mock.

Artifacts in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-design/`: `plan-r1-result.md`, `plan-r2-result.md`, `vitest.scratch.config.mts`, `vitest.scratch2.config.mts`, `engine.test.ts`, `engine2.test.ts`, `sim.test.ts`, `sim.json`, `trace.test.ts`, `trace.json`, `shipped.test.ts`, `s013/`, `s014/`.

## Finding dispositions
r2 follows maintainer answers and the grill, not a Gate 1 verdict.

| Item | Disposition |
|---|---|
| r1 Q1, Q2 | ADDRESSED: MC-16312, MC-16313 |
| N1, N2 | ADDRESSED: MC-16314, MC-16315 |
| D1 | ADDRESSED: panel and result visibility. Naming the reply or folder inside the panel is not added; focus returns to the button that opened it |
| D2, D3, D5 | Accepted behaviour, stated above |
| D4 and the 221 untraced notices | Traced. OPEN PRODUCT QUESTION, Q1 |

## Open items
**Q1. The notice can appear although the person had already undone the missing changes. Is that acceptable?** It blocks nothing; the plan as written is option A.

It needs a long history or a low limit, and one of these:
- On a Node server, someone undoes a change in one tab while another tab or a scheduled run is still writing the same reply. Later changes then push out that change and its Undo, but not the reply's later changes.
- The Undo had nothing to write because the file already matched, and that record was later removed with its change.
- Very rarely, a change whose outcome was unknown is settled only after a restart.

The person sees one extra confirmation that warns about changes they had already undone. Undo still restores everything that is kept.

- **A. Accept (recommended).** Named as a known limitation in the PR.
- **B. Fix the first case.** When a change is written, the app would first read the journal and skip changes already undone. This adds work to every file write, moves the creation of the id into the retried journal write, and makes the app silent if that Undo is later undone and removed. The other two cases remain.

Proposed Kind: product ruling.
