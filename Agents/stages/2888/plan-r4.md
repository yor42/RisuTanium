STATUS: PLAN READY

# Plan r4: #2888, "Undo this reply" says when older changes are gone

Base 66924a127, branch `claude/undonote`. Designer `undonote-design-r4`, 2026-12-25. Tier 2, critical contract (device-local persisted Undo journal), so Gate 1 and Gate 2 use `opus-reviewer`. This file replaces r3 in full and answers the Gate 1 verdict `undonote-gate1-r3/verdict-r3.md`.

## Changes from r3
- **The notice panel holds nothing** (S1). The pre-check of a trimmed reply answers "older changes are gone" and stops there. It reads no file, keeps no ticket and pins nothing. "Undo the rest" runs the same pre-check again with the acceptance in its scope. After that, everything works as for any other reply, plus the notice.
- **The notice is decided before the files are hashed.** A long reply is hashed once, not twice. The cost: when a kept file was changed since the reply, the person first sees the notice and then the changed-files panel. See "Why the notice comes before the file check".
- E1: only lines written by an undo confirmed in a panel are revealed, never an immediate refusal.
- E2: the silent result is in the PR's list of known limitations, and the text about the lists is exact.
- The gone rule and `{#key run}` stay, now through two small helpers. Grant rows for G2 and G5 are added.
- The link, the journal format and the compatibility claims have not changed.

**What got smaller**

| Gone since r3 | Why |
|---|---|
| The ticket, the pins and every release case of the notice panel | it holds nothing |
| The `olderGone` flag on `choose`, and the "known" cases of `conflictView` | the controller knows that the person accepted |
| Running the notice panel's undo through `choose('skip')` | the second pre-check runs it |
| The combined first panel (notice and conflicts) and its Close-only variant | the notice always comes first and alone |
| Test E9 as it was, D3 as an accepted flaw | not needed |

The new engine part is one answer kind, one optional scope field and one early return. The prototype adds 50 lines net to the controller and 47 to the panel component. r3's notice panel was never prototyped, so I can't give a measured difference.

## Summary
- Each journal entry's id names the change of the same reply that landed just before it (a "previous link"). A reply is known incomplete when a link leads to a change that is neither in the journal nor named by an Undo that is still in effect.
- The index stays v1/v2 with the same keys. 0.1.3 and 0.1.4 accept the longer ids unchanged (run against both shipped modules).
- A click on "Undo this reply" for a reply known incomplete opens a panel with the notice, "Undo the rest" and Cancel. That panel holds nothing. "Undo the rest" starts the usual check and undo.
- The base defect is demonstrated by behaviour. An in-memory prototype of the engine, the controller, the notice panel and the focus rule passes 43 scratch cases, including the reviewer's closure case, and 508 existing tests in 23 files.
- Not run: the change list, the "at least" text, run wording, a real grant folder, the Node shared rows, a browser and `pnpm check`.

## Requirements and scope
1. When the app knows that earlier changes of a reply left the Undo history, its Undo button restores nothing at first and opens a panel with the notice, "Undo the rest" and Cancel (MC-16310, MC-16311).
2. The result repeats the notice (MC-16310). Every other reply keeps the immediate Undo.
   "Undo the rest" checks the files again and shows the usual changed-files choice if one changed (MC-16310, as amended).
3. The held-runs dialog and scheduled rows of the assistant's change list say "run" (MC-16313).
4. In that list, a reply or run with one change left keeps its own Undo button when older changes are known gone. The change keeps its own "Undo" (MC-16314).
5. "A scheduled run stopped after changing N files" says "at least N" in the same condition (MC-16315).
6. No notice when a removal can't be known.
7. When a panel opens, and when an undo confirmed in a panel ends, the person can see it without searching. Results of an immediate Undo stay as today.
8. An Undo never shows a panel or a result under another reply.
9. An open notice panel never costs a later change its Undo copy.

Out of scope: limits, eviction order, per-step Undo, and naming the reply or folder inside the panel. MC-16205 was a scope cut; this ticket builds its deferred part. MC-350, MC-13510, MC-13512, MC-16153 and MC-16206 stay in force.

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
**API.** Acceptance travels in the scope, so no function gets a new parameter:

| Type | Change |
|---|---|
| `FolderUndoScope`, reply | gets `rest?: true`: the person accepted that older changes are gone |
| `FolderUndoPrecheck` | gets `{ kind: 'older-gone' }` |

**`precheckAt`**, for workspace and grant scopes alike:
1. Consent and root check, journal read and scope, as today. Their refusals come first, "nothing left" included.
2. In that same journal read: when the scope is a reply without `rest` and `olderGoneRuns` names its run, answer `older-gone`. No pin is set, no copy is read and no file is hashed.
3. Otherwise as today: all steps `ok` runs the undo; a problem gives `choose` with its ticket and pins.

With `rest` the rule isn't asked again. The person has accepted, and a removed change doesn't come back.

**Listing.**
- `listFolderUndo` adds `olderGone?: ReadonlySet<string>` (run ids), present only when not empty.
- `runJournalCounts` adds `olderGone?: true`, present only when known.

