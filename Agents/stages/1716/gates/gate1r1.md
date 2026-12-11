[REJECT]

# #1716 TL-2 Gate 1 round 1: designer plan v1

## Summary
- The core mechanism holds. P1 is ACCEPTED: a synchronous release gated on a counter raised at the first statement of the Lua path is equivalent to I-T1/I-T2 for every engine use inside `scriptings.ts`. The only uses outside the counted span are detached Lua continuations, which R2 names, and wasmoon's own `isClosed()`-guarded finalizer and loop exits. I traced this from source (below). The glue timing, the conditional and unconditional accessor sites, MT8/MT8b equivalence, I-T7 and the build race all check out against wasmoon 1.16.0 `dist/index.js`.
- Two SUBSTANTIVE findings. Both are plan-text fixes; neither changes the mechanism.
  - S1: TT1g cannot work in its named fixture. Earlier tests in that file already built factories, so the TT1g call adds 0 accessors and replaces only 2. I confirmed this by running it.
  - S2: DR1 leaves MC-10692's required observation ("memory really comes back before merge") non-binding, and gives no threshold for when the contingency question fires.
- 7 EDITORIAL findings follow, including: TT2's stated MT2 failure mode is wrong (B never settles; I confirmed this by running it); the inherited MT5 has no disposition; the R4 window can be made exact cheaply; DR1 needs CDP hygiene; TT3's cost; the G2 demotion wording; and R2's wording.
- No new product trade-off found. Rebuttals from a previous round: none (round 1).

## Findings

### S1 SUBSTANTIVE (fix-in-this-PR): TT1g's precondition and base failure are false in `scriptings.engineCache.test.ts`
- The plan puts TT1g in the engineCache file, in a new describe "idle release (TL-2)" (Expected files). It takes a snapshot "before the call" and requires at least 100 added accessors, with the base failure "about 118 keys still present".
- That file runs `vi.resetModules()` and re-imports `scriptings` in every `beforeEach` (`scriptings.engineCache.test.ts:78-90`). So every T4.x test before the new describe builds its own `LuaFactory`, and none is ever released: the base has no release, and after the fix the countdown is a real 5-minute timer.
- The glue defines the ~116 library-symbol names only when they are absent (`index.js:1382-1383`, `Object.getOwnPropertyDescriptor(globalThis,a)||Object.defineProperty(...)`). Only `buffer` and `asm` are overwritten (`:1274`). So any later build adds 0 and replaces 2.
- EXECUTED: `probe.mjs` (below) in node v24.19.0 with the installed wasmoon 1.16.0 printed:
  - `factory1 ... after build {"added":118,"replaced":0}`
  - `factory2 after build {"added":0,"replaced":2}`
- Consequence: TT1g fails its precondition both before and after the fix, and its stated base failure cannot occur. MT7 is then killed only by G1 and G2, and G2 may be demoted.
- Fix, either of:
  - (a) put the ≥100-accessor reproducer where it is the worker's first wasmoon build (the luaMemory file's G1 already is; use a fresh file or the first test of a file); or
  - (b) restate TT1g as "every accessor added or replaced during this call is absent, or restored to its previous getter, after the idle release". Then the precondition is "≥ 1 recorded key" (`buffer`/`asm` replaced), and the base failure is "the `buffer` getter is still this factory's".

  Vitest 4.1.12 isolates each file (the default `isolate: true`), so the first build of a file starts from a clean `globalThis`.

### S2 SUBSTANTIVE (fix-in-this-PR, plan section "Device rows"/"Open items"): DR1 does not bind the observation MC-10692 requires
- MC-10692 (Agents/mc/1716.md:13-17) is the maintainer's acceptance condition: "Note 9 rows in the PR then check that memory really comes back on Android, before merge". It is not an agent-suggested performance bar.
- DR1 binds only that the WeakRef is cleared, `inetNtop4` is absent and `linearBytes() === null`. The PSS fall is "soft" (citing MC-7895). The contingency question fires only on "a collected WeakRef with no PSS fall".
- A partial fall, for example 8 MiB against an expected ~60 MiB on ALLOC, is neither "no fall" nor a met bar. The session would then judge MC-10692 alone, and the plan says it makes no recommendation.
- Fix: state the reading that counts as "memory comes back". For example: at +120 s, the median of n = 3 shows PSS (or Private_Dirty) falling by at least half of (`before` linear bytes − ~2 MiB) for each card. Anything below that is the H2 contingency, and the session asks (a)/(b)/(c) before merge. Keep the exact size of the fall soft. Bind only the decision rule that decides whether to ask.
- DR1 can otherwise show what MC-10692 needs: the WeakRef plus the PSS read against linear bytes separates H1 from H2.

