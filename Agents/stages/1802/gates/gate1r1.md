[EDITORIAL]

# #1802 Gate 1 r1 (opus-reviewer): plan v1, `Agents/stages/1802/PLAN.md`

## Summary
- Verdict token: `[EDITORIAL]`. This matches the brief's "[ACCEPT WITH CHANGES]". The gate vocabulary in `docs/workflow/gates.md` is `[APPROVE]`/`[EDITORIAL]`/`[REJECT]`.
- No SUBSTANTIVE finding. The correction is the smallest coherent one, and it implements MC-10910 (option A) correctly. I checked the trip and back-off branches of #1824: the plan's diff touches none of them. Every required reproducer fails on `ce59f1d97` on the intended defect and passes with the fix. Every listed mutant is killed by the tests the plan names. Everything above was executed on a byte-identical scratch copy (Evidence).
- Four EDITORIAL corrections, the most important first (F-1): Stage 1 on its own already makes a non-trip chunk error rebuild and re-run on the next call. So Stage 1 is not "independent of OQ-1", and option D as written was not reachable through Stage 1. This changes nothing now, because MC-10910 chose A. The plan text, and the planned code comment, should still say that the forget is for prompt close and the cache slot, not for the re-run.

## Findings

### F-1 EDITORIAL: Stage 1 alone already gives a retry for chunk errors; the forget's role is misdescribed
- **Evidence (source):**
  - After S:296 (`scriptings.ts:296`) is deleted, the only commit is `scriptings.ts:1430`.
  - A rethrow at `scriptings.ts:1412-1413` never reaches that line, so `state.code` stays undefined.
  - The next call fails `code !== ScriptingEngineState.code` (`:289`), closes the old engine at `:295` and rebuilds.
- **Evidence (execution):** I ran variant MU2, which removes S:296 and adds no forget.
  - T-1802-4 passes under MU2: both passes return `'base'`.
  - T-1802-3 under MU2 fails only on the `rig.engines[0]` engine-closed assertion, not on call 2 resolving `'half'`.
- **Consequences:**
  - Plan Summary and Stages say: "Stage 1: remove S:296. This fixes (a) and is independent of OQ-1".
  - OQ-1 option D says: "keep today's chunk-error behaviour ... and fix only the build failures (stage 1)". Both are wrong: Stage 1 already turns (b) into retry-every-call. Option D would have needed a different commit point, for example committing right after `createEngine` and before the chunk.
  - The Stage 2 forget adds three things: the engine is closed and the cap disposed at the rejection, not at the next call's `:295`, an eviction or the idle release (I-2); the cache slot is freed (A6); and the closed state cannot be reused if a different code path ever commits early.
  - The planned comment ("a failed chunk leaves no state of its code in this mode, so the next call runs it again") credits the forget with the re-run.
- **Required change:**
  - Correct the Summary, Stages and Approach §2 wording.
  - Word the code comment as the invariant: no state and no open engine of a failed chunk remains, and the commit point alone makes the next call rebuild.
  - In the hand-back and PR body, class T-1802-4 as a reproducer of the commit-point fix, not of the forget.
- No maintainer re-ask is needed. A was chosen on its own description, and that description holds. Had D been chosen, this would have been SUBSTANTIVE.
- **Follow-up class:** known-limitation (editorial wording); correct it in the plan, comment and PR text.

### F-2 EDITORIAL: I-6 omits one script-visible effect of the immediate close
- A broken chunk can schedule a Lua callback before its error, for example `hash('', 'x'):next(function() ... end) error('boom')`; the same pattern is in T-B13 of `scriptings.timeCap.test.ts`.
- **Before and after:**
  - On the base, the half engine stays open, so the callback runs later.
  - After the fix, the engine is closed at the rejection. wasmoon 1.16.0 (`node_modules/wasmoon/dist/index.js:737-739`, the resolved version per `package.json`) then returns `undefined` with `console.warn('Tried to call a function after closing lua state')`. The callback is not run, and nothing is used after free.
- This follows from MC-10910 ("its engine is discarded"), and it matches today's trip close and LRU eviction. I-6 should still name it next to RK-2.
- **Required change:** one bullet in I-6. A test is optional and not required.
- **Follow-up class:** known-limitation (one line in the PR body).

### F-3 EDITORIAL: the "equivalent" variant that forgets before the trip check is not byte-identical for the trip branch
- Calling `forgetLuaState` at the top of the catch also removes a chunk-tripped state from the mode map. #1824's trip branch (`:1421`) leaves it in place, empty.
- **Executed:** variant EQ1 passes every targeted file, so the difference is not observable in the tests.
- It still changes cache-slot accounting after a chunk trip, and R-3/I-4 require that branch to be byte-identical.
- **Required change:** call it "test-indistinguishable, excluded by R-3" rather than equivalent. The other listed equivalent (the commit moved to just before the chunk, EQ2) is behaviourally equivalent; executed, it passes everything.
- **Follow-up class:** known-limitation (editorial).

