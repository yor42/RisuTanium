STATUS: H1 CONFIRMED (VERIFIED by execution, node and headless Chrome); H2 not needed to explain the finding

# #1716 TL-2 inv1: why release() plus GC returned no PSS

## Summary
The released wasmoon module is still reachable. wasmoon 1.16.0's Emscripten glue installs about 118 accessor properties on `globalThis`; each getter closure's scope chain holds the module object `e`, which holds `HEAPU8` and so the grown `WebAssembly.Memory`. About 116 of them are defined only if the name is not already a global, so the FIRST module created in a page is pinned for the page's life, not replaced by later factories. Neither `release()` nor a GC can free it. Deleting those globals after the release makes the module collectable and, in headless Chrome, the renderer private memory fell 102.6 -> 29 MiB. The TL-1 pattern (no drop, rebuild adds memory) reproduces exactly in Chrome without the fix.

## Environment (VERIFIED)
- Installed wasmoon 1.16.0 (`C:\Projects\RisuAI\node_modules\wasmoon\package.json`; `package.json:91` range `^1.16.0`). The worktree `C:\Projects\RisuAI\.claude\worktrees\1716` has no node_modules, so the main checkout's was used. `dist/index.js` is a 151,652 B UMD with the Emscripten glue inlined; `glue.wasm` 271,581 B.
- Node v24.19.0 `--expose-gc`; Chrome desktop (`C:\Program Files\Google\Chrome\Application\chrome.exe`, headless=new, own profile under scratch, killed at the end, 0 leftovers checked). Windows 11. Playwright is not installed (`require.resolve('playwright')` failed); raw CDP over node's WebSocket was used instead.
- Scratch: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1716\inv1\` (exp1.mjs, exp2.mjs, exp3.mjs, exp3b.mjs, page.mjs, path.mjs, out-plain.txt, out-del.txt, heap snapshots).
- No repository file written; no device touched.

## 1. Source trace (VERIFIED, reading)
Retainers in `src/ts/process/scriptings.ts` (worktree at origin/main 4eaae6901):
- Module-level state is `luaFactory` (line 35), `luaFactoryPromise` (193), `ScriptingModes` (192). `release()` (1615-1630) closes every `lua` state under its mutex, deletes the `lua` entry, then sets `luaFactory = undefined` and `luaFactoryPromise = null`. That removes every reference scriptings.ts holds to the factory. `closeEngineState` (1639) leaves `chat/subject/setVar/getVar` on the dropped state, which is itself dropped; nothing in the factory graph points out to them in a way that matters.
- Engine closures (`__registerEditListener`, `declareAPI` functions at ~278-500, the time-cap hook from `lua.module.addFunction` in `luaTimeCap.ts:76`) point from the module graph outward or are module-internal (wasm function table). `onTrip`/`tripSignal` are held only by the dropped state. The only timer is the `sleep` setTimeout (line 492), transient. The `abort` listener (1394) is `once` on the caller's signal. The meter object itself holds only `meter.linearBytes/release` closures, which read the module-level `luaFactory` variable (not a captured factory), so it retains nothing.
- No `FinalizationRegistry`, `WeakRef`, module-promise cache or static `Module` in scriptings.ts. In wasmoon `dist/index.js` no FinalizationRegistry/WeakRef/`WebAssembly.Memory` constructor is used (grep: 0 matches); the memory is created by the wasm instance. The pinning retainer is in the Emscripten glue (section 2).
- Other wasmoon user: `src/ts/process/mcp/script/scriptSandbox.ts:248` and `script.worker.ts:8` run in a Worker (own global); they do not affect the page's globals and the same mechanism would only live as long as that worker.

## 2. Mechanism (VERIFIED, execution plus source)
Source in `node_modules/wasmoon/dist/index.js` (Emscripten debug-assertion helpers kept in the shipped glue):
- `function Va(a,b){ "undefined"!==typeof globalThis && Object.defineProperty(globalThis,a,{configurable:!0,get(){Wa(...)}}) }`, called for `buffer` and `asm`: unconditional, so a later module overwrites them.
- A list of about 116 "library symbol" names (`writeI53ToI64 ... inetPton4 inetNtop4 ... getCalls ... FS_unlink _setNetworkCallback`, `.split(" ").forEach`) does `Object.getOwnPropertyDescriptor(globalThis,a) || Object.defineProperty(globalThis,a,{configurable:!0,get(){...Wa(b)}})`: defined once, NOT replaced by later modules.
- Each getter closes over the glue's instantiation scope, which contains the Module object `e` (with `HEAPU8`, hence the wasm memory).

Evidence:
- Node, pure wasmoon (exp1.mjs, 7 engines with injected functions, 64 MiB Lua string alloc and drop, linear memory 69.2 MiB, `close()` on all engines, factory reference dropped as `release()` does, 4x `gc()` plus 2 s plus 4x `gc()`): `LuaFactory`, `LuaWasm` wrapper, all 7 engines and the initial memory ArrayBuffer are finalized; the Emscripten module object stays ALIVE (no finalizer fires); `external` stays 71.0 MiB, rss 127.7 MiB (start 55 MiB). The `hook` variant (an `addFunction` count hook per engine, as installLuaTimeCap does) is identical.
- Heap snapshot (exp1b-plain.heapsnapshot, taken without any WeakRef deref so the keep-alive list is not a root; path.mjs BFS skipping weak edges) retainer path for the object owning `HEAPU8`: `global -> get (closure) "get inetNtop4" -> system/Context (context) -> system/Context (previous) -> Object (e)`. The first snapshot (taken right after a `deref`) showed only the `weak_refs_keep_during_job` root; that was my own probe artifact and was discarded.
- 118 accessor keys appear on `globalThis` after the first factory build (exp1: added 118, accessors 118).
- Two modules (exp2): both stay reachable; the first via `get inetPton4`, the second via `get buffer`. exp3 without deletion: A (70.9 MiB external) never finalized; B built after A ext 140.1 MiB; B is finalized only after C is built (C's `buffer`/`asm` overwrite B's); A and C remain.
- Fix probe in node (exp1 `del`, exp3b): deleting exactly the keys added during the factory build, after the engines are closed and the factory dropped, finalizes the module on the next GC: external 71.0 -> 1.9 MiB, rss 127.7 -> 60.9 MiB. Three consecutive build/release/delete cycles each free fully (ext 1.8 MiB after each) and each rebuilt module runs Lua correctly (`1+1 = 2`).
- Page level, headless Chrome (page.mjs: UMD `index.js` and `glue.wasm` served locally, 7 engines, 64 MiB alloc, `HeapProfiler.collectGarbage` x3, waits 1 s, 3 s, 5 s; renderer chosen by pid, Get-Process private memory):
  - plain release (no delete), out-plain.txt: private 96.5 MiB after build, 95.6 after release plus GC, 93.8 after 5 s plus GC; `WeakRef(module)` ALIVE, no finalizer. Same shape as TL-1 (no drop).
  - release plus delete of the 118 added accessors, out-del.txt: private 102.6 MiB after build -> 29.0 after release plus GC -> 27.3 after 5 s; `WeakRef(module)` collected, finalizer fired. Working set 137.7 -> 69.8 -> 68.2 MiB.

So H1 is true and complete for the pure-wasmoon path. H2 did not hold on desktop Chrome: once the module was collectable the pages were returned within seconds.

## 3. Does the real scriptings.ts path keep an extra reference?
Not found by reading (section 1). I did NOT run scriptings.ts itself (it needs the Vite/Svelte app, DBState, fetch of `/lua/json.lua`); my experiments use the same wasmoon calls it makes (`new LuaFactory(url)`, `mountFile`, `createEngine({injectObjects:true,enableProxy:false})`, `global.set` of closures, `addFunction` hook, `global.close()`, drop factory). So: VERIFIED that the glue alone pins the module; INFERRED that no second retainer exists in scriptings.ts (a collected module after a globals delete in the real page build would prove it; see device row below). INFERRED that the Vite production bundle keeps the same defineProperty code (it is in the shipped dist, not stripped; TL-1's Android result matches the plain Chrome result).

## 4. Correction and uncertainty
Minimal ownership correction (proposal, not a refactor): the code that owns the factory lifecycle (`makeLuaFactory` / the release path in scriptings.ts) also owns the wasmoon globals. Record the keys that `globalThis` gains while the factory is built (snapshot `Reflect.ownKeys(globalThis)` before `new LuaFactory`, diff after `await mountFile`, which has awaited the module load) and, after engines are closed and `luaFactory` is cleared, delete them. For the idle-release of TL-2 this makes the module collectable; without it TL-2 frees nothing for the first module of a page, and for later modules frees only when the next factory is built.
- Same-window risks: another Emscripten module loading concurrently (for example Pyodide) could add keys inside the diff window; restrict deletion to accessor-type keys (all 118 are accessors) and/or to the key names seen from wasmoon's own list. Deleting is safe for glue behaviour (getters only exist to warn on a missing symbol); not exercised against a real Lua run inside the app, only in exp3 (Lua ran fine after rebuilds).
- Alternative: a patch of the dependency (`buffer`/`asm` unconditional, others conditional) - heavier, patches a dependency.
- Both A (first module) and any later one must be deleted; deleting only `buffer`/`asm` frees only a non-first module.
- H2 can still mask the gain on Android: UNMEASURED there. INFERRED that wasm memory is an mmap reservation freed by munmap, so PSS should fall when V8 frees the backing store, as it did on desktop Chrome; Android/WebView 156 may delay the ArrayBuffer backing-store free until a later or major GC. The TL-1 +21-23 MiB rebuild figure fits "old module still pinned plus new module" which is now explained by the globals.
- Cold penalty (138-210 ms plus about 22 MiB per rebuild) is unaffected by this finding.

## 5. Proposed Note 9 device-row method (for a later device-tester; nothing run here)
On the MEASURE build (hook `window.__risuLuaMem`), n = 3, same fixtures as L2/L3:
1. Baseline: after send and 60 s idle, renderer PSS and `/proc/<pid>/smaps_rollup` (and sandbox App Summary), plus a heap snapshot or allocation-sampling profile via chrome://inspect for a Module object count.
2. Control (current code): `release()`, then CDP `HeapProfiler.collectGarbage` x3 at +2 s, +30 s, +120 s, reading PSS and `Private_Dirty` after each, plus `smaps` for the largest anonymous mapping (the wasm reservation) before and after; plus a final heap snapshot searching `HEAPU8` and its retainer path (expect `get inetNtop4` etc.). Also `Object.getOwnPropertyDescriptor(window,'inetNtop4')` in the console.
3. Candidate (globals deleted in a MEASURE-only probe: `for (const k of added) delete window[k]` after `release()`): same reads; success = `WeakRef`/finalizer on the module fires (page can create a WeakRef before release through the hook), PSS falls by about the wasm linear growth (about 53 MiB card, expect at least the 16 MiB heavy-chat module), and no PSS drop with the finalizer fired would be H2 (then check smaps, `memory.grow` reservation, and try `Memory.simulatePressureNotification` through CDP).
4. Rebuild: first send after release; PSS delta should be about +16 MiB only when the old module was freed, versus +22.6 MiB currently.
5. Record WebView version, available RAM, and that `performance.memory` is quantized and not a reading (as in TL-1).

## Open items / missing observations
- Native Android WebView 156: nothing measured here. Real app build (Vite bundle) heap snapshot after `release()` not taken.
- scriptings.ts run end to end (jsdom/Playwright) not executed; extra-retainer absence is read-only inference.
- Behaviour of other code that defines the same global names (none found; grep of `src` for LuaFactory limited to the files listed by Grep, 14 files, tests and the worker sandbox).
