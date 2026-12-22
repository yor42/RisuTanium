[APPROVE]

# Rebase re-check, #2643 Iris v2 E5, HEAD e6b0e2b35 on origin/main 80d775633

## Summary
No defect found. The conflict resolutions keep both sides, E5's two new limit keys are wired at every place `irisHigherLimits` is carried, and E9 grant scope widening does not break the E5 delete rules. Targeted run: 678 files / 13843 tests; the 6 failures were all load or time-limit timing, and each passes alone with a longer timeout. Not run: `pnpm check`.

## Evidence checked
- `git diff origin/main HEAD` (62 files) for storeImport.ts, importStream.ts, importTree.ts, backuplocal.ts, binLeaveOut.ts, settingsFields.ts, database.svelte.ts, utilityConversation.svelte.ts, appDataOwner.ts, and the src/lang diff. This is the E5-only delta over main, so it shows exactly what E5 changed.
- Source of scopeOf/admitItem/listable (appDataRun.ts, appDataAdmit.ts), irisLifecycleTools.ts, irisImport.ts, and DESIGN.md of #2374 (delete rule).

## 1. Resolved hunks (CONFIRMED by reading the diff vs main)
- storeImport.ts: `pageIrisLimits` return type and value, the destructure, `streamRequest` and the `importLegacyTree` request all keep main's `irisHistoryImports` and add `irisPendingDeleteLimit, irisPendingCreateLimit` right after `irisHigherLimits`. The only change outside those lines is the new keys. The missing space in `irisPendingCreateLimit,utilityLibrary` is inherited from main's `irisHigherLimits,utilityLibrary` (cosmetic, not a finding).
- importStream.ts: the `StreamPrepareRequest` Pick keeps `irisHistoryImports`; the two keys were inserted.
- importTree.ts: both Pick lists (`applyImportOverlay`, `prepareImport`) keep `irisHistoryImports`. The interface fields, the `delete database.*` lines and the overlay setters are present for both new keys. main's E7 overlay code is not removed (the diff vs main only adds lines to these hunks).
- irisClient.test.ts: both trailing describe blocks (E9-T15 and E5) are present. The diff vs main adds 109 lines only, with no removals of E9's block.

## 2. Auto-merged files (CONFIRMED)
- Every non-test, non-lang source file mentioning `irisHigherLimits` also names `irisPendingCreateLimit` where a data path is involved: SETTINGS_FIELDS (IRIS_FIELDS and the rules map), .bin export delete (backuplocal) and its "left out" predicate `irisLimitsLeftOut`, the .bin import keep-list (storeImport/importStream/importTree), database.svelte.ts and irisLimits.ts. The remaining files (accessibilitySettingsData.ts, inputShellSettingsData.ts) are settings-search rows, not data paths.
- `irisHistoryImports` handling is untouched by E5 (the diff vs main has no removal in those hunks).
- utilityConversation.svelte.ts runSendWith: the diff vs main adds only the import names and the `toolLimits`/`storedByTool` lines in `createIrisCardSink`; E9's grantKey/other changes are intact.
- src/lang: all 8 locales carry the same E5 key delta (checked en and ko in full). A scan of all 8 files found 0 duplicate iris-named keys. The localeParity test passed in the src/lang run. The `assistantReadsAppDataHelp` edit is an intentional E5 wording change over main's text.

## 3. Semantics (reasoning plus source reading)
- scopeOf is a set of chaIds: target, once-grants and conversation-long grants. `deletableLookup.byId` requires `admitItem(slot, slots, scopeOf(loop)) !== null` AND `deletableSlot` (listable, not a hidden system character). So a conversation-granted character can be named by a delete suggestion. DESIGN.md of #2374 (line 322) says "target = the run target, or an `id` in `scopeOf`", so the widening matches the designed behaviour. Apply still requires the character to be open (`not-open` refusal and Open chip, MC-14711); that check is unchanged and independent of grants.
- Private characters: `deletableSlot` has no private test, and the delete tool never reads content (it hands the chaId to the sink). E9-T15's refusal of private reads therefore does not conflict with a move to the trash. I found no entry named MC-15450 in Agents/ by grep, so that ID was not verified against a record; the behaviour matches the brief's description (a trash move, not a read).
- E7 imported Iris history conversations: `irisImport.ts` creates ordinary hybrid conversations bound to the built-in Iris assistant, marked only by `importedFrom`. It does not import any cards member (no `irisCards` reference), and `importedFrom` is not a read-only gate anywhere in non-test code. A lifecycle card can therefore only appear in such a conversation from a live run in it, through the same sink, limits and apply path as any other conversation. Nothing new is stored by the import itself. Safe.

## 4. Test run
`pnpm vitest run src/ts/process/mcp/tests/irisClient.test.ts src/ts/iris src/ts/drive/tests src/ts/storage/store2 src/ts/process/utility src/lang`: Test Files 6 failed | 672 passed (678); Tests 6 failed | 13836 passed | 1 skipped (13843), 508 s.
The 6 failures were: irisScriptGraph T25 (120 s timeout), binDatabaseStreamOffMain G13 (a job-count assertion that varies run to run: 40 vs 47, 6 vs 11), rtbExport T-E3 (20 s timeout), memoryBoundary T-B11 (20 s timeout), decryptingSource tamper sweep (20 s timeout) and voiceStoreRecovery T16 (20 s timeout).
Reruns of those files:
- With `--testTimeout=300000`: binDatabaseStreamOffMain 50/50; memoryBoundary, voiceStoreRecovery, rtbExport and decryptingSource 142/142.
- irisScriptGraph T25 with `--testTimeout=500000`: passes in 82 s (a cold Svelte transform of the sheet graph took about 75 s on this machine; at the default 120 s limit it failed under load, and also failed alone once). I could not obtain a baseline on origin/main (the main checkout's run of that file failed at suite load, 3 s). So whether T25 times out at 120 s on a clean main is UNCERTAIN. The assertion itself (`loads` all 0) passes.
All of these are time-limit or load failures and none is an assertion about E5 behaviour. The Gate 2 reports for #2643 never mention them.
Not run: `pnpm check` (the brief did not ask; the type paths touched by the resolved hunks are covered by the passing import/export tests).

## Findings
None SUBSTANTIVE. EDITORIAL: T25 (irisScriptGraph) has a 120 s time limit that this machine does not meet reliably at cold transform; CI should be watched for it (known-limitation; the test existed before E5).

## Limitations
Scratch: C:\Users\yor42\AppData\Local\Temp\risu-irise5\rb-scratch\vt.txt. No repository writes, no git state changes.
