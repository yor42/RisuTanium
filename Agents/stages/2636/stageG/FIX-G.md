PASS-WITH-NOTES: fixes 1, 3, 4 done; all green, svelte-check 0 errors

## Summary
Not committed, staged or stashed. CRLF kept in all 8 touched files (CR count equals line count, checked at the end). No new en.ts key.

## Fix 1 (lost-access line only when the grant is gone)
- folderUndoUi.ts: new `grantOpenFailureLine(code)`. It returns the lost-access line for undefined, not-consented, grant-expired, root-revoked and once-used. It returns `refusalLine('root-missing')` for root-missing. Every other code (io, run-limit and so on) returns `refusalLine('expired')`, which shows "Nothing was restored.". I used existing keys only.
- folderUndoRun.svelte.ts: `openFailureLine(opened, grantId)` feeds the `handle === undefined` site in `startGrant` and the one in `choose`. It reads the open's own failure code or the grant's `refused` code.
- Tests:
  - folderUndoRunGrant.svelte.test.ts: the old io-open test now expects the workspace line. I added a test for run-limit and root-missing.
  - The execute-time refusal test now uses `grant-expired` instead of `no-right`. This is an assumption: `no-right` is not treated as a gone grant.
  - folderUndoUi.test.ts: a pure test of `grantOpenFailureLine`.
- Mutant: `openFailureLine` returns the lost-access line for every failure. Red: 2 failed | 19 passed in folderUndoRunGrant.svelte.test.ts (the io-open test and the run-limit/root-missing test). Restored by an exact reverse edit, then green.

## Fix 3 (one native call per key per relist)
- ToolStepList.svelte `refreshListing`: a `grantAsked` set records each (sub, rootKey, run) key that was asked, true or false.
- Test: `reply_availability_asked_once_per_key` in ToolStepListGrantUndo.svelte.test.ts. It adds a spy on `grantReplyUndoAvailable` to the mock factory and mounts 5 grant steps of one reply and folder. It expects fewer calls than steps.
- Mutant: the old `!grantOk.has(key) && await ...` form. Red: `expected 10 to be less than 5`. Restored from a copy; sha256 955b0566...31d84308 matches the post-fix copy. Green.

## Fix 4 (shared grant undo epoch)
- folderUndoRun.svelte.ts: `grantUndoEpoch` ($state) and the exported `folderGrantUndoEpoch()`. It is bumped when `startGrant` finishes (done or refused result) and in `choose`'s finally for a grant panel.
- ManagerFolderUndo.svelte: the relist effect reads `folderGrantUndoEpoch()`. `startGrant` is still the only opener of undo runs.
- Tests:
  - ManagerFolderUndo.svelte.test.ts, `another_surface_undo_relists_row`: a second controller undoes the change and the row's list grows from 1 to 2 items.
  - folderUndoRunGrant.svelte.test.ts: the epoch bumps on a finished run and on `choose`, and not on a refused open.
- Mutant: removed `void folderGrantUndoEpoch()` from the Manager effect. Red: `expected <li> to have a length of 2 but got 1`. Restored from a copy; sha256 64e2dbf3...9e9b64 matches the post-fix copy. Green.

## Results
- `node node_modules/vitest/vitest.mjs run src/ts/process/mcp/folder src/lib/Utility src/lib/Manager src/lang`: 148 files and 2920 tests passed. The run came after the last source edit.
- svelte-check with `--threshold error`: 0 ERRORS, 9 WARNINGS (not triaged; the warnings were not compared to a baseline).
- The first check run found 2 type errors in my change: a wrong import path and the `.ok` narrowing. Both were fixed before the final runs above.

## Notes
- During the first fix-1 mutant round, folderUndoRun.svelte.ts lost its CRLF endings, probably from my mutation helper. I restored the mutation and converted the file back to CRLF. It is CRLF now, and `git diff --stat` shows only the intended 29 insertions and 9 deletions. The final type-fix edit on that file was made after the last copy, so no hash comparison exists for it; the full tests and svelte-check ran after it.
- Scratch backups of the originals are in /tmp/fg (outside the repo).
