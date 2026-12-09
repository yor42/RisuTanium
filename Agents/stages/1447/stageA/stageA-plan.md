STATUS: PLAN READY

# #1447 Stage A: standalone implementation plan (sandbox, allocator, Worker, host, MEASURE entry, harness)

Provenance: designer (Opus), [workflow-dispatch:1447a-designer-1]. Worktree `.claude/worktrees/1447-stage-a`, origin/main 2afae710e, clean. Resolves the accepted chain `Agents/stages/1447/PLAN.md` (v4) -> `replan/plan3.md` (v3) -> `plan2.md` (v2) -> `plan1b.md` (v1) for Stage A only, and applies F1-F6 of `STAGE_REPLAN_HANDOFF.md`. No accepted decision is changed. `[designer choice]` = left open by the chain; `[CONFLICT]` = chain contradicts itself or the Stage A boundary (both readings plus recommendation). Every reproducer and mutant kill is DESIGNED, NOT DEMONSTRATED. Numbers quoted are scratch executions in Node (replan/v4scratch, v3scratch, v2scratch), not the real sandbox.

## Summary
1. New folder `src/ts/process/mcp/script/`: prelude, sandbox (allocator, `growthRefusal`, `blockClass`), Worker entry, host (MC-9737 seam), MEASURE entry, tests. Glue: one MEASURE line in `store2/maintenance.ts`, two markers in `util/checkReleaseDist.mjs`. No forbidden file is touched.
2. Bounds: 10 s by `Worker.terminate()` (MC-9730); 32 MiB counted Lua heap and 128 MiB linear memory, both hard, in one sandbox-owned allocator (MC-9731, derived rules 1 and 3).
3. The Worker imports only wasmoon, the prelude and a type-only-importing pure helper; Lua has no JavaScript bridge. So no key or consent material can be reached (section 6).
4. F5 is met by a second MEASURE-only Worker entry that posts the allocator stats. Fallback: RSS only (section 7).
5. Five `[CONFLICT]`s (C-1 to C-5), each with a recommendation. One derived error-behaviour item goes to the orchestrator (Open items). There is no maintainer question.

## 1. Files

New, all under `src/ts/process/mcp/script/` (v2 Expected files):
- `scriptPrelude.ts`: exports `BASE_ALLOW`, `STRING_ALLOW`, `TABLE_ALLOW` (string arrays), `PRELUDE_LUA` and `RUNNER_LUA` (strings). Imports nothing.
- `scriptSandbox.ts`: exports
  - `runSandbox(glueLocation: string, req: SandboxRequest, opts?: SandboxTestOptions): Promise<WorkerReply>`
  - `installBoundedAllocator(lua, global, bounds): AllocatorStats | null`
  - `growthRefusal(used, delta, nsize, linearNow, bounds): 'heap' | 'linear' | null`
  - `blockClass(n): number`
  - types `SandboxRequest`, `WorkerReply`, `AllocatorStats`, `MemoryReport`, `SandboxTestOptions`.

  Imports only `wasmoon` (value and `import type { LuaWasm }`), `./scriptPrelude`, and `capResult` from `../serverToolText` (pure; it imports only a type, serverToolText.ts:1).
- `script.worker.ts`: browser shell. Imports `wasmoon/dist/glue.wasm?url` and `./scriptSandbox`. Sets `self.onmessage`. Never passes `opts` and never calls `close()`.
- `scriptHost.ts`: exports
  - `ScriptHost`, `ScriptRunRequest`, `ScriptRunResult`, `ScriptArgSchema`, `SCRIPT_CAPS`
  - `ScriptWorkerPort`, `createScriptWorkerPort()`, `createScriptHost({portFactory?})`

  The Lua contract is the module comment (section 5).
- `scriptMeasure.ts`: exports `installScriptMeasure(target = globalThis)`. Sets `__risuScriptMeasure = { run, runWithMemory }` (section 7).
- `scriptMeasure.worker.ts` [designer choice, F5]: the MEASURE-only Worker entry. It is identical to the shell except that it passes `opts.onMemory` and posts one `{type:'risu-measure-script-memory', ...MemoryReport}` message before the reply.
- `tests/` [designer choice for file names]:
  - `luaFixtures.ts`: Lua sources as string constants. Erasable syntax only, so Node can import it.
  - `scriptSandbox.env.test.ts`: A1-A3, A13.
  - `scriptSandbox.result.test.ts`: A6-A9.
  - `scriptSandbox.memory.test.ts`: A4, A5, A14.
  - `scriptSandbox.glue.test.ts`: A15. It needs its own file because it uses `vi.mock('wasmoon')`.
  - `scriptHost.test.ts`: A10.
  - `scriptFolderScan.test.ts`: A11.
  - `scriptMeasure.test.ts`: A12.
  - `scriptHostThread.test.ts`: T1.
  - `nodeScriptWorker.mjs`: the T1 thread entry, not a test file.

  Sandbox, thread and host tests use `// @vitest-environment node`, which matches the scratch evidence. That choice is [designer choice].
- `Agents/Tools/lua-worker/` (Gate 1 F12b), section 8. The harness has no `*.test.*` or `*.spec.*` file: the Agents/Tools README says the root vitest glob would collect them.

Glue edits (exact):
- `src/ts/storage/store2/maintenance.ts`: in `startStore2Maintenance`, inside the existing `if (MEASURE && session !== null) {` block, add `installScriptMeasure()` after `installImportBench()`. Add a static import next to `import { installImportBench } from '../../drive/importBench'`. Precedent: importBench.ts:1-4.
- `util/checkReleaseDist.mjs`: append `'__risuScriptMeasure'` and `'risu-measure-script-memory'` to `MEASURE_MARKERS`.

Not touched: database.svelte.ts, bootstrap.ts, bootDispatch.ts, every rtb/sealed/restore file, vite.config.ts, ci.yml, en.ts and the locales, scriptings.ts, toolCapability/mcp/consent files. `maintenance.ts` is a storage file, but the edit is one call inside a block that folds away. It changes no persisted path.

**[CONFLICT] C-4 (MEASURE fallback site).**
- v2 Open items: if the maintenance.ts block does not run on the Android MEASURE APK, use "any MEASURE-gated boot site".
- Reading 1: any such site, including bootstrap.ts, which Stage A forbids.
- Reading 2: a non-forbidden site.
- Recommend `src/main.ts`, inside a new `if (MEASURE) { installScriptMeasure() }`. main.ts already gates `bootMark` this way (main.ts:35). Use it only if D-pre (section 10) fails.
- importBench is a device microbench installed from the same block, so the block very likely runs on Android (INFERRED).