### Why the notice comes before the file check
Read from `precheckAt`: after the scope it reads and verifies every kept copy (`readBlobs`), then hashes every path one after another (`observePaths`).

| | Notice first (chosen) | Files first, conflicts and notice together |
|---|---|---|
| Work for the common case, no changed file | copies and files once | twice: at the click and again at "Undo the rest" |
| How much that is | at the default limits up to 50 changes and 50 MiB of copies; on a Node server the limit can be 500 changes, and each hash is a request | the same, doubled |
| Time until the panel appears | one journal read | the whole check |
| A kept file was changed since the reply | two questions: the notice, then the changed files | one panel with both |
| Code | one early return; the controller knows the rest | a flag on `choose`, and a combined panel with its Close-only variant |
| MC-16310 | every known case opens with the notice, "Undo the rest" and Cancel | the Close-only case has no "Undo the rest" |

I chose notice first. It is the smaller one, and trimmed replies are the longest ones. The orchestrator's condition "one panel, not two in a row, if the first press finds conflicts" doesn't arise, because the first press doesn't look for them. A person with a changed file does answer two questions, but they are different ones: may the undo be partial, and what about this file.

If one combined panel is wanted instead, move the early return behind the file check, return it only when every step is `ok`, and let `choose` carry a flag. Nothing else in this plan changes.

### Controller and panel
- A panel now asks one of two things: a **conflict panel** has a ticket and its view, as today; a **notice panel** has only a function that goes on.
- On `older-gone`, `start` opens a notice panel whose function calls `start` again with the same workspace, origin and subject and with `rest: true`. `startGrant` does the same with itself, so the second pre-check looks the grant up again and opens and closes its own undo run.
- Both functions are built only for a reply scope, which also satisfies the type check.
- When `rest` is set, a conflict panel gets the notice and every finished result ends with it.
- `start` takes a last parameter `subject: 'reply' | 'run' = 'reply'`, which selects the text. `startGrant` is always `reply`.
- `choose` returns at once for a notice panel.

| State | Panel | Buttons |
|---|---|---|
| Not known, all ok | none, runs at once | - |
| Not known, conflicts | as today | as today |
| Known, first press | notice only | Undo the rest, Cancel |
| Known, after "Undo the rest", all ok | none, runs; the result ends with the notice | - |
| Known, after "Undo the rest", conflicts | as today, with the notice above the buttons | as today |
| Known, after "Undo the rest", nothing left or access gone | none; the usual refusal | - |

- "Undo the rest" is off while a reply or the grant subject runs. Cancel always works.
- When it is pressed, the notice panel closes and the check runs with the Undo buttons off, as for any Undo. A second press does nothing, because one undo runs at a time.
- The notice is the last line of every finished undo after an acceptance: restored, stopped, "Nothing was restored.", or with skipped or no-copy rows. It comes after those rows so that none is separated from its sentence. Refusals don't show it, because no undo ran. The line uses the `warn` tone ("a stop or a loss").
- If the grant subject starts a run in the short time after the press and before the check, nothing is undone and nothing is shown, as for a first press today. The Undo buttons are off then, and the person presses again later.

### When the reply is gone (S1)
Today `keepOnly` can only close what is already open. If it runs while `start` waits, the later answer still opens a panel or writes lines under the new reply. Shown on the base for `start`, `startGrant` and `choose`.

**Rule.** An answer is shown only while the surface still shows what asked for it.
- `start` and `startGrant` record the wanted origin before their first wait. `keepOnly` clears it when the surface no longer has it. After the first lookups, `origin` takes that recorded value instead of `from`. The second pre-check goes through the same steps.
- From then on, "gone" means `destroyed || origin !== from`.
- Two helpers ask it, and nothing else sets a panel or a line: one opens a panel, or releases its ticket if it has one; one writes the lines, or drops them.
- A check only after the pre-check would miss a reply that disappears during the consent read or the grant lookup, because `origin` is set only after them. This happens when another conversation is opened, which `folderUndoBlocked` doesn't stop.

| Moment | What happens when the reply is gone |
|---|---|
| Pre-check answers `older-gone` | no panel; there is nothing to release |
| Pre-check answers `choose` | the ticket is cancelled once; no panel, no lines |
| Pre-check answers `done` | the files are restored; no lines. `onChange` runs, and for a grant the shared epoch rises, so the lists refresh |
| Pre-check answers `refused`, no consent or grant, or the undo run can't open | no lines |
| A confirmed execution ends (`choose`) | it completes; no lines, no panel; lists refresh. For a grant the old result doesn't show while its undo run closes either |
| A grant execution waits because the subject started a run (`keepPanel`) | the panel is not put back and its ticket is cancelled |

**What the person sees when the undo already ran.** Nothing appears under the new reply. The files are restored. The assistant's list marks the changes "undone"; the desktop and grant lists show a row for the undo and drop the change's button. A refused or partly stopped undo is silent there too; whatever is still undoable keeps its Undo in those lists. No new message is added, because it would need new text and a place of its own.

