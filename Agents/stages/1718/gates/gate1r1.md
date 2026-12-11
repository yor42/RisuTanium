[REJECT]

# #1718 Gate 1 round 1: plan-v2 (5 s trigger-Lua cap, app-owned count hook)

## Summary
- Reviewed `C:/Users/yor42/AppData/Local/Temp/risu-1718/plan-v2.md` against worktree 1718 (HEAD 7e0535e2352c20e30f0c851682849f60023b5191, clean except untracked `Agents/mc/1718.md`), `src/ts/process/scriptings.ts` (S), `src/ts/alert.ts`, `node_modules/wasmoon/dist/index.js` 1.16.0 (W; the worktree `node_modules` is a junction to the main checkout's), vitest 4.1.12, node v24.19.0, Windows desktop.
- The core mechanism holds up. I re-ran the load-bearing premises: the hook is inherited by callThreads and coroutines, the stop is raised on the hook's `L`, a synchronous throw propagates, `removeFunction` after `close` lets a new engine run, the await is excluded via the microtask epoch, and the vitest fake `performance` seam works. All MEASURED, see Evidence.
- Two SUBSTANTIVE defects, both small to fix:
  - F1: the plan detects a trip only on the error path. A trip on a script-made coroutine whose error the handler swallows lets the handler return normally. The race then resolves with the tripped script's value. That applies the edit, contrary to MC-10445, or sets `stopSending` through `return false`, contrary to I-8 and MC-10448. MEASURED.
  - F2: invariant I-4 ("any Lua of that engine raises within one instruction") is false as designed. A new callThread after the latch runs up to about 1000 instructions, including JS API calls, while the run's access id is still live. MEASURED.
- Four EDITORIAL findings: a vacuous console assertion in T-3, and three uncovered classes plus a false-trip class missing from Risks.
- No previous-round rebuttals: this is the first gate round.

## Findings

### F1 SUBSTANTIVE: a trip whose error the script swallows is treated as success (plan-level: yes, Stage 2 "Handler"/"Chunk", I-8, Required tests)
- Follow-up class: fix-in-this-PR (small, in the touched code).
- Failure scenario: an `editOutput` listener (or an `onInput`) runs `coroutine.resume(coroutine.create(function() <runaway> end))` and then `return 'EDITED'` (or `return false`). Ordinary Lua does this: a scheduler or any code that resumes a coroutine and ignores `ok`.
  - The hook trips on the coroutine's `L` and raises there. `coroutine.resume` swallows the error.
  - The handler's callThread has its own per-state hook count (up to 999 left), so it returns normally.
  - `raceLuaTrip` returns `Promise.race([value, tripSignal])`. The value's reaction is queued first, so the race resolves with the value.
  - No catch runs, so per plan Stage 2 the engine is not discarded in this run. `res === 'EDITED'` is applied by `runLuaEditTrigger` (`data = runResult.res ?? data`, S:2032), against MC-10445 ("leaves the text unedited").
  - `res === false` sets `stopSending = true` at S:1449-1450, against I-8, M-2 and MC-10448 ("the trip itself never sets it").
  - The notice still posts, so the user is told the script was stopped while its output is used.
  - The async wrapper path (`callListenMain`, and `async()` handlers) behaves the same way: its `Promise.create` resolves synchronously when the inner coroutine's error was swallowed.
- Evidence: MEASURED, `g1r1-cotrip.cjs` (plan-v2 hook logic, 300 ms budget, the plan's synchronous `raceLuaTrip` shape):
  - `handler h`: `resolved "EDITED" tripped true ms 303`.
  - `handler hfalse`: `resolved false tripped true ms 304`.
  - The chunk variant happened to reject, because `doString`'s async promise settles after the trip reaction. That depends on ordering and is not designed.
- Required change:
  1. Decide trip-ness by `cap.tripped` after the Lua call settles, in either direction, not by the error path. For example, `raceLuaTrip` returns `Promise.race(...).then((v) => { if (cap.tripped) throw stopError; return v })`. The handler and chunk branches then take the trip tail (discard, `res` undefined) whenever `cap.tripped` is set when the call settles. This also makes the chunk path independent of reaction order.
  2. Add regression reproducers (must fail on 7e0535e23):
     - T-15: input mode, `function onInput(id) coroutine.resume(coroutine.create(function() for i=1,60000 do cbs('t') end end)) return false end`. Expect `stopSending === false`, `res` undefined, toast once, engine 1 closed. Base: `stopSending === true`, no toast.
     - T-15b: the same swallowed coroutine in an `editOutput` listener returning 'EDITED'. Expect the original content. Base: 'EDITED'.
  3. Add the mutant "trip detected only in the catch" (must fail T-15, T-15b).
  4. Amend I-4 or I-8 to state "a call that settles while its engine is tripped is a trip, whatever it returned".

### F2 SUBSTANTIVE: I-4 is false. After the latch, other states run up to about 1000 instructions with a live access id (plan-level: yes, Stage 1 hook step (3), I-4, Required tests)
- Follow-up class: fix-in-this-PR.
- Mechanism: the count-1 re-raise is set only on the `L` that fired. Hook counts are per `lua_State`.
  - Every callThread created after the latch inherits `callbackContext`'s count of 1000.
  - Every suspended state keeps its residual count.
  - So up to 999 instructions run before the first raise, each with its own first-firing delay.
- Failure scenario: a run with two branches in flight on one engine. Examples: an `async()` handler plus a `:next` reaction it queued, `Promise.all` of two `async()` calls, or a sibling `listenEdit` chain.
  - Branch A trips. The race's rejection, the discard and `revokeAccess` (in `finally`) all run in later microtasks.
  - Reactions already queued before them run first.
  - Branch B's step gets a new callThread with count 1000. It can call `setChatVar`, `addChat`, `stopChat`, `LLMMain` (starting a paid request) or `alertConfirm` with the run's still-valid id, after the script was "stopped".
  - MC-10441 keeps writes made before the stop. Nothing settles writes or requests made after it.
- Evidence: MEASURED, `g1r1-probe.cjs`:
  - `postTripWindow`: after the trip, a fresh call ran about 600 instructions and both JS `mark` calls (`r2 resolved short-ok marks ["start","afterWork"]`).
  - `postTripWindowSticky` (count 1 also set on `callbackContext` at latch): `r2 rejected ... marks []`.
- Required change: correct I-4 to the measured behaviour and close the window. Either option is acceptable; the choice belongs to the designer:
  - (a) At latch, revoke the in-flight run's access id synchronously from the hook. For example, the cap handle exposes a synchronous latch listener that `runScripted` registers as `revokeAccess` for the duration of the call. The JS work is only `Set.delete`. Window writes, LLM calls and alerts then fail the existing id checks. Ungated APIs (`cbs`, `getChatVar`, `log`) stay harmless.
  - (b) At latch, also `lua_sethook(callbackContext, ptr, Count, 1)`. This is MEASURED to close the new-callThread window. But a queued `async()` step whose new callThread now raises at once makes `result:finally(step)`'s derived promise reject unobserved: an app-caused unhandled rejection that MC-10447 does not cover. If chosen, state that and test it.

  Add a test for whichever is chosen: a two-branch handler whose second branch calls `setChatVar(id,'late','1')` after the first branch trips. Assert `late` is not written.

  If the designer prefers to keep the window, it is a new trade-off for the maintainer (see Questions), not a silent limitation.

### F3 EDITORIAL: the T-3 console assertion is vacuous unless the spy precedes the factory build
- Follow-up class: fix-in-this-PR (test design).
- wasmoon binds `z = console.error.bind(console)` once per module build (W, emscripten glue). Lua's PANIC text and emscripten's `Aborted(...)` both go through `z`.
- MEASURED with `g1r1-zbind.cjs`:
  - A spy installed after `new LuaFactory()` sees nothing: `spyAfter ... spy saw: []`.
  - A spy installed before it sees both lines.
- `scriptings.ts` caches `luaFactory` at module level, so a per-test `vi.spyOn(console, 'error')` in T-3 never observes the abort.
- The main-state-raise mutant is still killed by U-3 (the `doString` rejection text). Either install the spy at file level before the first `runScripted` and never restore it, or drop "T-3 console assertion" from the mutant row and rely on U-3.

### F4 EDITORIAL: Risks "Not covered" omits three measured classes
- Follow-up class: known-limitation (one line each in the PR body).
- (i) A runaway `xpcall` message handler. When the hook raises, Lua calls the message handler inside the hook context with hooks disabled.
  - MEASURED (`xpcallHandler`): trip at 303 ms, then the handler's bounded 6e7 loop ran to completion unhooked, settling at 1840 ms.
  - An unbounded handler hangs as today.
- (ii) A runaway `__gc` finalizer. Lua runs GC metamethods with hooks off.
  - MEASURED (`gcRunaway`): 0 hook firings during a 1.1 s finalizer.
  - `lua_close` during a discard also runs pending finalizers.
- (iii) Unprotected Lua on a non-main state, such as `__tostring` of a returned table's keys (`TableTypeExtension.readTableKeys` → `luaL_tolstring`) or of an error object in `assertOk`.
  - A trip there raises outside any protected call: PANIC and wasm abort, which is worse than today's hang for an unbounded loop and an abort where today a bounded slow conversion would finish.
  - MEASURED (`tostringUnprotected`): `PANIC: unprotected error ... Aborted(native code called abort())`.
  - It is pathological, but it is the abort class the plan claims I-2 removes. I-2 should say "never on the main state; a non-main state outside a protected call still aborts (documented)".

### F5 EDITORIAL: frozen-process time counts
- Follow-up class: known-limitation.
- `performance.now()` keeps advancing while the process is frozen with the device awake (the Android cached-app freezer, or a debugger pause).
- If the app is backgrounded in the middle of a Lua stretch, the first hook firing after thaw trips a legitimate script: the toast appears and partial writes stay.
- The window is small (calls are at most about 210 ms on L1). One line in Risks.

## Rebuttals from the previous round
None. This is the first Gate 1 round; the grill dispositions were not a gate verdict.

## Questions (not rejects)
- Q-1 (only if the designer keeps the F2 window instead of closing it): may a stopped script still make writes, start LLM requests or open dialogs in the up-to-1000-instruction window after the stop? No MC settles this.

## Non-blocking amendments (carry into v3)
1. In each `REOPENED` premise, cite W lines for `lua_newthread` hook inheritance and `callbackContext` creation (W:91-97, W:636). The behaviour is now MEASURED here as well.
2. T-8 margins as measured: the hook fires every 250 `cbs` iterations (25 ms of fake time). 52k trips at 50,499 calls (elapsed 5025 ms) and 48k does not. Both budget mutants have about 225 ms of headroom. Record that a change of loop body (instructions per iteration) moves the trip point.
3. Have T-6 and T-10 call `vi.useRealTimers()` in `afterEach`. The epoch is module-level, so a leaked fake clock across tests can only under-count, never false-trip, but it hides budget mutants.

## Evidence
All runs are node v24.19.0 on the desktop i9, wasmoon 1.16.0 from `C:/Projects/RisuAI/node_modules`, using the plan-v2 hook logic exactly as written (stamp/epoch/latch/sticky/main skip), a real clock and a 300 ms budget unless noted. These are diagnostic experiments, not repository tests.

| artifact | case | result |
|---|---|---|
| g1r1-probe.cjs | syncThrowPath | `sync-throw trigger script stopped ... ms 303`: a synchronous handler trip throws out of `call()` (the plan's premise holds) |
| g1r1-probe.cjs | postTripWindow / postTripWindowSticky | F2 (above) |
| g1r1-probe.cjs | removeAfterClose (rerun after the probe's sync-throw wrapper fix) | the trip, then `close`, then `removeFunction(ptr 204)`. A new engine (ptr 201) computes `5000050000`, not tripped, 0 unhandled rejections |
| g1r1-probe.cjs | xpcallHandler, gcRunaway, tostringUnprotected | F4 (i)-(iii) |
| g1r1-cotrip.cjs | handler h / hfalse / chunk | F1 |
| g1r1-zbind.cjs | spyAfter / spyBefore | F3 |
| g1r1-vt/seam.test.mjs (vitest 4.1.12 via `node .../vitest/vitest.mjs run --root <scratch>`; real wasmoon; `vi.useFakeTimers({toFake:['performance']})`; `cbs` advances 0.1 ms; 5000 ms budget) | 4 tests | all pass: a fractional advance moves `performance.now` by 0.1; 48k `cbs` gives `finished`, not tripped (192 firings); 52k trips at 50,499 calls (elapsed 5025); 30k + a 600 s jump during a real 5 ms `sleep` await + 30k gives `done`, not tripped (fake now 606000). The await-exclusion and seam premises hold |

Source checked (read):
- S:40-53, 62-67, 191-349, 474-487, 560, 1313-1503, 1525-1646, 1805-1969, 1981-2075.
- W:82-97, 144-181, 308-335, 346-350, 399-450, 625-775, 828-920, 1047-1138, 1186-1238; the emscripten `z = console.error.bind(console)` and `Aborted(` sites.
- `alert.ts:450-460`; `parser.svelte.ts:1048-1056` (`simple` has no name: confirmed); `abortRace.ts` `detach`; `scriptings.engineCache.test.ts` mocks (RecordingLuaFactory; the factory is cached at module level in S).
- vitest `test.DNmyFkvJ.js:2775-2898` (the performance fake).

Verified sound (no finding):
- The epoch argument: the bump is queued at a stretch's first firing, before any later reaction or continuation, and per-engine stamps cannot equal a later epoch.
- The mutex is released by the race for resumed steps and script-built promises (probe3/probe5 inherited; the reasoning was re-checked against W:735-771 and the S:1896-1924 wrapper).
- A closed engine's pending `jsFunc` returns undefined with a warning (W:737-739), so stray steps after a discard run no Lua.
- No legitimate cross-engine false trip from the shared epoch.

Not executed: the repository tests (DESIGNED by the plan), Android WebView behaviour (D-1/D-2 stay owed to lane A), `pnpm check` (no diff exists).

## Simpler path (advisory, MC-777)
- The complexity is structural to wasmoon: hook ownership is per state, every JS→Lua call gets a new callThread, and `async()` is built from `jsFunc` steps. A count hook with a per-engine latch is the smallest mechanism that covers the chunk, the handlers and the resumed steps. Worker offload (#1447 style, terminate on deadline) removes F2 and F4 by construction, but it is out of scope and not needed.
- One simplification removes the F1 class outright: make `cap.tripped` the only test of trip-ness, checked once after every Lua call settles. Do not infer it from which promise won or which path threw. The integration then needs one "tripped, so trip tail" branch per call site instead of separate catch logic for the chunk and the handler.

## Artifacts (scratch only, no repository writes)
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r1-probe.cjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r1-cotrip.cjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r1-zbind.cjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r1-vt/vitest.config.mjs`
- `C:/Users/yor42/AppData/Local/Temp/risu-1718/g1r1-vt/seam.test.mjs`
- this report, `gate1r1.md`.
