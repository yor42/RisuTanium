STATUS: DONE (S4 page side in; targeted vitest green; svelte-check 0 errors; TS mutants all killed)

## Files (worktree b2a)
- src/ts/android/schedHost.ts NEW 150 lines (LF): clearScheduledRunsNative, schedIncarnation, syncScheduledRuns, rearmNow, setBusyConversations, registerPageInstance, SCHED_HOST_TIMEOUT_MS=15000. Value-imports only ./hostBridge; no dynamic import.
- src/ts/android/hostBridge.ts: NOT changed (hostRequest/hostPost already exported and sufficient).
- src/ts/android/schedHost.test.ts NEW 193 (fake channel, fake timers).
- src/ts/android/schedManifest.test.ts NEW 51 (S2 draft, ran unchanged apart from comment text; passes in jsdom).
- scheduleRestoreClear.ts 92 (CRLF kept): new private clearNativeRuns() with one lazy import('src/ts/android/schedHost'), called after the state clear and the Node clear; failure/import rejection -> release() once (which also queues convertStrandedClaims), {ok:false, detail}. Page clear failure returns earlier, so native is never called.
- tests/scheduleRestoreClear.test.ts 197 (CRLF kept): mocks schedHost via hoisted rig; +5 rows (order/seal, native fail = A7 partial state named, throw, page-clear failure skips native, import rejection via vi.doMock).
- tests/scheduleModuleGraph.test.ts 66 (CRLF kept): dynamic imports now exactly ['./remindArmsLocal','src/ts/android/schedHost'] (R-1a's ./remindArmsLocal is already in this tree, so "[]" in the brief is that existing one plus the one new specifier); new row: schedHost value-imports exactly ['./hostBridge'] and has no import().
- tests/scheduleVectors.test.ts NEW 53: owner-shape-vectors.json (all owners and pairs) against readOwner/ownersEqual.
- R-1a Lazy/LoadFail/Node tests untouched and pass; no change needed.

## Commands
- Temp junction worktree/node_modules -> main node_modules (removed afterwards with rmdir; main node_modules intact).
- `node node_modules/vitest/vitest.mjs run src/ts/android src/ts/process/utility/schedules` -> 59 files, 1389 tests, all passed (log impl5-vitest.txt).
- `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` with NODE_OPTIONS=--max-old-space-size=8192 -> 11805 files, 0 ERRORS, 9 warnings (pre-existing; none in my files) (impl5-check.txt). No baseline needed.

## Mutants (harness mutants5.ps1, results mutant-results-impl5.txt; every file hash restored: True)
- MS8 native clear dropped from step: KILLED (4 rows, e.g. "the native clear runs once, after the page arms are cleared...")
- MS8 native failure answered ok: KILLED ("a failed native clear stops the step...")
- MS8 import failure as no bridge (catch returns ok): KILLED ("a host module that fails to load..." and "a native clear that throws...")
- MS37 static import of schedHost in step: KILLED (scheduleModuleGraph restore-step row; import-failure row)
- MS17: this is a native mutant (reply before marks durable, B2-T5n); no TS site. TS analogue "timeout answers ok": KILLED (timeout rows)
- no channel answers not ok: KILLED (MC-13602 row plus 14 existing restore tests)
- refusal answers ok: KILLED; code echoed unchecked: KILLED; lost channel answers ok: KILLED
- ownersEqual ignores incarnation: KILLED (vectors incarnationDiffers, caseDiffers, scheduleLedger test)
- readOwner rejects empty strings: KILLED (vectors); readOwner accepts non-string instance: KILLED (vectors, 5)

## Deviations / decisions
1. Native clear runs last (after Node clear), keeping the page seal held; Node-clear failure stops before native.
2. Reply details: `device-runs-timeout`, `-send` (send threw), `-lost` (channel released), `-<host code>` (code must match ^[a-z][a-z-]{0,31}$ else `other`). The plan only names timeout and <code>; send/lost are my additions for the null/throw paths.
3. syncScheduledRuns without channel answers {ok:false, code:'unavailable'}; patch type uses Record<string, unknown> members for caps/entries (host validates; no stronger type existed). No `any`.
4. Tests do not exercise the real hostBridge in the restore tests (schedHost mocked); schedHost.test covers the real hostBridge with a fake channel.

## Open questions
- Detail strings send/lost are not in the plan; restoreSchedulesClearFailed shows the generic copy so none is user-visible text. Confirm acceptable.
- DV-B2a-1 (device) not run.