**The same defect on a third surface.** `UtilityScreen` lists turns by position, without a key. When the person opens another conversation that also has a scheduled reply at that position, the common case because the intake writes it as the second turn, Svelte keeps the same `ScheduledRunUndoRow` and only changes its `run`. That row never calls `keepOnly`, so the old panel or result stays under the other reply, and "Undo the rest" would undo the wrong run. Shown on the base with the real component and engine by changing its props; that the screen keeps the component is read from source, not run. Fix: `ScheduledReplyUndo` wraps the row in `{#key run}`, so the old row is destroyed and a ticket it holds is released.

An Undo that was pressed is not withdrawn when its reply disappears. That is today's behaviour, and a run starting in the same workspace still stops it before the pre-check, as today.

### Pins
The notice panel holds none. I checked every place that protects entries from eviction (`protectedNow`: `inFlight` and `pins`):
- `inFlight` is unchanged.
- `pins` is set only in `precheckAt`, and not for `older-gone`.
- The new page memory (last landed id per reply) holds text and protects nothing.
- No other new state delays an eviction.

A conflict panel keeps its ticket and pins, as today, also after an acceptance. It is released as today, and in two new cases: its reply is gone when it would open or come back, and `{#key run}` destroys its row.

**What a new reply does, per surface**

| Surface | New reply, or another workspace |
|---|---|
| Chat steps (`ToolStepList`), desktop recent changes (`WorkspaceManager`) | the panel closes |
| Assistant's change list, held-runs dialog, imported scheduled reply, grant list in the manager (`ManagerFolderUndo`) | the panel stays and its undo buttons are off while the reply runs. A conflict panel there keeps its pins until Cancel, Close, another Undo there, or leaving the screen, as today |

With the `{#key run}` fix, a panel in the second row can't end up under another reply: the other surfaces there are keyed by run, assistant or grant, or name one list.

While a notice panel is open, later changes can push out more of the old reply. "Undo the rest" then undoes what is still kept, or says that nothing was restored.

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

### Panel visibility (grill D1, narrowed by S2)
All in `FolderUndoPanel.svelte`, so it covers conflict and notice panels on every surface. No maintainer ruling exists for D1; this is the grill's default, plus the result of an undo confirmed in a panel.

One effect remembers the last panel it handled (by what the panel asks, so a re-render of the same panel is not new) and the last confirmed result:

| Change | Action |
|---|---|
| A new panel, notice or conflict | reveal the panel |
| New lines written by an undo that was confirmed in a panel, refusals included | reveal the result block |
| The panel closed without a result (Cancel, Close, or closed by a new reply) | focus returns to the button that opened the panel, if it is still on the page and enabled |
| The same panel (`executing` changes, a kept panel returns, a relist) | nothing |
| Lines of an immediate Undo, also when a panel was open at the press | nothing, as today |

The controller marks confirmed lines when it writes them, so the component doesn't guess from what is on screen (E1).

- **Reveal** means `focus({ preventScroll: true })` on the container (`tabindex="-1"`), then `scrollIntoView?.({ block: 'nearest', behavior: 'instant' })`. The container is the target, so a second Enter or Space can't confirm by accident. No phone keyboard opens and nothing animates.
- **No theft.** Every row acts only when focus is free: nothing focused, focus on the opening button, focus inside the target, or focus on an ancestor of it (the page body, or a dialog shell that caught lost focus, as `watchFocus` does). If the person moved to another control while the check ran, neither focus nor scroll happens.
- **Opening button.** `start` and `startGrant` read `document.activeElement` before their first wait and store it as `controller.opener` together with `origin`. "Undo the rest" keeps the first button, so Cancel in a following conflict panel goes back to it. Where a browser doesn't focus a clicked button, Cancel leaves focus alone.
- **Cancel during an execution** hides the panel and the result shows when the undo ends, as today. That result was confirmed in a panel, so it is revealed if focus is free. If a grant execution has to wait at that moment, the panel comes back, also as today. Treating the cancelled panel as gone didn't fall out of the new code, so it stays.
- **Screen readers.** The panel gets `aria-describedby` for the notice and the conflict body. The result keeps `role="status"`.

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
- Stage 1: plan module and engine, with tests.
- Stage 2: the gone rule in the controller, notice panel, result line, run wording, panel visibility, readme.
- Stage 3: change list (MC-16314) and "at least" text (MC-16315).
- Stage 4: translator, 7 locales, parity.

