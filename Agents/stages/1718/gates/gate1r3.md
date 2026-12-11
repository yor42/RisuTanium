[APPROVE]

# #1718 Gate 1 round 3: plan-v4 (5 s trigger-Lua cap, app-owned count hook, app-owned chunk loop)

## Summary
- Plan reviewed: `C:/Users/yor42/AppData/Local/Temp/risu-1718/plan-v4.md`, including its "Mechanism reconsidered" section.
- Checked against:
  - worktree 1718 at HEAD 7e0535e2352c20e30f0c851682849f60023b5191 (clean except the untracked `Agents/mc/1718.md`);
  - `src/ts/process/scriptings.ts` (S);
  - wasmoon 1.16.0 `node_modules/wasmoon/dist/index.js` (W; the worktree `node_modules` resolves to the main checkout's);
  - node v24.19.0 on the Windows desktop.
- The changed contract is trigger-Lua containment (security boundary). The round-2 blocker N1 (a use-after-free when the chunk resumes on a closed engine) is fixed by option (ii): `runLuaChunk` checks `isClosed()` and `stopped()` before every later resume, and its `finally` skips the anchor removal on a closed global.
  - I re-ran all 9 of the designer's `d4-loop.cjs` cases. The results match the plan's Premises; for the trap text, see Evidence.
  - I also ran 6 interleavings of my own (`g1r3-probe.cjs`): a same-drain settle, a plain `coroutine.yield()`, an `await` inside `pcall`, a self-runaway after an await, two engines with both loops suspended, and an `async()` step started by the chunk. None resumed a closed state, removed an anchor on a closed global, trapped, or raised an app-caused unhandled rejection.
- This fix opens no new hole that I could find:
  - The survey of Lua entries that can outlive a run is correct for W 1.16.0 and S. Its only `lua_resume`, `lua_pcallk` and `lua_callk` sites are W:120, W:184, W:199 and W:757.
  - I-13 holds: every close comes after an await or under a mode mutex.
  - The mode mutex is released on every trip path.
- E1, E2 and E3 are folded in as asked.
- No SUBSTANTIVE finding. Six non-blocking amendments follow (EDITORIAL or known-limitation), to carry into the coder brief and the PR text.
- No unsettled product question remains: MC-10440..10449 cover the behaviour. Rung 0 (`Agents/stages/1651/PLAN.md:239`, the chunk is covered) is met.

## Findings

### A-1 EDITORIAL: give U-12 a Lua-only same-drain twin
- Follow-up class: fix-in-this-PR (test design).
- U-12 flips `stopped` from a JS call. The window it guards is also reachable in ordinary Lua ordering. MEASURED, `g1r3-probe.cjs sameDrain`, chunk:
  ```lua
  local p = Promise.resolve(1)
  Promise.resolve(1):next(RW):catch(function() end)
  local v = p:await()
  marker('after')
  ```
  - With the `stopped()` check: `marks []`, the loop rejects with the stop.
  - With the `nostopped` mutant: the loop resumes the tripped chunk (`resumeWhileTripped 1`), `marker('after')` runs, and the inner loop *resolves*. Only `settleLuaCall` still reports the trip.
- Add this fixture beside U-12 (or in place of its JS flag) so the "no `stopped()` check" mutant is killed by Lua-visible behaviour.

### A-2 EDITORIAL: T-17 counters count before they delegate, and assert no trap text
- Follow-up class: fix-in-this-PR (test design).
- Under the mutants, a closed-state `resume` or `remove` can throw a wasm trap out of the delegate. The `RecordingLuaFactory` wrappers must increment their counter *before* calling the original. Otherwise the counter misses exactly the calls that trap.
- The trap text depends on heap layout:
  - in my re-run, `mut-doString` gave `memory access out of bounds`;
  - the plan records `null function or function signature mismatch`.
- Assert the counters and the run outcome, never a trap text (the plan's T-17 already does this; keep it that way).

### A-3 EDITORIAL: restore detail that the v3-to-v4 trim dropped
- Follow-up class: fix-in-this-PR (plan text / coder brief).
- `disarm` clears the slot only while it still holds that listener (v3 Stage 1).
- The discard never clears the run fields, listed by name: `stopSending`, `chat`, `subject`, `char`, `setVar`, `getVar` (v3 Stage 2). v4 says only "never the run fields".
- T-10's "no unhandled rejection" assertion (v3 table) is gone from v4's row. Restore it: it is cheap and guards the pre-handled `tripSignal` mutant from a second side.

### A-4 EDITORIAL (known-limitation): a stray trip in an `async()` step started by the chunk gives a script-built unhandled rejection
- Follow-up class: known-limitation (one PR-text line beside A12).
- MEASURED, `g1r3-probe.cjs chunkAsync`. The chunk runs `local f = async(function() later():await() <RW> end) f()`, discarding `f()`'s promise.
  - The chunk and the handler finish normally (`handler ok`, not tripped).
  - The step trips 200 ms later on the idle engine. It sets the latch only: the engine is not closed from the hook (I-13).
  - The `Promise.create` promise that the script discarded rejects unhandled (`unhandled 1`).
  - The next-run discard then closes cleanly: no trap, the second engine reads 8893.
- This is the script-built class of MC-10447/MC-10449 under A12, not an app-caused rejection. Name it in the A12 line of the PR text.

### A-5 EDITORIAL: the chunk loop drops wasmoon's return-value conversion; say so beside I-7
- Follow-up class: fix-in-this-PR (plan/PR wording).
- `callByteCode` (W:1229-1231) moves results onto the main state and converts them there (tables through `readTableKeys`, W:1113-1130). The conversion is unprotected and unhooked.
- `runLuaChunk` skips it. S ignores the value (S:1334), so no Lua-visible behaviour changes.
- One JS-side difference exists: a chunk that `return`s a value whose conversion threw, hung or aborted (F4 iii) no longer does. That is an improvement.
- I-7 says "chunk error texts unchanged". Add "the chunk's return value is no longer converted (JS-side only)" so the claim is exact.

### A-6 EDITORIAL: one leak to name precisely in Risks
- Follow-up class: known-limitation.
- When a chunk trips with a never-settling await (T-17b), the suspended `runLuaChunk` closure is retained:
  - the JS wrappers of the closed engine;
  - the `:await` continuance table slot (W:866-870), which the plan already names;
  - after the MEASURE `release`, the factory's module through `thread.lua`.
- It is bounded per tripped call and is pathological under MC-10444 retry. It does no wasm work. One line.

## Previous-round dispositions and rebuttals
plan-v4 makes no rebuttals; each round-2 item is marked ADDRESSED. Ruling on each:

| r2 item | ruling | check |
|---|---|---|
| N1 chunk use-after-free | ACCEPTED (fixed by option (ii)) | `runLuaChunk` checks `thread.isClosed()` (W:342-345: a child of `global`, so closed by `Global.close`, W:438-443, which sets `closed` before `lua_close`) and `stopped()` before each later resume, and skips `global.remove` on a closed global. Re-run `ii-resolve`/`ii-reject`/`ii-never`: settle rejected (stop) at 306 ms; engine closed at once; the loop later rejects (stop); 0 resumes and 0 removes after close; e2 8893; 0 unhandled. Mutants re-run: `mut-nocheck` trap with counter 1; `mut-doString` trap; `mut-remove` counter 1. My `twoEngines`: the tripped e1 loop wakes while e2's own loop is suspended; e2 resolves with the correct value (13898), e2 `globalTop 0`, e1 untouched |
| N1 points 2-5 (I-12, T-17, mutants, window, Risks) | ACCEPTED | I-12 and I-13 stated. The post-stop chunk window is closed (`stopped` 0 markers; my `sameDrain`/`plainYield`/`pcallAwait`: `marks []`). The option-(i) mutant is killed by T-17b. The continuance slot is in Risks |
| Brief: same class elsewhere (survey) | ACCEPTED | W grep: `lua_resume` only in `Thread.resume` (W:120), reached from `Thread.run` (W:150/171) only through `callByteCode`/`doString`; `lua_pcallk` in `runSync` (W:184, unused by S) and `jsFunc` (W:757, behind the W:737 closed check); `lua_callk` in `Thread.call` (W:199, unused). Grep of S over `src`: `doString` only at S:1334; no `runSync`/`doStringSync`/`global.call`; no `setImmediate` polyfill. FinalizationRegistry unref is guarded (W:630). `asyncStep` re-run: one warn, e2 8893, 0 unhandled |
| E1 OQ-1 / MC-10449 | ACCEPTED | STATUS `PLAN READY`; Requirements cite MC-10449; Open items have no product question |
| E2 `return false` then a sibling trip | ACCEPTED | stated in I-10 as `{ stopSending: true, res: undefined }` under MC-10448; REASONED, not executed (unchanged) |
| E3 run-local `cap` | ACCEPTED | Stage 2 captures it after install (chunk) and at handler entry; the catch, the trip branch and `disarm` use only the local |
| r1 F1-F5, amendments 1-3 | carried (ACCEPTED in r2) | the v4 text still carries each; the trim lost only the A-3 details |

## Verified sound (no finding)
- **Mutex release on every trip path.**
  - Chunk trip: `settleLuaCall` rejects, the catch discards, and the run returns before any id exists. The abort listener is not attached yet.
  - Handler trip: the trip branch, then `finally`.
  - Neither path awaits the suspended loop.
- **No close while a wasm frame is live.**
  - The latch and the tripSignal rejection happen inside the hook.
  - The discard runs only in an `await` continuation of `runScripted` (a microtask after the stack has unwound) or under a mode mutex: the S:255 close, LRU eviction S:1635-1644, MEASURE `release` S:1576-1591.
  - `onTrip` is posted by `queueMicrotask` plus `detach`.
- **Every rejection the app creates is observed.**
  - `Promise.race` subscribes to the loop's promise when it is created, so the loop's late rejection after a lost race is handled.
  - wasmoon's `awaitPromise` (W:859-865) never rejects.
  - `tripSignal` is pre-handled.
  - The only unhandled rejections seen were script-built (A-4).
- **Synchronous sibling trip during a chunk resume.** Example: `Promise.create(RW)` run synchronously by the chunk.
  - The callThread raises inside `lua_pcallk`.
  - The chunk thread raises at its own next firing, inside `lua_resume`, which is protected. No PANIC path.
  - Reactions queued after the latch run at most about 1000 ungated instructions each, with no id, before the discard; after it, W:737 stops them.
- **Engine reuse after a trip.** The run-entry discard clears `code` while the state stays under its code key, so the next same-code run rebuilds. An `armRun` immediate call is reachable only after a rebuild with a stray trip between the chunk settle and the handler entry, and it revokes correctly there.
- **Scenario (a): legitimate heavy scripts.**
  - The loop's await is at least one microtask, and the epoch bump was queued at the stretch's first firing, so the stretches stay separate across chunk awaits (unchanged from r1).
  - `stopped()` is true only when tripped.
  - Parity re-run: 7/7 SAME (texts and globals). The only difference is the global-stack depth when a table is returned: 1 under `doString`, 0 under the loop.
- **Placement and the existing scans.** The `mcp/script` folder-scan bans (`loadString(`, `doString`, `.close(`) cover only that folder. `luaTimeCap.ts` lives in `src/ts/process/`.
- **Test harness.** `hasher` is a `vi.fn()` in the `scriptings.engineCache.test.ts` mocks (line 9-10), so T-17's delayed or never-settling `hash` is feasible. The fixture's top-level `p:await()` runs on a non-main thread, so wasmoon's main-thread refusal (W:855) does not apply.

## Simpler path (advisory, MC-777)
- None found beyond v4.
  - The remaining complexity comes from wasmoon's structure: per-state hook counts, one fresh callThread per JS-to-Lua call, and a single resume loop with no closed check.
  - `runLuaChunk` is the smallest change that owns the one unguarded entry.
- I agree with the "Mechanism reconsidered" rulings:
  - R-1 (latch and drain) trades the trap for an engine leaked per never-settling chunk, plus a post-stop window.
  - R-2 (one app-owned entry for all Lua) cannot remove `jsFunc`, which `async()` steps and promise reactions need.
  - R-3 (worker offload) removes the class by construction but stays out of scope (MC-10446, #1651).
- No reason to revisit the count-hook mechanism.

## Questions (not rejects)
None.

## Evidence
Execution versus reasoning: the probes below were executed. Everything else is source reading. None of these are repository tests: the plan's T-/U- tests are DESIGNED, not run, and no diff exists, so `pnpm check` was not run. Runtime: node v24.19.0 on the desktop; wasmoon 1.16.0 from `C:/Projects/RisuAI/node_modules`, version checked in `package.json`; a real clock; a 300 ms budget unless noted.

| artifact | command | result |
|---|---|---|
| `d4-loop.cjs` (designer's), 9 cases | `node d4-loop.cjs <ii-resolve, ii-reject, ii-never, mut-nocheck, mut-doString, mut-remove, parity, stopped, asyncStep>` | Matches the plan's Premises. One difference: `mut-doString` gave `memory access out of bounds` (the plan records `null function ...`); both are traps in `lua_resume` |
| `g1r3-probe.cjs` (mine; the v4 loop with `setImmediate` kept, plan hook and settle, immediate discard) | `node g1r3-probe.cjs <sameDrain, plainYield, pcallAwait, selfAfter, twoEngines, chunkAsync>` | All with the check: `marks []` (or `["before"]` for the self-runaway after an await, which trips at about 414 ms); 0 resumes and 0 removes after close; e2 8893; 0 unhandled, except `chunkAsync` with 1 script-built (A-4) |
| `g1r3-probe.cjs ... nostopped` | `sameDrain, plainYield, pcallAwait` | `sameDrain`: `resumeWhileTripped 1`, `marks ["after"]`, inner resolved (A-1). The other two: no difference, because there the discard closes the engine before the loop wakes |

Source read:
- S: S:160-279, S:474-482, S:691-748 (grep), S:1290-1503, S:1505-1669, S:1805-1969.
- W:80-349, W:425-450, W:600-899, W:1186-1239, and the grep sites listed in the survey row.
- Also: `scriptings.engineCache.test.ts` mocks (grep); `mcp/script/tests/scriptFolderScan.test.ts:53-74`; `Agents/mc/1718.md` (MC-10440..10449); `Agents/stages/1651/PLAN.md:232-243`; `gate1r1.md`, `gate1r2.md`; plan v3 versus v4 (line diff).

Not executed:
- the repository tests;
- the Note 9 rows D-1 and D-2 (owed to a lane A batch, MC-10443);
- Android WebView wasm behaviour (expected alike, INFERRED).

## Artifacts (scratch only, no repository writes)
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r3-probe.cjs` (written, then edited once by me: a CRLF-tolerant regex for the `async` extraction).
- This report: `C:/Users/yor42/AppData/Local/Temp/risu-1718/gate1r3.md`.
