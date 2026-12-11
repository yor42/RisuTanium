STATUS: PLAN READY

# #1716 TL-2: release trigger Lua after 5 idle minutes, with the wasmoon globals cleanup (designer plan v5)

v5 = v4 plus only the Gate 1 r4 fixes S5, E16 and E17 (`Agents/stages/1716/gates/gate1r4.md`; edit-only check per MC-10696). Each v5 edit carries the tag "(v5, S5)", "(v5, E16)" or "(v5, E17)", and the edit list is under "Gate 1 r4 dispositions". Everything else is v4 verbatim.

## v4 delta (read this first)
This revises v3 after Gate 1 r3 [REJECT] (`Agents/stages/1716/gates/gate1r3.md`) under the senior-advisor's direction (`Agents/stages/1716/gates/advisor1.md`, part C). The mechanism is unchanged. **Every section not named below is unchanged from v3 (`Agents/stages/1716/PLAN.md`) and is carried here verbatim.**
1. (C1) This list.
2. (C2) DR2 rewritten: DR1's final step on both cards, binding reads B1..B5 that only a rebuilt, working engine produces.
3. (C3) DR3 rewritten: HEAVY1462 only, n = 1; binding as before in kind, re-entry by B1, B2, B3, B5.
4. (C4, E15) DR3's window starts at T0, defined from the ring's `lua` sums.
5. (C5) DR3 decidable failure branch.
6. (C6) DR1: two pre-release non-vacuity reads and the void-run rule.
7. (C7) Canonicalization `C` removed from DR2 and DR3; E9 marked "superseded by S4".
8. (C8) Open items: the traced fixture facts replace v3's "the runner decides the branch from card source".
9. (C9) Re-scan class (iv), "passes on a broken build": table over every binding device read; plus a one-line two-sided check for every binding test.
10. (C10, E13) `factoryControl` reset in the engineCache `beforeEach`.
11. (C11, E14) I-T6(e) reworded; risk line R9.
12. (C12) Premises P11..P16 and risks D1, D2, D5, D6.
13. (C13) "Gate 1 r3 dispositions" with four rebuttals of r3's suggested fix text; "Advisor dispositions".
- Designer additions beyond part C, each derived from applying the advisor's rule (C9) and flagged for the reviewer under "Advisor dispositions": A1 the DR1 pre-release WeakRef liveness read; A2 the ring-sum discriminator for void runs; A3 B5 also listens to `Runtime.exceptionThrown` and to `warning`; A4 the T0-never-arrives branch; A5 the fixture SHA-256 check; A6 the DR3 `inetNtop4` read at T0.

## Summary
- Mechanism (unchanged): after the last Lua call of the page ends, a 5-minute countdown (`LUA_IDLE_RELEASE_MS`, MC-10693) closes every Lua engine state, drops the factory, and removes the `globalThis` accessors that wasmoon's glue added or replaced while that factory was built. Lua globals reset (MC-10691). The release is synchronous and proceeds only at an in-flight counter of 0; the counter rises at the first statement of the Lua path of `runScripted` and falls in its outermost `finally`.
- v4 changes device-row text, one test-setup line (E13), one invariant wording (E14) and the records sections. No unit test, mutant, placement rule or mechanism text that r3 marked RESOLVED is edited.
- Device re-entry now binds on readings only a rebuilt working engine can produce: ring `engine:create` and `mode:input` counts, ALLOC1715's 64 MiB linear floor, old WeakRef dead plus new `moduleRef()` live, and no Lua-path console text. No row binds on visible text: both cards' visible output is an identity (traced, Open items).
- Tier 2. No persisted, `.bin` or `.rtb` change; no Lua-visible change apart from the accepted globals reset.
- No open product question. D1 (natural-GC soft reading) is reported to the maintainer beside DR1; D2 (backgrounded timers) is recorded as a maintainer follow-up outside this PR.

## Requirements and scope
(Unchanged from v3.)
- AC-T1..AC-T4 and I-T1..I-T5 are inherited from `Agents/stages/1651/PLAN.md` (`:234-237`, `:250`). AC-T4 is restated below per S3.
- Maintainer rulings: MC-10691 (release even with a Lua chat open; globals reset as on a reload or an eviction); MC-10692 (build with the globals cleanup; Note 9 rows confirm the memory return before merge); MC-10693 (5 idle minutes); MC-10694 (CDP on Note 9 runs needs no per-run ask); MC-10695 (the DR1 pass line).
- In scope: `src/ts/process/scriptings.ts` (Lua path only), a new helper, tests, and the MEASURE meter.
- Out of scope: Python engines (the release touches only `engines.get('lua')`); the MCP script sandbox (a Worker with its own global); Rung-0 caps, TL-3, and any UI.
- Hosts (I-T5): `scriptings.ts` has no host branch, and `server/` never imports it (INHERITED FROM v1). Trigger Lua runs on a page main thread on every host: Android WebView, desktop WebView, a Node-served browser page, or a plain web page. Node runs it only under vitest.

## Approach and stages
(Unchanged from v3.)

Stage 1. Helper `src/ts/process/luaWasmGlobals.ts`. It is pure; the target object is injected.
- `captureAddedAccessors<T>(target, construct: () => T, settle: (value: T) => Promise<unknown>): Promise<{ value: T, records: AccessorRecord[] }>`. Steps, in order:
  1. `before` = own property descriptors of `target`.
  2. `value = construct()`.
  3. `syncSet` = diff(before), computed synchronously with no `await` in between.
  4. `await settle(value)`.
  5. `records = syncSet.length > 0 ? syncSet : diff(before)`.
- diff records an own key whose descriptor is now an accessor with `get` and `configurable: true`, when the key was absent from `before` or its `get` differs.
- A record is `{ key, getter, previous: PropertyDescriptor | undefined }`.
- If `construct` throws or `settle` rejects, the helper restores the set it would have used under step 5's rule, then rethrows.
- The window is exact (E3, verified by Gate 1 r2): browser or WebView, the glue body defines synchronously inside the constructor, its only `await` being in the node branch (`index.js:1252`); node, the sync set is empty and 118 keys arrive after the build.
- `restoreAccessors(target, records)`: for each record whose current `get` is still `record.getter`, delete the key when `previous` is undefined, else redefine `previous`. A key replaced after the build is left alone.
- `previous` is always configurable, because the glue's own `defineProperty` over it would otherwise have thrown (Gate 1 r1 ACCEPTED).

Stage 2. `scriptings.ts`.
- New module state: `luaCallsInFlight = 0`; `luaIdleTimer`; `luaFactoryGlobals: AccessorRecord[] = []`; the exported `LUA_IDLE_RELEASE_MS = 5 * 60 * 1000`.
- `runScripted`, when `type === 'lua'`:
  - `luaCallsInFlight++` is the first statement of the Lua path, before `await ensureLuaFactory()` (`:223-224`).
  - The `try` starts immediately after it. It therefore covers a failed factory build, the abort early return inside the mutex (`:230-232`), a rethrown script error (`:1354`), the tripped-chunk return (`:1360`) and the normal return.
  - Its `finally` decrements the counter. If the counter is then 0 and `luaFactory` is set, it calls `clearTimeout` and then `setTimeout(releaseIdleLua, LUA_IDLE_RELEASE_MS)`.
  - Entry never clears the timer. A countdown that expires mid-call is declined, and the call's exit re-arms it.
  - No new `await` is added (I-T4).
- `makeLuaFactory` (`:1545-1565`): `construct = () => new LuaFactory(luaWasmUrl)`; `settle = f => f.getLuaModule()`, followed by the unchanged `json.lua` fetch and mount; it then sets `luaFactory` and `luaFactoryGlobals` together. `ensureLuaFactory` is unchanged and stays single-flight.
- `releaseIdleLua(): { released: boolean, closed: number }` is synchronous. Steps, in order:
  1. if `luaCallsInFlight > 0 || !luaFactory`, return `{released:false, closed:0}`;
  2. `closeEngineState` on every `lua` state of every mode record, then `engines.delete('lua')`;
  3. `luaFactory = undefined`;
  4. `restoreAccessors(globalThis, luaFactoryGlobals)`, then `luaFactoryGlobals = []`;
  5. clear the timer.
  - It never touches `luaFactoryPromise` (I-T7). The in-mutex check (`:265-268`) stays as an assertion.