## Expected files
| File | Change |
|---|---|
| `src/ts/process/mcp/folder/folderUndoPlan.ts` | `newEntryId` takes an optional previous id; a private link reader; new `olderGoneRuns`; the id comment |
| `src/ts/process/mcp/folder/folderUndo.ts` | last-landed map (cleared in `resetFolderUndoForTests`), `mintEntryId`, `writeHeld`, `precheckAt`, `listFolderUndo`, `runJournalCounts`, their types |
| `src/ts/process/mcp/folder/folderUndoUi.ts` | `undoResultLines`, `executeLines` and `grantExecuteLines` take an optional notice. `conflictView` doesn't change |
| `src/lib/Utility/folderUndoRun.svelte.ts` | the two panel kinds, the gone rule, `subject`, `opener`, the confirmed lines, the notice |
| `src/lib/Utility/FolderUndoPanel.svelte` | notice (`folder-undo-older-gone`), button (`folder-undo-rest`), panel visibility |
| `src/lib/Utility/ScheduledRunUndoRow.svelte`, `ScheduledRunsUndoDialog.svelte` | subject |
| `src/lib/Utility/ScheduledReplyUndo.svelte` | `{#key run}` around the row |
| `src/ts/process/utility/nodeWorkspace/nodeWorkspaceUndoList.ts` | `groupUndoByRun`, its comment |
| `src/lib/Manager/ManagerAssistantWorkspaceUndo.svelte` | passes `listing.olderGone` and the subject |
| `src/ts/process/utility/schedules/scheduleToolReport.ts` | chooses the text |
| `src/lang/en.ts`, 7 locales, `server/node/readme.md` | above |
| New test files: `src/lib/Utility/tests/folderUndoRunGone.svelte.test.ts`, `src/lib/Manager/tests/ManagerAssistantWorkspaceUndoEngine.svelte.test.ts` | G rows; L3 |
| Existing test files named in the test table | new rows |

`ToolStepList.svelte`, `WorkspaceManager.svelte` and `ManagerFolderUndo.svelte` need no change; they get the gone rule and panel visibility through the shared controller and panel.

## Invariants and compatibility
- I1. Index version rule and entry keys don't change. An id is written once and never rewritten.
- I2. Only a change whose native call answered `ok` and that has a journal entry can be named by a later id.
- I3. The id is minted once, before the append link. Conditional-write retries reuse it.
- I4. No notice, button or "at least" without a named change that is missing from both the index and the reversing entries.
- I5. No added eviction or index write, and no change to the cap, trim and sweep selectors. An open notice panel protects no entry.
- I6. A panel, and the answer of an undo confirmed in one, take focus once, and never from a control the person moved to. Immediate results and refusals never do.
- I7. No panel or result line is set for an origin the surface no longer shows, and a ticket that comes with it is cancelled exactly once.
- I8. A pre-check without `rest` never writes, reads a copy or hashes a file for a reply known incomplete.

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

### Extra notices, accepted in MC-16316
The notice can appear although nothing the person still wanted undone is missing. The cost is one unneeded confirmation; everything that is kept can still be undone. A missing change is always real: the simulations gave 0 notices without one.

| Cause | Where | Evidence |
|---|---|---|
| A change and its Undo both left the history before the reply's later changes, because the Undo was made while the reply was still being written | Node server: another tab or a scheduled run. On one page Undo waits for the reply | run with the engine: change A, undo A, change B, then 49 other changes gives it; 48 doesn't |
| The same, because an open changed-files panel kept the reply's later changes while about 50 other changes landed | every platform, one window. The notice panel can't cause it any more | run by Gate 1 on r2 (`t/pins.test.ts`) |
| The Undo had nothing to write, and that record left with its change | every platform, rare | simulation |
| A change stayed of unknown outcome until a restart, then proved done | every platform, very rare | simulation |
| The app closed before it could confirm a change, and the person put the file back by hand. The next launch removes the entry as "never landed" | every platform, very rare | source, found by Gate 1 |

r2 said the first cause happens only on Node and named no other route. That was wrong: my simulations have no open panel, so they have no pins from one and can't show the second cause. They also model no file put back by hand. Their counts say nothing about real use.

If that Undo was itself undone, the change is in effect again and the notice is right.

### Accepted behaviour from the grill
- **D2, one kept file blocked or unreadable gives a Close-only panel.** Accepted. It is today's rule for every reply. For a trimmed reply it now comes after "Undo the rest", with the notice in it. The panel names the file, and per-step Undo still works for the others.
- **D3, a file edited while the notice panel is open.** Solved: "Undo the rest" shows the changed-files panel.
- **D5, "Restored X of Y files." counts only what is kept.** Accepted. The notice follows on the next line, as MC-16310 and MC-16311 settle.

## Acceptance scenarios
- A1. A reply with more changes than the limit: the click restores nothing and shows the notice panel. "Undo the rest" restores what is kept; the result ends with the notice.
- A2. The same with a kept file changed before or after that click: "Undo the rest" restores nothing yet and shows the changed-files panel with the notice. Skip and Restore anyway both end with the notice.
- A3. Complete reply, old journal, or a write that never landed: immediate Undo, no notice.
- A4. Older changes undone first and evicted later: no notice.
- A5. A1 to A3 for a grant reply. A loss in one folder doesn't affect another folder's button.
- A6. Loss caused by another tab, the runner, an old tab, a lowered limit or the age trim: as A1.
- A7. An open notice panel protects nothing: a reply made under it keeps the Undo of all its changes. "Undo the rest" is off while a reply runs and Cancel is on. If nothing is left at the confirmation, the usual refusal shows. A conflict panel keeps and releases its pins as today.
- A8. Per-step Undo of a trimmed reply is unchanged.
- A9. Scheduled run: "run" text in the dialog and the change list, "reply" text in the conversation.
- A10. One change left in the change list: with older changes gone, the reply or run button and the row's Undo both show, and the button asks first. Otherwise a single row.
- A11. A failed run over the limit says "at least N files" in the dialog and in the warning toast.
- A12. When a panel opens it comes into view and takes focus, and so does the answer of an undo confirmed in it. Cancel returns focus to the button. A person typing elsewhere is not interrupted. An immediate Undo moves neither focus nor scroll.
- A13. A new reply, or another conversation, while the old reply's Undo is being checked or executed: no panel and no result appear under it, and a ticket is released.

