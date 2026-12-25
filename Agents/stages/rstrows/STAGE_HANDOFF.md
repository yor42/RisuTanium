# #2507 and #2734 stage handoff (2026-12-25)

One batch, one PR (#2943, branch `claude/rstrows`). Tier 1. Decisions: MC-16430 to MC-16433 in `Agents/mc/rstrows.md`; MC-16434 to MC-16439 are unused.

## Result
- #2734 is not a defect: a native copy that runs at the reload gets its card back. No fix was made.
- #2507: the open device rows are run, or accepted as not run (MC-16431).
- The Android keep-alive tone plays only for a copy inside the page (MC-16430). With the screen off, a normal restore copies its files and does its last step when the app is opened again (MC-16433).

## Design
`beginBusy('backupLoad')` takes no tone. `playToneForPageCopy(handle)` in `busyActions.ts` takes it once for a live `backupLoad` entry, and the entry's end releases it. Callers: the two in-page arms of `rtbRestoreCopy.ts`, when there are assets to copy, and the page route of the `.bin` restore in `backuplocal.ts`.

## Changed application files
`src/ts/process/memory/busyActions.ts`, `src/ts/drive/rtbRestoreCopy.ts`, `src/ts/drive/backuplocal.ts`, `src/ts/android/restoreTone.ts` (comment only). Tests: `busyActions.restoreTone.test.ts`, `nativeImportRoute`, `rtbRestoreCopy` and `rtbRestoreNative` (`.svelte.test.ts`).

## Results
Device rows and limits: `Agents/Findings-2026-12-25-rstrows-restore-rows.md`. Tests and gate result: see the PR.

## Next
The earlier F5 handoff is `Agents/stages/2507/STAGE_HANDOFF.md`; its "Owed" list is settled here. No later stage. Lane A merges on green CI and removes the worktree.