- MEASURE meter (`:1606-1633`): `release()` becomes `before = await linearBytes(); return { ...releaseIdleLua(), before }`; the doc comment's in-flight caveat becomes "declines while a Lua call is in flight"; it gains a MEASURE-only `moduleRef(): Promise<WeakRef<object> | null>` (a WeakRef to `(await luaFactory.getLuaModule()).module`, `null` when no factory exists) for DR1, DR2 and A1.

Stage 3. Tests and mutants (below), `pnpm check`, then the Note 9 rows on a MEASURE build.

## Expected files
(Unchanged from v3, plus the E13 line.)
- M `src/ts/process/scriptings.ts`
- A `src/ts/process/luaWasmGlobals.ts`
- A `src/ts/process/luaWasmGlobals.test.ts`
- M `src/ts/process/scriptings.engineCache.test.ts`:
  - describe "idle release (TL-2)" holding TT1, TT1g, TT2, TT4, TT5a-c and TT8a-c;
  - the recording mock gains a hoisted `factoryControl = { constructed: 0, failNext: false }`. The constructor of `RecordingLuaFactory` throws `new Error('synthetic wasm load failure')` before `super()` when `failNext` is set, and clears the flag; otherwise it increments `constructed` after `super()`.
  - **(v4, E13)** the file's `beforeEach` sets `factoryControl.constructed = 0` and `factoryControl.failNext = false` beside `createdEngines.length = 0` (`scriptings.engineCache.test.ts:83`). Reason: the hoisted object outlives `vi.resetModules()`, so without the reset TT1's and TT8a-c's absolute `constructed === 2` would read the earlier tests' constructions and fail on a correct build.
