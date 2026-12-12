# Stage handoff: #1925 and #1926 (one PR, branch claude/1925)

- **#1925**: `replyUndoAvailable` (`src/ts/process/mcp/folder/folderUndo.ts`) now needs a step with readable undo copies (new `stepHasCopies`). Reproducer in `folderUndoChain.test.ts` ("the reply undo is offered only when a step of the reply is undoable") fails on base (button offered for a no-copy delete) and passes after. No en.ts keys.
- **#1926 trace**: mechanism in MC-11311. Fix in `discardFailedExportFile` (`src/ts/drive/exportShell.ts`): rejected remove then `exists`; absent gives `untouched`. Tests `(b2)` fails on base, `(b3)` guards the unverifiable case; the remove-fails mocks in `backuplocalAssetBatch.test.ts` and `exportStubPacked.test.ts` now report the file present.
- **Not reproduced**: why the first write failed after the repeated Save press. The desktop app was not driven; a stray partial file elsewhere cannot be ruled out from source. If the maintainer sees it again, the console log has the write error (`console.error` in `runExport`).
- **Tests**: `src/ts/process/mcp/folder/tests` (533) and `src/ts/drive` (5892) pass; `svelte-check` 0 errors.
- **Gate 2**: opus-reviewer report `%TEMP%\risu-1925\gate2.md`.