### F-4 EDITORIAL: stale statements
- **PLAN.md:3 and :189:** they say the orchestrator still has to copy the plan. MC-10912 records that it was copied.
- **PLAN.md:113:** "`node_modules` is absent in the worktree". It is now a junction to `C:\Projects\RisuAI\node_modules` (checked with `(Get-Item node_modules).LinkType` = Junction).
- **RK-5 and the T-1802-1 "Concurrency order REASONED" note:** now executed. On base, `a` rejects 'synthetic wasm load failure', `b` rejects 'The Lua factory is not ready', and the third call resolves `res` undefined, as designed.
- **Follow-up class:** known-limitation (editorial).

## Checks requested by the brief

- **Source premises (REOPENED on `ce59f1d97`):** each holds.
  - P-1:
    - `:296` commits before `:298-301` (factory check, `createEngine`) and before the chunk at `:1401`.
    - `:1430` commits after the chunk.
    - `:289` is the only reader. Grep `\.code\b` in `scriptings.ts` finds `:289`, `:296`, `:1430` and `:1800`; the other hits are `trigger.effect[0].code` at `:2227` and `:2276`.
    - `ScriptingModes` and the state type are module-private. A Grep of `src` finds no other reader.
  - P-2: `:1563-1565` only logs, and `:1515` returns `data` when `editListeners` is undefined.
  - P-3: `ensureLuaFactory` (`:1692-1710`) swallows a waiter's failure at `:1698-1700`. Executed in T-1802-1.
  - P-5: upstream `b50f29ab6` has `:92` commit, `:93` `createEngine`, `:1105` `doString`, `:1110` commit and `:80` `getOrCreateEngineState(mode, type)`. Checked with `git show`.
  - P-6: Python commits only at `:1430`, after `init` at `:1428`.
- **Failure-path table:** correct.
  - The RK-3 row is also an improvement over base. On base, a synchronous build throw leaves a committed half-built engine with missing APIs that later calls reuse. After the fix, `:295` closes it on the next call.
  - The S:299 and S:301 rows keep an empty state (no engine, no cap) in the slot. That is harmless: the next call of that code reuses it, and an eviction closes nothing. A forget there would be optional symmetry, not a defect.
- **#1824 branches:** the plan inserts one line inside the `:1412` block. `:261-264`, `:267-269`, `:303-306`, `:1415-1418`, `:1421-1423` and `:1443-1446` are untouched.
  - None of these outcomes depends on the early commit. `:304`, `:1416` and `:1444` forget. `:1421` closes, and `closeEngineState` clears `code` (`:1800`).
  - Executed: all 48 existing timeCap tests pass on the fix variant, including T-B1..T-B13, T-C1..T-C4 and T-B9.
- **Mutex and concurrency:**
  - The forget runs inside `runExclusive`.
  - The state under `code` is this call's own. `resolveEngineState` inserted or hit it under the same mutex. Only the P2-P4 forgets remove it, and they return.
  - Eviction is per mode record and runs only under that mode's mutex.
  - `releaseIdleLua` refuses while `luaCallsInFlight > 0` (`:1673`).
  - On a non-trip rejection, `settleLuaCall` (`luaTimeCap.ts:144-159`) has already settled `runLuaChunk`, including its `finally` `global.remove` (`luaTimeCap.ts:205-209`), so the close cannot race the chunk's own cleanup.
  - `closeEngineState` closes and then disposes (`:1797-1798`), in the order `LuaTimeCap.dispose` requires.
- **`luaCallsInFlight` balance:** the rethrow passes through the outer `finally` (`:1622-1625`). Executed:
  - T-1802-1 shows the idle release closes the engine after two build failures.
  - TT8a passes on the fix.
  - T-1802-3's second call in the same mode proceeds, so the mutex is released on rejection.
- **Leaks:** after the fix, a chunk error leaves no open engine or cap; T-1802-3 and T-1802-6 assert the engine is closed. A build failure leaves no engine. RK-3 is bounded as stated.
- **Reproducer classification:** confirmed by execution. T-1802-1, -2, -3, -4 and -6 are regression reproducers: each fails on base on the intended assertion and passes with the fix. T-1802-5 is a compatibility guard; it passes on base and on the fix.
- **Mutants:** each listed mutant is killed by the named tests, plus the extra kills listed in Evidence.

