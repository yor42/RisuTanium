STATUS: IMPLEMENTED (step 1), verified; Gate 2 pending

# #2318 step 1: runCommands.ts and tests

## Files (worktree C:\Projects\RisuAI\.claude\worktrees\schedui, all CRLF like the surrounding files)
- src/ts/process/utility/schedules/scheduleLedger.ts: `const CAP_RANGES` -> `export const CAP_RANGES` (one line; git diff 1 insertion, 1 deletion).
- src/ts/process/utility/schedules/runCommands.ts (new): RunDeps/defaultRunDeps, runsSupported, readRunState, runArmHashOf, runPresetChoiceOf, prepareRun, createRun, editRun, applyRunEdit, setRunPaused, deleteRun, listRuns, saveRunCaps, resetRunCaps, readRunFields.
- tests/runCommands.test.ts (new, 68 tests incl. the dormancy invariant T-G1 for runCommands.ts), tests/runCommandsParity.test.ts (new, 4 tests: T-P1 x3, T-P1b), tests/runCommandsFixture.ts (new shared helper; name given by the coordinator).
- Environment: created a `node_modules` junction in the worktree to the main checkout's node_modules (git-ignored, the convention of the other worktrees) so vitest and pnpm check could run. Not a tracked change.
- Pre-existing edits: none touched. `git status` shows only the 5 files above plus the untracked Agents paths that were already there.