- M `src/ts/process/tests/scriptings.luaMemory.test.ts`: G1, G2 and TT7; a recording `wasmoon` mock with the same constructor counter, which holds WeakRefs only; `jsonLua` moves to a file-level `let`, so TT7 can build a held `Response`. (TT7 asserts a delta from `c0`, so it needs no reset.)
- M `src/ts/process/tests/scriptings.chatReaders.test.ts`: TT3, one test.
- No locale, UI or persisted-format change. No fixture or generator change (device rows use TL-1's existing `.bin`).

## Invariants and compatibility
(Unchanged from v3 except I-T6(e), E14.)
- I-T1/I-T2: a release proceeds only at `luaCallsInFlight === 0`, and it is synchronous. A call queued on a mutex, or entering a new mode, has already raised the counter. A call that starts after a release sees `luaFactory` unset and rebuilds.
- I-T2b (E11): every exit path of a counted call decrements exactly once: a throw, the abort return, the tripped-chunk return and a failed build.
- I-T3: the rebuild uses the identical `json.lua` mount.
- I-T4 (MC-175): `luaCodeWrapper` and `declareAPI` are unchanged, and the call path gains no `await`.
- I-T5: one code path on all hosts. The capture window is exact on browsers and WebViews; node uses the post-build diff.
- I-T6, globals:
  - (a) after a successful release, no recorded accessor of that factory still has its getter;
  - (b) only recorded keys are touched;
  - (c) the cleanup runs only inside a release that proceeded, after the close and the drop, in the same synchronous step;
  - (d) it never runs during a build;
  - **(e) (v4, E14) a build that fails in the constructor or in `getLuaModule` restores its own records.** A throw from the `json.lua` mount, which runs after the helper returned, is not covered (R9);
  - (f) in production, one scriptings instance holds at most one factory, so `previous` never belongs to an earlier factory of the same instance. Only test files that call `vi.resetModules()` hold several instances; there, restoring `previous` restores an earlier instance's getter, which is the specified behaviour.
- I-T7: a release never clears `luaFactoryPromise`, so a build stays single-flight.
- Compatibility: no format change, so MC-175, MC-223 and MC-350 are not engaged. `util/checkReleaseDist.mjs` still rejects `__risuLuaMem` (the guard tests in `scriptings.luaMemory.test.ts`, describe "the release build check names the meter").

## Acceptance scenarios
(Unchanged from v3.)
- AC-T1: after 5 idle minutes the engine is closed, the next call builds a new factory, and the recorded keys are absent or restored.
- AC-T2: each call's exit restarts the countdown.
- AC-T3: a release never interleaves with a call: a held async call, a call that has entered but not yet reached its mutex (same mode or a new mode), and a would-be yield inside the release.
- AC-T3b (E11): a call that throws, or that takes the abort early return, or whose factory build fails, still lets the next idle period release.
- AC-T4 (restated per S3): the first call after a release returns the same result up to `pairs()` order, as after a reload. `pairs()` order follows each engine's hash seed and its position in its module (Gate 1 r2, EXECUTED); it differs between any two engines today, after an eviction or a reload.
- AC-G1: after a release the module is unreachable, and only recorded keys were touched.
- AC-G2: a release during a factory build changes nothing, and only one factory is built.
- AC-D: Note 9 rows DR1..DR3. DR1 binds MC-10695; DR2 and DR3 bind re-entry on the WebView glue branch by B1..B5.

## Required tests
All tests are DESIGNED, NOT DEMONSTRATED. The base is origin/main `4eaae6901` unless a mutant is named. The table, the timer rules and the placement rules are unchanged from v3; only the re-scan paragraph is extended (C9), and the two-sided table below is new.

Fake timers and waits (unchanged):
- Every TL-2 fake-timer install is `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true })`, placed in the test body before that test's first Lua call; `vi.useRealTimers()` runs in that describe's `afterEach`; `setImmediate`, `performance` and `Date` stay real (`runLuaChunk` and `luaTimeCap` need them). `shouldClearNativeTimers: true` makes the first faked `clearTimeout` at a TL-2 exit clear a native countdown that an earlier real-timer test of the same module instance armed (E12).
- `vi.waitFor` is not used, because under fake timers it advances them on every check (vitest 4.1.12 `test.DNmyFkvJ.js:3380`). A file-local `untilReal(cond, ms)` polls with `setImmediate`, and its deadline uses a `realSetTimeout` captured at file top level.
- The T4.7 `await new Promise(res => setTimeout(res, 50))` (`scriptings.engineCache.test.ts:234`) is replaced in TL-2 tests by `untilReal(() => requestChatData called)`. The existing T4.4 and T4.7 tests are unchanged.

Placement (E10, unchanged):
- G1's sentinel and `baseline` are taken in the file-level `beforeAll` of `scriptings.luaMemory.test.ts`, after the import and before any run.
- TT7 starts by calling the meter's `release()`, then holds only the next `json.lua` fetch with `vi.mocked(fetch).mockImplementationOnce(...)`.
- TT3 uses one fixed code string, `TT3_CARD` with the literal tag `-- TT3 parity`, for all four runs, never `nextTag`.

Re-scan: every binding row was checked for (i) Lua-produced text compared across two engines, (ii) a dependence on real time or engine position, (iii) a base failure that comes from setup or a missing field, and **(iv) (v4) a pass on a broken build**. Class (iv) for device reads is the table under "Device rows"; for tests it is the two-sided table below. Re-scan results: (i) no row compares Lua text across engines (TT3 compares parsed values; DR2/DR3 no longer read visible text); (ii) DR3's timing is a window from a ring-defined T0, its lateness soft; (iii) TT7's order is fixed and E13 removes a setup-caused failure of TT1/TT8a-c; (iv) every binding row names its producer and the broken builds it catches.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| TT1 | AC-T1: one `counter()` call, advance `300000 + 1` (literal), then a second call. Assert `createdEngines[0].global.isClosed()`, `factoryControl.constructed === 2` and the second result `=== 1` (globals reset) | regression reproducer | base: `isClosed()` false, expected true. MT1 and MT4 fail the same way (count 1, expected 2) | engineCache recording mock with constructor counter; real wasmoon |
| TT1g | AC-T1 globals (S1 option b): snapshot `globalThis` descriptors right before the call. `R` = keys added, or replaced (different `get`), after the call. Precondition `R.size >= 1`. After the idle release, every key in `R` is absent if it was absent in the snapshot, else its `get` is the snapshot's | regression reproducer | base: no release, so `buffer`'s getter is still this call's factory's. MT7 gives the same failure with the engine closed. Valid at any position in the file (Gate 1 r2 EXECUTED `window.mjs`) | same file |
| TT2 | AC-T3, held async call. A (plain) ends at t0. Advance `300000 - 1000`. Start B (T4.7 held `simpleLLM` code, `lowLevelAccess: true`, same mode), then `untilReal(requestChatData called)`. Precondition `vi.getTimerCount() >= 1`. Advance 2000: B's engine is open. Resolve the hold. `Promise.race([B, realDelay(5000).then(() => 'UNSETTLED')])` gives `res === 1`. Advance `300000 + 1`: the engine is closed | regression reproducer vs MT2 | MT2: B's engine is closed under the await and B never settles (`index.js:735-740`), so the race gives `'UNSETTLED'`. Base: the precondition fails (no countdown), which is TT1's defect | held `requestChatData` deferred |
| TT4 | AC-T2: calls at t0 and at t0 + 299 s; at t0 + 301 s the engine is open; after a further 300 s it is closed | regression reproducer vs MT3 | MT3: closed at t0 + 301 s. Base: only the final closed assertion fails | fake timers |
| TT5a | AC-T3/I-T2: A ends. Advance `300000 - 1`. Call `runScripted(B, same mode, cached code)` and synchronously advance 2 | regression reproducer vs MT5 | MT5: the release proceeds, and B rejects with "The Lua factory is not ready" (`:266-268`). Expected: B resolves with a factory count of 1 | fake timers |
| TT5b | As TT5a, with B in a mode never used before (I-T1) | regression reproducer vs MT5 | as TT5a | as TT5a |
| TT5c | AC-T3, no yield: the countdown fires at counter 0, and the test synchronously starts call C in the same tick | regression reproducer vs MT6 | MT6: C rejects. Expected: C rebuilds and resolves; factory count 2, one factory live | fake timers |
| TT8a | AC-T3b, a throwing call. Fresh module. `run(mode, "error('TT8a synthetic') -- TT8a")` rejects (rethrown at `:1354`). Advance `300000 + 1`. `createdEngines[0].global.isClosed()` is true. The next `counter()` call resolves `1` with `constructed === 2` | regression reproducer vs MT14a, MT14b | MT14a/b: the counter stays at 1, no countdown is armed or the one armed is declined, and the engine stays open. Base fails as TT1 does (no release); that is not this test's defect | engineCache; fake timers |
| TT8b | AC-T3b, abort early return. A `counter()` call at t0. Then B in the same mode with an already-aborted `AbortController` signal resolves `res: undefined` (`:230-232`). Advance `300000 + 1`: A's engine is closed, and the next call gives `constructed === 2` | regression reproducer vs MT14b | MT14b: B's return skips the decrement, so A's countdown is declined and the engine stays open. MT14a survives this test (the abort return resolves `runExclusive` normally); TT8a kills it. Base: as TT1 | engineCache; fake timers |
| TT8c | AC-T3b, failed build. Fresh module with `factoryControl.failNext = true`. Call A rejects with `synthetic wasm load failure`. Call B (`counter()`) resolves. Advance `300000 + 1`: B's engine is closed, and the next call gives `constructed === 2` | regression reproducer vs MT14c | MT14c (the `try` starts after `await ensureLuaFactory()`): A leaves the counter at 1, B's exit arms nothing, and the engine stays open. Base: as TT1 | engineCache mock: the constructor throws before `super()`, like a wasm load failure before any glue runs, so no global is touched |
| TT3 | AC-T4/I-T3 (S3). In its own describe at file end: `flag.measure = true`, fake timers installed before the first run. `TT3_CARD` = `function onStart(id) return json.encode({getFullChat(id), getRecentChats(id, 5), getChat(id, 0)}) end -- TT3 parity` (an array, so the top level is `ipairs` ordered). Run on `ELIGIBLE_LIST` and on `[withField('time', 1e20)]` (the JSON main path). Advance `300000 + 1`, `resetRing()`, run both again. Precondition: `entryOf('engine:create').count >= 1` (a rebuild happened). Assertions: per chat, `typeof` both results is `'string'`; `expect(JSON.parse(after)).toEqual(JSON.parse(before))`; non-vacuity: the parsed value has length 3, and its first entry has `ELIGIBLE_LIST.length` (resp. 1) messages | compatibility guard: the parity assertion passes before and after. On base the precondition fails (no release), so the test is not evidence there. It kills MT-I3: without the mount, `json = require 'json'` raises in the wrapper and the run rejects | `chatReaders` fixtures. The fallback chat is `time 1e20` from `ODD_CLASSES` because json.lua's `encode_number` raises on NaN and the infinities (`json.lua:106-110`). Text comparison is ruled out: 12 live engines in 2 modules gave 5 distinct texts and parsed deep-equal 12/12 (designer probe, v3) |
| G1 | AC-G1, first build of the file (S1 option a). The file-level `beforeAll` defines a sentinel configurable accessor and snapshots `baseline`. The test runs a call; precondition: at least 100 configurable accessors were added since `baseline`. Meter `release()` returns `released: true`. Every accessor key absent from `baseline` is gone, and every baseline accessor keeps its `get` (sentinel included) | regression reproducer | base: about 118 keys remain (inv1 exp1). Valid at any test position, because the baseline predates every build and each later build's records are taken after the previous restore | `scriptings.luaMemory.test.ts` (MEASURE true); vitest isolates files by default (no `isolate`/`pool` override in `vitest.config.ts`, 0 hits) |
| G2 | AC-G1: the recording mock keeps `new WeakRef((await getLuaModule()).module)`. Meter `release()`, then up to 10 × (a real macrotask + `gc()`, using `v8.setFlagsFromString('--expose-gc')` + `vm.runInNewContext('gc')`). Then `deref() === undefined` | regression reproducer. Demotion rule (E6): if any of 20 local runs fails, G2 is removed from the suite (not `test.skip`) and kept as scratch diagnostic D-G2, with the 20-run tally in the PR | base: `deref()` stays defined | same file, real timers |
| G3a-e | Helper on a plain target: (a) records only added or replaced configurable accessors; (b) restore deletes added keys and redefines replaced ones; (c) a key replaced after the build is left alone; (d1) `construct` defines K and `settle` defines a foreign F: K is recorded, F is not; (d2) `construct` defines nothing and `settle` defines K: K is recorded; (e) `construct` throws, or `settle` rejects: records are restored and the error rethrown | regression reproducer vs MT9..MT12d (the helper is absent on base) | per mutant | synthetic `Object.defineProperty(t, k, {configurable:true, get(){}})`, the glue's shape (MC-329) |
| TT7 | AC-G2, real timers. (1) `await meter().release()`. (2) `const c0 = constructed`; hold the next fetch with `mockImplementationOnce(() => held.promise)`. (3) P = `run('TT7 P', 'start')`, then `untilReal(fetch called once more)`. (4) `r = await meter().release()`. (5) Q = `run('TT7 Q', 'other')`. (6) Resolve `held` with `new Response(jsonLua)`. (7) Await P and Q. Assertions in this order: `constructed - c0 === 1`, then `r.released === false`, then both results `'ok'` | regression reproducer | base: the meter clears `luaFactoryPromise` (`:1628`), so Q builds a second factory: `constructed - c0 === 2`, expected 1. This is checked first, so base fails on the intended defect, not on the missing `released` field. MT13 fails the same way | luaMemory recording mock with constructor counter |
| D-G | GC outside vitest | diagnostic | n/a | `node --expose-gc C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\inv1\exp1.mjs plain del` |
| D-ADV | Browser-branch rebuild after restore, three cycles (advisor probe, P13) | diagnostic (node simulation, not WebView evidence) | n/a | advisor's inline probe, `advisor1.md` Evidence |

Two-sided check (C9, advisor's rule): what produces each binding reading, why it cannot pass on a broken build, and why it cannot fail on a correct one. "Broken" means the base or the named mutant.
| id | producer of the reading | cannot pass on broken | cannot fail on correct |
|---|---|---|---|
| TT1 | `isClosed()` of the engine object the mock recorded (`createdEngines`, `:56-63`); `constructed` from the mock constructor; `1` from the reset Lua global | base/MT1 never release, so `isClosed()` false; MT4 keeps `luaFactory`, so no second construction | at counter 0 after a real exit the fake countdown fires at `300000`; E13 zeroes `constructed` per test, so 2 is exact |
| TT1g | own descriptors of `globalThis` before/after the call; the glue's node branch replaces at least `buffer`/`asm` per build (`index.js:1274`) | base and MT7 leave this build's getters in place | `R` holds only this call's build's keys; the identity-checked restore puts each back (Gate 1 r2 EXECUTED, any position) |
| TT2 | `Promise.race` against a real 5 s delay; `res` from B's Lua return | MT2 closes B's engine under its await, B never settles (`index.js:735-740`): `'UNSETTLED'` | B holds the counter at 1, so the countdown that fires during the hold is declined and B returns 1 |
| TT4 | `isClosed()` at fake t0 + 301 s and t0 + 601 s | MT3 does not restart at the second exit, so closed at 301 s | the second exit at 299 s re-arms to 599 s |
| TT5a/b | B's promise outcome and `constructed` | MT5 raises the counter inside the mutex, so the release at `300000` proceeds before B is counted and B hits "The Lua factory is not ready" | B's synchronous increment precedes the timer by the synchronous advance |
| TT5c | C's outcome and `constructed` | MT6's yield lets C pass the factory check before the drop, so C rejects | the release is one synchronous step; C sees `luaFactory` unset and rebuilds |
| TT8a | `isClosed()` after the rejection; `constructed` | MT14a/b skip the decrement on the rethrow at `:1354`, counter stuck at 1 | `finally` runs on the rethrow |
| TT8b | `isClosed()` after the abort return | MT14b skips the decrement on the abort return (`:230-232`) | `finally` runs on any return of `runExclusive` |
| TT8c | `isClosed()` of B's engine after a failed build | MT14c leaves A's increment undone | the `try` covers `await ensureLuaFactory()`; `luaFactoryPromise` clears in `finally` (`:1582-1584`), so B rebuilds |
| TT3 | ring `engine:create` sum (`:1368-1370`, `chatPhaseRing.ts:245-259`) for the precondition; `json.encode` text parsed by `JSON.parse` | MT-I3: the wrapper's `require 'json'` raises, the run rejects | EXECUTED (Gate 1 r3 `tt3parse.mjs`, designer v3 probe): parsed deep-equal across engines and modules |
| G1 | own descriptors of `globalThis` vs the file-level `beforeAll` baseline | base/MT7 leave about 118 keys; MT9 removes the sentinel | the post-build diff of the first build is exactly the keys added since baseline; all are restored |
| G2 | `deref()` of a WeakRef to the module after forced GCs | base keeps the module reachable through the getters | demotion rule E6 covers GC timing; the test is removed, never skipped |
| G3a-e | the helper on a plain object with the glue's descriptor shape | each MT9..MT12d breaks one assertion as listed | the helper's rules as specified |
| TT7 | `constructed - c0` from the mock constructor | base/MT13 clear `luaFactoryPromise`, so Q builds a second factory | P raised the counter before its build, so the release declines (`released: false`) and never touches `luaFactoryPromise` (I-T7); Q joins the single-flight build |

Runs (unchanged): `pnpm vitest run src/ts/process` (includes `tests/` and the unchanged `mcp/script` suites); `pnpm vitest run src/lib/SideBars/Scripts src/lib/Studio`; `pnpm check`. Fallback: if wasm instantiation stalls under fakes, warm up under real timers, then install the fakes, and record which was used.

## Mutants to kill
(Unchanged from v3.)
- MT1: the countdown is never armed. Killed by TT1.
- MT2: the release ignores the counter. Killed by TT2 (race sentinel).
- MT3: an exit does not restart a pending countdown. Killed by TT4.
- MT4: the release leaves `luaFactory` set. Killed by TT1 (factory count), and by G2 while it stays in the suite.
- MT5: the counter rises inside the mutex. Killed by TT5a and TT5b.
- MT6: an `await` sits between the gate and the close. Killed by TT5c.
- MT7: globals are not restored. Killed by TT1g (engineCache, at any position), G1 (luaMemory, at least 100 keys), and G2 while kept. TT1g and G1 survive a G2 demotion.
- MT8: cleanup before the close. EQUIVALENT (Gate 1 r1 ACCEPTED).
- MT8b: cleanup on a declined release. EQUIVALENT (Gate 1 r1 ACCEPTED).
- MT9: deletes every configurable accessor, or every key new at release time, instead of the records. Killed by G1 (sentinel and node's baseline accessors) and G3a.
- MT10: restore deletes a replaced key. Killed by G3b.
- MT11: the identity check is removed. Killed by G3c.
- MT12: the snapshot is taken after `construct`. Killed by G3d1 (K not recorded).
- MT12c: always the post-build diff. Killed by G3d1 (F recorded).
- MT12d: always the sync set. Killed by G3d2, and by TT1g and G1 (node: no records).
- MT12b: a failed build does not restore. Killed by G3e.
- MT13: the release clears `luaFactoryPromise`. Killed by TT7.
- MT14a: decrement and re-arm after `runExclusive` resolves, not in `finally`. Killed by TT8a.
- MT14b: decrement and re-arm at the end of the mutex callback's normal return. Killed by TT8a and TT8b.
- MT14c: the `try` starts after `await ensureLuaFactory()`, so a failed build leaks the count. Killed by TT8c.
- MT-I3: the rebuild skips the `json.lua` mount. Killed by TT1's post-release call (the wrapper's `require 'json'` raises) and by TT3.
- Inherited from #1651: #1651 MT5, "in-mutex factory check removed": EQUIVALENT (unreachable under the counter design, Gate 1 r2 RESOLVED); #1651 TT5(b), "two live modules": unreachable, covered by TT5b, TT7 and the kept check.
- Device-only broken builds (no repository mutant; caught by the device reads in the class (iv) table): a rebuild that throws on the WebView glue branch after the restore; a rebuild without the mount on the WebView (also MT-I3 in node).

## Device rows
Setup: one leased Note 9, a MEASURE build, one device-runner subagent, CDP under MC-10694.
- Fixture (A5): TL-1's combined `.bin`, `C:\Users\yor42\AppData\Local\Temp\risu-b715\1715\fixture-combined\risu1715.bin`, 659,364 B, SHA-256 `71283434aa4ed777a18e26a8d7b7eba534c36c95dd8c489663759605a1a8a076` (TL-1 findings `:8`; designer `Get-FileHash` this session, match). The runner checks the hash before import; a mismatch stops the run. It holds ALLOC1715 and HEAVY1462 as in TL-1 L2/L3 (traced facts under Open items).
- Method (TL-1's, unchanged): `meminfo-snapshot.ps1`; renderer = the sandboxed renderer's App Summary TOTAL PSS; CDP `HeapProfiler.collectGarbage`; n = 3 fresh launches per card; the WebView version is recorded.
- CDP hygiene (E4, unchanged, plus D6): every binding check is a `Runtime.evaluate` with `returnByValue: true` whose expression returns a primitive; the WeakRef is stored through `__risuLuaMem.moduleRef().then(w => { globalThis.__dr1w = w; return w !== null })` (`awaitPromise`); module objects and the release result are never returned by reference; `Runtime.releaseObjectGroup` and `Runtime.discardConsoleEntries` run before each GC read (D6: B5 enables the Runtime domain, so this is now load-bearing); each deref check runs in its own evaluate, after the GC.
- Ring read helpers (primitives; a missing record counts as 0 because the ring global exists only after its first note):
  - `luaCount(e)` = `(globalThis.__risuChatPhases?.snapshot() ?? []).filter(r => r.kind === 'lua' && r.entry === e).reduce((a, r) => a + r.count, 0)`;
  - `luaTotal()` = the same sum over every `lua` record;
  - `ringReset()` = `globalThis.__risuChatPhases?.reset(); true`.
  - `hasNtop()` = `typeof Object.getOwnPropertyDescriptor(globalThis, 'inetNtop4')?.get === 'function'`.

### DR1, memory return (n = 3 fresh launches per card; binding rule MC-10695 unchanged)
- Sequence: `ringReset()`; send; wait for the reply to finish; wait 60 s idle; GC; read the baseline PSS, Private_Dirty and `before = linearBytes()`; set `__dr1w`.
- **(v5, S5) Time bound on the pre-release segment.** The natural countdown fires 300 s after the send's last counted Lua exit. So the segment from the reply finishing to `release()`, the 60 s idle included, runs as one scripted CDP/adb sequence with no model turn between its steps. Its start mark L0 stands for the send's last Lua note and follows DR3's T0 rule at a 5 s interval: L0 is the first of two consecutive equal `luaTotal()` polls after the reply finished, and the 60 s idle starts at L0. The script records the elapsed time from L0 at every step; at the `release()` step it must be under 240 s. L0 trails the last note by at most one poll interval, and the last counted exit is at or after the last note, so 240 s leaves at least 55 s before a correct build's countdown can fire.
- **(v5, S5) Pre-emption void rule.** If `before` is `null`, or `moduleRef()` gives `null` at the `__dr1w` step, or N1 or N2 below is false, or `release()` returns `released: false`, the script reads `linearBytes()` at once. If that reads `null`, the natural countdown pre-empted the manual release. The run is void, not a meter or code defect, and is repeated with a faster pre-release segment. Exception: if the elapsed time from L0 at the failing read was under 240 s, the countdown fired early, which is a code defect in this PR. Soft and optional (D1): a pre-empted run records the time of that `null` read after L0 as a free natural-countdown observation; it never binds.
- **Non-vacuity, before `release()` (C6 first addition, A1):**
  - N1: `hasNtop()` is `true`. If false, the row is not evidence and the session investigates the bundle's glue before any other read (insight 4). (v5, S5) This holds only when the pre-emption read above gives a number; `null` there voids the run instead.
  - N2 (A1): after a GC, `__dr1w.deref() !== undefined` (own evaluate, returns a boolean). If false, `moduleRef()` targets an object the factory does not retain, so a later "dead" is vacuous; stop and fix the meter. (v5, S5) This holds only when the pre-emption read above gives a number; `null` there voids the run instead.
  - `before` is a number, and `S0 = luaTotal()` is recorded (A2).
- `release()` must report `released: true` ((v5, S5) `released: false` with `linearBytes()` `null` is the pre-emption void above). Then GC and a read at +2 s, +30 s and +120 s.
- Binding correctness: `__dr1w.deref() === undefined` by +120 s; `hasNtop()` is `false`; `linearBytes() === null`. A WeakRef still alive is a code defect investigated in this PR (not the MC-10695 question).
- **Void rule (C6 second addition, A2):** a run in which any of the three post-release reads shows a non-null `linearBytes()` is void; read `S1 = luaTotal()`. If `S1 > S0`, Lua ran during the window; the run is repeated once, and a second void run on the same card is the same product finding as DR3's branch F1 (ask the maintainer). If `S1 === S0`, the factory came back with no Lua call noted: a code defect in this PR (the drop did not happen, or a rebuild's chunk failed). (v5, E16) The same read's `__dr1w.deref()` names which: defined, the drop did not happen; `undefined`, a factory was rebuilt without a noted engine, for example because its chunk failed. B3 cannot separate them here, because by this rule's condition `linearBytes()` is already a number. Reason for A2: after a release no engine exists, so any Lua call creates one and notes `engine:create` (`scriptings.ts:257-270`, `:1368-1370`), including an unsubscribed edit-mode call (`:2061-2067` reaches `runScripted`, whose `ensureLuaFactory` and engine creation precede the listener check at `:1444-1449`).
- Binding decision rule (MC-10695, E8, unchanged): primary metric renderer TOTAL PSS (Private_Dirty only tells H1 from H2); per card `fall` = median over n = 3 of (baseline PSS − PSS at +120 s), `bar` = 0.5 × (median measured `before` − 2 MiB); the formula with this run's `before` governs (MC-10695's figures are approximate; TL-1's 72,548,352 B gives about 33.6 MiB, illustration only, INHERITED FROM Gate 1 r2 E8). PASS if `fall >= bar` on BOTH cards; otherwise the session asks the maintainer with AskUserQuestion before merge: (a) merge anyway, (b) hold for an allocator investigation, (c) drop the release. The exact size of the fall stays soft (MC-7895).

### DR2, re-entry (C2): DR1's final step, same launch, both cards (n = 3 per card, no extra launch)
- Precondition: DR1's +120 s read showed `linearBytes() === null` (a void run has no DR2).
- `Runtime.enable` is on and console entries were discarded; `ringReset()`; send; wait for the reply to finish. Binding reads, each a primitive:
  - B1: `luaCount('engine:create') >= 1`.
  - B2: `luaCount('mode:input') >= 1`.
  - B3: `typeof (await linearBytes()) === 'number'`; on ALLOC1715 the value is `>= 67108864`.
  - B4: `__risuLuaMem.moduleRef().then(w => { globalThis.__dr2w = w; return w !== null })` is `true`, and a separate evaluate `__dr1w.deref() === undefined` is `true`.
  - B5 (A3): during the send, no `Runtime.consoleAPICalled` of type `error` or `warning`, and no `Runtime.exceptionThrown`, whose text (message, string arguments, or exception description) contains `The Lua factory is not ready` (`scriptings.ts:267`, a thrown `Error`) or `Tried to call a function after closing lua state` (wasmoon `index.js:738`, a `console.warn`). "A chunk error" has no fixed text; B1 covers it (a chunk error leaves at `:1354` or `:1360`, before the note at `:1368-1370`). (v5, E16) The second text never appears on a device. The app build's `@rollup/plugin-strip` (`vite.config.ts`, applied when `command === 'build'`, default `console.*`) removes wasmoon's `console.warn` as well (Gate 1 r4 E16, EXECUTED by the reviewer). B5 is kept only as a cheap guard; B3 and B1 tell a failed build from a failed chunk.
- Soft: the PSS rise; `engine:create` `ms`; the raw counts of B1/B2 beside the same launch's pre-release send (DR1's first send, ring reset before it).
- Not read (C7, and rebuttals under "Gate 1 r3 dispositions"): visible text, canonicalization `C`, chat variables, `turns`, `mode:start`/`mode:output` equality with a warm send.

### DR3, natural countdown (C3): HEAVY1462 only, n = 1 (insight 5: only its edit-mode subscriptions make idle Lua visible to the ring)
- Setup: the HEAVY1462 chat open, the WebView in the foreground, the screen kept on, no input; `Runtime.enable` on. Send once; wait for the reply to finish.
- T0 (C4, E15): poll `luaTotal()` every 10 s after the reply finished. T0 is the runner's wall time at the first of two consecutive polls with an equal total. At T0: `ringReset()`, and read `hasNtop()`, which must be `true` (A6; same purpose as N1). A4: if no T0 occurs within 10 minutes after the reply finished, the row takes branch F1.
- From T0 poll `linearBytes()` every 10 s and record the wall time of the first `null`. The window ends at T0 + 10 minutes. (v5, E17) Each poll is one evaluate that returns by value the primitive `linearBytes().then(b => JSON.stringify([b === null, hasNtop()]))` (helpers inlined), so the first-`null` poll also carries the post-release `hasNtop()` read.
- Binding:
  - `linearBytes()` reads `null` inside the window;
  - after the first `null`, `hasNtop()` is `false` ((v5, E17) read inside the first-`null` poll itself, never as a separate command, so D1's window below carries no extra command);
  - the next send (after the D1 reading below, `ringReset()` and a console discard first) passes B1, B2, B3 (a number) and B5.
- Decidable failure branch (C5): if there is no `null` by T0 + 10 minutes, read `luaTotal()` (the sum since T0):
  - F1: above 0: Lua ran while the chat sat idle and kept re-arming the countdown. A product finding; ask the maintainer.
  - F2: equal to 0: no Lua call and no release; a code defect in this PR (for example a countdown not armed on the WebView path).
- Soft (R5): the first-`null` time against the 5 min 30 s target; lateness is recorded and does not bind.
- Soft D1 (natural memory return, maintainer information): at the first `null` the runner stops polling; that poll already carried the `hasNtop()` read ((v5, E17)). With no CDP GC and no CDP command, it reads renderer PSS through adb at first-`null` + 120 s and + 300 s; then one `linearBytes()` read before the next send (non-null voids the D1 reading). Reported to the maintainer beside DR1; MC-10695's rule still decides the merge.

### Class (iv) table: every binding device read against named broken builds (C9)
Broken builds: **K1** the rebuild throws on the WebView (constructor or `getLuaModule`, after the restore); **K2** the rebuild has no `json.lua` mount; **K3** keys not removed (cleanup no-op); **K4** the countdown never armed; **K5** a counter leaked on a path the send takes; **K6** the release reports success but leaves `luaFactory` set (MT4 on device). "=" means the read gives its correct value under that build.
| read | producer (source) | correct build | K1 | K2 | K3 | K4 | K5 | K6 |
|---|---|---|---|---|---|---|---|---|
| N1 `hasNtop()` pre-release | glue define-if-absent list, `index.js:1382-1383` | true | = | = | = | = | = | = |
| N2 WeakRef alive pre-release | `moduleRef()` on `luaFactory`'s module (Stage 2) | true | = | = | = | = | = | = |
| `released: true` | `releaseIdleLua` step 1 | true | = | = | = | = (meter calls it directly) | **false** | = (but see next rows) |
| WeakRef dead by +120 s | V8 after forced GC; getters were the retainer (inv1) | true | = | = | **false** (getters retain) | = | n/a (stopped) | **false** |
| `hasNtop()` post-release | `restoreAccessors` | false | = | = | **true** | = | n/a | = |
| `linearBytes() === null` | meter, `scriptings.ts:1608-1612` | true | = | = | = | = | n/a | **false** (void; A2 gives `S1 === S0`, code defect) |
| PSS fall ≥ bar | renderer PSS | MC-10695 decides | = | = | likely below | = | n/a | below |
| B1 `engine:create` ≥ 1 | `:1368-1370`, after `createEngine` and the chunk at `:1351` | ≥ 1 | **0** (runScripted rejects at `:224`) | **0** (`require 'json'` raises, `:1354`) | = | = | n/a | n/a (DR2 void) |
| B2 `mode:input` ≥ 1 | `:1405-1408` via `timedLuaCall` `:1710-1718` | ≥ 1 | **0** | **0** | = | = | n/a | n/a (DR2 void) |
| B3 number; ALLOC ≥ 64 MiB | meter `:1608-1614`; card `gen-combined.mjs:356` | number; ≥ 67,108,864 | **null** | number, ALLOC **16 MiB** (onInput never ran) | = | = | n/a | n/a (DR2 void) |
| B4 new ref live, old dead | `moduleRef()`; DR1's WeakRef | true, true | **false** (no factory) | = | old **alive** | = | n/a | n/a (DR2 void) |
| B5 no fixed Lua-path text | `scriptings.ts:267`; `index.js:738` (stripped from builds, (v5, E16)) | none | none or the first text | none (B1 covers) | = | = | n/a | n/a (DR2 void) |
| DR3 `null` in window | countdown → `releaseIdleLua` | true | = | = | = | **false** (F2: total 0) | **false** (F2) | **false** |
| DR3 keys gone | `restoreAccessors` | true | = | = | **false** | n/a | n/a | = |
| DR3 re-entry B1/B2/B3/B5 | as DR2 | as DR2 | **fail** | **fail** | = | n/a | n/a | n/a |
- Every broken build K1..K6 fails at least one binding read. K3 and K6 are caught by DR1; K1 and K2 by DR2 (and DR3's re-entry); K4 and K5 by DR3 (and K5 on DR1). A K5 leak only on an error, abort or failed-build path is not exercised by these sends; TT8a-c catch it in the suite.
- Why no read fails on a correct build: N1 and the post-release `hasNtop()` follow from the glue's list and the restore (Gate 1 r2 EXECUTED `window.mjs`; advisor P13 three cycles); B1 and B2 are notes that a successful create and an `onInput` call always make (both cards define `onInput`, `gen-combined.mjs:247`, `:356`; the send runs trigger mode `input`, `triggers.ts:1765-1767`); B3's floor holds because ALLOC1715 keeps 64 strings of at least 1 MiB alive at once in a module that starts at 16,777,216 B (TL-1 findings `:17`) and wasm memory never shrinks; B4's old ref stays dead once dead; B5's two texts arise only from a factory-less in-mutex path or a call into a closed state, and neither card builds a continuation (no `async(` in either card's source); DR3's window gives 10 minutes for a 5-minute countdown armed before T0, with the screen on and the WebView in the foreground. (v5, S5) DR1's pre-release reads and its `released: true` run under 240 s from L0, before a correct build's countdown can fire; a pre-empted run is void, not a failed read.

### Decidable branches for the runner (from advisor "NEXT INVESTIGATION")
- N1 false (with `linearBytes()` a number; (v5, S5) `null` is the pre-emption branch below): stop; the bundle's glue differs from the dist file; investigate first.
- `released: false` while `linearBytes()` is a number: a counted call never ended; code defect (or R3); find the call from the ring.
- (v5, S5) DR1 pre-release, `before` `null`, `moduleRef()` `null` at the `__dr1w` step, N1 or N2 false, or `released: false`, with `linearBytes()` reading `null`: the natural countdown pre-empted the manual release. Void, not a meter or code defect; repeat with a faster pre-release segment. If the elapsed time from L0 at that read was under 240 s, the countdown fired early: code defect.
- WeakRef alive at +120 s with keys absent: a second retainer (P4 false); code defect; take a heap-snapshot retainer path as inv1 did.
- WeakRef dead and fall under the bar: allocator (H2); the MC-10695 question.
- B1 = 0 or `linearBytes()` null after the send: the rebuild failed on the WebView; code defect; (v5, E16) B3 names which: `null`, the build failed; a number with B1 = 0, the chunk failed.
- B2 ≥ 1 and ALLOC1715 under 64 MiB: should be impossible; instrument or fixture error; re-check the fixture hash first.
- DR3 without `null`: F1/F2.

## Risks and trade-offs
(R1..R8 unchanged from v3; R9, D1, D2, D5, D6 new.)
- R1: Lua globals reset after idle, even in an open chat (MC-10691, accepted). The cold cost is about 0.15-0.2 s per release (MC-10693).
- R2: a script-built detached continuation (an un-awaited `async(...)` call, `scriptings.ts:1942-1970`) is not counted as in flight. A release closes its engine as LRU eviction does today (`:1688`); the continuation then never settles (wasmoon's wrapper warns and returns, `index.js:735-740`). Until its awaited JS promise settles, that promise keeps the module reachable; this only delays the memory return.
- R3: a call that never settles keeps the counter above 0, so there is no release. This matches today's behaviour.
- R4: closed for app hosts by the exact window (E3). Node's post-build window is used only by vitest.
- R5: Android may throttle background timers, which makes the release late. Freed pages may stay in the allocator (H2). DR1 separates the two cases, and MC-10695 decides.
- R6: GC flakiness in CI shards. Handled by the G2 demotion rule, D-G and D-G2.
- R7 (E12): teardown, a pending 5-minute timer cannot hold a vitest fork (vitest 4.1.12 kills forks, `cli-api.B0Pz1_R7.js:3178-3179`, VERIFIED); mid-file releases need 5 real minutes with no Lua call in a module instance (INFERRED); each discarded engineCache instance keeps its own native countdown, whose restore touches only its own getters (INFERRED); fake `clearTimeout` against a native id is handled by `shouldClearNativeTimers: true` (`test.DNmyFkvJ.js:1835-1850`).
- R8: TT3's `toEqual` treats `-0` and `0` as different; both sides decode the same json.lua number text, so this cannot cause a false failure.
- R9 (E14, new): a throw from the `json.lua` mount, which runs after the helper returned, leaves that build's records neither restored nor kept, so on the browser branch its getters would pin that module for the page's life. Practically unreachable: `mountFileSync` with a top-level path only calls `FS.writeFile` (`index.js:1679-1700`), and `fetch` failures are caught in the loop (`scriptings.ts:1551-1559`). Accepted. The mount is not moved into `settle`: that changes accepted mechanism text and would need a new mutant and test.
- D1 (new, maintainer information): every DR1 read follows a CDP-forced GC; production has none. DR1 shows that the memory can come back, not when it does on its own. DR3 carries a soft natural reading (no GC, no CDP command) at +120 s and +300 s, reported beside DR1. MC-10695's rule still decides the merge.
- D2 (new, maintainer follow-up, not this PR): all rows run in the foreground with the screen on. MC-10693's option says memory comes back "once you leave a chat or step away"; a hidden or frozen WebView may run the 5-minute timer late or only on resume, so a release may cost a rebuild without having freed anything while away. `onPause` does not pause timers itself (`MainActivity.kt:518-521`, advisor VERIFIED); the Tauri base activity's and the system's behaviour is RECALLED and unmeasured. Any change (for example a release on hidden) is a product trade-off for the maintainer.
- D5 (new): the "sync set if non-empty" rule would silently lose the cleanup if a future wasmoon defined some keys synchronously and the rest later; nothing breaks, the memory just stops coming back. The lockfile pins 1.16.0 (`pnpm-lock.yaml:2936`). A wasmoon version change re-runs D-G and DR1; that is also the moment for a permanent browser-branch guard.
- D6 (new): B5 enables the CDP Runtime domain, which keeps console-argument objects until discarded. E4's discard before each GC read is now load-bearing for DR1, DR3 and D1.

## Rewrite alternative
Not required. Gate 1 r1, r2 and r3 each found "Simpler path: None found", and the advisor keeps the mechanism (MC-697 point 1 not triggered).

## Finding dispositions
Sections below: Gate 1 r4 (v5), Gate 1 r3, Advisor, then Gate 1 r2 and r1 carried from v3.

## Gate 1 r4 dispositions
Gate 1 r4 [REJECT] (`Agents/stages/1716/gates/gate1r4.md`): one SUBSTANTIVE and two EDITORIAL findings. Per MC-10696 (`Agents/mc/1716.md`), v5 applies only these, and a fresh checker confirms the edits against the verdict. Mechanism, tests, mutants and every other row are unchanged.
- S5 (plan-level, DR1 and "Decidable branches"): ADDRESSED.
  - (a) DR1 bullet "(v5, S5) Time bound on the pre-release segment": one scripted CDP/adb sequence with elapsed time recorded at every step; under 240 s at `release()`. It is measured from L0, the first of two consecutive equal `luaTotal()` polls at 5 s, which is the verdict's "last ring change" variant of DR3's T0 rule. Wall time cannot be read off the ring: the `lua` totals carry no timestamp (P18).
  - (b) DR1 bullet "(v5, S5) Pre-emption void rule", plus a new branch in "Decidable branches". It covers the verdict's three cases: `before` `null`, `moduleRef()` `null` at `__dr1w`, and `released: false` with `linearBytes()` `null`. Two widenings, each decided by the same at-once `linearBytes()` read, for the checker to rule on:
    - (i) N1 or N2 false. A pre-emption after `__dr1w` is set restores the keys, which makes N1 false, and can let the module be collected, which makes N2 false. Without this they would misroute to "investigate the glue" or "fix the meter". N1's branch, N2's text and the `released: true` line now defer to the void rule when that read gives `null`.
    - (ii) Elapsed under 240 s at the failing read is a code defect (the countdown fired early), not a void. "Repeat faster" cannot help there, and a build with a short countdown would otherwise be voided forever.
  - (c) Recorded as soft and optional inside the void rule (D1); it never binds.
  - Class (iv): one clause added to "Why no read fails on a correct build". No table cell changes for S5.
- E16: ADDRESSED.
  - "Decidable branches" B1 = 0 line: the verdict's text verbatim ("B3 names which: `null`, the build failed; a number with B1 = 0, the chunk failed").
  - B5: a note that the warn text is stripped from builds and B5 is kept only as a cheap guard. The class (iv) B5 producer cell says "stripped from builds". P14 says "stripped in app builds". A3's reason is marked as not holding.
  - DR1's void rule: REBUTTED IN PART (wording only), for the checker to rule ACCEPTED or NOT ACCEPTED. That rule applies only when a post-release read shows a non-null `linearBytes()` (its own condition). So B3's `null` case cannot occur there, and "a number with B1 = 0" does not separate its two causes. The silent B5 pointer is removed as the verdict asks. The discriminator named instead is the same read's `__dr1w.deref()`: defined means the drop did not happen; `undefined` means a factory was rebuilt without a noted engine.
- E17: ADDRESSED with the verdict's first option. Each DR3 poll from T0 returns `JSON.stringify([b === null, hasNtop()])` by value, so the post-`null` `hasNtop()` read belongs to the first-`null` poll. D1's window adds no command. A string keeps E4's "returns a primitive" rule.
- r4's rulings on the r3 rebuttals R-a..R-d and on removing `C`: ACCEPTED; nothing to change.
- Edit list (v4 to v5): header version and v5 note; DR1, two new bullets plus qualifiers on N1, N2 and `released: true`; DR1 void rule, E16 wording; DR2 B5 note; DR3 poll, binding and D1 wording; class (iv) B5 cell and the "correct build" clause; "Decidable branches", N1 qualifier, a new pre-emption branch and the B1 = 0 line; this section; the A3 note; P14 and a new P18; the Open items "Not run" and "Artifacts" lines.

## Gate 1 r3 dispositions
- S4 (plan-level, DR2/DR3/Open items): ADDRESSED. DR2 and DR3 bind on B1..B5, readings only a rebuilt working engine produces; the class (iv) table shows each read's value under K1..K6. Open items carry the traced fixture facts, and no row binds on visible text. Four parts of r3's suggested fix text are REBUTTED, each for the reviewer to rule ACCEPTED or NOT ACCEPTED:
  - REBUTTED R-a, "`turns` restarts: it reads lower than before the release" (gate1r3.md:49): `turns` is `STATE.turns`, a chunk-level local of the editInput engine incremented once per editInput call (`gen-combined.mjs:161`, `:207-213`). DR1 has one send before the release and DR2 one after; both values equal the editInput calls of one send, so they are equal, not lower, on a correct build. Not bound. MC-10691's reset is covered by B1 (a new engine was created and its chunk ran).
  - REBUTTED R-b, "`linearBytes()` ... at least 69.2 MiB" (gate1r3.md:45): 69.2 MiB is TL-1's measured figure (findings `:37`, `:44`), not a property of the card. A rebuild grows from a fresh 16 MiB module rather than from one that already held the chat's engines, so the final size may differ by a growth step. The card-derived floor is 64 MiB (67,108,864 B): 64 strings of at least 1 MiB held at once (`gen-combined.mjs:356`).
  - REBUTTED R-c, chat-variable reads (`inputScan`, `outputScan`): no measurement hook reads chat variables through CDP as primitives (advisor grep, PARTIAL), and B1/B2 already prove the handlers ran in a new engine. Not added.
  - REBUTTED R-d, `mode:input`/`mode:start`/`mode:output` "equal to a warm send's (4 each)": equality across a cold and a warm send is unverified, so it could fail on a correct build. B2 binds `>= 1` on `mode:input` only; the raw counts are recorded soft beside the same launch's pre-release send.
  - r3's "keep `C` only for a future Lua-built visible output": `C` is removed (C7); no current card needs it.
- E13: ADDRESSED (Expected files): `factoryControl.constructed = 0; factoryControl.failNext = false` beside `createdEngines.length = 0` in the engineCache `beforeEach`.
- E14: ADDRESSED: I-T6(e) reads "a build that fails in the constructor or in `getLuaModule`"; R9 records the mount-throw gap as accepted. The mount stays where it is.
- E15: ADDRESSED: DR3's window starts at T0 (two consecutive equal `luaTotal()` polls after the reply), ends at T0 + 10 minutes, ring reset at T0; A4 covers a T0 that never comes.
- r3's resolved table (r1 S1, S2, E1..E7; r2 S3, E8, E10..E12): unchanged rows, not reopened. r2 E9: superseded by S4 (C7).

## Advisor dispositions
- C1 ADDRESSED (v4 delta). C2 ADDRESSED (DR2, B1..B5 as written; B5 widened by A3). C3 ADDRESSED (DR3). C4 ADDRESSED (T0). C5 ADDRESSED (F1/F2). C6 ADDRESSED (N1 and the void rule; widened by A1 and A2). C7 ADDRESSED. C8 ADDRESSED (Open items). C9 ADDRESSED (class (iv) table and the two-sided test table). C10 ADDRESSED. C11 ADDRESSED (I-T6(e), R9). C12 ADDRESSED (P11..P16; D1, D2, D5, D6). C13 ADDRESSED (above).
- D1 ADDRESSED as a soft DR3 reading, reported beside DR1. D2 recorded as a maintainer follow-up (Open items). D3 respected (rebuttals R-a, R-b). D4 ADDRESSED (N1, A6). D5, D6 ADDRESSED (risks).
- "DO NOT" list respected: mechanism, window rule and mount location unchanged; no fixture, visible-output card or permanent browser-branch test; no binding on `turns`, chat variables, 69.2 MiB or "4 each"; the runner chooses no branch from card source; no RESOLVED row edited beyond C6 and C10 (A1/A2 sit inside C6's DR1 additions); no CDP call inside D1's natural reading; the advisor probe is cited as diagnostic only.
- Designer additions (derived from the rule in C9; for the reviewer to rule on):
  - A1, N2 WeakRef alive pre-release: without it, "dead by +120 s" passes vacuously if `moduleRef()` targets an object the factory does not retain (a meter bug); no unit test covers `moduleRef()` itself.
  - A2, `S0`/`S1` ring sums on a void run: makes C6's "same product finding" decidable as C5 is, and routes K6 (factory left set) to a code defect instead of the maintainer.
  - A3, B5 listens to `Runtime.exceptionThrown` and to `warning`: the first text is a thrown `Error` that may surface as an exception rather than a console call; the second is a `console.warn` (`index.js:738`). With `error` only, B5 could pass on K1. (v5, E16) This reason does not hold: the warn text is stripped from builds, so B5 can pass on K1 either way, and B1 and B3 catch K1. The wider listening is kept because it is harmless.
  - A4, T0 that never comes: without it E15's start mark is undecidable when Lua never goes quiet.
  - A5, fixture hash check: the advisor's branch "check the fixture hash" needs the expected hash in the plan.
  - A6, DR3 `hasNtop()` at T0: the DR3 "keys gone" read has N1's vacuity otherwise.

## Gate 1 r2 dispositions (carried from v3; r3 marked all RESOLVED)
- S3: ADDRESSED (TT3 compares `JSON.parse` values; fixed `TT3_CARD`; MT-I3 kill; non-vacuity; `time 1e20` fallback; AC-T4 restated; designer probe EXECUTED).
- E8: ADDRESSED (formula with the measured `before` governs). E9: ADDRESSED in v3, superseded by S4 in v4. E10, E11, E12: ADDRESSED as v3 states.

## Gate 1 r1 dispositions (carried; r2 and r3 marked all RESOLVED)
- S1 (TT1g option b, G1), S2 (DR1 binds MC-10695), E1 (TT2 race sentinel, `untilReal`), E2 (#1651 MT5 EQUIVALENT, TT5(b) unreachable), E3 (exact window), E4 (CDP hygiene), E5 (TT3 shrunk), E6 (G2 demotion), E7 (R2 wording).

## Premises
- P1, INHERITED (Gate 1 r1 ACCEPTED; r2 re-checked from source; advisor VERIFIED): a counter-gated synchronous release is equivalent to I-T1/I-T2.
- P2, INHERITED (Gate 1 r2 EXECUTED `window.mjs`): the browser glue defines synchronously inside the constructor; node defines after the build.
- P3, INHERITED FROM inv1: deleting the added keys frees the module.
- P4, INHERITED: no other retainer in `scriptings.ts`. G2 and DR1 test this.
- P5..P10: INHERITED FROM v3 (each REOPENED and VERIFIED there; r3 re-checked P5..P8 and P10 from source; P9 EXECUTED).
- P11, REOPENED (VERIFIED this session): ring producers. `engine:create` is noted only after `createEngine` and the wrapped chunk succeeded (`scriptings.ts:1347-1370`; a chunk error leaves at `:1354` or `:1360`). `mode:input` is noted only when `onInput` was found and its awaited call completed (`:1405-1408`, `timedLuaCall` `:1710-1718`); handler errors are caught at `:1484-1486` without a note. The `lua` counts are per-entry sums outside the 2000-record ring (`chatPhaseRing.ts:114-127`, `:245-259`); `reset()` clears them (`:130-137`); the global is (re)assigned at each note (`:250`). `linearBytes()` is `null` without a factory (`scriptings.ts:1608-1614`).
- P12, REOPENED (VERIFIED this session): fixture facts from `gen-combined.mjs`. ALLOC1715 (`:356-357`): one `input` trigger; `onInput` holds 64 strings of `string.rep('x', 1048576) .. tostring(i)` in a table at once, drops it, calls `collectgarbage()`, returns `nil`; no edit-mode subscription. HEAVY1462 (`:207-263`, triggers `:309`): the same Lua code in `start`, `input`, `output` and `manual` triggers; subscribes to `editInput`, `editOutput`, `editDisplay`, `editRequest`; `editInput` trims trailing whitespace and counts `turns`; `editOutput` and `editDisplay` return their input; `onStart`, `onInput`, `onOutput` write chat variables and return nothing; `onOutput`'s `setChat(id, -1, last.data .. '')` is an identity. Neither card contains `async(`. Fixture bytes: EXECUTED `Get-FileHash` this session on `fixture-combined\risu1715.bin`: 659,364 B, SHA-256 `71283434…a076`, equal to TL-1 findings `:8`.
- P13, INHERITED FROM advisor (EXECUTED by the advisor; diagnostic, node simulation of the glue's browser branch, not WebView evidence): three consecutive build / Lua run / close / restore cycles each recorded 118 synchronous added records, ran Lua correctly, restored the accessor set to baseline, and all three modules were collected; a control without the restore kept both modules alive.
- P14, REOPENED (VERIFIED this session): wasmoon 1.16.0 `dist/index.js`: `inetNtop4` is in the define-if-absent library-symbol list (`:1382-1383`); `buffer`/`asm` are defined unconditionally (`Va`, `:1274`); `Tried to call a function after closing lua state` is a `console.warn` (`:737-738`), stripped in app builds ((v5, E16): `vite.config.ts` applies `strip` with `include: '**/*.(mjs|js|svelte|ts)'` when `command === 'build'`, REOPENED this session; the reviewer EXECUTED the strip on wasmoon's dist file); `LuaFactory`'s constructor calls `LuaWasm.initialize` synchronously (`:1664-1675`); `mountFileSync` (`:1679-1700`).
- P15, REOPENED (VERIFIED this session): every edit-mode call of a card with a `triggerlua` trigger reaches `runScripted` (`scriptings.ts:2061-2067`), whose `ensureLuaFactory` (`:223-224`) and engine creation (`:257-270`) precede the no-listener early return (`:1444-1449`). Consequence: after a release, any Lua call of either card notes `engine:create` (A2); on a warm engine, an unsubscribed edit call notes nothing (insight 5, DR3 card choice). `The Lua factory is not ready` is thrown at `:265-268`.
- P16, REOPENED (grep of TL-1 findings this session): the module's start size is 16,777,216 B and HEAVY1462 stayed there at every L1 mark (`:17`); ALLOC1715 measured 72,548,352 B after its send (`:37`, `:44`).
- P17, INHERITED FROM advisor (VERIFIED by the advisor, not reopened): `MainActivity.kt:518-521` `onPause` does not pause timers (D2 context only, non-binding).
- P18 (v5, S5), REOPENED (VERIFIED this session): the ring's per-entry `lua` totals are `{ count, ms, maxMs, chars }` with no timestamp (`chatPhaseRing.ts:114`, `noteLuaCall` `:245-258`). So DR1's L0 comes from `luaTotal()` polls, not from the ring. The countdown arms at the exit of the last counted call (Stage 2), which a call's own notes precede.

## Open items
- No open product question.
- Fixture facts for the device-runner brief (C8; replaces v3's "the runner decides the branch from card source"): ALLOC1715 is `gen-combined.mjs:356-357`; HEAVY1462's Lua is `:157-263` with its triggers at `:306-309`. Both cards' visible output is an identity (ALLOC1715 has no visible Lua output; HEAVY1462's edit handlers return their input, `editInput` trimming only trailing whitespace), so no row binds on visible text and the runner chooses no branch. The runner uses the `.bin` named under "Device rows" and checks its hash.
- Maintainer follow-up D2 (not this PR): whether the release should also happen when the app is hidden, given that a backgrounded WebView may delay the 5-minute timer. Recommended: record as a follow-up ticket proposal after DR3 and the D1 reading are in, since D1 shows whether memory comes back without a forced GC at all.
- Maintainer information D1: the soft natural-GC reading from DR3 is reported beside DR1's result.
- Orchestrator note (advisor): if round 4 rejects substantively again on a device-row specification, stop revising rows and ask the maintainer whether device evidence beyond DR1 (MC-10692, MC-10695) is required for merge.
- Not run in this revision: no vitest, no `pnpm check`, no device. EXECUTED only: `Get-FileHash` on the fixture `.bin` (v4). v5: no execution; it reopened `vite.config.ts` and `chatPhaseRing.ts` by reading them.
- Artifacts: v4 was `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\plan\PLAN-v4.md`. v5 is `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\plan\PLAN-v5.md`, made with the scratch `v5-apply.mjs` and `v5-blocks.txt` in the same folder. No repository write, no git or index operation, no device touched, no process left running.