## Required tests
**RR** regression reproducer (pre-fix base 66924a127). **CG** compatibility guard (passes before and after). **NR** new-rule test (proves nothing about the base defect). RR rows are DESIGNED, NOT DEMONSTRATED unless marked. "Demonstrated" means a scratch version failed on the base for the stated reason and passed with the prototype; the repository test still has to show it. Component RR rows assert literal English text or test ids, so they fail by behaviour and not by a missing key.

| Id | Scenario | Class | Base failure | File |
|---|---|---|---|---|
| E1 | A1: 51 real edits in one run, then the reply pre-check; first assertion is that the newest file still holds the AI's text. Then: the answer is `older-gone` and no `folder_hash` was sent; with `rest`, 50 of 50 are restored | RR, **DEMONSTRATED** in scratch | expected `new`, received `old` | `folderUndoEngine.test.ts` |
| E2 | A6: one change, 50 of another run, one more of the first run | RR, **DEMONSTRATED** in scratch | `done`, expected `older-gone` | same |
| E3 | A5: E1 through `folderGrantWrite`; a workspace and a grant entry at one root in one run; two roots in one run; `rest` through a second undo run | RR | first file restored | `folderUndoGrant.test.ts` |
| E4 | A6: oldest `at` past 30 days, `folderJournalAtBoot`, then the pre-check | RR | `done` | `folderUndoJournal.test.ts` |
| E5 | A real loss of an unsettled change. The first change creates a file; hold `folder_write`, make the store fail, release, so the change lands and its done write fails. The store works again and the second change deletes the file. New launch, then `folderJournalAtBoot`: the create is resolved as "pre" and removed. Then the reply pre-check | RR, **DEMONSTRATED** in scratch | `done`, expected `older-gone` | same. Needs `setPageStorageMode({ kind: 'store2' })`, or the boot pass does nothing |
| E6 | A3: exactly 50 changes; definite failure; abort after the append; unknown outcome resolved as pre in a new launch; run r2's only change evicted, then r1 writes two | CG | - | `folderUndoEngine.test.ts` |
| E7 | A4: steps undone then evicted; a long reply undone with one file skipped, evicted, pressed again | CG | - | same |
| E8 | A2: a trimmed reply with a changed file: `older-gone`; with `rest`, `choose` with that file and a ticket, and nothing restored | NR, passes in scratch. The base already asks here, only without the notice | - | same |
| E9 | A7: 51 changes, the pre-check, then five changes of another run: all five entries stay and the oldest of the first run leave; `rest` restores the 45 left. With 50 later changes, `rest` answers `empty-scope` | NR. On the base the click undoes at once, so the state doesn't exist | - | `folderUndoJournal.test.ts` |
| E10 | A8: step pre-check on a trimmed reply runs at once | CG | - | `folderUndoEngine.test.ts` |
| E11 | A10, A11: with one change left, `listFolderUndo` names only the trimmed run, and `runJournalCounts` marks it and no other | NR | - | `folderUndoReplyState.test.ts` |
| P1 | `newEntryId` with and without a previous id; equal `idTime`; two-part, four-part and non-hex ids give nothing | NR | - | `folderUndoPlan.test.ts` |
| P2 | `olderGoneRuns` table: intact, first gone, middle gone, gone but reversed, reversal reversed, chain where only the newer missing change was reversed, an id naming itself, two runs of which one lost changes | NR | - | same |
| P3 | Codec keeps three-part ids at v1 and v2, no new key | CG | - | same |
| N1 | A6: page B evicts page A's first change on the real Node server | RR | `done` | `folderUndoShared.test.ts` |
| N2 | A6: `RISU_WORKSPACE_UNDO_MAX_CHANGES=2`, a reply with three changes | RR | `done` | same |
| N3 | Index rewritten in the 0.1.4 encoder's shape, oldest dropped, one two-part entry appended (MC-329): new links detected; a reply with only two-part ids silent | RR first half, CG second half | `done` | same |
| N4 | Two forced index conflicts during an append: one entry, copy key matches its id, intact reply runs at once | CG | - | same |
| U1 | Result lines: notice last after every kind of result, absent on refusals and without an acceptance | NR | - | `folderUndoUi.test.ts` |
| U2 | A1 on screen with the real engine | RR | files change on the click | `ToolStepListUndo.svelte.test.ts` |
| U3 | A5 on screen, grant reply; each of the two pre-checks opens and closes its own undo run | RR | files change on the click | `ToolStepListGrantUndo.svelte.test.ts` |
| U4 | The reviewer's closure case, on `ScheduledReplyUndo` with the real engine: 51 changes, press Undo, leave the panel, a reply makes five changes. All five stay undoable, "Undo the rest" is off meanwhile, and afterwards it restores 45 of 45 and ends with the notice | NR, passes in scratch | - | `ScheduledReplyUndo.svelte.test.ts` |
| U4b | A2 and A7 on screen: a file changed under the open notice panel gives the changed-files panel with the notice; nothing left gives the refusal; `ToolStepList` closes the notice panel on a new reply and cancels no ticket | NR | - | `ToolStepListUndo.svelte.test.ts` |
| U4c | In the change list a new reply leaves a conflict panel open with its buttons off, and Cancel releases it once | CG | - | the new change list file |
| U5 | A9: dialog and scheduled group say "run"; the imported reply says "reply" | NR | - | the three surfaces' test files |
| U6 | A12: a conflict panel opens: `scrollIntoView` called once with `nearest` and `instant`, and the panel has focus | RR, **DEMONSTRATED** in scratch | no scroll, focus stays on the button | `ToolStepListUndo.svelte.test.ts` |
| U6b | A12: the result of an undo confirmed in a panel is scrolled into view and has focus, after a conflict panel and after "Undo the rest", also when that answers with a refusal or a conflict panel | RR, **DEMONSTRATED** in scratch | same | same |
| U7 | A12: an immediate step Undo and an immediate reply Undo call neither `focus` nor `scrollIntoView`, also when a panel was open at the press, and also when the answer is the "no consent" refusal | CG | - | same |
| U8 | A12: no second focus or scroll when `executing` changes, when a kept panel returns, or on a relist | NR | - | same, and `folderUndoRunGrant.svelte.test.ts` for the kept panel |
| U9 | A12: focus in a text field while the check runs stays there, with no scroll | NR | - | `ToolStepListUndo.svelte.test.ts` |
| U10 | A12: Cancel returns focus to the opening button, also from a conflict panel that followed "Undo the rest"; a removed button causes no error | NR | - | same |
| U11 | A12 in the held-runs dialog, whose shell catches lost focus | NR | - | `ScheduledRunsUndoDialog.svelte.test.ts` |
| G1 | A13, `start` and `startGrant`: hold the pre-check, call `keepOnly` without the origin, answer `choose`. Panel null, ticket cancelled once | RR, **DEMONSTRATED** in scratch | panel is set, 0 cancels | `folderUndoRunGone.svelte.test.ts` |
| G2 | The same with `done` and with `refused`, for `start` and `startGrant`: no lines, `onChange` called once, and the shared grant epoch rises by one for the grant only | RR, **DEMONSTRATED** in scratch | one line is written | same |
| G3 | The reply goes during the consent read and during the grant lookup, then `choose` | RR, **DEMONSTRATED** in scratch | panel is set | same |
| G4 | The same with no consent, no grant, and a refused undo run | RR | a refusal line is written | same |
| G5 | The reply goes during a confirmed execution, workspace and grant: it completes, no lines, no cancel. The grant row holds the close of the undo run and finds no old result meanwhile | RR, **DEMONSTRATED** in scratch | result line is written | same |
| G6 | A grant execution that has to wait, with the reply gone: panel null, ticket cancelled once | RR, **DEMONSTRATED** in scratch | the panel returns | same |
| G7 | `keepOnly` that still contains the origin during the pre-check: the panel opens | CG | - | same |
| G10 | `start` and `startGrant`: `older-gone` for a gone reply opens nothing and cancels nothing. "Undo the rest" sends the same scope with `rest: true`, and a conflict after it carries the notice into the panel and the result | NR | - | same |
| G8 | A13 on screen: a held pre-check, the steps replaced by a new reply's steps: no panel under them | RR | the old panel is shown | `ToolStepListUndo.svelte.test.ts` |
| G9 | A13: `ScheduledReplyUndo` with an open panel gets the props of another conversation's scheduled reply: panel gone, ticket cancelled once | RR, **DEMONSTRATED** in scratch (panel only, not the cancel count) | the old panel is shown | `ScheduledReplyUndo.svelte.test.ts` |
| L2 | A10: `groupUndoByRun` with one item: gone and undoable, gone and not undoable, not gone, undo entry | NR | - | `nodeWorkspaceUndoList.test.ts` |
| L3 | A10 on screen with the real engine: one kept change of a trimmed reply, and of a trimmed run, shows both buttons; the group button asks first, with the right word | RR | no reply button | `ManagerAssistantWorkspaceUndoEngine.svelte.test.ts` (new) |
| R1 | A11 with linked ids and the first entry missing: 1 file, several files, copies gone (toast), pending mixed in, nothing left | RR for the numbers, CG for pending and nothing left | text without "at least" | `scheduleRunChanges.test.ts` |
| T1 | Parity, and a plural row for the new count string | CG / NR | - | `localeParity.test.ts`, `pluralCounts.test.ts` |

