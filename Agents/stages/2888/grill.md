STATUS: GRILL DONE, 2 items need the maintainer, 5 have an obvious default

# #2888 grill (MC-778), base 66924a127, worktree undonote

## Summary
- The main flow is settled by MC-16310 to MC-16313. Open points are at the edges of the surfaces.
- One premise of the plan is confirmed: the held-runs dialog keeps the result (and so the repeated notice) on screen after "Undo the rest". `settleHeldRun` only marks the row; it is removed when the dialog closes (heldRunChanges.svelte.ts).
- Nothing was run (no pnpm, build or vitest). All statements are from reading source.
- Paths below are relative to the worktree. Lib = src/lib/Utility.

## Needs the maintainer

### N1. A reply with one change left is undone in the assistant's change list with no notice
Kind of item: silent decision (plan, "stays silent" case 7, "out of scope").
- Situation: older changes of a reply or scheduled run were removed and one change remains. In "Recent folder changes" (assistant settings), `groupUndoByRun` makes a run with fewer than 2 listed items a single row. There is only "Undo" (step scope), which restores at once, with no panel and no notice in the result (nodeWorkspaceUndoList.ts, `groupUndoByRun`; ManagerAssistantWorkspaceUndo.svelte, `itemRow`).
- The same reply in the conversation still shows "Undo this reply", because `replyUndoAvailable` needs only one step, so there it asks first. The two screens disagree.
- How often: eviction is oldest first, so an old multi-change reply passes through the "one left" state as newer work pushes it out. A low operator limit (MC-16200, MC-16201) reaches it directly.
- Options:
  - A. Not in this ticket, build later (follow-up issue). Recommended: the list is the only surface affected, and the fix changes how the list groups and labels rows.
  - B. Include now: when older changes are known gone, the run keeps its "Undo this reply/run" button even with one row.
  - C. Never / not wanted: the row's "Undo" is a single-change Undo and needs no notice (MC-14060 requires this to be offered apart from A).
- Existing MC: none settles it. MC-16310 speaks of the "Undo this reply" click, which this row does not have. MC-16041 and MC-16313 name the list's run Undo but not the one-row case. MC-16205 covers "Undo this reply" only.

### N2. "A scheduled run stopped after changing N files" undercounts a trimmed run
Kind of item: a visible false number next to the new notice; the plan lists it only as a follow-up candidate.
- Situation: a failed scheduled run over the limit. The notice and dialog row say for example "changed 50 files" (`runChangedFiles(counts.done)` from `runJournalCounts`, which counts only entries still in the journal; scheduleToolReport.ts). Pressing Undo there then says older changes are no longer kept. The number is lower than the files the run changed.
- Existing behaviour, not caused by this ticket.
- Options:
  - A. Not in this ticket, build later (file a follow-up). Recommended.
  - B. Include now: word the count as "at least N" when the run is known trimmed (new strings in 8 locales, and a new use of the gone-rule in the report path).
  - C. Never / not wanted.
- Existing MC: none found (searched Agents/mc for the Undo topic and MC-15720 to MC-15723 in Maintainer-Context).
- The orchestrator may treat this as an ordinary leftover under the follow-up policy in gates.md; it is listed here because the choice is scope.

## Obvious default (no maintainer question needed)

### D1. The panel can open out of sight, so the click looks like it did nothing
- Situation: the panel is rendered after the whole list. In ManagerAssistantWorkspaceUndo.svelte, `FolderUndoPanel` sits below all rows; a 51+ change reply has its button at the top and the panel dozens of rows below. FolderUndoPanel.svelte does no scroll or focus, and the panel is `role="group"` with no live region (only results are `role="status"`). Until now this affected conflicts only; now every trimmed reply takes this path, and nothing is restored until the hidden button is pressed. The result lines sit in the same place.
- Related: the notice-only panel has no file names, reply or folder name. With several run buttons, or one button per folder ("Undo this reply in {name}", ToolStepList.svelte), the panel does not say which one it acts on.
- Options: A. when the panel opens, scroll it into view and move focus to it (recommended default; no new strings); B. render it next to the pressed button; C. leave as is.
- MC: none. MC-16310 says "the click opens a small panel", which A serves.

### D2. A blocked or unreadable kept file gives a Close-only panel, with no "Undo the rest"
- Situation: older changes gone, no conflict, one kept file is blocked or its copy unreadable. Panel: reasons, notice, Close. Nothing is restored, including files that are fine (plan "Known, no conflict eligible"; folderUndo.ts `precheckAt`, `restoreAnyway` only for conflicts).
- Default: keep, it is today's rule and per-step Undo still works. Alternative: offer "Undo the rest" there too, which would skip the bad files. MC-16310 names a button that undoes the rest, so the PR should state this exception.

### D3. A file edited while the notice panel is open
- Situation: panel open, the user edits a file, then presses "Undo the rest". The result says "A file changed during the undo, so nothing further was changed." (possibly "Restored 0 of N files") plus the notice, with no conflict choice. Pressing "Undo this reply" again shows the conflict panel. Before this change a clean reply ran at once, so this window did not exist for it.
- Default: keep (same as the conflict panel today). Alternative: reopen as a conflict panel, which needs a new path.

### D4. A notice for changes the user had already undone
- Situation: the earlier Undo wrote nothing for a file (it already matched), and that record was later removed with its steps. The notice then says the older changes "can't be undone", although the user undid them. The second sentence says "may", so it is not strictly false. The plan records it as a known limitation.
- Default: accept and name it in the PR. Note for Gate 1 (mechanics, not reviewed here): the plan reports 440 of 6,000 simulated notices where every missing change had been undone and traced only 219 to this cause; "likely" is its own word for the rest. If the other 221 can happen in the app, this item would need the maintainer.
- MC: MC-16311 (appears only when the app knows changes were removed) is met literally.

### D5. "Restored X of Y files." counts only what is kept
- Situation: result reads "Restored 50 of 50 files." and then the notice. The first line alone reads as complete; a file also changed by a removed change returns to a mid-reply state, not the pre-reply one.
- Default: keep. MC-16310 and MC-16311 settle that the notice follows and says files may not return to how they were.

## Checked and not listed
- Scheduled reply in the conversation says "reply", the dialog and list say "run": settled by MC-16313 (two places).
- Silence for journals written by 0.1.4 or older and by old tabs: MC-16312.
- Silence when every change is gone (no button; "Undo is no longer available"): MC-15720 and its clarification.
- Per-step Undo shows no notice: out of scope (sizing; MC-16310 keeps other Undo immediate), apart from the list case in N1.
- One panel for notice plus conflicts: follows from MC-16310.
- Refusals carry no notice: nothing was undone, default is obvious.

## Coverage
Read: sizing.md, plan-r1.md, undonote.md, folderUndoRun.svelte.ts, FolderUndoPanel.svelte, ScheduledRunUndoRow.svelte, ManagerAssistantWorkspaceUndo.svelte, folderUndoUi.ts, ScheduledRunsUndoDialog.svelte, heldRunChanges.svelte.ts, parts of ToolStepList.svelte, folderUndo.ts, folderUndoPlan.ts, nodeWorkspaceUndoList.ts, scheduleToolReport.ts. MC search: Agents/mc by topic, and Maintainer-Context.md by topic pattern and ID (not read whole). One surface grep over src timed out, so the surface list rests on its partial output plus the importer grep over src/lib/*.svelte and the plan.
