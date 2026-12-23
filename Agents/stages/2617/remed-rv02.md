STATUS: DONE

# RV02 and the bootstrap comment

## 1. RV02: only a version conflict is retried
- Row added in `src/ts/process/mcp/folder/tests/folderUndoShared.test.ts`: describe "W2-T7 only a version conflict is retried", test "an index write that fails for another reason is attempted once and the failure surfaces, leaving no entry and no copy". Page store `write` wrapped to throw a plain `Error` on every index write and count them. Asserts: result `copy-failed`, exactly 1 index write attempt, index is `{v:1, entries:[]}`, no undo copy left under the blob prefix, folder file unchanged.
- Passes on the change (file now 24 rows).
- Scratch mutant (`mutscratch2`, `mut2.ps1`; junction removed as a link afterwards): RV02 = `!(error instanceof StoreVersionConflictError) || tries` replaced by `tries` in `retryOnConflict`; run over folderUndoShared and folderJournalBootNode: 1 failed / 31 passed; the failing test is the new row. The worktree was only read.

## 2. bootstrap.ts comment
- `src/ts/bootstrap.ts` comment above `folderJournalAtBoot()` now says the work runs on a desktop or Android page and on a Node page whose server offers the workspace, never on a runner page. Comment only; CRLF kept (`git ls-files --eol`: w/crlf).

## Results
- folderUndoShared, folderJournalBootNode, folderUndoJournal, bootstrap.folderJournal: 4 files, 74 tests passed.
- svelte-check (`NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`): 0 errors, 9 unrelated warnings.
