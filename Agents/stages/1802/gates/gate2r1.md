[EDITORIAL]

# #1802 Gate 2 r1 (opus-reviewer): uncommitted diff on `ce59f1d97` in `.claude/worktrees/1802`

## Summary
- No SUBSTANTIVE finding. The source change is exactly the planned correction:
  - the early `ScriptingEngineState.code = code` is deleted;
  - `forgetLuaState(modeRecord, code)` runs before `throw error` in the non-trip, non-back-off branch.
  - It implements MC-10910 (retry on every call) and MC-10911 (no notice, no strings).
  - The #1824 trip and back-off branches are byte-identical: the hunk is three added lines inside that one `if` block, and nothing else in the catch changed.
- Every reproducer fails on base at the intended assertion and passes with the fix. Re-executed by me (Evidence).
- Three EDITORIAL items, none of which needs a re-review. Diff inspection after the correction is enough:
  - both test files lost their trailing newline at EOF;
  - a typo (`ailCreateNext`) in a test comment;
  - hand-back hygiene.
- Gate 1 F-1 (the wording of the code comment) is met. F-2..F-4 are carried in `STAGE_HANDOFF.md`, as the brief says.

## Rebuttals from the previous round
None. This is r1 of Gate 2, and Gate 1 r1 had no rebuttal.

## Findings

### 1. EDITORIAL: both test files now end without a newline at EOF
- **Evidence:** the base blobs of `src/ts/process/scriptings.timeCap.test.ts` and `scriptings.engineCache.test.ts` end in a newline: `git show ce59f1d97:<f>` gives last byte 10.
  - The worktree files end in `}` (last byte 41).
  - `git diff` prints `\ No newline at end of file` for both.
  - Counts: timeCap base 794 LF, worktree 820 CRLF with no final terminator; engineCache base 575 LF, worktree 628 CRLF with no final terminator.
  - Line endings are otherwise consistent: 0 bare LF in all three files, which is correct for an `autocrlf=true` checkout. `scriptings.ts` keeps its final newline (2381 to 2383 lines, +3/-1).
- **Required change:** restore the final CRLF in both test files.
- Follow-up class: known-limitation class (cosmetic). Correct it before commit; check by `git diff` only.
- plan-level: no.

### 2. EDITORIAL: typo in the rig comment
- **Evidence:** `src/ts/process/scriptings.engineCache.test.ts:58` reads "...before any glue runs; ailCreateNext makes the next createEngine reject...".
- **Required change:** write `` `failCreateNext` ``, in backticks like `failNext` on the line above.
- Follow-up class: known-limitation class (wording). Correct it before commit.
- plan-level: no.

### 3. EDITORIAL: hand-back hygiene
- **(a) Line-ending claim.** `impl-report.md` says "CRLF preserved in all three files (CR count equals LF count)". The counts are true, but the claim missed the EOF change in Finding 1.
- **(b) Missing checklist table.** `impl-report.md` has no MC-329 amendment checklist table. I checked the Gate 1 items against the diff directly:
  - F-1, comment wording: met. `scriptings.ts:1412-1413` credits the commit point with the rebuild, and the forget with the closed engine and the freed cache slot. The comment has no history and no line numbers.
  - F-1, classification of T-1802-4: met. `STAGE_HANDOFF.md:29` classes it as a reproducer of the commit-point fix.
  - F-2..F-4: carried in `STAGE_HANDOFF.md:28-32`.
- **(c) F-2 missing from Known limitations.** Gate 1 F-2 asked for one line in the PR body. `STAGE_HANDOFF.md` lists it only under "Gate 1 editorial items", not under "Known limitations" (`:34-37`). The PR body's known-limitations list should carry it: a Lua callback scheduled by a broken chunk before its error no longer runs.
- **Required change:** put the F-2 line in the PR body's known limitations. Optionally correct the impl-report line.
- Follow-up class: known-limitation.
- plan-level: no.

## Correctness checks (source, `ce59f1d97` plus the worktree diff)
- **Commit point.** `state.code` is now written only at `scriptings.ts:1432`, after the Lua chunk or the Python `init`. A rethrow (`:1415`), a trip return (`:1425`), a back-off return (`:1419`) and the P2 return (`:304`) never reach it. Readers: `:289` only. `closeEngineState` clears it (`:1802`).
- **Forget target.** The forget runs inside `modeRecord.mutex.runExclusive` (`:254`). The state under `code` is this call's state:
  - `resolveEngineState` inserted or hit it under the same mutex (`:265`, `:1817-1848`);
  - eviction happens only in `resolveEngineState`, under that mode's mutex;
  - `releaseIdleLua` refuses while `luaCallsInFlight > 0` (`:1675`), and this call holds the count from `:245` until the outer `finally` (`:1624-1627`).
- **Close-versus-chunk race.** On a non-trip rejection, `settleLuaCall` (`luaTimeCap.ts:144-159`) rejects only after `pending` itself rejected, so `runLuaChunk`'s `finally` (`luaTimeCap.ts:205-209`) has already run before `forgetLuaState` closes the engine and disposes the cap.
  - Order: close then dispose (`:1799-1800`).
  - Without a cap, `await pending` behaves the same way.
- **Python.** Unaffected: the change sits inside the Lua `if(chunkEngine)` block, and `forgetLuaState` touches only the `'lua'` map (`:1767`).
- **Counter balance.** The rethrow passes through the outer `finally`. TT8a and T-1802-1 (the idle release closes the engine after two build failures) pass.
- **Callers.** `runLuaEditTrigger` catches and returns `content` (`:2256-2258`). `runLuaInteractionTrigger` rethrows (`:2289-2291`). Neither changed, which matches plan scope.