Fixtures: engine rows use the real writer. L3 copies the setup of `ScheduledRunsUndoDialog.svelte.test.ts` (rig with an assistant canon, consent bound to it, `journaledWrite`); the existing change list file replaces the whole engine with stubs and keeps its tests. The G rows use a stubbed engine whose promises the test releases, because they test the controller's order only. Where a test seeds an index by hand, the ids come from `newEntryId`. `folderUndoRunGrant.svelte.test.ts` builds a panel by hand and needs the new panel shape for the type check. The existing one-item tests in the list suites stay as guards.

## Mutants to kill
| # | Mutation | Must fail |
|---|---|---|
| M1 | `precheckAt` ignores `olderGone` | E1, E8 (killed in scratch), U2 |
| M2 | `olderGone` computed for a step scope too | E10 |
| M3 | last landed recorded at append | E6 (definite failure) |
| M4 | recorded for an unknown outcome | E6 (resolved pre) |
| M5 | recorded only when settled | E5 (killed in scratch) |
| M6 | previous taken from the index instead of memory | E2 |
| M7 | owner, or root key, dropped from the memory key | E3 |
| M8 | run dropped from the memory key | E6 (r2 then r1) |
| M9 | ids in `undoOf` not counted as known | E7 |
| M10 | a reversed undo entry still counts | P2 |
| M11 | the walk stops at an undone change | P2 (chain) |
| M12 | visited set removed | P2 (self-naming id). The loop blocks Vitest's own timer, so run this mutant under an outside time limit of 120 s and stop it by its process id; reaching the limit counts as killed |
| M13 | any third part accepted | P1 |
| M14 | the notice isn't passed to a conflict panel or to the result | G10 (killed in scratch), U2, U3 |
| M14a | `rest` ignored by `precheckAt` | E1, E8, U4 (killed in scratch) |
| M14b | `start` or `startGrant` leaves `rest` out of the second call | G10 (killed in scratch) |
| M14c | the early return moved behind the hashing | E1 (hash count) |
| M14d | the notice keeps the entries pinned, or keeps a ticket | E9, U4 (killed in scratch) |
| M15 | notice before the skipped rows, or on refusals | U1 |
| M16 | "Undo the rest" not disabled during a run | U4 |
| M17 | `startGrant` treats `older-gone` as a refusal or opens no panel | U3, G10 |
| M18 | dialog or scheduled group passes `reply` | U5 |
| M19 | effect keyed on the panel object instead of what it asks | U6b (killed in scratch), U8 |
| M20 | the "focus is free" check removed | U9 |
| M21 | the ancestor case removed from that check | U11 |
| M22 | Cancel doesn't return focus, or "Undo the rest" becomes the opening button | U10 (killed in scratch) |
| M22a | lines of an immediate Undo are marked as confirmed | U7 (killed in scratch) |
| M22b | the result of a confirmed undo is not revealed | U6b (killed in scratch) |
| M23 | `groupUndoByRun` ignores `olderGone` | L2, L3 |
| M24 | a non-undoable single item is grouped | L2 |
| M25 | `runJournalCounts` flag true for every run | E11 |
| M26 | "at least" used when a write is pending, or with 0 files | R1 |
| M27 | the panel helper checks only `destroyed` | G1, G3, G6, G10 (killed in scratch) |
| M28 | the lines helper checks only `destroyed` | G2, G5 (killed in scratch), G4 |
| M29 | `origin` taken from `from` instead of the recorded value | G3 (killed in scratch) |
| M30 | a gone panel is dropped without cancelling its ticket | G1, G6 (killed in scratch) |
| M31 | one place sets `panel` or `lines` past the helpers | the G row of that place |
| M32 | `{#key run}` removed | G9 (killed in scratch) |