## 2. Sandbox (scriptPrelude.ts, scriptSandbox.ts)

Allowlist (v1 section 3; do not widen):
- Base: `assert error ipairs next pairs pcall xpcall select tonumber tostring type rawequal rawget rawset rawlen setmetatable getmetatable _VERSION _G`.
- `string`: `byte char find format gmatch gsub len lower match rep reverse sub upper`.
- `table`: `concat insert move pack remove sort unpack`.
- `math` and `utf8`: every member.

Removed (each reason is in v1 section 3):
- `load loadstring dofile loadfile require package`
- `string.dump/pack/packsize/unpack`
- `io os debug collectgarbage coroutine print warn`

Prelude `PRELUDE_LUA` runs with the full libraries before user code (v1 section 3):
1. Set `package.loaded[name] = nil` for every removed library.
2. Delete the disallowed members of the original `string`, `table`, `math` and `utf8` tables in place. This also strips `("x").dump` and `getmetatable("").__index`.
3. Set every global not on the allowlist to nil.
4. Set `_G._G = _G`.

Runner `RUNNER_LUA` (v2 section 3, verbatim): `local type, tostring, huge = type, tostring, math.huge; return function(f, args) local r = f(args); local t = type(r); if t == 'string' then return 's', r end; if t == 'number' then if r ~= r or r == huge or r == -huge then return 'b', 'number' end; return 's', tostring(r) end; return 'b', t end`.

Engine order (v3 section 3, as amended by v4). Everything after `createEngine` uses the raw typed `LuaWasm` API, never `doString`, `loadString`, `runSync` or wasmoon's conversion.
- 0. If `glueLocation` is not a non-empty string, return `fail unavailable` before any engine work. `new LuaFactory(glueLocation)` is the only construction (I14). Each `runSandbox` call constructs its own factory, so every call gets a fresh wasm instance with its own linear memory. In-process tests depend on this.
- 1. Call `createEngine({openStandardLibs:true, injectObjects:false, enableProxy:false, traceAllocations:true})`. `traceAllocations` is there only so that `getMemoryUsed()` can seed the count.
- 2. Immediately call `stats = (opts?.installAllocator ?? installBoundedAllocator)(lua, engine.global, {heapBytes, linearBytes})`, where `lua = engine.global.lua`. If it returns null, return `fail unavailable` before any user code. Then `lenPtr = module._malloc(8)`.
- 3. Load the prelude with `luaL_loadbufferx(L, ptr, n, '=prelude', 't')` and run it with `lua_pcallk(L,0,0,0,0,null)`. A non-zero status returns `fail unavailable` [designer choice].
- 4. Load the runner (`'=runner'`, `'t'`) and call it with `lua_pcallk(L,0,1,0,0,null)`. The runner function stays on the stack. A non-zero status returns `unavailable` [designer choice].
- 5. Encode the user source as UTF-8, copy it into `_malloc` and call `luaL_loadbufferx(L, ptr, n, '=script', 't')`, then `_free`. Status 4 returns `fail memory`. Any other non-zero status (3, syntax or binary chunk) returns `fail lua-error` with the bounded error text.
- 6. Build the arguments table: `lua_createtable(L, 0, k)`, and per key push the value and call `lua_setfield`. The stack is now runner, user function, table (N6).
- 7. Call `lua_pcallk(L, 2, 2, 0, 0, null)`.
  - Status 0 with tag `s`: bounded read of index -1, giving `done`.
  - Status 0 with tag `b`: `fail bad-result`, detail = the type name (bounded read).
  - Status 4 (`LUA_ERRMEM`): `fail memory`.
  - Any other status: `fail lua-error` with the bounded error text.

  The state is not closed. Before returning, call `opts?.onMemory?.({...stats, linearBytes: module.HEAPU8.buffer.byteLength})` once, on every path after step 2 (F6).

Argument mapping (v2 section 3):
- `string` becomes UTF-8 bytes through `_malloc`, `lua_pushlstring(L, ptr, len)` and `_free`. Ignore its cwrap string return value.
- `integer` becomes `lua_pushinteger(L, BigInt(v))` for a safe integer.
- `number` becomes `lua_pushnumber`, always a float.
- `boolean` becomes `lua_pushboolean(L, v ? 1 : 0)`.

No JavaScript value, function or proxy enters the state. For a value that does not match the schema, see Open item O-1.

Bounded reads (v2 section 3):
- Read only when `lua_type(L, idx) === 4` (string). `p = module._lua_tolstring(L, idx, lenPtr)`, `len = HEAPU32[lenPtr >> 2]`. Read `min(len, limit)` bytes from a freshly read `module.HEAPU8` and decode them with `new TextDecoder()` (not fatal).
- Result:
  - limit `resultBytes + 4`;
  - `text = capResult([{type:'text', text}])[0].text`;
  - `cut = len > resultBytes`.

  NUL bytes are kept, and invalid UTF-8 becomes U+FFFD before the clip.
- Error:
  - limit 4096 bytes;
  - remove the characters in `[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]` (the same class as serverToolText.ts:19; a local copy) [designer choice];
  - clip to 1000 code points.

  A non-string error value gives the fixed detail `error value is not text`.

String and pattern hazards (v1): growth is bounded by the allocator. A backtracking `string.find` is stopped only by terminate. Deep recursion raises Lua `stack overflow`. An emscripten C-stack overflow becomes a Worker error, which the host maps to `unavailable`.

Allocator (v4 section 3, F6). `installBoundedAllocator(lua, global, bounds)`:
- reads `L = global.address` and `seed = global.getMemoryUsed()` itself;
- creates `stats = {used: seed, refusedHeap: 0, refusedLinear: 0}` as a local object. There is no module-scope state.
- registers `fp = lua.module.addFunction(fn, 'iiiii')`, then `lua.lua_setallocf(L, fp, null)`;
- returns null unless `lua.lua_getallocf(L, null) === fp`, and otherwise returns `stats`, which stays live.

