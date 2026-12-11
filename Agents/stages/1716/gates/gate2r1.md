[EDITORIAL]

# #1716 TL-2 Gate 2 round 1 (opus-reviewer, fresh): verdict

## Summary
- Snapshot reviewed: branch `claude/1716`, HEAD `789aa59ea` over `origin/main` `3baa7eb9f`; worktree `C:\Projects\RisuAI\.claude\worktrees\1716` clean (`git status --short` empty, 0 entries). Code diff: `git diff origin/main...HEAD -- src` (6 files). wasmoon 1.16.0 (`node_modules/wasmoon/package.json`), Node v24.19.0, vitest from the main checkout's `node_modules` via junction.
- Changed contract: the trigger-Lua engine lifecycle. I found no SUBSTANTIVE defect. The counter gate, the synchronous release, the single-flight build and the identity-checked globals restore match plan v5 and hold against every failure scenario in the brief that I could reach by source reading or execution.
- Red on base re-executed on my own snapshot: 12 TL-2 tests fail on base on the intended defect; TT5a and TT5b pass on base, as the plan designs them (mutant killers against MT5).
- Mutants re-executed: all plan mutants named in the brief are killed (MT1-MT7, MT9-MT12d, MT13 at the plan's placement, MT14a-c, MT-I3). Three of my own mutants survive: two are equivalent or nearly so, and one (counter driven below zero) is a test gap on code that is correct by construction (E2).
- Three EDITORIAL findings, none blocking. Pending and not part of this gate: the Note 9 rows DR1..DR3 that MC-10692/MC-10695 require before merge.
- No repository writes, no git index operation. Scratch only under `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g2r1\`.

## Findings

### E1 (EDITORIAL; plan-level: no; follow-up: known-limitation, one-line comment fix optional)
`src/ts/process/scriptings.engineCache.test.ts`, the comment above `factoryControl`: "`failNext` makes the next construction throw before any glue runs, as a wasm load failure does." That is not how wasmoon 1.16.0 fails to load wasm. `LuaFactory`'s constructor only assigns `this.luaWasmPromise = LuaWasm.initialize(...)` (`node_modules/wasmoon/dist/index.js:1664-1675`), and `initialize` is an `async` function (`:1395-1407`). So the constructor never throws on a load failure; a real failure rejects `getLuaModule()`, which is the helper's `settle` branch, after the browser glue has already defined its accessors. TT8c still tests what it is meant to (any throw out of `ensureLuaFactory` leaves the counter balanced; MT14c is killed only by TT8c, executed). The settle-rejection restore is covered at helper level by G3e. Suggested wording: "makes the next construction throw, so the factory build fails before any glue runs."

### E2 (EDITORIAL; plan-level: no; follow-up: known-limitation)
The "at most once" half of I-T2b ("every exit path of a counted call decrements exactly once") has no test. My mutant MNEG (the abort early return inside the mutex also decrements, which drives the counter to -1) SURVIVES all TL-2 tests (executed, 25 passed). With a negative counter, the next call raises it only to 0, so a countdown could close that call's engine while it is in flight. That is the MT2 failure, reached by a different route. The current code cannot do this, by construction (source):
- `luaCallsInFlight++` is the statement right before `try {`, with nothing between them;
- the only decrement is `noteLuaCallExit()` in that `try`'s `finally`;
- both sit under `if(type === 'lua')`, and `type` is a `const`.

So this is not a defect today. It is a guard for later edits. Optional hardening: in TT8b, after the aborted call, start a held call (TT2's `simpleLLM` hold), advance `IDLE + 1`, and assert that the held call's engine is still open. Related and lower: MMETER (the meter's `release()` bypasses the counter gate) also survives, because TT7's only release during a call meets `luaFactory` unset and declines through `!luaFactory`. The meter is MEASURE-only and simply delegates to `releaseIdleLua`.

### E3 (EDITORIAL; plan-level: no; follow-up: known-limitation, records only)
The implementer's evidence (`impl\result.md`) describes a different snapshot from the one under review:
- base `4eaae6901`;
- "the body is reindented by 4 spaces";
- "`git diff --stat -w`: 4 files, 440 insertions".

HEAD `789aa59ea` has no reindent, is rebased over #1818, and its plain diff equals its `-w` diff (brief). Its red-on-base and mutant results were taken on that earlier snapshot. My re-runs below are on HEAD's exact tree (`git archive HEAD`) and supersede them. The PR body and stage handoff should cite the HEAD snapshot, not the reindent description.

## Failure scenarios checked (source reading = R, execution = X)
- Release while a call is in flight, queued on a mutex, or entering a new mode: the counter rises synchronously before the first `await` of `runScripted` (`scriptings.ts:239-244`). `releaseIdleLua` returns at once when `luaCallsInFlight > 0` (`:1623-1626`). R; X: TT2, TT5a and TT5b kill MT2/MT5, and TT5c kills MT6.
- Counter left above zero:
  - every path out of the Lua path passes the outer `finally` (`:1573-1577`): the failed build at `await ensureLuaFactory()` (`:243-245`), the abort return (`:250-252`), the rethrown chunk error (`:1373-1374`), the tripped-chunk return (`:1380`), the post-ID abort return (`:1395-1397`) and the normal return;
  - #1818's additions all sit inside the `try` (`git show ab7af4e96`: `measureSink` only inside the mutex callback, and in `runLuaEditTrigger` around its `runScripted` call);
  - R; X: TT8a-c kill MT14a/b/c.
- Counter driven below zero: not reachable (E2). R; X: MNEG survives (test gap only).
- Release racing a factory build: a build happens only inside a counted call (`ensureLuaFactory` has one caller, `:244`; grep), so a release during a build declines. `releaseIdleLua` never writes `luaFactoryPromise`, and `ensureLuaFactory` is unchanged. R; X: TT7 kills MT13 at the plan's placement, before the gate (MT13b, executed). My first MT13 put the clear after the gate and SURVIVED. That placement is EQUIVALENT: a proceeding release requires `luaFactory` set at counter 0, and `luaFactoryPromise` is cleared in the building caller's `finally` while that caller is still counted (`:1655-1660`).
- Globals cleanup:
  - restore touches only recorded keys whose getter is still the recorded one (`luaWasmGlobals.ts` `restoreAccessors`);
  - the browser branch uses the synchronous set, the node branch the post-build diff;
  - a failing construct or settle restores and rethrows.
  - R; X: G1, G3a-e and TT1g kill MT7, MT9, MT10, MT11, MT12, MT12b, MT12c and MT12d.
  - Not executed by me: the browser synchronous-define branch inside a real WebView. I rely on Gate 1 r2's `window.mjs`, the advisor's P13 (diagnostic) and DR1's `hasNtop()` reads.
  - wasmoon `dist/index.js` shows a single `await` in the glue body (`:1252`, `await import('module')`) and the unconditional `Va("buffer"/"asm")` defines (`:1274`). That is consistent with E3 of the plan.
  - The MCP script sandbox builds its factory in a Worker (`scriptHost.ts:78`, `script.worker.ts:11`), so it does not share this `globalThis`.
- Lua-visible change or added await (MC-175):
  - inside the `try`, the body is byte-identical apart from the wrapper lines, and `return await modeRecord.mutex.runExclusive(...)` is unchanged;
  - `noteLuaCallExit` is synchronous (`clearTimeout`/`setTimeout` only);
  - `luaCodeWrapper` and `declareAPI` are untouched;
  - the only Lua-visible change is the accepted globals reset (MC-10691). R.
- MEASURE meter leak into a normal build: the meter is still installed only under `if(MEASURE)`, and `moduleRef` is a member of the same object; the release-dist guard tests pass (X, in the luaMemory runs). `releaseIdleLua` itself ships in normal builds by design.
- Retainers beyond the getters: the module is reachable in node only through the accessors (G2 passes on HEAD and fails on base, X). The plan's R2 (script-built continuations) and R9 (`json.lua` mount throw) remain accepted limitations; neither is changed by the code.

## Plan deviations (each ruled)
- No 1,300-line reindent; the body keeps its indentation inside the new `try/finally`. ACCEPTABLE: semantics identical, diff smaller for upstream merges; comments do not claim otherwise.
- TT7's Q runs in mode `start`, not `other`. ACCEPTABLE: the defect under test (a second factory when the release clears `luaFactoryPromise`) does not depend on the mode; base fails with `expected 2 to be 1` (X). The new-mode case is TT5b's.
- TT5a/b pass on base. ACCEPTABLE: the plan names them as MT5 killers, and MT5 is killed by both (X).
- G2 asserts booleans and G1/G2 assert `released` last. ACCEPTABLE: the base failure now reports the intended defect (`the module is still reachable`, `buffer survived the release`, X).

## Comments and names
- New comments state invariants and consequences.
- No repository line numbers, no investigation history.
- Test names match what they assert.
- One inaccurate comment (E1).

## Evidence (all on scratch copies; commands run from the copy root with `node node_modules/vitest/vitest.mjs run ...`)
Snapshots:
- `tree` = `git -C <worktree> archive HEAD src public/lua patches vitest.config.ts vitest.setup.ts package.json tsconfig.json tsconfig.node.json util/checkReleaseDist.mjs`, extracted, with a node_modules junction to `C:\Projects\RisuAI\node_modules`;
- `main` = the same paths from `origin/main` `3baa7eb9f`;
- `mut` = a second HEAD copy.

1. HEAD, the four test files (`luaWasmGlobals`, `engineCache`, `luaMemory`, `chatReaders`): 114 passed, 1 failed (`head-run1.log`). The failure is the existing "golden parity ... every swept hash seed", which hits "trigger script stopped: ran too long" (the 5 s cap) on the long-body case.
   - Pre-existing flake, not this PR. With `-t 'golden parity'`, alternating HEAD, main, HEAD, main gave FAIL, FAIL, PASS, PASS (`gp-*.log`). A full chatReaders file run on main passed (`main-run1.log`). HEAD failed it twice in a row (`head-run2.log`), then passed.
   - Load-dependent on this host; the TL-2 tests do not run before it in that file.
2. HEAD, `-t 'TL-2|G3|meter'` over the four files: 25 passed, 0 failed (mutant run `NONE`, `mutants.txt`).
3. Base red (`main` copy with HEAD's test files and helper copied in, `scriptings.ts` from main), `-t TL-2`: 12 failed, 2 passed (`base-red.log`).
   - Failing, all on the missing release: TT1 (`isClosed` false), TT1g (`buffer` getter kept), TT2 (precondition: no countdown), TT4, TT5c (`res` 2, not 1: no reset), TT8a-c (engine open), TT3 (`engine:create` 0: no rebuild, so not evidence on base, as designed), G1 (`buffer survived the release`), G2 (`the module is still reachable`), TT7 (`expected 2 to be 1`).
   - Passing: TT5a, TT5b.
4. Mutants (`mutate.mjs`, `mutate2.mjs`, `run-mutants.ps1`; each applied to `mut` from the pristine `tree` copy; results in `mutants.txt` and `mut-<id>.log`). Every plan mutant is KILLED:

| mutant | killed by |
|---|---|
| MT1 | TT1, TT1g, TT2, TT4, TT5c, TT8a-c, TT3 |
| MT2 | TT2, TT5a, TT5b |
| MT3 | TT2, TT4 |
| MT4 | TT1, TT5c, TT8a-c, the meter test, G1, G2, TT7 |
| MT5 | TT5a, TT5b, TT8c |
| MT6, as a deferred close after the gate | TT5c, TT1 and 8 others |
| MT7 | G1, G2, TT1g |
| MT9, deleting every configurable accessor | 17 tests |
| MT10 | G3b, TT1g |
| MT11 | G3c |
| MT12 | G3a, G3b, G3d1, G3e |
| MT12b | G3e |
| MT12c | G3d1 |
| MT12d | G3d2, G1, G2, TT1g |
| MT13b (clear before the gate) | TT7 |
| MT14a | TT8a, TT8c |
| MT14b | TT8a, TT8b, TT8c |
| MT14c | TT8c |
| MT-I3 | 16 tests, TT3 included |

   - KILLED (own): MREC, where `luaFactoryGlobals` is never stored (G1, G2, TT1g).
   - SURVIVED:
     - MT13 with the clear after the gate (EQUIVALENT, see above);
     - MNEG (E2);
     - MMETER (E2);
     - MKEEP, where the release closes the states but leaves them in the map. Functionally equivalent: closed states have `code` and `engine` unset, so the next call recreates them, and a state object does not hold the module.
   - After the runs, `mut` was restored with `node mutate.mjs NONE`. The worktree was never touched.
5. `svelte-check --tsconfig ./tsconfig.json` in the worktree (NODE_OPTIONS 8 GB; read-only tool): see "pnpm check" below.

## pnpm check
EXECUTED: `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json` in the worktree with `NODE_OPTIONS=--max-old-space-size=8192`, exit 0, `COMPLETED 11284 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`. The warnings are all in files this PR does not touch: `state_referenced_locally` in test harness and fixture Svelte files, plus tsconfig "Cannot write file" notices. Log: `check.log`. Afterwards `git -C <worktree> status --short` was empty.

## Open items
- Required before merge, outside this gate: Note 9 rows DR1..DR3 on a MEASURE build (MC-10692, MC-10695). The browser and WebView synchronous-define window is evidenced there and by Gate 1's diagnostics, not by any unit test (plan D5).
- The PR body carries R1, R2, R9 and D2 as known limitations per the plan, plus E2 if it is not hardened.

## Artifacts (all under C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g2r1\)
- Snapshots: `head.tar`, `main.tar`, `tree\`, `main\`, `mut\`.
- Scripts: `mutate.mjs`, `mutate2.mjs`, `run-mutants.ps1`.
- Logs and results:
  - `head-run1.log`, `head-run2.log`, `main-run1.log`, `gp-tree.log` and `gp-main.log` (these two keep only the last of their two runs), `base-red.log`;
  - `mutants.txt`, `mut-*.log`;
  - `check.log`.
- Report: `verdict.md`.
- The junctions `tree\node_modules`, `main\node_modules` and `mut\node_modules` point at `C:\Projects\RisuAI\node_modules`. Remove each junction link alone (not recursively) when cleaning up.
