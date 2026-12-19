# B2-a fix1 result
Status: DONE (F1, F2, F4 fixed). Files: scheduleVectors.test.ts, SchedFiles.kt (write), SchedPlatform.kt (AndroidAlarmPort), SchedFilesTest.kt (+1 row).
F1: scheduleVectors.test.ts gains "caps clamp vectors" (capsOf over caps-vectors.json, absent -> undefined) and "json codec vectors" (units: JSON.stringify({k: fromCharCode(units)}) == text; tree: stringify(parse(text)) == text).
F2: SchedStore.write syncs noBackupDir when it creates sched/ or whenever name == install.json. Row aFailedParentSyncOfTheInstallCreationIsRetriedOnTheNextCreation.
F4: AndroidAlarmPort.cancel uses FLAG_NO_CREATE|FLAG_IMMUTABLE, returns on null; set() unchanged (target() helper factored). No plain-Kotlin seam (PendingIntent is an Android class), so no test.
Verification: vitest (scratch copy, no node_modules in worktree): 59 files, 1418 passed. JVM `--rerun`: BUILD SUCCESSFUL, 893 tests, 0 failures, 0 errors.
Mutants: CAP_RANGES max 15->16: FAIL "caps clamp vectors > capsOf aboveMax". json vector a\u0000b -> a\u0000c: FAIL "Node serialises nul identically". Both in scratch copy, hash-restored. F2 mutant (parent sync only when creating dir) in worktree SchedFiles.kt: SchedFilesTest the new row FAILED (1 of 12), file restored, hash equal.
Incident (harmless): one first mutant attempt used .NET relative paths and briefly rewrote the worktree scheduleLedger.ts and json-vectors.json with their identical content; verified byte-identical (hash) to the scratch copies afterwards; git shows no diff on scheduleLedger.ts. The no-effect run was discarded.
pnpm check not run (test-only TS plus Kotlin).
