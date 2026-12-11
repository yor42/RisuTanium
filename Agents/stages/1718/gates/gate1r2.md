[REJECT]

# #1718 Gate 1 round 2: plan-v3 (5 s trigger-Lua cap, app-owned count hook)

## Summary
- Reviewed `C:/Users/yor42/AppData/Local/Temp/risu-1718/plan-v3.md` against these inputs:
  - worktree 1718 at HEAD 7e0535e2352c20e30f0c851682849f60023b5191 (clean except untracked `Agents/mc/1718.md`);
  - `src/ts/process/scriptings.ts` (S);
  - `node_modules/wasmoon/dist/index.js` 1.16.0 (W);
  - node v24.19.0 on the Windows desktop.
- The round-1 findings are all addressed:
  - F1 and F2 are fixed in the design, and I re-ran probe6 with the same results as the designer.
  - F3 to F5 and amendments 1 to 3 are folded in.
  - The F2 fix (a synchronous revoke at the latch) opens no hole that I could find. Every write, dialog, LLM and network API is gated on the three id sets that `revokeAccess` clears.
- One new SUBSTANTIVE finding (N1). The v3 race on the chunk path lets the discard close an engine while its `doString` is still suspended in an await.
  - When the awaited promise settles, wasmoon's `Thread.run` calls `lua_resume` on the freed `lua_State`, in the wasm heap that every engine shares.
  - MEASURED: `RuntimeError: memory access out of bounds` or `null function or function signature mismatch`, raised inside `lua_resume`. The race swallows it silently.
  - The base never closes an engine with a call in flight (S:180-181), so the plan introduces this.
  - The fix is small and local to the chunk path. The mechanism stands.
- Three EDITORIAL findings: OQ-1 is now settled by MC-10449; the ordering of `return false` against a later sibling trip; and the trip branch should use a run-local `cap`.
- No unsettled product question remains: MC-10449 closes OQ-1.

## Findings

### N1 SUBSTANTIVE: a chunk trip that wins the race closes the engine under a suspended `doString`, so a later resume runs `lua_resume` on freed wasm memory
- Follow-up class: blocks-merge (security/containment: a use-after-free in the wasm heap every engine shares, introduced by this change). The fix is small, in the touched chunk path.
- Changed contract: trigger-Lua containment. The base invariant (S:180-181, "engines close only under [the mode mutex], so an engine is never closed while a call on it is in flight") is broken without being stated.
- Mechanism:
  1. Plan Stage 2 "Chunk" runs `await settleLuaCall(cap, () => engine.doString(...))`. On a trip it discards, which runs `global.close()` and `cap.dispose()` at once.
  2. `doString` → `callByteCode` → `Thread.run` (W:144-181, W:1223-1237) is wasmoon's own resume loop. After `await lastValue` (W:162) it calls `this.resume(0)` (W:171 → W:116-129 `lua_resume`) with no `isClosed()` check. Its `finally` then calls `this.global.remove(...)` (W:1236).
  3. The closed-engine guard the plan cites (W:737-739, "stray steps after a discard run no Lua") exists only in `FunctionTypeExtension`'s `jsFunc`, not in `Thread.run`. The premise holds for handlers and `async()` steps, not for the chunk.
  4. The race wins for the chunk only when the chunk is suspended: a synchronous chunk runaway makes `doString` reject on its own.
  5. So the trip that wins the race must come from another branch of the same engine while the chunk awaits. That branch can be a promise reaction the chunk queued. The awaited value can be anything that settles a task later. The chunk has no access id, but ungated async APIs exist: `getCharacterImageMain` (S:691), `getPersonaImageMain` (S:718) and `hash` (S:746), the first two through the wrapper's `:await()` (S:1840-1846).
- Failure scenario (chunk of a card):
  ```lua
  local img = getCharacterImageMain(id)        -- ungated, settles after async IO
  Promise.resolve(1):next(function() while true do end end):catch(function() end)
  img:await()
  ```
  1. The reaction trips. `tripSignal` wins the race, and the chunk branch discards and closes the engine. The mode mutex is released, and the next run builds a new engine in the same module heap.
  2. When the image read settles, `lua_resume` runs on the freed thread.
  3. The race already won, so the trap is invisible: a loud failure turned silent.
  4. The outcome depends on heap layout: a trap, possibly an emscripten stack pointer left un-restored, or reads and writes into whatever reuses that memory (a later engine, in any mode, of any character). Only the traps are MEASURED. Corruption is INFERRED, not demonstrated.