## Live rows on this PC (synthetic data and provider)
1. Node server with `RISU_WORKSPACE_UNDO_MAX_CHANGES=2`: a reply with 4 changes. Click, check the disk is unchanged, Cancel, click again, Undo the rest, check disk and result.
2. The same with one kept file edited by hand: the notice, then the changed-files panel with the notice, at about 360 px and at desktop width.
   Also: leave the notice panel of an imported scheduled reply open, let a follow-up reply make two changes with the limit at 2, and check that both still have Undo.
3. Assistant's change list with a raised limit and more than 50 changes in one reply: after the click, the panel is on screen and focused; after Cancel, the button is. Then Undo the rest, wait for the list to reload, and record whether the result is still on screen.
4. The same list with one change of a trimmed reply left: both buttons, and the reply button asks first.
5. A failed scheduled run over the limit: "at least N files" and the "run" notice in the dialog. A completed one: the "reply" notice in the conversation.
6. A 0.1.4 page on the same `save` folder: its own reply gives no notice; a new-build reply trimmed by it does; step and reply Undo of new changes still work there.
7. Keyboard only: row 1 again, checking focus at each step. Then a single Undo near the top of a long change list: focus and scroll stay where they are.
8. A desktop workspace folder with 51 changes in one reply. Press "Undo this reply" and switch to another conversation at once: no panel or result appears there. On the Node server, open a scheduled reply's panel, then open another conversation with a scheduled reply: the panel is gone.

No phone row is needed: Android runs the same journal and UI code, and no native code changes.

