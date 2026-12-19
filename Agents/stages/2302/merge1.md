STATUS: DONE (no amendment requested)

## Changes (all CRLF preserved)
- schedules/scheduleRunTarget.ts: new export scheduleBoundAssistant(record) = findAssistant of the readable binding of a Hybrid record, else undefined (same read as UC prepareSend: findAssistant(assistantId)).
- schedules/scheduledRun.ts readItem: resolvePresetCopy(db, presetId, { kind: 'mode', mode, assistant }) (so sendPersonaOf uses the bound assistant's persona); Item.assistantId; suppressesInterceptors(item.mode, null, item.assistantId).
- tests: scheduledRunRequest.test.ts (bound Hybrid persona/preset rows x2; reminder-entry opacity row), scheduleRunTarget.test.ts (scheduleBoundAssistant row).

## Checklist
1. Done as above. UC computes assistant = findAssistant(utilityConversation.assistantId) and passes it to resolvePresetCopy and prepared.assistantId to suppressesInterceptors; runner mirrors it from the saved record binding. Not reimplemented beyond that binding read.
2. schedulePresetId already equals UC (assistant.presetId overrides the item preset; gone/unreadable/deleting refuse). scheduleRunModel runs on resolved.found = the assistant's preset, same object the send uses, so the arm hash model equals what is sent. No change needed. Not checked: T4.17 compaction pin (the runner never compacts; it only reads the stored compaction).
3. #2324 guard: scheduleRecordGuardWrites and port tests (36 files / 757 tests in schedules) pass unchanged, including the 'sched' turn extra writes. Added row with a real remind item from buildRemindItem plus ledger/remind members: run settles done, remind item, ledger entry and unknown members unchanged. (Ledger entry shape taken from existing port test, not R-1a's ledger writer.)
4. No type errors from merge beyond my test line (fixed).

## Red evidence
With `assistant` removed from the resolvePresetCopy call, "the bound assistant is the persona and the preset of the request" fails: expected 'PRESET-VOICE...' to contain 'ASSISTANT-VOICE'. Restored afterwards. Interceptor suppression for a bound Hybrid run is not separately red-able (Hybrid already suppresses; bound Utility is not a scheduled shape, scheduleBoundAssistant is Hybrid-only like schedulePresetId); assistantId plumbing is covered by the scheduleBoundAssistant row.

## Verification
- pnpm vitest run src/ts/process/utility src/ts/bootstrap: first run 1 failure (my test, NOW import), fixed; final targeted rerun of src/ts/process/utility/schedules: 36 files, 757 tests passed. The full utility+bootstrap run was not repeated after the fix (it was 172/173 files, 3404/3405 tests with only that failure).
- pnpm check (NODE_OPTIONS=8192): COMPLETED, 0 errors, 9 pre-existing warnings.
- No git state commands run.

## Delta fix (g2-merge F1, F2)
- F1: removed the Hybrid-only early returns in schedulePresetId and scheduleBoundAssistant (scheduleRunTarget.ts); both follow the binding in either mode via readAssistantBinding + findAssistant + assistantAcceptsWork, as UC prepareSend does. Doc comments updated. My earlier claims "bound Utility is not a scheduled shape" and "schedulePresetId already equals UC" were wrong for Utility; corrected.
- Tests: scheduleRunTarget.test.ts: title of the unbound row corrected, new bound-Utility row (preset p2, missing and unreadable binding refuse), the row that encoded the defect flipped (bound Utility returns the assistant). scheduledRunRequest.test.ts: bound Utility runs on the assistant preset and calls suppressInterceptorsFor once; a gone assistant sends nothing and registers no suppression.
- Red: with the two guards restored, 4 rows fail (2 in each file); green after removal.
- F2: reminder fixture now uses rev = remind.updatedAt and slot = remindSlotKey(...), as transitionLedger writes them.
- Not done (outside write scope / not cheap): PLAN/T6 wording erratum ("bound Hybrid" -> "bound") in Agents/stages/2302; the open item on assistant memory recall for bound runs (limitation or lane A leftover decision).
- Verification: pnpm vitest run src/ts/process/utility src/ts/bootstrap: 173 files, 3408 tests passed. pnpm check: 0 errors, 9 pre-existing warnings. CRLF preserved.