## Test meaningfulness
- **T-1802-1** (engineCache). Fails on base at the third call (`res` undefined, expected 1; `:599`).
  - The concurrency is deterministic. `runScripted` reaches `ensureLuaFactory` synchronously, so `a` sets `luaFactoryPromise` before `b` reads it (`:1694-1711`).
  - The fake timers fake only `setTimeout` and `clearTimeout`; `nextTurn` uses `setImmediate`, which stays real.
  - `afterEach` restores real timers.
- **T-1802-2**: fails on base at `:610` (`res` undefined).
- **T-1802-6**: fails on base, "A1: expected true to be false" (the insert of Z evicts A1, because X's state survives). It indexes by `floorValue()`, not a literal 8.
- **T-1802-3**: fails on base at `:800` (engine 0 open after call 1). The base behaviour of call 2 resolving `'half'` is not reached in that test, because the earlier assertion stops it. The same defect is shown non-vacuously by T-1802-4 on base, which returns `'base+half+Y'`. `toastTexts()` empty after `pause(0)` covers MC-10911.
- **T-1802-4**: fails on base (`'base+half+Y'`).
  - It is not vacuous: base shows that both X's partial listener and Y run.
  - It passes under MU2, which keeps the commit-point fix and drops the forget. That is consistent with Gate 1 F-1.
- **T-1802-5**: compatibility guard, passes before and after; its name says so.
- **Flakiness.** I saw none in 7 runs of these files: 79 tests each time, durations 23-30 s. No test depends on wall-clock timing beyond `pause(0)`.

## Evidence (executed by me)
**Snapshot.**
- `git archive ce59f1d97` of `src public patches util vitest.config.ts vitest.setup.ts tsconfig.json tsconfig.node.json package.json vite.config.ts`, extracted to `C:/Users/yor42/AppData/Local/Temp/risu-1802/g2r1/w`.
- `node_modules` is a junction to `C:\Projects\RisuAI\node_modules`.
- The two test files were copied from the worktree (CRLF). `scriptings.ts` was swapped per variant.
- After the runs, the scratch `scriptings.ts` is hash-equal to the worktree's: `Get-FileHash` returned True.
- Worktree `git status --short` was unchanged before and after: 3 modified files, 2 untracked paths.

**Runtime.** node with vitest 4.1.12 (via `node node_modules/vitest/vitest.mjs`), wasmoon 1.16.0 (resolved), node test environment, Windows 11.

**Command per variant:** `node node_modules/vitest/vitest.mjs run src/ts/process/scriptings.timeCap.test.ts src/ts/process/scriptings.engineCache.test.ts`

| variant | result |
|---|---|
| base `scriptings.ts` (`ce59f1d97`) | 5 failed / 74 passed: T-1802-1, -2, -6, -3, -4 on the assertions above; T-1802-5 passes |
| fix (worktree `scriptings.ts`) | 79 passed |
| own MU5: forget, then `return { res: undefined }` instead of rethrow | killed: T-B9, T-1802-3, T-1802-4, T-1802-6, TT8a |
| own MU-forget-after-throw (forget unreachable, the same as no forget) | killed: T-1802-3, T-1802-6 |
| own MU-commit-after-createEngine (commit moved before the cap install, forget kept) | survives (79 passed) |

The surviving mutant is Gate 1's EQ2, equivalent on every tested path. It differs only on the RK-3 synchronous-build-throw path, which is an accepted, untested limitation, so it needs no new test.

**Session mutants, reused and not re-run.**
- The session's MU1-MU4 results in `risu-1802/mutants.txt` match Gate 1's executed kills: MU1 by T-1802-1/-2; MU2 by T-1802-3/-6; MU3 by T-1802-6; MU4 by T-C3/T-C3b.
- I accept them as consistent, because my independent MU5 and forget-after-throw runs agree with the same mechanism.

**Wider targeted run on the fix.**
- `scriptings.timeCap`, `scriptings.engineCache`, `scriptings.test`, `scriptings.accessIds`, `scriptings.untrustedFetch`: 5 files, 110 passed.
- `tests/scriptRunAbandon`, `tests/scriptings.chatReaders`, `tests/scriptings.luaMemory`: 3 files, 106 passed.

**Type check.**
- `node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --threshold error` on the scratch snapshot: 11296 files, 13 errors, all outside the diff.
  - 12 are "Cannot find module" for paths the scratch archive omits (`version.json`, `src-tauri/**`, `Agents/Tools/**`).
  - 1 is a consequence of those (`androidBoundary.producers.test.ts` iterates an `unknown` from the missing fixture).
  - None is in a `scriptings*` file.
- The session's full-checkout run reports 0 errors (`impl-report.md`). PR CI `pnpm check` is the authoritative run.

## Open items
None blocking. Correct Findings 1-3 before commit; no re-review is needed beyond inspecting the diff. Device rows DV-1802-1..4 remain owed, as the handoff states.

## Artifacts (scratch only, outside the repository)
All under `C:/Users/yor42/AppData/Local/Temp/risu-1802/g2r1/`:
- `base.tar` and its extract `w/` (with the `node_modules` junction);
- `base.scriptings*.ts`, `fix.scriptings*.ts`, `run.ps1`;
- `run-base.txt`, `run-fix.txt`, `run-MU5swallow.txt`, `run-MUforgetAfterThrowOnly.txt`, `run-MUearlyCommitAfterCreate.txt`, `run-fix-wide.txt`;
- `svelte-check.txt`.

Report: `C:/Users/yor42/AppData/Local/Temp/risu-1802/gate2r1.md`.