## Risks and trade-offs
- **Persisted ids.** Old ids stay valid and the new part is inert if the feature is removed, so this is cheap to reverse. No senior-advisor challenge proposed.
- **Focus and scroll now also apply to today's conflict panel.** This is the grill's default for D1, not a ruling. Existing UI suites must pass unchanged apart from added fields; 162 of their tests in 10 files pass with the prototype.
- **Two questions when a kept file was changed.** See "Why the notice comes before the file check", with the way back to one panel.
- **A changed-files panel left open can still cost later changes their copies.** That is today's behaviour for any reply that fills the history. For a trimmed reply it now takes a changed file and a press on "Undo the rest", where today the first press opens it. Not part of this ticket; a follow-up issue can be filed.
- **A result can be silent.** When its reply is gone, a refused or partly stopped undo shows no message. Today that message appears under the wrong reply.
- **Listing cost.** One extra pass over the journal per list read. A 5,000-entry journal with 500 runs took under 200 ms in scratch on this PC, inside the test's limit.
- **Size.** Up to 17 more bytes wherever an id is stored, and one short string per run and folder in page memory.
- **Known limitations, named in the PR.**
  - The seven silent cases.
  - The extra notices of MC-16316, all five causes in the table above.
  - An undo whose reply is no longer shown ends without a message, also when it was refused or stopped part way.
  - After a confirmed undo in a long change list, the reload adds rows above the result and can move it off the screen in a browser without scroll anchoring. Gate 1 measured about 3,700 px on a model page. Focus stays in the result block, and its text was already announced.

One more scroll after the reload was not chosen in r3 and isn't now: the panel can't tell when a surface's own list has reloaded.

## Premises
REOPENED (read or run):
- Both engine files, the controller, the panel, and every surface that starts a reply undo.
- What the pre-check does before and after the scope, and every place that protects entries from eviction.
- Which surfaces call `keepOnly` (`ToolStepList` and `WorkspaceManager` only), and which of the others are keyed.
- That the chat's origins come from the steps, not from the listing, so a relist during an undo never makes a shown reply look gone.
- How a new launch resolves unsettled entries (`resolveHeld`): in the boot pass or at the next write. A reply pre-check in the test did not resolve them.
- The shipped modules at their origin tags. The local `v0.1.4` tag is an old upstream one.
- Run id lifetime and the folder write call site.
- `reportRunChanges` as the only caller of `runJournalCounts`, and where its text goes.
- `groupUndoByRun`, `watchFocus`, the key length limit, and that no other code parses entry ids.

INHERITED FROM SIZING: the tier, and that the journal is device-local.

Executed in scratch only, with `--maxWorkers=2`:
- r1 and r2: E1 and E2 fail on the base and pass with the prototype; E11's cases, the 48 and 49 case and the simulations; 274 existing tests in 8 engine files with the r2 engine prototype, which r3 doesn't change.
- r4 prototype (full copies of the changed files, answered in memory): 43 of 43 scratch cases pass. They cover E1, E2, E5, E8, E9, E10, E11, parts of E6 and E7, G1 to G3, G5 to G7, G9, G10, U4, U6, U6b, U7, U9 and U10.
- The same cases on the base: 31 fail, 12 pass. Among the 12 are the guards. Cases that need the new answer or the new panel can only fail there, so they count as new-rule tests and not as reproducers.
- 16 mutants of the prototype: each fails at least one named case.
- 508 existing tests in 23 files pass with the r4 prototype: the folder undo engine files and every UI test file that touches the panel or the controller.

The panel and G cases drive the real controller and panel component with a stubbed engine. U4, G9 and the E cases use the real engine.

Not executed: the change list, run wording, the report text, the Node shared rows, G4, G8, L3, U2, U3, U4b, U4c, U8, U11, a grant undo through the real engine, any real browser, `pnpm check`.

Artifacts in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-design/`: the plans `plan-r1-result.md` to `plan-r4-result.md`; for r4 `mk4.py`, `mkplan4.py`, `vitest.p4.config.mts`, `run4.sh`, `p4/`, `t4/`, `.vite4/`; from earlier rounds the `vitest.scratch*.config.mts` and `vitest.ui.config.mts` files, the `*.test.ts` files, `sim.json`, `trace.json`, `s013/`, `s014/`, `.vite/`. No repository file was changed.

## Finding dispositions
Verdict: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-gate1-r3/verdict-r3.md`. Nothing is rebutted.

| Finding | Disposition |
|---|---|
| S1 | ADDRESSED by the reviewer's second fix. The notice panel has no ticket and no pins. Closure case U4 and engine row E9, mutant M14d |
| E1 | ADDRESSED. Only lines of a confirmed undo are revealed. The "no consent" case is in U7, mutant M22a |
| E2 | ADDRESSED. Named in the PR's known limitations; the text about the three lists is exact |
| Grant rows for G2 and G5 | Taken |
| Cancel during a grant execution | Not taken. It would need its own branch, so it stays as today |
| A thrown `openUndoRun` leaves the ticket unreleased | Not taken. Same on the base, and the reviewer found no path to it |

Earlier findings stay closed as the reviewer recorded. Of the grill, D3 is now solved; D2 and D5 are accepted behaviour; D1 is as narrowed in r3; D4 is settled by MC-16316, N1 and N2 by MC-16314 and MC-16315.

## Open items
None that block. One choice for the orchestrator to confirm: the notice before the file check, which gives two questions when a kept file was changed.
