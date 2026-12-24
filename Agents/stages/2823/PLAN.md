# #2823 plan (Tier 1, in-session)

Base origin/main 34f043794. Page only: no server route, journal read, write or eviction change.

## What already exists
#2831 (MC-15860) merged the per-assistant "Recent folder changes" list with step and per-run Undo through `listFolderUndo`, `createFolderUndoController` and `FolderUndoPanel`. It lists every done entry of the assistant's scope (list limit 50 = the journal's entry cap), so a scheduled run's entries are in it already. #2609 has merged, so the scheduled-run row is unblocked.

## Settled from code
- Runs shown: every run that changed files and is still in the journal (MC-15860).
- Two pages undo the same run: the pre-check reads the shared journal at press time. A run already undone answers `empty-scope` ("Nothing was restored.") and the list is read again.
- Evicted run: its rows are absent from the next listing; a stale press gives the same line.

## Changes
1. `schedTools.ts`: `isSchedRunId(run)` beside `schedRunId`, sharing one prefix constant.
2. `nodeWorkspaceUndoList.ts`: `isScheduledItem(item)` (not an Undo entry, run is a scheduled id).
3. `ManagerAssistantWorkspaceUndo.svelte`: "Scheduled run" label on scheduled groups and scheduled single rows; group button "Undo this run"; the list is read again when the held-runs notice's runs change, so an open list shows a run that has just failed (MC-16041).
4. Copy (MC-16040): `runsChangedEnds`, `runsChangedAnnounce`, `runsNotListed`; new `utility.manager.nodeUndoScheduledRun`, `nodeUndoThisRun`; 7 locales by the translator.
5. Comments that say closing the notice ends Undo.

## Tests
Scheduled group and single labelled, attended and Undo rows not; the run button still sends `{kind:'reply', run}`; relist on hold; predicate accepts `schedRunId(...)` output and refuses attended and `u-` ids; copy tests updated; localeParity, pluralCounts, managerParts, scheduleModuleGraph.

## Live PC rows (scratch Node server, synthetic data, CDP)
- N1: a journal with a two-file scheduled run, a one-file scheduled run and an attended two-file reply: labels and buttons as ruled.
- N2: "Undo this run" restores both files on disk; rows then read Undone.
- N3: a file changed after the run: conflict panel, Skip changed files restores the other file only.
- N4: two pages: page B, still showing the run, presses Undo after page A undid it: "Nothing was restored.", files unchanged, list refreshed.