## Verification
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules` (from the worktree): Test Files 39 passed (39), Tests 897 passed (897). Run after the last edit.
- `pnpm check` with NODE_OPTIONS=--max-old-space-size=8192: exit 0, `COMPLETED 11826 FILES 0 ERRORS 9 WARNINGS` (the 9 warnings are in files I did not touch: Windowed/Hold* svelte fixtures and tsconfig overwrite notes). First run had 7 errors in my files (narrowing by `ok` truthiness does not work in this tsconfig); fixed with explicit `=== false`/`=== true`, and `as JsonObject` in a test helper.
- Both the test run and the mutant sweep ran against the final bytes of runCommands.ts (hash before and after the sweep equal: 83A4032A...46F4).

## Mutants (scratch script C:\Users\yor42\AppData\Local\Temp\schedui\step1\mutants.mjs applies one textual edit to runCommands.ts, runs both test files with the JSON reporter, restores the file; hash verified; raw results in mutant-results.json in that folder)
Result of the final sweep: 39 mutants, 39 KILLED, 0 survived, 0 not applied.

| id | killed by (first killers) |
|---|---|
| M1 item before arm | T-C1, T-C3f, T-C3u |
| M2 unsupported arm answer refuses (a: armFailure, b: pre-read) | a: T-C3n; b: T-C4, T-L5 |
| M3 sealed/unreadable/failed treated as unsupported | T-C3f, T-C3u, T-C3s |
| M3b only sealed | T-C3s, T-E2s |
| M3c only unreadable | T-C3u, T-E2u |
| M4 check removed (a), `>` for `>=` (b) | T-C6 (a: limit; b: limit, inert, paused rows) |
| M5 count excludes inert (a), excludes paused (b), includes reminders (c) | T-C6 inert / paused / reminders rows |
| M6 post-arm re-check removed | T-C6b |
| M7 builder adds a member | T-C2 |
| M8 hash without model | T-C1, T-E1, T-E7, and T-P1 (plain, Hybrid, bound) and T-P1b |
| M9 edit re-arms only if armed | T-E1, T-E2u, T-E7 |
| M9b edit keeps stored presetId | T-E7 (both rows) |
| M10 edit writes item before arm | T-E1, T-E1o, T-E2f |
| M10b edit maps arm `failed` to continue | T-E2f |
| M11 try/catch around updateSchedule removed | T-E3 |
| M12 caps Save drops unknown members | T-K2, T-K3 |
| M13 Save clamps | T-K1 |
| M14 Save accepts non-integers | T-K1 |
| M15 Save writes valid fields beside an invalid one | T-K1 |
| M16 Reset creates caps when absent | T-K3 |
| M17 non-object caps replaced (a: Reset, b: Save) | T-K3 |
| M18 readRunState non-null patch (a: caps copy, b: empty set) | T-C1, T-C3f, T-C6 (the pre-read writes) and T-S1 |
| M19 dayUnreadable constant false | T-S2 |
| M20 a writer sets runs | T-K2, T-K3, T-S3 |
| M21 delete skips arm drop | T-D1 |
| M25 view ignores the hash | T-S4 (also T-E3, T-E7) |
| M26 listing hashes without model | T-E1, T-E7 and the T-L2 rows |
| M26b listing resolves run.presetId directly | T-L3, T-E7 |
| M26c runArmHashOf takes preset from record.preset | T-L6 |
| M27 deleted conversation gives null hash | T-L4 |
| M28 not-ok state groups as needs-confirmation (command half) | T-L5 |
| M30 static import of the runner | T-G1 |
| M31 `gone` mapped to preset-refused | T-C7 |

The plan's M22-M24, M28 section half, M29 and M32 belong to later steps.

## Plan rows covered
T-C1, C2, C3p/f/u/s/n, C4, C5, C6 (four rows), C6b, C7; T-E1, E1o, E2f/u/s, E3, E7 (unbound and bound), N5 row, applyRunEdit row; T-P1 (plain, Hybrid, bound), T-P1b; T-D1; T-K1 (per field, and whole-Save refusal), K2, K3; T-S1, S2, S3, S4 (N6 mapping `arm?.at ?? null`; also ledger non-object and `__proto__` id); T-L1 (incl. N4 opaque entry), L2 (plain, Hybrid, bound), L3, L4, L5, L6; T-G1 for runCommands.ts with scanner probe row. Extra rows: prepareRun, readRunFields, runsSupported, container list, delete with a failing arm drop, runPresetChoiceOf.

## Deviations and decisions
1. Dormancy test (T-G1) lives in runCommands.test.ts, not a separate runDormancy.test.ts (the grant and the brief name no such file). The later steps can add their Svelte-file rows by moving or extending it.
2. The scanner regex of T-G1 uses `(?:[^'"]*?\sfrom\s+)?` instead of the one in scheduleModuleGraph.test.ts. With the original `[\s\S]*?` a side-effect `import './scheduledRun'` followed by another import was swallowed into the next import's specifier (mutant M30 survived the first time; after the fix a probe row proves it and M30 is killed). No change to the existing test.
3. `runArmHashOf` is exported (the plan calls it internal to the UI; tests T-L3/T-L4 call it). The UI must still go through prepareRun/listRuns.
4. `RunFailure.fields`/`presetText` and the extra types (RunListEntry.title string|null, `group: 'newer'` also for a run whose ledger entry is opaque, N4) follow the plan; the plan did not fix the group of an opaque row, I chose `newer` (note shown, no Next/Last). `listUnreadable` is true exactly when the list is not an array.
5. For a page with no arm store (unsupported pre-read) the maxSchedules default (20) applies, as the plan says. `unsupported` is returned as a failure only by saveRunCaps/resetRunCaps.
6. Models used in fixtures: p1 gpt4o, p2 gpt4_turbo, p3 gpt4om (real model ids of the list, distinct hash identities).
7. No-model refusal (`no-model`) has no reachable test: resolvePresetCopy already refuses a pin the connection list refuses (as `preset-refused`), so scheduleRunModel's null stays a defensive branch copied from the runner. Not claimed as covered.

## Open issues / notes for Gate 2
- The commit-order contract is covered by order logs (list identity at the time of the state write) and per-reason arm answers: failWrite, second-read byte swap and a pass-through wrapper of writeScheduleArm (R8: a seam, the real seal is covered at the pre-read, T-C3p).
- A torn edit (arm written, updateSchedule refuses or throws) leaves the old item under the new definition's arm; asserted in T-E3 for the definition-changing case only (E-D).
- Pause/resume uses setSchedulePaused directly (it performs its own live check); a container list or an unknown view maps to `list-refused`/`absent`.
- No amendment requested.