- Evidence: MEASURED, diagnostic, scratch (plan-v3 hook logic, a real 300 ms budget, `later()` standing in for an ungated async API that settles after 800 ms):
  - `g1r2-uaf.cjs` resolve, reject and never: the chunk settle is `rejected trigger script stopped ... ms 306`. The second engine still computes `8893`. 0 unhandled, so nothing surfaces.
  - `g1r2-uaf2.cjs` (also logs the `doString` promise's own outcome), resolve and reject: `doString finally rejected null function or function signature mismatch`, at the moment `later` settles.
  - `g1r2-uaf3.cjs` (stack trace, more allocation in the second engine): `RuntimeError: memory access out of bounds at wasm-function[483] ... at LuaWasm.lua_resume ... at Thread.resume (index.js:120)`.
  - `g1r2-uaf4.cjs` (the same without `cap.dispose()`): the same `memory access out of bounds` in `lua_resume`. The cause is the close, not the hook removal.
  - Fix candidate `g1r2-uaf-fix.cjs` (close and dispose deferred to the `doString` promise's own settle):
    - resolve: `doString finally resolved undefined`, then the close. The chunk ran its remaining instructions (under 1000, no id) and finished.
    - reject: `doString finally rejected later failed`, then the close.
    - Both: no RuntimeError, 0 unhandled, the second engine fine.
    - never: the engine is never closed (leaked).
- Required change (the designer picks the mechanism):
  1. Never `lua_close` an engine while its `doString` is unsettled. Either:
     - (i) on a chunk trip, detach the engine from the state at once (`engine`, `code`, `editListeners` and `cap` cleared, so the next run rebuilds and the mutex is released), but chain `global.close()` and then `cap.dispose()` onto the `doString` promise's own settle. Name the leak when that promise never settles: one engine per tripped call, repeated on retry under MC-10444. Or:
     - (ii) run the chunk through a small app-owned resume loop (`loadString` plus a thread, as W:144-181) that checks closed or tripped before each resume and never resumes after the discard. Then no leak.
     - The handler path needs no change: it runs only through `jsFunc`.
  2. Keep I-5 (`removeFunction` after `lua_close`, once) and A3 (the run resolves) under either option. State the amended invariant: "no wasmoon thread of an engine is resumed after its `lua_close`".
  3. Add a test with a classified base. For example, T-17: a chunk with a sibling `Promise.resolve(1):next(RW):catch(...)` while the chunk awaits a delayed ungated API (a mocked `getCharacterImageMain` asset read, or `hash`).
     - Base 7e0535e23: `res === 'ok'`, no toast. This is a regression reproducer for "sibling runaway during the chunk not stopped".
     - After the fix: `res` undefined, toast once.
     - Through the existing `RecordingLuaFactory` wrapper, capture the engine's `doString` promise and assert it never rejects with `/RuntimeError|memory access|null function|unreachable/`.
  4. Add the mutant "chunk discard closes immediately" (must fail T-17 on the captured rejection).
  5. Add the post-stop chunk window (up to about 1000 instructions of ungated code, MEASURED) and, under (i), the leak to Risks and the PR text.

### E1 EDITORIAL: OQ-1 is settled by MC-10449; the plan still lists it as open
- Follow-up class: fix-in-this-PR (plan text).
- `Agents/mc/1718.md` MC-10449 (maintainer, "Accept") rules that other branches of a stopped script lose access at once. It also accepts the generic error dialog from a branch with no error handling.
- That is OQ-1 option (A). Update the STATUS line, "Settled by MC-10440..10448" (to 10449) and Open items. PR text cites MC-10449 beside MC-10447.

### E2 EDITORIAL: a call that settles before a sibling trip, then a trip before the site resumes
- Follow-up class: known-limitation, or reorder in this PR.
- `settleLuaCall` reads `cap.tripped` in its `.then`, one microtask before the `await` in `runScripted` resumes.
- A sibling reaction can land between the two: a chain of `:next` three deep, queued in the same drain. The site then runs `if(res === false) stopSending = true` (S:1449-1450) before the trip branch discards and clears `res`.
- Result: `{ stopSending: true, res: undefined }`. That is consistent with MC-10448 (a decision the script made before the stop stays), but I-10 does not describe it.
- State it in I-10, or move the `res === false` line after the trip branch and accept the loss in that order (M-2). Either is acceptable. REASONED from microtask order, not executed.

### E3 EDITORIAL: read the trip from a run-local `cap`
- Follow-up class: fix-in-this-PR (implementation note).
- The discard clears `state.cap`. The handler's trip branch, `finally` `disarm` and the chunk catch should use a `cap` captured when the run or call starts, never `ScriptingEngineState.cap` read after a discard.
- The plan's text already writes `cap`. Make the local capture explicit in Stage 2.

## Round-1 dispositions and rebuttals
Round 1 contained no rebuttals. The v3 dispositions, checked against source and probes:

| r1 item | ruling | check |
|---|---|---|
| F1 swallowed trip | ACCEPTED | `settleLuaCall` reads `cap.tripped` on settle in both directions. T-15/b/c have base failures that are correct for the fixtures (REASONED from S:1449-1450 and S:2032). The mutants are named. probe6 v3 `cotripEdited`/`cotripFalse` rejected (re-run) |
| F2 post-latch window | ACCEPTED (option a) | Every gated API in S checks `ScriptingSafeIds`, `ScriptingEditDisplayIds` (for `setChatVar`/`setChatVarChanged`) or `ScriptingLowLevelIds` (`LLMMain` S:789, `axLLMMain` S:1164, `simpleLLM`, `similarity`, `request`, `generateImage`, `loadLoreBooksMain`). `revokeAccess` (S:1360-1364) clears all three. Ungated: `getChatVar`, chat readers, `getName`, `getGlobalVar`, `cbs` (var CBS only with `runVar`, `cbs.ts:918/934/950`), `logMain`, `hash`, image getters. The id sets are used only in S. probe6 re-run: v3 two-branch `late undefined`, v3q `late "1"` (the deferred-listener mutant is killed) |
| F3 T-3 console assertion | ACCEPTED | dropped; U-3 kills the main-state mutant |
| F4 uncovered classes | ACCEPTED | Risks plus the amended I-2 |
| F5 frozen-process time | ACCEPTED | Risks |
| Q-1 | ACCEPTED as not applicable | the window is closed for gated effects. The residual nil-raise is MC-10449 (E1) |
| Amendments 1-3 | ACCEPTED | W cites in Premises, T-8 margins, `afterEach(useRealTimers)` |

## Questions (not rejects)
None. Product behaviour is settled by MC-10440..10449. N1 is a memory-safety defect, not a product choice; the leak trade-off inside option (i) is a technical risk to state, not a maintainer question.

## Evidence
Execution vs reasoning: the probes below were executed. The rest is source reading.

| artifact | command | result |
|---|---|---|
| `probe6.cjs` (designer's), 15 runs | `node probe6.cjs <v2,v3,v3q> <twoBranch,twoBranchAsync,cotripEdited,cotripFalse,twoBranchNoCatch>` | Matches plan-v3 Premises exactly. v2: `late "1"`, `cotripEdited` resolved "EDITED", `cotripFalse` false. v3: all rejected with the stop, `late undefined`, `twoBranchNoCatch` 1 unhandled (nil index, MC-10449 class). v3q: `late "1"` |
| `g1r2-uaf.cjs` | `node g1r2-uaf.cjs <resolve,reject,never>` | the chunk settle is rejected at about 306 ms; silent, 0 unhandled |
| `g1r2-uaf2.cjs` | `node g1r2-uaf2.cjs <resolve,reject>` | `doString` rejects later with `null function or function signature mismatch` |
| `g1r2-uaf3.cjs` | `node g1r2-uaf3.cjs resolve` | `RuntimeError: memory access out of bounds ... lua_resume ... Thread.resume (index.js:120)` |
| `g1r2-uaf4.cjs` (no dispose) | `node g1r2-uaf4.cjs resolve` | the same RuntimeError in `lua_resume` |
| `g1r2-uaf-fix.cjs` (deferred close) | `node g1r2-uaf-fix.cjs <resolve,reject,never>` | no RuntimeError, 0 unhandled; never: engine leaked |

Runtime for all probes: node v24.19.0, wasmoon 1.16.0 from `C:/Projects/RisuAI/node_modules` (pnpm store path `wasmoon@1.16.0`), desktop, a real clock. These are diagnostic experiments, not repository tests. Android WebView was not run; its wasm traps are expected to behave alike (INFERRED).

Source read:
- S:180-349, 474-495, 560-595, 691-748, 784-791, 887-1015 (grep), 1159-1166, 1300-1503, 1510-1660, 1780-1966.
- Callers via grep: S:2021-2074 and `triggers.ts:1765`.
- `cbs.ts` `runVar` sites.
- W:82-97, 116-181, 300-350, 434-450, 625-642, 725-775, 1215-1238.
- The test mocks of `wasmoon`: grep over `src`. The `scriptings*` and `triggers.luaEngineCache` tests use real engines, so cap install is exercised. The `mcp/script` and Studio tests mock it but do not run `runScripted`'s cap path (REASONED).

Verified sound, no finding:
- The synchronous revoke inside the hook does only `Set.delete` with no reentry. A throw is caught.
- No gap exists in which an id is live while the listener is unarmed: arming follows the id with no await between, and `finally` disarms before it revokes.
- A stray trip during a later same-engine run revokes that run's id. That is the stated and accepted A12 class.
- Every rejection the plan creates is observed (`tripSignal` pre-handled, `Promise.race` subscribes to the call). The remaining unobserved ones are script-built (MC-10447/10449).
- T-8 mutant margins; the T-16/16b reaction order (S:1896-1924 `result:finally(step)` registered after the two `:next`).

Not executed: the repository tests (DESIGNED), `pnpm check` (no diff exists), Note 9 rows D-1/D-2 (owed to a lane A batch).

## Simpler path (advisory, MC-777)
- N1 comes from wasmoon's structure: `doString` owns a resume loop with no closed check, while `jsFunc` has one. The cap is the first app code that ends a run while that loop is suspended.
- The smallest removal of the class is option (ii), an app-owned chunk loop of about 20 lines with a closed check. It also removes the leak that option (i) carries.
- No broader rewrite is needed. The count-hook mechanism stands, and this is a local correction on the chunk path, not a reason to revisit the mechanism at this second rejection. Worker offload (#1447 style) would remove the class by construction, but it stays out of scope.

## Artifacts (scratch only, no repository writes)
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r2-uaf.cjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r2-uaf2.cjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r2-uaf3.cjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r2-uaf4.cjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r2-uaf-fix.cjs`
- this report, `C:/Users/yor42/AppData/Local/Temp/risu-1718/gate1r2.md`
