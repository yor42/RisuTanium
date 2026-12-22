# #2646 Iris v2 E7: Iris history import (merged switched off): stage handoff

## Completed
- PR: branch `claude/irise7` off origin/main 00b360957; `Closes #2646`, refs #2376, #2377.
- Plan: `Agents/stages/2646/PLAN.md` (revision 2 plus its "Gate 1 round 2 disposition"; revision 1 kept as `PLAN-r1.md`). Gate 1: r1 [REJECT] (R1-S1 torn save), r2 [EDITORIAL]. Gate 2: r1 [EDITORIAL] by opus-reviewer, three editorials applied. Reports in `Agents/stages/2646/gate/`.

## Architectural decisions
- `src/ts/iris/irisImport.ts` holds `IRIS_IMPORT_ENABLED = false` and a test-only seam `setIrisImportSwitchForTests`; production never calls the seam. Triggers: boot (after `saveDb()`, which registers the change effects synchronously) and a successful built-in toggle seed (`builtinIrisReconcile.ts:irisToggled`). One pass at a time.
- Reader is read-only: the import never writes `iris_dialogues` and never writes an `unreadable:` copy. Unreadable buckets and buckets with an unknown speaker are skipped and kept, and counted in the pass notice (MC-15470).
- Each readable bucket becomes one built-in Iris conversation with `importedFrom: <key>`, titled "Iris history", with no `sideChatOf`. Whole or nothing: a bucket over `turnBudget`, `conversationBytes` or `totalBytes`, or refused by `createConversation`, is not written, not truncated and nothing is deleted. A waiting notice counts it, and a later pass retries.
- **Deviation from DESIGN section 12 "Markers" (Gate 1 R1-S1).** A store2 save pass reads `utilityConversations` before its yields and the config root after them, so a marker written at import time could be committed without its conversation. Instead, the import writes only the conversation, whose `importedFrom` blocks re-import. The root map `irisHistoryImports[key] = {at}` is written in the same synchronous stretch as each user delete of an imported record. A save that splits there can only leave both present.
- A damaged placeholder names no bucket, so that bucket is imported again (MC-15472).
- `recordTargetOf` gains the character-history branch: imported history of a character targets that character. General, group and orphan imports have no target.
- Imported history feeds the built-in's memory like side chats (MC-15471).
- Root key `irisHistoryImports` (I9):
  - deleted silently on `.bin` export; the map alone adds no leave-out line (O1);
  - kept by `.bin` import (`storeImport.ts`, `importTree.ts`, `importStream.ts`);
  - excluded from settings-only `.rtb`; carried by full `.rtb`.

## Rulings (Agents/mc/irise7.md)
- MC-15470 product ruling: the notice counts unreadable buckets.
- MC-15471 product ruling: imports feed memory like side chats.
- MC-15472 product ruling: a damaged imported placeholder does not block re-import.

## Changed files
- **Engine:** `iris/irisImport.ts` (new), `iris/irisDialogue.ts`, `conversationModel.ts`, `conversationStore.ts`, `sideChat.ts`, `utilityConversation.svelte.ts`, `builtinIrisReconcile.ts`, `bootstrap.ts`, `database.svelte.ts`.
- **Transfer:** `storeImport.ts`, `importTree.ts`, `importStream.ts`, `settingsFields.ts`, `backuplocal.ts`.
- **Locales:** 4 keys in all 8 files: `irisHistoryTitle`, `irisHistoryRemovedCharacter` (UI-1's call site), `irisHistoryWaiting`, `irisHistoryUnreadable`.
- **Tests:**
  - new: `irisImport.test.ts`, `irisImportTrigger.svelte.test.ts`, `irisImportSaveTear.test.ts`, `rtbIrisHistoryImports.test.ts`, `settingsExcludesIrisHistoryImports.test.ts`;
  - extended: existing tests per the plan.

## Test results
- `pnpm check`: 0 errors.
- Suites `src/ts/iris`, `src/ts/process/utility`, `src/ts/drive`, `src/ts/storage`, `src/lang`, `src/lib/Utility` (1488 files): 31989 passed, 85 skipped, 5 failed under full load.
  - The failures were `WorkspaceFolderSection.svelte.test.ts` x4 and the `rtbExport.test.ts` T-E3 timeout. Both files passed alone, 145/145.
  - Gate 2 judged the failures unrelated to this diff.
- Plan mutants: all killed.
  - M28 first form was equivalent, so it was redefined; the coder report has the detail.
  - The test writer's M6a, M6b, M13 and M14 were applied in place and restored byte-identical.

- After the rebase onto origin/main 256445c7c (E9 #2644): `pnpm check` 0 errors; the same suites gave 32008 passed, 85 skipped, 2 failed under full load (`irisScriptGraph.test.ts` T25, `nativeImportRoute.svelte.test.ts` RB2); both files pass alone (103/103). Rebase re-check `gate/g2-r3.md` approved: the only conflict was `conversationStore.svelte.test.ts`, where both describes were kept.

## Known limitations (PR body)
- A placeholder from a missing unit can read again on a later boot, beside its re-import: a visible duplicate the person can delete (R2-E1).
- Two writable pages on one store: a map conflict or a concurrent import of the same bucket can give a duplicate "Iris history" conversation. This is unreachable today (single-instance desktop, one Android WebView) (R2-E2, G2 E3).
- The boot trigger has no unit test (bootstrap is not unit-testable). It was reviewed by reading.

## Next stage instructions (E8 #2649)
- Set `IRIS_IMPORT_ENABLED = true` in the PR that removes the sheet and the delete-all button (MC-14719).
- Flip T8 into E8's R row.
- Any Iris reset or delete-all that E8 adds must write the `irisHistoryImports` marker for the imported records it removes, in the same synchronous stretch.
- UI-1 renders `irisHistoryRemovedCharacter` and the display class (`irisImport` helper).
- Serialize-on-merge with E5/E6/E9: `storeImport.ts`, `importTree.ts`, `importStream.ts`, `settingsFields.ts`, `backuplocal.ts`, `conversationStore.ts`, `utilityConversation.svelte.ts`, `src/lang/*`.