## Simpler path (advisory, MC-777)
None found. The fix deletes one line and adds one helper call. Three alternatives remove no more failure classes, and each costs more:
- A try/finally around the whole build would also cover RK-3, but reindents about 1,100 lines.
- Committing right after `createEngine` would bring back the half-run engine.
- A separate "failed" record would be option B, which the maintainer rejected.

## Evidence (executed)

**Snapshot:**
- `git archive ce59f1d97` of `src`, `public`, `patches`, `vitest.config.ts`, `vitest.setup.ts`, `tsconfig*.json`, `package.json` and `vite.config.ts`, extracted to `C:/Users/yor42/AppData/Local/Temp/risu-1802/g1r1/base`. `node_modules` is a junction to `C:\Projects\RisuAI\node_modules`.
- The scratch `scriptings.ts` is byte-identical to the worktree's: Get-FileHash equal, True. The worktree status was unchanged before and after: only `?? Agents/mc/1802.md` and `?? Agents/stages/1802/` are untracked.

**Runtime:**
- vitest 4.1.12 and wasmoon 1.16.0 (resolved), node environment, Windows 11.
- Command per variant: `node node_modules/vitest/vitest.mjs run` with the 9 files below.

**Tests:**
- I wrote the 6 plan tests as specified. The engineCache ones are in a new scratch file, `r1802.engineCache.test.ts`, with the same rig plus the `failCreateNext` knob. The timeCap ones are appended to the scratch copy of `scriptings.timeCap.test.ts`.
- Files run:
  - `r1802.engineCache`, `scriptings.timeCap`, `scriptings.engineCache`, `scriptings.accessIds`, `scriptings`, `scriptings.untrustedFetch`;
  - `tests/scriptings.luaMemory`, `tests/scriptings.chatReaders`, `tests/scriptRunAbandon`.

**Variant results** (216 tests per run):

| variant | failures besides the environment failures below |
|---|---|
| base (`ce59f1d97`) | T-1802-1 (third call `res` undefined, expected 1), T-1802-2 (`res` undefined), T-1802-6 (A2 at index 1 closed), T-1802-3 (engine 0 open after call 1), T-1802-4 (`'base+half+Y'`) |
| fix (delete `:296`; `forgetLuaState(modeRecord, code)` before `throw error`) | none |
| MU-1 (early commit restored) | T-1802-1, T-1802-2 |
| MU-2 (no forget) | T-1802-3, T-1802-6 (T-1802-4 passes, see F-1) |
| MU-3 (`closeEngineState`, state kept) | T-1802-6 |
| MU-4 (`!chunkCap?.tripped` only) | T-C3, T-C3b |
| MU-5 (catch resolves `res` undefined) | T-B9, T-1802-3, T-1802-4, T-1802-6, TT8a |
| MU-6 | not run: a forget after the rethrow is unreachable, identical to MU-2 |
| MU-7 (always rebuild) | T-1802-5, T-B10, T4.1-T4.3, T4.6, T4.9, T4.10, T4.12b, T4.13, TT4, TT5a, 5 tests in `scriptings.test.ts` |
| EQ1 (forget before the trip check) | none |
| EQ2 (commit just before the chunk) | none |

**Environment failures** (not attributable to #1802):
- `scriptings.luaMemory` "a build without it passes" fails in every variant, base included, because the scratch archive omits `util/checkReleaseDist.mjs`.
- `scriptings.chatReaders` "every reader ... swept hash seed" failed with 'trigger script stopped: ran too long' in the base, MU-1, MU-2 and MU-7 runs and passed in the others. Run time varies under transform load, so I read it as time-cap load flakiness; it is not caused by any variant.

**Not run:** `pnpm check`. This is Gate 1 and there is no repository diff.

## Open items
None blocking. For the implementing session:
- apply F-1 to F-4 to the plan text and the code comment;
- the reproducers can be taken from the scratch files below, but they must be re-demonstrated in the session's own checkout.

## Artifacts (scratch only, outside the repository)
All paths are under `C:/Users/yor42/AppData/Local/Temp/risu-1802/g1r1/`:
- `base.tar`, and its extract `base/`, which has the `node_modules` junction, the scratch test `base/src/ts/process/r1802.engineCache.test.ts` and the appended scratch `base/src/ts/process/scriptings.timeCap.test.ts`;
- `timecap-tail.ts`, `run-variants.ps1`;
- `scriptings.{base,fix,MU1,MU2,MU3,MU4,MU5,MU7,EQ1,EQ2}.ts`;
- `run-*.txt`, `variants-summary.txt`.

The scratch `scriptings.ts` was restored to base after the runs.