### E1 EDITORIAL: TT2's expected MT2 failure is "B never settles", not "B's res is not 1"
- When a closed engine's JS-wrapped Lua function is called, wasmoon warns and returns `undefined` (`index.js:735-740`: `if (this.callbackContext.isClosed()) { console.warn('Tried to call a function after closing lua state'); return; }`). `async`'s `step` is that wrapper (`result:finally(step)`, `scriptings.ts:1959-1962`). So the outer `Promise.create` never resolves, and B's `await settleLuaCall(...)` hangs.
- EXECUTED (probe part b): I closed the engine while `onStart = async(function() hold():await() return 1 end)` waited, then resolved `hold`. Output: the warning, then `after close + resolve: pending` after 300 ms.
- MT2 is still killed, but only by the 20 s test timeout. Bound B with a race against a real-timer sentinel (vitest's own timers, not the faked `setTimeout`) and assert that it settles with 1, so the kill is crisp.
- The T4.7 fixture's `await new Promise(res => setTimeout(res, 50))` also stalls under faked `setTimeout`. Name the replacement, for example `vi.waitFor` or an advance.

### E2 EDITORIAL: give the inherited MT5 an explicit disposition
- #1651's MT5 is "in-mutex factory check removed → TT5(a)" (`Agents/stages/1651/PLAN.md:281`). This plan reuses the id for "counter raised inside the mutex" and keeps the check "as an assertion; it can no longer fire".
- Under the counter design, removing the check is an EQUIVALENT mutant: unreachable. Record it as such, with the inherited id mapped. Do the same for the inherited TT5(b) "two live modules" scenario, which the counter makes unreachable (I-T1 via TT5b plus the kept check).

### E3 EDITORIAL (advisory for R4): an exact capture window costs a few lines, without host detection
- In a browser or WebView, every `globalThis` define happens synchronously inside `new LuaFactory`:
  - `LuaFactory` → `LuaWasm.initialize` → `initWasmModule` (`index.js:1674`, `:1396`);
  - the glue's only `await` is `await import('module')` in the node branch (`:1252`, inside `if(n)`);
  - `Va` and the symbol list are at `:1274` and `:1382-1383`.
- EXECUTED in node: the synchronous diff right after the constructor was `{"added":0,"replaced":0}`, and 118 after the build.
- So: take the snapshot before the constructor and diff synchronously after it. Use that set if it is non-empty, otherwise use the post-build diff. That is exact on all four app hosts, which are all browsers or WebViews (no foreign window), and still correct under vitest.
- My search for other main-thread definers: app code defines `__risuTaniumErrors`/`__risuTaniumBusy`/`__risuTaniumBack` at module top level, and those modules load statically via `globalApi.svelte.ts`, so they are not in the window. The installed onnxruntime-web `dist/*.mjs` has 0 `defineProperty(globalThis` hits. R4 stays hypothetical. Either keep the plan's version with R4 recorded, or take this. The choice does not block.

### E4 EDITORIAL: DR1 and DR3 procedure hygiene
- Any CDP `Runtime.evaluate` that yields a RemoteObject for the module, `HEAPU8` or `w.deref()` is held by the DevTools object group and pins the module. inv1 §2 already hit the same kind of probe artifact (`weak_refs_keep_during_job`).
- Evaluate binding checks as primitives (`w.deref() === undefined`, with `returnByValue`), never print the deref'd object, and release object groups before each GC read.
- DR3: keep the WebView in the foreground with the screen on for the 5 min 10 s, because of Android timer throttling (R5). Record the wall time at which `linearBytes()` turned null.

### E5 EDITORIAL: TT3 repeats a 300 s-timeout sweep
- The golden-parity case has a `300_000` timeout (`tests/scriptings.chatReaders.test.ts:380-400`). Repeating it after a release can double a slow CI shard.
- MT-I3 (rebuild without the `json.lua` mount) is also killed by TT1's post-release call. `luaCodeWrapper` starts with `json = require 'json'` (`scriptings.ts:1853`), so the chunk raises and `runScripted` rethrows (`:1350-1355`, no trip).
- Consider repeating one seed, or `READERS_CARD`, after the release, and keep TT3 as a compatibility guard.

### E6 EDITORIAL: say what G2's demotion means in CI
- Say whether a demoted G2 leaves the suite, becomes skipped, or moves to the D-G scratch diagnostic.
- State that MT4 stays killed by TT1, and MT7 by G1 plus TT1g as fixed under S1. Then a demotion loses no mutant coverage.
- The demotion rule itself is acceptable. A GC flake in a CI shard should not gate merge when DR1 binds the same property on the device.

### E7 EDITORIAL: R2 wording
- A detached continuation whose engine was closed never settles: it warns, and its Lua promise is never resolved (E1).
- It keeps the module reachable until the JS promise it awaited settles, because that promise's `.finally` reaction holds the wasmoon wrapper. Settling the continuation itself does not release it.
- The behaviour is identical to eviction today (`scriptings.ts:1688`) and to a trip-abandoned `settleLuaCall`. "No new error behaviour" is correct.

## P1 check (the brief's first question)
All by reading source in the worktree at origin/main 4eaae6901; nothing executed except where noted.
- Engine owners: `luaFactory` and the per-mode `engines` maps are module-local. Every engine creation or use is inside `runScripted`:
  - `ScriptingModes` appears only at `:192`, `:1589`, `:1592` and the meter (`:1618`);
  - `createEngine` only at `:269`;
  - `.engine` reads only at `:1347`, `:1402` and in `closeEngineState`.
- Exports: `runScripted`, `runLuaEditTrigger`, `runLuaButtonTrigger`, `runLuaInteractionTrigger`, `luaCodeWrapper`, `chatRowsOf`, `LUA_ENGINES_PER_MODE_FLOOR`. Non-test callers are only `triggers.ts:1765`, `scripts.ts:442`, `index.svelte.ts:2946/2953` (inside `raceAbort`; the abandoned run still runs to its own return, so it stays counted) and `messageActions.svelte.ts:198/264`. `src/lib` has no `runScripted` or wasmoon caller (Studio and SideBars included).
- `__registerEditListener` (`:278`) only adds to a Set, and is called only from Lua code running inside a counted call.
- The time-cap `setImmediate` path (`luaTimeCap.ts:156-205`) is inside `settleLuaCall`/`runLuaChunk`, which are awaited in the span. On a trip, `settleLuaCall` returns early while the chunk or handler may still be pending; that is the R2 class.
  - The abandoned `runLuaChunk` resumes only through `thread.isClosed() || stopped()` → throw. Its `finally` is guarded by `global.isClosed()`.
  - The hook (`luaTimeCap.ts:76-96`) runs only inside Lua execution.
- wasmoon-internal: the `FunctionTypeExtension` FinalizationRegistry callback (`index.js:628-633`) is guarded by `isClosed()`, and runs as its own task, so it cannot interleave with a synchronous release.
- Ordering: `runScripted` is `async`, so `luaCallsInFlight++` placed before `await ensureLuaFactory()` (`:223-225`) runs synchronously at the call. A call that has entered but not reached its mutex, or is entering a new mode, is counted.
  - A `try/finally` around the existing `return await modeRecord.mutex.runExclusive(...)` adds no microtask tick, so I-T4 holds.
  - The release cannot interleave with a synchronous Lua stretch, because it runs in its own timer task.
- Python never touches `engines.get('lua')` (`resolveEngineState` keys by type, `:1667`). Pyodide runs in a Worker (`:2128`).
- Build race (I-T7): a build starts only when `luaFactory` is unset (`:1568`), always inside a counted call, so the release's `!luaFactory || counter > 0` gate makes "release during a build" a no-op. TT7's base failure is real: the meter's `luaFactoryPromise = null` at `:1628` lets Q start a second build.

## Other checks (brief items)
- Root cause and glue timing (inv1, P2): consistent with source.
  - `Va` defines `buffer`/`asm` unconditionally (`index.js:1274`).
  - The library-symbol list is define-if-absent (`:1382-1383`).
  - The getters only warn: `Wa` is warn-once, `Wa=a=>{Ya||={};Ya[a]||(Ya[a]=1,...,z(a))}`.
  - The second list's `Xa` defines on the Module object `e`, not on `globalThis`.
  - `LuaFactory` is at `:1664-1707`.
- MT8 and MT8b: ACCEPTED as equivalent. Neither `closeEngineState` (`global.close`, `cap.dispose` → `removeFunction`) nor wasmoon reads these globals; they exist only for user code. A pre-existing descriptor that a build replaced must have been configurable, or the glue's `defineProperty` would have thrown, so restore cannot throw.
  - MT8b: after an early restore the getters are gone either way, and the later restore skips them by the identity check.
- Fake-timer tests:
  - Faking only `setTimeout`/`clearTimeout` leaves `setImmediate` (`runLuaChunk`) and node's file read for `glue.wasm` real.
  - `vi.waitFor` and vitest's test timeout use saved real timers.
  - TT1, TT4, TT5a/b/c and TT7 kill their named mutants by the reasoning given (traced). TT5c's microtask order kills MT6 because the release's continuation is queued before C's `ensureLuaFactory` resumption, and C then meets the in-mutex check.
  - TT2: see E1. TT1g: see S1.
- GC test G2: realistic.
  - inv1 executed the same wasmoon calls in node and saw finalization on the next `gc()` once the keys were deleted.
  - In the luaMemory file, no retainer is visible: the `console.log` arguments are strings, the fetch mock holds Responses, and the new mock holds WeakRefs only.
  - The demotion rule is acceptable (E6).
- Hosts (I-T5): one path. The snapshot is taken before the constructor, so it covers both glue timings (execution in node; source for browsers).

## Simpler path (advisory, MC-777)
- The complexity comes from wasmoon's debug glue, not from the subsystem. The counter-gated synchronous release is already simpler than #1651's "take every mutex and re-read" form, and removes the mode-creation race class outright.
- One alternative: patch wasmoon's `dist/index.js` (the repository already carries `patches/svelte-5.57.3`) to drop `Va` and the symbol-list defines. That removes the helper, but it is pinned to the version and is silently lost on an upgrade; the helper is version-independent. Not preferable.
- E3 is the only simplification worth taking. None found that removes a failure class.

## Evidence
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1716` at origin/main 4eaae6901. The only untracked files there are `Agents/mc/1716.md` and `Agents/stages/1716/` (git status). The dependency is the main checkout's `node_modules` (wasmoon 1.16.0 `dist/index.js`, 1729 lines; vitest 4.1.12).
- Read: PLAN.md, gates/inv1.md, Agents/mc/1716.md, `Agents/stages/1651/PLAN.md:232-281`, `scriptings.ts` (`:150-310`, `:480-505`, `:1330-1740`, `:1850-2121`), `luaTimeCap.ts` (all), `scriptings.engineCache.test.ts` (all), `tests/scriptings.luaMemory.test.ts` (all), `tests/scriptings.chatReaders.test.ts` (`:1-90`, `:370-424`), `vitest.config.ts`, `vitest.setup.ts`, and wasmoon `index.js` (`:300-350`, `:425-445`, `:620-640`, `:725-760`, `:1240-1256`, `:1271-1274`, `:1382-1420`, `:1660-1729`).
- Greps:
  - callers of `runScripted`/`runLua*` in non-test `src`: 7 call sites listed above, COMPLETE for that pattern;
  - `ScriptingModes|luaFactory|.engine` in `scriptings.ts`;
  - `defineProperty\((globalThis|window|self)` in non-test `src`: 3 app hits plus test rigs;
  - `new LuaFactory|from 'wasmoon'|scriptSandbox` in non-test `src`: `scriptings.ts`, `luaTimeCap.ts`, mcp/script (Worker only);
  - onnxruntime-web dist `.mjs`: 0 hits for `defineProperty(globalThis`.
- EXECUTED: `node probe.mjs` (node v24.19.0, wasmoon resolved from `C:/Projects/RisuAI/package.json`, plain node, not vitest). Exit 0. Output:
  - `factory1 sync-after-ctor {"added":0,"replaced":0} after build {"added":118,"replaced":0}`
  - `factory2 after build {"added":0,"replaced":2}`
  - `Tried to call a function after closing lua state`
  - `after close + resolve: pending`
- Not executed: none of the plan's tests (none exist yet), `pnpm check`, any browser or device run. The browser synchronous-define timing and every mutant kill except S1 and E1 are reasoning from source.

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r1\probe.mjs` (scratch probe)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\g1r1\verdict.md` (this file)
- No repository file written; no git or index operation; no device touched.
