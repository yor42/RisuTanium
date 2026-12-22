DONE

# FIX-A (Gate 2 r1 [EDITORIAL] remediation, #2671 Stage A)

## Changes
- E1: inner `finally` comment in utilityConversation.svelte.ts reworded to "The close is issued before the count ends; the run's loop has ended, so no handle of it acts after this."
- N3: `openRunGrants` now returns `told` keys instead of adding to `toldGrantRefusals`; the caller adds them only inside the `runId === run.id` branch where the notices are shown. IA3 (close) and the probe untouched.
- N1 test (utilityGrantRun.svelte.test.ts, `A-T4b`): open reply carries a handle while `folderRootKey` (mocked via folderUndo wrapper, `h.rootKeyFails`) rejects; asserts one `folder_run_close` for run-1 and the probe false.
- N3 test (same file, A-T10): runId cleared during the open (same chat id), then next send shows the notice.
- N2: pureToolsRun PT-T3c awaits `import('../schedules/pageCanNotify')` plus a macrotask before sending (test-only).
- Line endings kept: UC and utilityGrantRun CRLF, pureToolsRun LF.

## Mutants (originals restored, UC sha256 verified identical to pre-mutant copy)
- MX-held-run-after-entries: KILLED by the new A-T4b test (1 failed, 17 passed).
- N3 mutant (add told key before shown): KILLED by the new A-T10 test.

## Tests
- utilityGrantRun 18, plus pureToolsRun, advertisedForGrants, folderGrantRunCount, toolGateFolderGrant: 5 files, 99 tests passed.
- src/ts/process/utility directory: 247 files, 5536 tests passed (PT-T3c passed).
- svelte-check: `COMPLETED 12281 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS` (same pre-existing warnings as G2).