`fn(ud, ptr, osize, nsize)`:
1. If `nsize === 0`: when `ptr` is set, `stats.used -= osize` and `_free(ptr)`. Return 0.
2. `delta = ptr ? nsize - osize : nsize`. With a null `ptr`, `osize` is a type tag (wasmoon's quirk at index.js:411-413 is not copied).
3. If `delta > 0`: `r = growthRefusal(stats.used, delta, nsize, module.HEAPU8.buffer.byteLength, bounds)`. Read the byte length on every call. If `r` is set, increment `refusedHeap` or `refusedLinear` and return 0.
4. `p = _realloc(ptr, blockClass(nsize))`, for growths and shrinks alike. There is no "same class, skip" branch (M69).
5. If `p` is set, `stats.used += delta`. Return `p`.

`growthRefusal(used, delta, nsize, linearNow, bounds)`, pure and exported:
- `'heap'` if `used + delta > heapBytes` (checked first);
- otherwise `s = blockClass(nsize)`, and `'linear'` if `align64k(max(linearNow + s + 1 MiB, linearNow * 1.2)) > linearBytes`, where `align64k(x) = ceil(x / 65536) * 65536`;
- otherwise null.

Why this is a ceiling: emscripten_resize_heap grows by at most `1.2x` per step, aligned to 64 KiB (index.js:1353). One dlmalloc request adds less than 1 MiB of padding (INFERRED; sweeps found 0 violations).

`blockClass(n)`, pure and exported:
- `n` if `n < 4096`;
- otherwise `n` if it is already a power of two, else `2 ** (32 - Math.clz32(n - 1))`.

Integer arithmetic, never a logarithm. The result is always `>= n`. Expected values: 4095->4095, 4096->4096, 4097->8192, 5000->8192, 8193->16384, 16 MiB+1->32 MiB, 32 MiB-1->32 MiB, 32 MiB->32 MiB.

Typing (v4 section 3):
- `type SandboxModule = LuaWasm['module'] & { _lua_tolstring(L: number, idx: number, lenPtr: number): number }` with `import type { LuaWasm } from 'wasmoon'`. `LuaEmscriptenModule` itself is not exported (luawasm.d.ts:3); `LuaWasm` is (index.d.ts:7).
- The installer parameters are narrow structural types:
  - `lua`: `{ module: { addFunction, HEAPU8: { buffer: { byteLength: number } }, _realloc, _free }, lua_setallocf, lua_getallocf }`;
  - `global`: `{ address: number, getMemoryUsed(): number }`.

  That way A14's stub needs no cast. No `any`.
- `AllocatorStats = { used: number; refusedHeap: number; refusedLinear: number }`.
- `MemoryReport = AllocatorStats & { linearBytes: number }`.
- `SandboxTestOptions = { onMemory?(m: MemoryReport): void; installAllocator?: typeof installBoundedAllocator }`. These are test-only: script.worker.ts never passes them, and scriptMeasure.worker.ts passes only `onMemory`.

Shrinks are safe because `blockClass` is monotone, and blocks allocated before the swap are under 4096 bytes (executed preMax 1536; pinned by A5(d)).

## 3. Worker entry and protocol

In (`SandboxRequest`): `{type:'run', source: string, args: Record<string, string|number|boolean>, schema: ScriptArgSchema, caps:{heapBytes, linearBytes, resultBytes}}` (v3 section 4).

Out (`WorkerReply`), exactly one of:
- `{type:'done', text: string, cut: boolean}`;
- `{type:'fail', kind:'memory'|'lua-error'|'bad-result'|'unavailable', detail: string}`.

There is no `ready`, `hb` or `mem-trip` message.

Limits:
- `text` is at most 64 KiB of UTF-8 including the closing note.
- `detail` is at most 1000 code points.
- At most 64 KiB + 4 bytes of result and 4 KiB of error text are read from the heap.

`script.worker.ts`:

```
self.onmessage = async (e) => { let reply; try { reply = await runSandbox(glueUrl, e.data) } catch { reply = {type:'fail', kind:'unavailable', detail:'the script engine failed'} } self.postMessage(reply) }
```

[designer choice] for the catch: a rejected promise in a module Worker does not fire the page's `onerror`. Without the catch the call would end at `time-cap` instead of `unavailable`. A wasm trap thrown synchronously reaches the same catch. The shell itself is exercised only by P1 and D1 (accepted risk N10).

## 4. Host (scriptHost.ts) and its v1 Worker implementation

Types:
- `ScriptHost { run(req: ScriptRunRequest, signal?: AbortSignal): Promise<ScriptRunResult> }`.
- `ScriptRunRequest = {source, args, schema, caps:{timeMs, heapBytes, linearBytes, resultBytes}}`.
- `ScriptRunResult = {kind:'ok', text, cut} | {kind:'refused', reason:'time-cap'|'memory-cap'|'lua-error'|'bad-result'|'unavailable'|'stopped', detail?}`.
- `SCRIPT_CAPS = {timeMs: 10_000, heapBytes: 32 MiB, linearBytes: 128 MiB, resultBytes: 64 KiB}`.
- `ScriptArgSchema = {type:'object', properties: Record<string, {type:'string'|'number'|'integer'|'boolean', description?: string}>, required?: string[]}`. This is v1's subset as a structural type [designer choice]; Stage B's reader type must be assignable to it.

Port seam (assetHashJob.ts:58-83 pattern):
- `ScriptWorkerPort { post(m: SandboxRequest): void; listen(onReply: (reply: unknown) => void, onFailure: () => void): void; terminate(): void }`.
- `createScriptWorkerPort()` returns null when `typeof Worker === 'undefined'` or construction throws. Otherwise it wraps `new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })`. Use the asset URL, never a Blob URL. `vite.config.ts:74-77` sets the worker format to `es`.
- `createScriptHost({portFactory = createScriptWorkerPort} = {})`.

`run` (v2 section 4, v1 section 4):
- One running Worker per page; later calls wait in FIFO order. A queued call's `timeMs` starts at its own spawn. An abort while queued gives `stopped` and calls no port factory.
- At dequeue: spawn, then start one timer of `caps.timeMs`. Start-up counts toward the cap (MC-9730).
- Post a message built field by field: `{type:'run', source, args, schema, caps:{heapBytes, linearBytes, resultBytes}}`. Never spread the request [designer choice; it keeps any extra caller field out of the Worker].
- Endings:
  - valid `done`: terminate, then `ok`;
  - valid `fail`: terminate, then the mapped refusal (`memory` -> `memory-cap`, and the rest by name);
  - timer: terminate, then `time-cap`;
  - abort: terminate, then `stopped`;
  - `onFailure`, or a reply that fails the type guard: terminate, then `unavailable` [designer choice for a malformed reply];
  - null port: `unavailable`, with no fallback, no import of scriptings.ts and no page-thread engine.
- Exactly one `terminate()` per Worker; it never calls `close()` and never reuses a Worker. Messages after the ending are ignored.
- As a defence, the page applies `capResult` to `text` again and clips `detail` to 1000 code points.

Module comment, the Lua contract (v2 section 4 with the v4 sentence):
- text chunks only;
- the scriptPrelude.ts environment is the environment of any later host;
- argument mapping as in section 2;
- the result is the first return value: a string cut by length, or a finite number formatted by Lua `tostring`;
- the memory sentence, verbatim from v4 section 4: "32 MiB of counted Lua heap and 128 MiB of Worker linear memory, both hard; growth past either is refused with a memory error; only an uncaught memory error ends the call; a request refused by the 128 MiB bound stays refused for the rest of the call; the bounds are ceilings, and a script under them is not guaranteed to finish."

Do not write any unscoped memory-use figure in comments (F1).

The host can be replaced (MC-9737): every consumer sees only `ScriptHost` and `ScriptRunRequest`/`ScriptRunResult`. Worker types stay behind `ScriptWorkerPort`. A10 runs the whole host against fake ports.

## 5. Invariants binding Stage A
- I5: `_G` equals the allowlist. No removed library or member can be reached by name, method syntax or `getmetatable`. Only text chunks load. No JavaScript value, function or proxy enters the Lua state (v1, v2).
- I6 (v4, verbatim meaning): one Worker per call, terminated exactly once, never closed or reused. 10 s from call start, by terminate. One sandbox allocator:
  - It is installed right after `createEngine`, with the count seeded by the installer from the traced count.
  - It refuses a growing request that would take the counted heap past 32 MiB, or for which one wasm growth step from the current linear size, taken for the request's block class, could pass 128 MiB.
  - Requests of 4 KiB or more reach dlmalloc as power-of-two classes; the count stays in Lua's sizes.
  - Shrinks and frees are never refused.

  Only an uncaught `LUA_ERRMEM` ends a call as `memory-cap`. At most 64 KiB of result and 4 KiB of error text are read and posted. Only strings or finite numbers become results. There is no main-thread fallback.
- I13: `__risuScriptMeasure` exists only in a MEASURE build, and a release build holding the marker fails `pnpm check:dist`. `installScriptMeasure` only defines the global and constructs nothing. MEASURE is true under Vitest and `pnpm dev`, so maintenance tests run it, as they already run `installImportBench`.
- I14: no engine is built without a non-empty bundled glue location.
- I-A [designer choice; it states the Gate 2 contract, derived from MC-8523 "pure scripts" and I5]:
  - The Worker's module closure is exactly {glue `?url`, scriptSandbox, scriptPrelude, serverToolText, plus type-only mcplib}.
  - The Worker receives only the five `run` fields.
  - Lua has no JavaScript bridge.
- Reading of AC7(1) (F2): "an allocation that the 32 MiB bound still refuses after Lua's own recovery raises a memory error; if the script does not catch it, the call ends with the memory message". AC7(2)-(4) are as in v4.
- Compatibility: Stage A writes no persisted data and changes no format (MC-175/223/350 not engaged).

## 6. What the Worker can reach (Gate 2: no key or consent material)
1. Code: the closure in I-A, pinned by A11(e) (imports parsed from source). serverToolText.ts imports only a type (serverToolText.ts:1). Under `verbatimModuleSyntax` that import is erased. No storage, Tauri, database, consent or keystore module is in the closure. A Vite worker bundle is a separate build, so it shares no app chunk. A build diagnostic confirms this (section 11).
2. Input: the host posts only `type, source, args, schema, caps` (A10 leg). Keys and consent are never arguments of `ScriptRunRequest`.
3. Lua to JavaScript: `injectObjects:false`, `enableProxy:false`, and no `global.set`. The only `addFunction` is the allocator, which wasm calls and Lua cannot name (A11 counts). A13 finds no userdata. Lua therefore cannot call any Worker API: not `fetch`, not IndexedDB.
4. Worker global scope: a WebView Worker has no `localStorage`. Whether Tauri injects its IPC object into Worker scope is UNCERTAIN (not read). It does not matter, because none of our Worker code touches it and Lua cannot reach it.
5. Output: only the bounded `WorkerReply`.

## 7. MEASURE-only entry (scriptMeasure.ts)
- `installScriptMeasure(target = globalThis)` sets `target.__risuScriptMeasure = { run, runWithMemory }`. It is called only from the maintenance.ts MEASURE block, so a normal build folds the call away and drops the module (v2 section 4).
- `run(source, args = {}, schema = {type:'object', properties:{}}, caps?)`:
  - It uses the real `createScriptHost({portFactory})`. Its port factory wraps `createScriptWorkerPort()` and records `t1 = performance.timeOrigin + performance.now()` inside `terminate`.
  - `caps` is merged over `SCRIPT_CAPS` and may raise or lower `timeMs` (MEASURE-only).
  - It returns `{result, wallMs, t0, t1}`.
  - It runs the production `script.worker.ts`. D1-D4, D9 and the D5 RSS legs use it.
- `runWithMemory(...)` (F5) [designer choice]:
  - It uses the same host, with a port over `new Worker(new URL('./scriptMeasure.worker.ts', import.meta.url), {type:'module'})`.
  - Its `listen` wrapper keeps the `risu-measure-script-memory` message and forwards only the reply, so the host and the production protocol do not change.
  - It returns `{result, wallMs, t0, t1, memory: MemoryReport | null}`, with `linearBytes` as the linear end size and `refusedHeap`/`refusedLinear` telling which bound refused.
  - `memory` is null when the call ended by terminate (time-cap), because nothing returns from a killed Worker. D5(ii) then records "not reported".
- Stop rule [designer choice]. The measure Worker's message type is a MEASURE marker. If a normal build emits `scriptMeasure.worker-*.js` (Vite may bundle a worker when it transforms the referencing module, even when that module is tree-shaken), `pnpm check:dist` fails. Section 11 checks this locally before the PR.
  - In that case, delete `scriptMeasure.worker.ts` and `runWithMemory`, and remove the second marker.
  - D5 then records RSS plus the ending kind only, and states that the linear end size and refusal counts come from the in-process A4 rows for the same fixture (F5, "says it cannot"). Wasm and the Lua program are identical, but on-device equality is INFERRED.
- **[CONFLICT] C-5.** v3/v4 Open item 5 asks whether the MEASURE path can report the linear size "without a production protocol change".
  - Reading 1: add an optional field to `script.worker.ts`'s reply in MEASURE builds. That breaks v3's "script.worker.ts never passes opts".
  - Reading 2: a separate entry.
  - Recommend reading 2, as above.

## 8. Harness `Agents/Tools/lua-worker/` [designer choice for contents]
- `README.md`: procedures for P1, D1-D5 and D9; which rows are acceptance and which diagnostic; the renderer-pid trap (match `sandboxed`/`webview` and read by pid; STAGE_HANDOFF.md item 7).
- `pc/index.html` and `pc/entry.ts`: a scratch page that imports the real `createScriptHost` and `SCRIPT_CAPS` from `src/` and exposes `window.__luaHarness.run`. Nothing in `src` imports the harness.
- `pc-build.mjs`: a programmatic Vite production build with the repo `vite.config.ts`, input `pc/index.html`, and `outDir` under `%TEMP%`.
- `pc-serve.mjs`: a loopback static server.
- `pc-run.mjs`: P1 over CDP. It reuses `../chatshell-cdp/launch-chrome.mjs` and `lib.mjs`.
- `device-run.mjs`: CDP to the WebView devtools socket through `adb forward`. It calls `__risuScriptMeasure.run`/`runWithMemory` with `Runtime.evaluate` (`awaitPromise`, `returnByValue`).
- `device-procstat.mjs`: the D3 loop.
- `rss.mjs`: renderer RSS by pid.
- Fixtures are imported from `src/ts/process/mcp/script/tests/luaFixtures.ts`, so tests and harness run identical sources (Node 24 type stripping).
- Every output goes under `%TEMP%`. CI skips `Agents/**`, and the harness is not CI-run.

## 9. Required tests
Classes: NM = new mechanism (pre-fix base n/a); CG = compatibility guard (passes before and after); acceptance = PC or device. Everything runs in process under Vitest with the real wasmoon. The glue path is `fileURLToPath(import.meta.resolve('wasmoon/dist/glue.wasm'))`. No hang shape runs in process. Memory legs use a 60 s per-test timeout. Fixtures near a bound assert only the reply kind, `refusedLinear` zero or at least one, and the end size against a ceiling. Sources are taken verbatim from `replan/v4scratch/v4.mjs` (`corpus`, `CHURN_BODY`, `PIN`, `LINES`, `COUNT`) and `replan/adv2scratch/stair.lua`, copied into luaFixtures.ts.

| id | file | class | fixture and assertion |
|---|---|---|---|
| A1 | env | NM | `return` of the sorted `pairs(_G)` keys joined: equals the base allowlist plus `math string table utf8`; `_G == _ENV`; `type(args)` is `nil` |
| A2 | env | NM | one leg per removed name -> nil; `string.dump/pack/packsize/unpack`, `("x").dump`, `getmetatable("").__index.dump` -> nil; source `"\x1bLuaT\0..."` -> lua-error with detail containing `binary chunk` |
| A3 | env | NM | per-member type check: see [CONFLICT] C-1 |
| A4 | memory | NM; (d) CG | v2 legs: uncaught `string.rep` 40 MiB, uncaught table growth and uncaught `..` doubling -> memory-cap; `pcall(string.rep,'x',40 MiB)` then return -> ok `survived:false:not enough memory`; pcall'd table growth then return -> ok; `string.rep` 12 MiB and 15 MiB -> ok; 16 MiB -> memory-cap; `error('not enough memory', 0)` -> memory-cap. v4 legs, each reading `onMemory`: (a) corpus at `SCRIPT_CAPS`, each ok with `refusedLinear === 0` and `linearBytes <= 96 MiB`: `lines` x5000 and x20000, `format with key table x6000`, `1 MiB text by 1 KiB with index`, `4 MiB text by 4 KiB with index`, `pin 400 B x1000`, `churn 8 MiB x60`, `accumulator pinned rows x2000`, `12 MiB by .. per-iteration piece`. (b) churn with `caps.linearBytes` 36 MiB -> memory-cap, `refusedLinear >= 1`, `linearBytes <= 36 MiB`. Comment: decided by the 16 MiB class of one 8 MiB `rep` at about 25 MiB, not by collector state (gate1r4 Simpler path). (c) at (b)'s bound: caught churn, then `return 'kept'` -> ok `kept`; caught churn, then the same 8 MiB `rep` -> memory-cap. Comment: a refused class stays refused because linear memory only grows. (d) staircase at `SCRIPT_CAPS` -> memory-cap, `linearBytes <= 128 MiB`. Comment: a compatibility guard for the ceiling; it does not assert which bound ended the run |
| A5 | memory | NM | (a) raw engine with no prelude: `installBoundedAllocator`, then the `COUNT` chunk (2000 rows plus a 5001-byte string). Returned `stats.used === collectgarbage('count') * 1024` exactly (scratch 187282). (b) a stub whose `lua_setallocf` does nothing -> null. (c) `runSandbox` with `opts.installAllocator` that saves `global` and returns null; user source `ran = true return 1` -> `unavailable`, then `saved.get('ran')` is undefined. (d) wrap `module._realloc` from `factory.getLuaModule()` before `createEngine`, restore it after: the largest request is `< 4096`. (e) [designer choice, F6] two sequential `runSandbox` calls in one process, first `pcall(string.rep,'x',40 MiB)` and then `return 1`: the second `onMemory.refusedHeap === 0` |
| A6 | result | NM | `'a'`, `2+2` -> `4`, `1.5`; nil, true, `{}`, function, `0/0`, `math.huge` -> bad-result naming the type; two returns -> first; `10/2` -> `5.0`; `math.maxinteger` -> `9223372036854775807`; `0.1+0.2` -> `0.3`; `9007199254740993` exact |
| A7 | result | NM | reply from `runSandbox`: 70 000 `a` -> at most 65 536 UTF-8 bytes ending with the note, `cut:true`; 40 000 x U+20AC never splits a code point; a 12 MiB result -> reply text at most 64 KiB; an embedded NUL is kept; `'\xff\xfe\xfd\xfc'..'text'` -> U+FFFD then `text` |
| A8 | result | NM | `local a = ... return a.x .. a.n` with schema x string, n integer and `{x:'p', n:2}` -> `p2`; n `number` -> `math.type(a.n)` is `float`; `integer` -> `integer`; a boolean passes |
| A9 | result | NM | `error('boom')` -> lua-error containing `boom`; syntax error -> lua-error; a 5000-point message clipped to 1000; bidi removed; `error(string.rep('e', 8 MiB))` -> detail starts `script:1: eee`, at most 1000 points, JSON of the reply at most 8 KiB; `error({})` -> `error value is not text` |
| A10 | host | NM | fake ports and fake timers. Two calls -> two ports, the second spawned after the first ends. Each ending (done, fail, timer, abort, onFailure, malformed reply) -> exactly one `terminate`, and no `close` exists on the port. No reply -> `time-cap` at exactly `timeMs` from spawn. A reply after the ending is ignored. Abort while queued -> `stopped`, factory not called. Null port -> `unavailable`, and a `vi.mock('wasmoon')` `LuaFactory` spy stays 0. The posted message has exactly the keys `type, source, args, schema, caps`. Kind mapping includes `memory` -> `memory-cap` |
| A11 | scan | NM | source scan of the script folder, tests excluded. (a) exactly one `addFunction(` and one `lua_setallocf(` (scriptSandbox.ts); exactly one `new LuaFactory(` (scriptSandbox.ts). (b) no `setMemoryMax`, `lua_sethook`, `loadString(`, `doString`, `runSync(`, `Blob`, `createObjectURL`, `unpkg`, `.close(`, `global.set(`; nothing imports scriptings.ts. (c) every `luaL_loadbufferx(` call passes `'t'`. (d) scriptHost.ts holds `new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })`, and both worker files import `wasmoon/dist/glue.wasm?url`. (e) [designer choice, I-A] the import specifiers of script.worker.ts, scriptMeasure.worker.ts, scriptSandbox.ts and scriptPrelude.ts are exactly the sets in I-A, and serverToolText.ts has only `import type` |
| A12 | measure | NM | `installScriptMeasure(t)` sets `t.__risuScriptMeasure` with `run` and `runWithMemory` and constructs no Worker. Scan: the only non-test caller is maintenance.ts inside `if (MEASURE`. `scriptMeasure.worker.ts` is referenced only by scriptMeasure.ts. Run checkReleaseDist on a synthetic dist with each marker -> exit 1; without -> exit 0 (saveRequestProbe.test.ts:97 pattern). A fake port: the memory message is not forwarded to the host |
| A13 | env | NM | after a run, a Lua walk of `_G` (one level of library tables) and of `args` finds only the types `nil boolean number string table function`; `getmetatable(args) == nil` |
| A14 | memory | NM | pure and stub rows, verbatim from PLAN.md A14 (1)-(4): the `blockClass` table with `>= n` and power-of-two checks; the `growthRefusal` rows including (0, 16 MiB+1, 16 MiB+1, 96 MiB) -> `linear`; the monotonicity grid; allocator rows driving the captured `fn` on a stub (16 MiB+1 fresh at 96 MiB refused with no `_realloc`; 5000 fresh -> `_realloc(0, 8192)` and `used` +5000; 3-byte fresh at `used` 32 MiB-2 -> `heap`; shrink 10000 -> 5000 at 127 MiB -> `_realloc(ptr, 8192)`; free -> `_free`) |
| A15 | glue | NM | `vi.mock('wasmoon')` records `LuaFactory` arguments. `runSandbox('', req)` and `runSandbox(undefined as unknown as string, req)` -> `unavailable`, constructor never called. Real glue -> called once with exactly that string |
| T1 | thread | NM | `nodeScriptWorker.mjs`: when `typeof module.registerHooks !== 'function'` or `!process.features.typescript`, it throws `Error('T1 needs Node with module.registerHooks and type stripping (CI uses 24)')`, and the test fails rather than skips. Otherwise it registers a hook that maps extensionless relative specifiers to `.ts`, imports scriptSandbox.ts and wires `parentPort` with the shell's catch. Real host over a `node:worker_threads` port: `return 2+2` -> `4`; shapes A, B, C', D at `timeMs: 1500` -> `time-cap`, `terminate` once, the thread `exit` resolves; uncaught 40 MiB -> memory-cap; a 70 000-byte result crosses as at most 64 KiB |
| P1 | harness | acceptance (PC) | scratch production build, loopback server and Chrome over CDP. `Target.setAutoAttach {autoAttach:true, waitForDebuggerOnStart:true, flatten:true}`; on every worker session `Fetch.enable` with pattern `*` before `Runtime.runIfWaitingForDebugger`; `Fetch.enable` on the page too. Fail and record every request not to the loopback origin. Legs: shapes A, B, C', D at 10 s -> `time-cap`; taps answered during each hang; Chrome tree CPU near zero after terminate (spike windows); A1/A2 in the real Worker; `return 2+2` -> `4`; the glue request is seen and its path is a `glue-*.wasm` asset (a missed interception fails this leg); zero requests failed |

**[CONFLICT] C-1 (A3).** v1 A3 says "every allowlisted member is a function (or `_VERSION` a string)". But "math: every member" includes the numbers `pi huge maxinteger mininteger`, and utf8 includes the string `charpattern`. Recommend: A3 asserts functions everywhere except `_VERSION` and `utf8.charpattern` (strings), the four math numbers, and `_G` and the four library tables (tables).

**[CONFLICT] C-3 (hang shape C).** The spike's shape C calls `collectgarbage("collect")` (spike findings :37), which the allowlist removes, so it ends `lua-error` instead of hanging. Recommend C' [designer choice]: `do local t = setmetatable({}, {__gc = function() while true do end end}); t = nil end local x = {} for i = 1, 1e7 do x[i % 100] = {} end return 'collected'`. Collection runs from allocation and invokes the finalizer. Use it in T1, P1, D2 and D3.

## 10. Mutants for Stage A (each must make a named repository test fail)
Run them with `Agents/Tools/run-mutants.mjs --spec <scratch spec>`, in scratch only. Kills are claimed only after a run. Under F3 the mandatory pre-gate set is M54, M55, M57, M64, M65 and M66. Record the rest as well.

| id | breaks | killed by |
|---|---|---|
| M1 | a removed global left in `_G` | A1, A2 |
| M2 | string library stripped by copying | A2 (`("x").dump`, metatable leg) |
| M3 | `openStandardLibs:false` plus `loadLibrary` | A2, A3 |
| M4' | allocator not installed, or installed after user code | A4 uncaught 40 MiB |
| M5' | any refusal ends the call | A4(a) churn and `..` legs |
| M6 | cut applied only on the page | A7 (`runSandbox` reply size) |
| M7 | non-string, non-number result turned into text | A6 |
| M8 | Worker reused | A10 two ports |
| M9 | an ending that skips `terminate` or calls `close` | A10 |
| M10' | user chunk loaded with mode null | A2 binary leg |
| M11' | number result via `String(n)` | A6 `5.0`, `maxinteger` |
| M12 | null port falls back to a page engine | A10 spy, A11(b) |
| M36 | arguments pushed through wasmoon conversion | A8 `float` leg |
| M37 | error text through wasmoon's full conversion | A11 scan |
| M38 | memory status mapped to lua-error | A4, T1 |
| M39 | measure installed outside MEASURE, or marker missing | A12 |
| M40 | abort while queued still spawns | A10 |
| M54 | linear check removed | A4(b) (ok instead of memory-cap); A14(2) |
| M55 | gate-literal threshold | A14(2) row (0, 1 MiB, 1 MiB, 120 MiB); A4(b) end size |
| M56 | count not seeded | A5(a) |
| M57 | linear size read once at install | A4(b) |
| M58 | fresh block measured with the type tag | A14(4) 3-byte row |
| M59 | shrink or free refused | A14(4) shrink and free rows |
| M60 | `glueLocation` guard removed | A15 |
| M61 | `lua_getallocf` check removed | A5(b) |
| M64 | rounding removed | A14(4) `_realloc(0, 8192)`; A4(a) `lines` x20000, `format` x6000, 1 MiB text, pin x1000 |
| M65 | count kept in class sizes | A5(a); A14(4) `used` +5000 |
| M66 | linear rule evaluated with `nsize` | A14(2) 96 MiB row; A14(4) 16 MiB+1 row; A4(b) end size (F4: scratch 41.1 MiB > 36) |
| M67 | `blockClass` wrong at a boundary | A14(1) |
| M68 | `runSandbox` ignores a null installer | A5(c) |
| M69 | skip branch when the class is unchanged | equivalent mutant; code review checks it is absent |
| M70 [designer] | stats held in module scope (F6) | A5(e) |
| M71 [designer] | the Worker closure imports an app module, or the host spreads the request | A11(e); A10 key-set leg |
| M72 [designer] | the measure port forwards the memory message to the host | A12 fake-port leg |
| M73 [designer] | the host accepts a malformed reply as ok | A10 malformed leg |

## 11. Pre-gate re-execution stop rules (PLAN.md Open items 1-6, with F3)
1. Run the A4(a) corpus in the real sandbox (prelude, runner, `SCRIPT_CAPS`). If every leg is `ok` with zero linear refusals, proceed. If any leg fails, stop and report the row. Do not tune the threshold or the class shape. [designer choice: the same applies to every other A4 expectation, for example `rep` 15 MiB.]
2. Run the staircase in the real sandbox.
   - `memory-cap` with an end size at or under 128 MiB: keep A4(d).
   - Finishes `ok`: raise the per-stage size until it no longer does, or drop A4(d) and keep A4(b) as the only linear proof. D5(i) then uses the fixture with the highest linear size found and records its end size.
   - Any other ending, or an end size above 128 MiB: stop and report (F3).
3. Re-run A4(b) and (c) in the real sandbox. If the prelude moves the unbounded churn peak to 36 MiB or below, lower `caps.linearBytes` until M55's end size exceeds it and M54 and M57 still end `ok` (F3). Report the value.
4. Run M54, M55, M57, M64, M65 and M66 against the actual tests and record the kills before claiming them (F3; M66 is in the list here and in section 10).
5. MEASURE stats (F5): section 7, including its stop rule.
6. Also owed before the gate:
   - T1 inside Vitest's fork pool. If it cannot load there, run the same test as a Node script in the C1 CI step next to C11 (v2 Open items).
   - The build checks in section 13.
   - D-pre: `typeof __risuScriptMeasure === 'object'` on the Android MEASURE APK. If not, apply C-4.
   - The D rows. D5 on the Note 9 with an RSS peak above the control's plus 128 MiB triggers the ticket stop rule.

## 12. Device rows (Note 9, after P1 passes; C1 starts only after these pass)
Setup:
- The device is leased through the guard (docs/workflow/live-checks.md), with one device-runner subagent per run.
- Synthetic data only. The APK is a release-profile MEASURE build (`VITE_RISU_MEASURE=1`) of the A branch; the spike APK is not reused.
- Calls go through `__risuScriptMeasure` over CDP. No consent file and no `scripts` block is seeded.
- The renderer is `com.google.android.webview:sandboxed_process0:...`; read it by pid, and check every metric against a window known to be busy.

Rows:
- D1:
  - Procedure: turn Wi-Fi and data off; `run('return 2+2')`.
  - Binding: `ok '4'`; the glue is fetched from the app origin (`/assets/glue-*.wasm`), seen on the auto-attached worker session; the SHA-256 of that asset fetched in the page equals `node_modules/wasmoon/dist/glue.wasm`; no request leaves the app.
  - Soft (MC-7895): `wallMs`.
- D2:
  - Procedure: shapes A, B, C' and D at `SCRIPT_CAPS`. During each hang, send a CDP touch about 5 s in.
  - Binding: `time-cap`; the touch is answered; renderer CPU at about one core during the hang and never back at a saturated core after the kill (the spike's four 3 s windows).
  - Recorded, not judged: shape A's residual.
- D3 (v2):
  - Procedure: during shapes A and D, a device-side loop reads `/proc/<renderer pid>/task/*/stat` every 100 ms. The Worker thread is the task whose utime advances at about one core. Align clocks with an `adb shell date` offset. Record the time from `t1` until its utime stops or the task leaves.
  - If no task can be identified, use the spike's window method and drop the kill-latency claim. UI copy never promises a faster stop.
- D4:
  - Procedure: 20 cycles of `run("local b = string.rep('x', 12*1048576) while true do end", {}, undefined, {timeMs: 400})`, each `time-cap`. Record renderer RSS by the same pid at baseline, peak and end.
  - Binding: the peak moves (sensitivity check).
- D5. Use `runWithMemory` for the stats, or `run` under the section 7 fallback.
  - (i) The staircase (or the replacement from stop rule 2) with `timeMs` 60 000. Record the ending (`memory-cap` expected), the time, the linear end size, `refusedHeap`/`refusedLinear`, and RSS at baseline, peak and end. Run it once more through `run`: the ending kind must match, else stop and report.
  - (ii) The same at `SCRIPT_CAPS`. Record which ending came first, the linear end size and refusal counts ("not reported" on `time-cap`), and the RSS peak.
  - (iii) Control `return 2+2` RSS peak in the same session.
  - (iv) `lines` x20000 and the 1 MiB text by 1 KiB, at `SCRIPT_CAPS`. Binding: the ending is not `memory-cap`. Soft: the time; `time-cap` is acceptable.
  - (v) [CONFLICT] C-2, see below.
  - Binding for (i) and (ii): the renderer survives, and the RSS peak above baseline is at most the control's plus 128 MiB. RSS returns near baseline after terminate.
- D9:
  - Procedure: start shape D, send the app home for 30 s, return. Record `t1 - t0` and renderer CPU while backgrounded.
  - If the timer was late and the core stayed busy, the session asks the maintainer whether a running script should end when the app goes to the background (advisor question 3). No in-Worker timer is added.

Ticket stop rule: any hang shape that survives `terminate()`, or D5 over the binding RSS rule, stops the ticket. There is never a main-thread fallback. The repeat set when WebView, Tauri or the pipeline changes is D1, shape D of D2, one D5 case, plus D5(i) on a wasmoon update.

**[CONFLICT] C-2 (D5 scope).** v4 says "D5 replaced (advisor2)".
- Reading 1: (i)-(iv) replace all of D5, including v2's legs: uncaught 40 MiB -> `memory-cap` within 1 s; the `pcall` variant returns `survived...`; 8 MiB churn finishes; RSS back near baseline.
- Reading 2: they replace only v3's added legs.
- Recommend reading 2: keep v2's legs as D5(v). They are cheap, and nothing deliberately removed them.

## 13. Build checks and CI impact
- `pnpm check`: 0 errors (`@types/emscripten` resolves through wasmoon's d.ts, v3 N7).
- Normal `pnpm build`:
  - Diagnostic: whether `dist` holds `script.worker-*.js` (and which `glue-*.wasm` it names) and whether it holds `scriptMeasure.worker-*.js`; whether the emitted worker chunk contains any app module (expected: wasmoon, sandbox and prelude only).
  - Binding: `pnpm check:dist` exits 0. If it fails on `risu-measure-script-memory`, apply the section 7 stop rule.
- `VITE_RISU_MEASURE=1 pnpm build`: `__risuScriptMeasure` is present, and `node util/checkReleaseDist.mjs` exits 1 (sanity check).
- CI: new files under `src` start the full PR run. The sharded unit job gains about 10 files, with memory legs of up to a few seconds each on an i9 (60 s timeouts). T1 needs Node 24, which CI uses. There is no ci.yml change in Stage A; C11 and C11t belong to C1.
- Known risk N10: `script.worker.ts`, the `?url` import and Vite's worker bundling are exercised only by P1 and D1.

## Risks carried (Stage A)
- Non-guarantees 1 and 2 of v4 stand: fragmentation, and buffer growth that is not retried. A script under 32 MiB of live data may still end `memory-cap`.
- F1 scope: in the executed corpus, rounding uses up to about 21 MiB more. A block of 4 KiB or more can occupy up to twice its Lua size (executed: six strings of 4 MiB + 1 byte, 40.0 -> 71.1 MiB). Write it this way wherever Stage A records the figure.
- The linear rule encodes emscripten's growth policy. A wasmoon update shows up in the end-size assertions of A4(b) and A4(d) and in D5(i).
- The N9 label of `error(e)` depends on whether its allocation is granted. Either way, only the label differs.

## Open items
- O-1, derived error behaviour for the orchestrator (not a product choice). An argument that does not match `schema` can be: a key not in the schema, a wrong JavaScript type, a non-safe integer or a non-finite number. C1 validates first (C7), so this path is only defence in depth. Recommended: `runSandbox` returns `fail unavailable` with the fixed detail `arguments do not match the schema` before `createEngine`, which needs no new protocol kind. Alternative: `lua-error`.
- Cross-stage note for C1: if the normal build keeps a second worker chunk, C11(a)'s "exactly one script worker chunk" must match by entry name `script.worker-*.js`.
- Owed as above: stop rules 1-6, the device lease for D1-D5 and D9, and the conditional D9 question.

## Premises
- REOPENED in the worktree:
  - wasmoon 1.16.0 (package.json:3);
  - luawasm.d.ts:3, :18, :44, :111, :117, :125, :139-140; index.d.ts:7; global.d.ts (`getMemoryUsed`); thread.d.ts:11-12 (`address`, `lua`);
  - index.js:399-428 (traced allocator), :514-529, :1353 (resize policy), :1366 (`_lua_tolstring`, `_malloc`, `_free`, `_realloc` exports), :1533-1534 (allocf cwraps), :1664-1671 (`unpkg` only for an undefined location);
  - maintenance.ts:10, :254-266; measureFlag.ts:9; importBench.ts:1-4; checkReleaseDist.mjs:14; serverToolText.ts:1, :19-20, :114-133; assetHashJob.ts:58-83; vite.config.ts:74-77; vitest.config.ts (happy-dom default, 20 s timeout); vitest.setup.ts:6-11; Agents/Tools/README.md (the test glob rule); run-mutants.mjs present; spike findings :35-38 (shapes).
- INHERITED FROM the chain: every scratch number (v2scratch, v3scratch, v4scratch, adv2scratch, g1r4scratch); P-1 to P-40.
- UNCERTAIN: Vite worker emission for a tree-shaken referrer; Tauri IPC in Worker scope; MEASURE block on Android (C-4).

## Commands run
- Read: PLAN.md, STAGE_REPLAN_HANDOFF.md, Agents/mc/1447-replan.md and STAGE_HANDOFF.md (each whole); plan3.md:1-200; plan2.md:1-30 and :77-358; plan1b.md:1-30 and :82-316; gate1r4.md:28-137; v4scratch/v4.mjs:20-180; adv2scratch/stair.lua.
- PowerShell/Bash, read-only: the source ranges listed under Premises; a grep for `if (MEASURE` in `src` (incomplete, stopped at its time limit; it was used only to find a fallback site).
- Not run: builds, Vitest, Node probes. No repository writes.

Artifacts: this file only.
