STATUS: PLAN READY

# #1718 plan v4: 5 s cap on trigger-Lua main-thread time (wasmoon 1.16.0)

## Summary
- Revises plan-v3 after Gate 1 r2 [REJECT] (`gate1r2.md`). Mechanism, stages, tests, mutants carry over from v3; changes marked [v4].
- [v4] N1: option (ii). The chunk runs through an app-owned loop `runLuaChunk` (~25 lines, public `Thread` API) that checks `isClosed()` and `cap.tripped` before every resume. The discard closes at once: no leak. MEASURED (`d4-loop.cjs`).
- [v4] Survey: the chunk is the only Lua entry wasmoon can resume after an app close; all others go through `jsFunc` (closed check, W:737) or are synchronous (Stage 2).
- [v4] E1 MC-10449 settles OQ-1 (A). E2 stated in I-10. E3 run-local `cap`.
- [v4] Mechanism reconsidered: shared structural cause; recommended path stays the patch path (it includes the bounded "own the one unguarded entry" rewrite).
- Repository tests DESIGNED, NOT DEMONSTRATED; scratch probes MEASURED (diagnostic).

## Requirements and scope
Settled by MC-10440..10449: 5 s per stretch, awaits excluded; notice naming the character's script, action carries on, earlier writes stay; always on; overhead accepted; retry every call; edit/display same rule; `debug.sethook` escape and promise dialog accepted; pre-trip stop flag stays; name captured with the engine; discard after a trip; [v4] other branches cut off at once, their dialog accepted (MC-10449). Rung 0 (`Agents/stages/1651/PLAN.md:239`): the chunk is covered.
In scope: all Lua run through `runScripted` (`S` = `src/ts/process/scriptings.ts`): chunk (S:1334), every handler call (S:1374-1445, all modes incl. `callListenMain`), resumed `async()` steps, later JS-invoked callbacks of that engine.
Out of scope: `mcp/script/*` (#1447), Pyodide, memory caps, long single C calls, a per-card disable switch, L-1.

## Approach and stages
Unchanged mechanism: app-owned count hook, one function pointer and state per engine, raise on the hook's own `L`, per-engine latch.

Stage 1: new `src/ts/process/luaTimeCap.ts` (wasmoon imports only).
- `LUA_CALL_BUDGET_MS = 5000`; `performance.now()` looked up per call (vitest fake is the seam).
- `installLuaTimeCap(engine, { onTrip })` returns `{ readonly tripped, tripSignal: Promise<never>, armRun(listener): () => void, dispose() }`. `callbackContext` via a narrowed accessor on protected `typeExtensions` (exactly one; else `console.error`, global only). `addFunction(hook,'vii')`; Count 1000 on global and `callbackContext` right after `createEngine`.
- Hook per firing: (1) `stamp !== epoch`: new stretch, `stamp = epoch`, `start = now`, `queueMicrotask(() => epoch++)`. (2) Not tripped and `now - start > budget`: `tripped = true`; call the armed listener synchronously in try/catch (throw to `console.error`); reject `tripSignal`; post `onTrip` once (`queueMicrotask` plus `detach`). Never closes anything (I-13). (3) Tripped and `L !== globalAddr`: `lua_sethook(L, ptr, Count, 1)`, push the stop message, `lua_error(L)`.
- `armRun(listener)` fills the single slot (calls it at once if already tripped), returns `disarm`.
- `settleLuaCall(cap, call)`: calls `call()` synchronously, races it with `tripSignal`; on settle either way rejects with the stop error if `cap.tripped`, else mirrors. A synchronous throw propagates.
- `tripSignal` pre-handled; `dispose()` after `global.close()`, once; module-level epoch.
- [v4] `runLuaChunk(engine, code, stopped: () => boolean): Promise<void>` = wasmoon `callByteCode` + `Thread.run` (W:1223-1237, W:144-181) except: (1) before each later `resume(0)`: `if (thread.isClosed() || stopped()) throw stopError` (child of `global`, so closed at `global.close()`, W:342-345); (2) `finally`: `if (!global.isClosed()) global.remove(index)`; (3) return values not converted (S ignores them; skips the F4 (iii) `__tostring` path). Kept: `newThread` + `getTop()` anchor, `loadString(code)` without a name (same chunk names and error texts), promise await, the `setImmediate` wait for a non-promise yield (W:165/169; rejects where absent, as today), `assertOk`.

Stage 2: integration in S.
- Engine build (S:261): install the cap (runtime-only handle on the state); `onTrip` captures the run's `char` name at build (S:210); `simple` (no name) or empty gives the unnamed variant; never `state.char` or `getCurrentCharacter()` at trip time.
- [v4 E3] `const cap = state.cap` captured after install (chunk) and at handler entry; chunk catch, trip branch and `disarm` use only that local, never `state.cap` after a discard.
- [v4] Chunk: `await settleLuaCall(cap, () => runLuaChunk(luaEngine, luaCodeWrapper(code), () => cap.tripped))`. Catch: if `cap.tripped`, discard (closes now), return the run tail (`chat = currentChatFor(state) ?? state.chat`, `stopSending = !!state.stopSending`, `res: undefined`); else rethrow as today. A still-suspended loop later wakes closed, rejects into the settled race (observed) and never resumes.
- Handler: right after the id and abort listener (no await between) `const disarm = cap?.armRun(revokeAccess)`. Every `func(...)` through `settleLuaCall` (MEASURE's `timedLuaCall` outside). `if(res === false)` stays in place (I-10). After the inner try/catch one trip branch: `if (cap?.tripped) { res = undefined; discard }`. `finally`: `disarm?.()`, then the existing `removeEventListener` and `revokeAccess()`. Tail S:1497-1501 unchanged.
- Run entry: a state with a tripped cap is discarded before the code check.
- Discard = `closeEngineState` (S:1600): `global.close()`, `cap.dispose()`, clear `engine`, `code`, `editListeners`, `cap`; idempotent; never the run fields. Also the S:255 close, LRU eviction, MEASURE `release`.
- [v4] Survey, Lua entries that can outlive a run (W grep `lua_resume`/`lua_pcallk`/`lua_callk`; S grep; COMPLETE for S):

| entry | after a discard |
|---|---|
| chunk `Thread.run` (W:150/171, `doString` only) | replaced by `runLuaChunk` (N1 fixed) |
| `jsFunc` (W:735-771): handlers, `async()` steps, promise reactions, `Promise.create` | W:737 returns before any Lua (MEASURED `asyncStep`) |
| callThreads (W:741/768) | created and closed inside one synchronous `jsFunc`; no close while a wasm frame is live (I-13) |
| FinalizationRegistry unref (W:629-633) | checks `isClosed()` |
| `runSync`, `Thread.call`, `doStringSync` | unused by S (grep) |
| stray trip (idle engine, A12) | chunk finished at build; only Lua coroutines remain (`jsFunc`) |
| LRU eviction, S:255 close, MEASURE `release` | under the mode mutex, free only once the run settled (chunk done, or engine tripped and closed, loop guarded) |

- Retry: no skip state (MC-10444). Edit/display: one path; `runLuaEditTrigger` keeps `data` when `res` is undefined (S:2032).

Stage 3: `en.ts` key `luaTriggerStopped: (name: string) => ...` (named/unnamed; ui-copy); 7 locales by the translator; `localeParity`. PR text owes: MC-10446, MC-10447/10449, lost `return false` guard (M-2), shared-code naming, F4/F5, [v4] continuance slot.

## Expected files
Production: `src/ts/process/luaTimeCap.ts` (new, ~150-180 lines); `scriptings.ts`; `src/lang/en.ts` + 7 locales.
Tests: `luaTimeCap.test.ts` (new; node, raw wasmoon, fake `performance`); `scriptings.timeCap.test.ts` (new; harness as `scriptings.engineCache.test.ts`, mocked `alertToast`, `getCurrentCharacter` = `{ name: 'Selected' }`, `cbs` +0.1 ms; [v4] `RecordingLuaFactory` wraps `global.newThread` (its `resume` counts calls while closed) and `global.remove` (counts calls while closed)). Both `afterEach(() => vi.useRealTimers())`.
Not touched: `luaCodeWrapper`, wasmoon, `mcp/script/*` (its folder scan bans `loadString(`/`doString` only there), `bootstrap.ts`.

## Invariants and compatibility
- I-1 Every Lua state carries the hook (global, `callbackContext`; children inherit, W:91-97, W:636).
- I-2 The hook raises only on its own `L`, never on the main state; a non-main state outside a protected call still aborts (F4 iii).
- I-3 Counted time never spans a task boundary.
- I-4 After the latch each state raises at its next firing (up to ~1000 instructions); the run settles through the race; I-11 bounds the window.
- I-5 [v4] A tripped engine is never reused and is closed at its discard in the run that saw the trip, never deferred; `removeFunction` follows `lua_close`, once.
- I-6 The trip signal is never an unobserved rejection; one notice per trip.
- I-7 No Lua-visible change (MC-175) beyond the stop and `debug.gethook()`; chunk error texts unchanged. No persisted/`.bin`/`.rtb`/store2 change (MC-223/350/774 not engaged).
- I-8 A trip never sets the stop flag nor clears an earlier one; discard keeps `stopSending`, `chat`, `subject`.
- I-9 The notice name is fixed when the engine is built.
- I-10 [v4 E2] A Lua call that settles while its engine is tripped is a trip, whatever it returned or threw: never `res`, never the flag, never an edit. A call that settled before the latch keeps its `return false` effect if a sibling trips before the site resumes: `{ stopSending: true, res: undefined }`, a decision made before the stop (MC-10448), like A11. REASONED (Gate 1 r2), not executed.
- I-11 At the latch the in-flight run's id is revoked synchronously in the hook; then no id-gated API acts for that run.
- I-12 [v4] No wasmoon thread of an engine is resumed, and no call made on its global stack, after its `lua_close`. Entries that can outlive a run: `runLuaChunk` (checked) and `jsFunc` (W:737).
- I-13 [v4] No engine is closed from the hook or from a synchronous JS call made by Lua; only after an await in `runScripted` or under a mode mutex. A tripped chunk is never resumed (v3's post-stop chunk window is gone).

## Acceptance scenarios
- A1 Sync runaway handler stops: `res` undefined, flag false, one toast naming the run's character (not the selection); fresh engine next. A2 Same for a resumed `async()` step; no hang, no unhandled rejection. A3 Runaway chunk stops without a wasm abort; the run resolves; the next call rebuilds.
- A4 Runaway in the script's own `pcall` stops. A5 Runaway in a script-built promise callback releases the mutex. A6 Await time not counted. A7 Under 5 s per stretch untouched. A8 4.8 s passes, 5.2 s trips.
- A9 Edit modes: input unedited, earlier writes stay, notice. A10 Hook pointer freed after `lua_close`. A11 Pre-trip `stopChat` gives `stopSending: true`. A12 Stray trip names the builder. A13 `simple`: unnamed. A14 Trips on every call.
- A15 A trip whose error the script swallows is still a trip (handler, edit listener, chunk). A16 A sibling branch after the latch cannot write, set the flag, start a request or open a dialog.
- A17 [v4] A sibling runaway while the chunk awaits an ungated async API stops the run; the engine closes at once; when the awaited value settles later (or never) no state of that engine is resumed and no wasm trap occurs; the next engine works.

## Required tests
Base for every reproducer: worktree 1718 at 7e0535e23 (no cap). Clock: `vi.useFakeTimers({ toFake: ['performance'] })` only, each `cbs` +0.1 ms; runaways bounded, so the base fails by assertion. RW = `function() for i=1,60000 do cbs('t') end end`. All DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-1 | A1 | regression reproducer | `res === 'finished'`, no toast | `function onInput(id) <RW body> return 'finished' end`, Alice; `res` undefined, flag false, one toast 'Alice' not 'Selected'; next run (other code) 'ok'; engine 1 closed |
| T-2 | A2 | regression reproducer | 'finished', no toast | `onInput = async(function(id) sleep(id,0):await() <RW body> return 'finished' end)` |
| T-3 | A3 | regression reproducer | `res === 'ok'`, no toast | chunk `<RW body> function onInput(id) return 'ok' end`; `res` undefined, toast once, engine 1 closed |
| T-4 | A4 | regression reproducer | 'finished' | `for k=1,4 do pcall(function() for i=1,15000 do cbs('t') end end) end return 'finished'` |
| T-5 | A5 | regression reproducer | 'finished' | `return Promise.create(function(res) sleep(id,0):next(function() <RW body> res('finished') end):catch(function() end) end)`; later same-mode run resolves |
| T-6 | A6 | compatibility guard (before and after) | n/a | `async`: 30k `cbs`, `cbs('jump')` (schedules a 600 s fake advance), `sleep(id,5):await()`, 30k `cbs`; 'done', no toast |
| T-7 | A7 | compatibility guard (before and after) | n/a | 40k `cbs` in a handler and a chunk; values returned, no toast |
| T-8 | A8 | guard (48k) + reproducer half (52k) | 52k returns 'finished' | firing every 250 iterations; 52k trips at call 50,499 (5025 ms); ~225 ms headroom each way; the loop body moves the trip point |
| T-9/9b | A9 | regression reproducer | 'EDITED' | `listenEdit('editOutput'/'editDisplay', function(id,v) setChatVar(id,'k','1') <RW body> return 'EDITED' end)`; original content, `k` written, toast once |
| T-10 | A12 | regression reproducer | no trip; run 3 reuses engine 1 | run 1 (Alice): `sleep(id,200):next(RW):catch(function() end) return 'ok'`; run 2 (Bob, same code) 'ok'; toast 'Alice'; run 3 new engine |
| T-11/11b | A11 | reproducer (trip) + guard (flag) | 'finished', no toast | `stopChat(id) <RW body> return 'finished'`, and the `async` variant with `sleep(id,0):await()`; `stopSending === true`, `res` undefined, toast once |
| T-13 | A13 | regression reproducer | no toast | T-1 with `char: { type: 'simple', chaId: 'x', customscript: [] }`; unnamed text |
| T-14 | A14 | regression reproducer | both 'finished' | T-1 twice; both `res` undefined, two toasts, two `createEngine` |
| T-15 | A15 | regression reproducer | `stopSending === true`, no toast | `function onInput(id) coroutine.resume(coroutine.create(RW)) return false end`; `stopSending === false`, `res` undefined, toast once, next run new engine |
| T-15b | A15 | regression reproducer | 'EDITED' | `editOutput` listener: `coroutine.resume(coroutine.create(RW)) return 'EDITED'` |
| T-15c | A15 | regression reproducer | `res === 'ok'`, no toast | chunk `coroutine.resume(coroutine.create(RW)) function onInput(id) return 'ok' end` |
| T-16/16b | A16 | regression reproducer | `late === '1'`, 'finished', no toast | `local p = sleep(id,0) p:next(RW):catch(function() end) p:next(function() setChatVar(id,'late','1') end):catch(function() end)` then `return p:next(... 'finished')`, and the `async()`/`p:await()` variant; `late` unwritten, `res` undefined, toast once, 0 unhandled |
| T-17 [v4] | A17 | regression reproducer (+ closed-engine guard vs mutants) | `res === 'ok'`, no toast | `hasher` resolves after 200 ms real; chunk `local p = hash('', 'x') Promise.resolve(1):next(RW):catch(function() end) local h = p:await() function onInput(id) return 'ok' end`; `res` undefined, flag false, toast once, engine 1 closed when the run resolves; after 400 ms real: closed-call counters 0, 0 unhandled, next run 'ok' |
| T-17b [v4] | A17 | regression reproducer | as T-17 | `hasher` never settles; engine closed when the run resolves (no leak) |
| U-1..U-6 | A1-A4, A6 raw | unit (import fails on base) | n/a | raw engine; U-3: chunk rejects with the stop message, not /Aborted/ |
| U-7 | wasmoon pin | compatibility guard | n/a | exactly one `callbackContext`; a handler loop trips through it |
| U-8 | main-state skip | compatibility guard | n/a | `_G.__index` loop after the latch; `global.get('missing')` null, no PANIC |
| U-9 | A10 | unit | n/a | one `removeFunction`, after `global.close` |
| U-10 | I-11 | unit | n/a | `armRun(spy)`: spy ran once at the trip, before `tripSignal`'s handlers; `disarm()` then `armRun` replaces the slot |
| U-11 [v4] | I-7 loop parity | compatibility guard (wasmoon pin) | n/a | `doString` vs `runLuaChunk` on twin engines: plain, `:await` ok/rejected, runtime/syntax error, top-level `coroutine.yield(5)`, returned table; same text and globals |
| U-12 [v4] | I-13 | unit | n/a | `stopped` flips in a JS call before `Promise.resolve(1):await()`; `marker()` after it never runs; loop rejects with the stop (MEASURED `stopped`) |
| U-13 [v4] | I-12 | unit | n/a | chunk awaits a controlled promise; close + dispose; settle; 0 closed resumes/removes, loop rejects (stop), second engine correct |
| G-1 | existing suites | compatibility guard | n/a | `scriptings*.test.ts`, `tests/scriptRunAbandon`, `triggers.luaEngineCache`, `scriptings.luaMemory`, `mcp/script` folder scan, `localeParity` |

T-16 ordering as v3 (probe6). T-17: RW runs in one reaction while the chunk is suspended; the `hasher` timer is a later task, so the trip lands during the await.

## Mutants to kill
| mutant | must fail |
|---|---|
| cap never installed, or budget `Infinity` | T-1, T-2, T-3 |
| budget 4,500 or 6,000 | T-8 |
| await counted (epoch never bumped) | T-6 |
| no hook on the global / on `callbackContext` | T-3, U-3 / T-1, T-2, U-1 |
| raise on the main state instead of `L` | U-3 |
| no sticky count-1 re-raise | T-4 |
| no trip race | T-5 (timeout) |
| tripped engine kept | T-1, T-10 |
| `tripSignal` without a pre-attached handler | T-10, T-3 |
| notice per firing, or none | T-1 |
| `dispose` before `close`, or never | U-9 |
| main-state skip removed | U-8 |
| discard resets `stopSending`; or trip tail returns `false` | T-11, T-11b |
| trip sets `stopSending: true` | T-1, T-3 |
| name from `state.char` / `getCurrentCharacter()` at trip time | T-10 / T-1 |
| `simple` run reads a missing name | T-13 |
| code skipped after one trip | T-14 |
| notice only for send-path modes | T-9, T-9b |
| trip detected only on the error path | T-15, T-15b |
| `settleLuaCall` passes the value while tripped | T-15 |
| handler site's trip branch removed | T-1, T-15 |
| latch listener never called or never armed / deferred to a microtask | T-16, T-16b, U-10 |
| [v4] chunk keeps wasmoon `doString` with immediate close (plan-v3 shape) | T-17 (counter 1; MEASURED `mut-doString`) |
| [v4] loop without the `isClosed()` check | T-17, U-13 (MEASURED `mut-nocheck`) |
| [v4] loop without the `stopped()` check | U-12 |
| [v4] `finally` removes the anchor on a closed global | T-17, U-13 (MEASURED `mut-remove`: silent; only the counter shows it) |
| [v4] close deferred to the chunk's settle (option i) | T-17b (engine still open when the run resolves) |

Equivalent, not required: no `disarm`; `armRun`'s immediate call; chunk branch on the error path only (T-15c guards it); [v4] the loop converting return values (S ignores them; only global-stack depth differs).

## Risks and trade-offs
- Overhead ~1.6x tight pure-Lua, ~1.1x string/JS-bound (MC-10443). Owed Note 9 rows, not run here:
  - D-1 L1 heavy fixture, 1 cold + 3 warm sends, MEASURE build; per-call maxima vs L1 (input 112-143, output 67-98, editOutput 30-42 ms); no toast; ratio.
  - D-2 Synthetic runaway cards (sync, resumed `async`, chunk, [v4] chunk sibling during an await): toast about 5 s after send, send continues, UI recovers, next send works.
- Not covered: long C call; long sync JS API call; microtask-only loops (MC-10448); `debug.sethook` (MC-10446); `_G.__index` in `global.get` (U-8); F4 (`xpcall` handler, `__gc` unhooked; unprotected non-main Lua PANICs); F5 (frozen-process time counts).
- Post-latch window (I-4): read-only work (I-11); gated calls return nil (MC-10449). A gated call started pre-trip finishes its JS work; no Lua sees it (W:737).
- [v4] `runLuaChunk` copies ~20 lines of wasmoon's loop (coupling to 1.16.0's public `Thread` API); U-11 pins parity, the lockfile the version.
- [v4] An `:await()` suspended at close never runs its continuance, so its `addFunction` slot (W:866-870) is never freed: one table slot per suspended await at a trip (already so for `async()` on eviction). INFERRED.
- [v4] A non-promise chunk yield keeps wasmoon's `setImmediate` wait, so it still rejects where absent (INFERRED); not fixed.
- Retry: an always-runaway card freezes ~5 s per call (MC-10444/10445). Shared code names its builder; a stray trip ends a later run with `res` undefined; `callbackContext` is protected (U-7).

## Mechanism reconsidered (MC-697, second substantive reject)
- Structural cause, in part: r1 F1/F2 come from wasmoon's per-state hook counts and fresh callThread per JS-to-Lua call; r2 N1 from its one resume loop with no closed check. Each time the app ended a run or engine from outside while wasmoon scheduled a Lua entry. The count hook was never at fault; each finding was an entry gap, and the Stage 2 survey now lists every entry.
- R-1 "Latch and drain" (close a tripped engine only when its chunk settles; Gate option i): ~5 lines; removes N1; keeps a leaked engine per never-settling chunk (every retry) and a post-stop window of up to 1000 ungated instructions. Not recommended.
- R-2 "One app-owned entry for all Lua" (handlers via an app-built thread/pcall too): ~80-120 lines duplicating `FunctionTypeExtension`; cannot remove `jsFunc` (`async()` steps and reactions call it from Lua); removes nothing beyond v4. Not recommended.
- R-3 Worker offload (#1447 style): removes the class by construction; out of scope (MC-10446, #1651).
- Recommended: the v4 patch path; `runLuaChunk` is the bounded rewrite of the only unguarded entry.

## Finding dispositions (Response to Gate 1 r2)
| finding | disposition | where |
|---|---|---|
| N1 chunk use-after-free | ADDRESSED, option (ii): no engine leak (option (i) leaks one per never-settling chunk, every retry), no post-stop window, immediate close keeps I-5 simple. MEASURED `d4-loop.cjs` (Premises) | Stage 1-2; I-5, I-12, I-13; A17; T-17/b, U-11..13; mutants |
| N1 points 2-5 | ADDRESSED: I-12; T-17 counts closed-thread resumes via the `newThread` wrapper (no `doString` promise now); immediate-close and option-(i) mutants; window removed (U-12); continuance slot in Risks | as named |
| Brief: same class elsewhere | ADDRESSED: survey COMPLETE for S; `asyncStep` MEASURED | Stage 2 |
| E1 / E2 / E3 | ADDRESSED: STATUS and MC-10449 / order kept and stated (MC-10448) / run-local `cap` | Requirements; I-10; Stage 2 |
| Simpler path (MC-777) | ADDRESSED: (ii) adopted | Mechanism reconsidered |
| r1 F1-F5, amendments 1-3 | ACCEPTED by Gate 1 r2; carried | as v3 |

## Premises
- REOPENED (worktree 1718, 7e0535e23): S:170-269, S:1300-1503 (chunk result unused), S:1510-1660, S:686-748 (`hash` uses `hasher`), S:1836-1924 (`async()`); src grep (S sole `doString` user; no `runSync`/`doStringSync`/`global.call`; no `setImmediate` polyfill); `mcp/script` folder-scan scope; `scriptings.engineCache.test.ts` mocks.
- REOPENED wasmoon 1.16.0 `dist/index.js` (W): W:82-181, 308-345, 438-450, 625-775, 828-892, 1186-1238; `thread.d.ts` (loop methods public); `index.d.ts` (`LuaReturn`).
- MEASURED (diagnostic): `node d4-loop.cjs <case>`, node v24.19.0, wasmoon 1.16.0 (main `node_modules`), real 300 ms budget. `ii-resolve`/`ii-reject`/`ii-never`: chunk settles rejected (stop) at 306-307 ms, engine closed at once, loop later rejects with the stop, 0 resumes/removes after close, second engine 8893, 0 unhandled. `mut-nocheck`: `memory access out of bounds`, counter 1. `mut-doString`: `null function or function signature mismatch`. `mut-remove`: no trap, remove counter 1. `parity`: 7/7 SAME (global-stack depth for a returned table 1 vs 0). `stopped`: marker 0. `asyncStep`: one warn, e2 8893, 0 unhandled. Earlier: `probe6.cjs`, Gate 1 r1/r2 probes (not re-run).
- INHERITED FROM PLAN v3/v2: `parser.svelte.ts:1048-1056`, `alert.ts:450-460`, S:1981-2060, `abortRace.ts`, vitest fake. INHERITED FROM SIZING: Q3-Q6, R1-R4, UNCERTAIN 2-4; L1 maxima (`Agents/Findings-2026-12-11-1715-lua-memory.md:52`).

## Open items
- No open product questions (MC-10449 closed OQ-1).
- L-1 (proposed follow-up ticket): S:256 sets `code` before the chunk runs, so a non-trip chunk error leaves a half-initialised engine that is reused; unchanged by v4.
- Proposed later ticket: per-card trigger-script disable switch (MC-10444). D-1, D-2 owed to a lane A Note 9 batch (MC-10443).
- Coder: demonstrate each reproducer on 7e0535e23 before the fix; T-16/16b on the deferred-listener mutant; T-17/17b on the immediate-close and option-(i) mutants. Keep T-10's real delay and run 2's 'ok'. Type `setImmediate` at the boundary without `any`.
- Artifacts (scratch only, `C:/Users/yor42/AppData/Local/Temp/risu-1718/`): `d4-loop.cjs` (probe), `d4-trim*.cjs` (plan text edits), this `plan-v4.md`. No repository writes.
