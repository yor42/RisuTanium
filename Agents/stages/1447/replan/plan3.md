STATUS: PLAN READY

# #1447 plan v3: utility scripts as tools (pure Lua in a killable module Worker)

Provenance: designer (Opus), revision after Gate 1 round 2 [REJECT] ([workflow-dispatch:1447r-designer-3]). Inputs: plan2.md (v2), gate1r2.md (round 2) and its scratch g1r2scratch/, gate1r1.md and advisor1.md (history), plan1b.md (v1, read only for the section 2 write rules), Agents/mc/1447-replan.md (MC-9730..9739 with all 2026-12-09 amendments, including the second MC-9731 amendment: 128 MiB linear bound). Source: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-replan`, HEAD 8ababbf11fbdbb94d4134efde9d203b30171552b, `git status --short` = `?? Agents/mc/1447-replan.md` (the MC input). Repo paths are relative to that worktree. "v2 section N" means plan2.md section N; "v1 section N" means plan1b.md section N; text kept by reference is unchanged unless this file says otherwise. Read-only design; scratch probes under `%TEMP%/risu-b715/1447r/v3scratch` (Commands run). Every reproducer below is DESIGNED, NOT DEMONSTRATED.

## What was reconsidered (second consecutive substantive reject)
- Memory mechanism (N1). v2 had two half-mechanisms in prospect (wasmoon's traced allocator with `setMemoryMax` for the heap, plus "something" for linear memory). v3 replaces both with one sandbox-owned allocator that holds both bounds; `setMemoryMax`, the A5 `getMemoryMax` leg and v2's Risks line about wasmoon's type-tag quirk (index.js:413) are deleted. Alternatives weighed and rejected with source: lowering the wasm memory maximum (fixed at 2 GiB inside the bundled glue, index.js:1353 `2147483648`; no API); a Lua-level rule (cannot see dlmalloc holes, gate1r2 N1); a native out-of-process host (MC-9737, out of scope).
- Threshold of the linear bound. The gate's literal rule (refuse growth once linear memory already exceeds 128 MiB) lets one more emscripten growth step through. Executed in v3scratch: peaks 143.6-149.4 MiB (alloc.out), which contradicts MC-9731's "caps the Worker's whole wasm linear memory at 128 MiB". v3 keeps the same allocator, the same read of linear memory on each growth call and the same refusal, but refuses when one growth step taken from the current size could pass 128 MiB. Executed peaks: 119.6-124.5 MiB. This is the only deviation from the N1 proposal and is a flaw shown by execution, as the brief allows.
- Approvals file writes (N3). v2 listed refusals function by function, which left two writers unstated. v3 has one guarded write step that every ordinary writer uses; it refuses unless the file reads `absent` or `ok`. Only the confirmed reset and the restore clear bypass it.
- Offline glue check (N2). A string-absence check on a minified third-party bundle is fragile by construction. v3 uses only positive checks (the chunk names a hashed glue asset whose bytes equal the installed glue), a runtime leg that no engine is built without a bundled glue location, and a network-filtered PC run.

## Summary
1. Unchanged from v2 Summary items 1, 2, 4, 5 (with N3's guarded writes), 6 and 7.
2. Caps: 10 s from call start by `Worker.terminate()` (MC-9730). Memory (MC-9731 twice amended): one allocator owned by the sandbox, installed with `lua_setallocf` right after `createEngine`, count seeded from `getMemoryUsed()`. It refuses a growing request when the counted Lua heap would pass 32 MiB, or when one wasm growth step from the current linear memory size could pass 128 MiB. Shrinks and frees always succeed. Only an uncaught memory error ends the call (`memory-cap`).
3. Executed: the fragmentation script that grew wasm memory to 429 MiB under v2 now ends as `memory-cap` with linear memory at 119.6 MiB; ordinary scripts (churn, accumulator, 12 MiB `..`, 15 MiB `rep`) behave exactly as in v2 with zero linear refusals.
4. Consequence stated, not hidden: wasm memory never shrinks, so after a linear refusal every later growing allocation in that call is refused too; a script that catches it can only finish without allocating.
5. N2: C11 drops the `unpkg` substring check; offline glue is proven by C11's hash-equal asset, A15 (no engine without a bundled location) and P1 with a CDP request filter; D1 (Wi-Fi off) stays.
6. N3: revoke, workspace delete and script removal over a newer or corrupt approvals file write nothing and never reject; the delete still completes (B6, B11 legs; M53).
7. N4-N11 addressed (N10 needs no change). No open product question; two derived rules for the orchestrator to confirm (Open items).

## Requirements and scope
- As v2 "Requirements and scope", with MC-9731 now read as amended twice: the Lua heap of one call is hard-capped at 32 MiB; a second hard bound caps the Worker's whole wasm linear memory at 128 MiB; the allocator refuses growth past either bound; a script that hits either gets a memory error; only an uncaught memory error ends the call; a recovered refusal does not.
- Approval and risk copy must state both bounds (brief): 32 MiB of script memory, and the Worker's memory never above 128 MiB, plus the 10 s stop.
- In scope adds: the sandbox allocator, the pure growth-decision function and its table test, the network-filtered P1 leg, the guarded approvals write step.
- Out of scope: as v2.

## Approach and stages

### 1. Persisted shape: `config.scripts` (Stage B)
As v2 section 1, unchanged. Add to the format rules in `Agents/mc/1447-b.md` (N4):
- A-f `consent/script-approvals.json` holds only approval state that a restore voids. Any other device-local script state a later build needs uses another key. Reason: the restore clear writes the empty v1 file over any file, newer included (v2 section 2, F10 rule), so anything else stored there would be destroyed by an older build's restore.

### 2. Consent store (Stage B)
As v2 section 2, with the write rules replaced (N3):
- One guarded write step `writeApprovals(delta)` on the write chain. It is refused while sealed. Otherwise it re-reads the key once and applies the delta only when the read decodes as `absent` (start from the empty v1 map) or `ok`; a delta that changes nothing writes nothing. On `newer` it returns `newer`, on `corrupt` it returns `unreadable`; both leave the bytes unchanged. A store write failure returns `write-failed`. It never rejects.
- `approveScript`, `revokeScriptApproval`, `removeWorkspaceScriptApprovals` and the best-effort revoke inside `removeScript` (v1 section 1) all go through `writeApprovals`. No other code writes the key except `resetCorruptScriptApprovals` (writes only when its own fresh read is `corrupt`, after the UI's `alertConfirm`) and `clearScriptApprovalsForRestore` (any file, v2 F10 rule).
- Return shapes: `approveScript` and `revokeScriptApproval` return `{ok:true} | {ok:false, reason:'sealed'|'newer'|'unreadable'|'write-failed'}`; `removeWorkspaceScriptApprovals(ws): Promise<boolean>`, false on any refusal, same shape as `removeWorkspaceToolGrants` (toolGrants.ts:391).
- Workspace delete: `deleteWorkspaceNow` (workspaceModel.svelte.ts:203-218) adds `void removeWorkspaceScriptApprovals(workspaceId)` next to `void removeWorkspaceToolGrants(workspaceId)`. The delete itself never waits on it and completes whatever the file holds. Over a newer or corrupt file the deleted workspace's entries stay in the file. They are inert: a workspace id is a fresh `crypto.randomUUID()` (workspaceModel.svelte.ts:44), so no later workspace matches them, and a confirmed reset or a restore clear removes them. This follows the precedent that unreadable grant bytes are kept (toolGrants.ts:299-307).
- UI on a refused revoke: `newer` shows "update the app"; `unreadable` points to the reset banner (v2 section 6).
- I12 now holds by construction: the only writers that can replace a newer file are the restore clear; a corrupt file only the restore clear and the confirmed reset.

### 3. Sandbox (Stage A)
Modules, allowlist, prelude content, runner chunk, argument mapping, bounded reads, string and pattern hazards: as v2 section 3. Changed below.

Typing (N7): the module is typed as `type SandboxModule = LuaEmscriptenModule & { _lua_tolstring(L: number, idx: number, lenPtr: number): number }`. `LuaEmscriptenModule` (luawasm.d.ts:3-15) declares `addFunction` and `_realloc`, and extends `EmscriptenModule` from `@types/emscripten`, which declares `HEAPU8`, `HEAPU32`, `_malloc` and `_free`. No `any`. Stage A's `pnpm check` confirms `@types/emscripten` resolves through wasmoon's d.ts (it is present only under `.pnpm`, gate1r2 N7).

Engine and order (N1, N6):
0. Refuse `unavailable` before any engine work when `glueLocation` is not a non-empty string (N2, A15). `new LuaFactory(glueLocation)` is the only construction.
1. `createEngine({openStandardLibs:true, injectObjects:false, enableProxy:false, traceAllocations:true})`. `traceAllocations` is kept only so that `getMemoryUsed()` gives the seed.
2. Immediately: `installBoundedAllocator(lua, L, seed = engine.global.getMemoryUsed(), {heapBytes, linearBytes})` (below). It returns null, and the run refuses `unavailable` before any user code, when `lua.lua_getallocf(L, null)` does not return the new function pointer after the swap (fail closed against a wasmoon change).
3. Prelude (`=prelude`, mode `t`, `lua_pcallk`), as v2 step 1.
4. Runner chunk loaded and run; the runner function stays on the stack (v2 step 2).
5. User source: `luaL_loadbufferx(L, ptr, n, '=script', 't')`; the user function is on the stack above the runner.
6. Arguments table pushed now, after the load (N6), so the stack is runner, user function, table. A load failure ends before this step (`lua-error` or `memory`).
7. `lua_pcallk(L, 2, 2, 0, 0, null)`; status mapping as v2 step 7.
Because the allocator is installed at step 2 and seeded from the traced count, every byte since state creation is counted whatever the order of steps 3-6.

Allocator (`installBoundedAllocator` in scriptSandbox.ts, about 25 lines; gate1r2 N1 and advisor flag 2(a)):
- `module.addFunction(fn, 'iiiii')`, then `lua.lua_setallocf(L, fp, null)`. Lua 5.4 allows the swap on a live state; both allocators use the same dlmalloc through `_realloc` and `_free` (index.js:407, :416), so blocks allocated before the swap are freed and resized correctly (executed: count equality below).
- `fn(ud, ptr, osize, nsize)`: `nsize === 0` frees (`used -= osize` when `ptr`), returns 0. Otherwise `delta = ptr ? nsize - osize : nsize` (a fresh block counts in full; when `ptr` is null, `osize` is Lua's type tag, the quirk in wasmoon's check at index.js:411-413 is not copied). If `delta > 0`, call `growthRefusal(used, delta, nsize, linearNow, bounds)` with `linearNow = module.HEAPU8.buffer.byteLength` read on this call; a refusal returns 0 and counts it by kind. Else `_realloc(ptr, nsize)`; on success `used += delta`. Shrinks and frees are never refused.
- `growthRefusal` is a pure exported function (A14): `'heap'` when `used + delta > heapBytes`; `'linear'` when `align64k(max(linearNow + nsize + 1 MiB, linearNow * 1.2)) > linearBytes`; otherwise null.
- Why that linear rule: emscripten grows memory to `max(requested, min(1.2 * old, requested + 96 MiB))` rounded up to 64 KiB (`emscripten_resize_heap` in the bundled glue, index.js:1353), and one dlmalloc request is at most `nsize` plus less than 1 MiB of padding (INFERRED from dlmalloc's `sys_alloc` granularity, bounded by execution below). So a growth step allowed by the rule can never end above `linearBytes`. A wasmoon update that changes the growth policy fails A4's fragmentation leg, which asserts the end size.
- Why `HEAPU8.buffer.byteLength` is current: the glue rebuilds `Module.HEAPU8` on every growth (`ya()`, index.js:1262, called after `grow` at :1353), so the read is never a detached buffer of length 0. M57 pins the per-call read.
- `heapBytes` 32 MiB and `linearBytes` 128 MiB come in `caps` (protocol in section 4); `SCRIPT_CAPS` gains `linearBytes: 128 * 1024 * 1024`.
- Test seam: `runSandbox(glueLocation, req, opts?)` with test-only `opts.onMemory(m)` called once at the end with `{used, linearBytes, refusedHeap, refusedLinear}`, and `opts.installAllocator` (default `installBoundedAllocator`). `script.worker.ts` never passes `opts`. The reply protocol is unchanged.

Memory behaviour, executed with this allocator (v3scratch/alloc.out; Node v24.19.0, wasmoon 1.16.0, heap 32 MiB, linear 128 MiB, the runner and the raw load and call path; no prelude, which only adds fixed bytes):

| script | result | linear peak | heap refusals / linear refusals | time (i9) |
|---|---|---|---|---|
| `return 2+2` | ok `4` | 16.0 MiB | 0 / 0 | 1 ms |
| one 8 MiB string replaced 60 times | ok `finished:8388608` | 25.1 MiB | 58 / 0 | 2968 ms |
| 12 MiB by `..` (192 x 64 KiB) | ok | 46.9 MiB | 0 / 0 | 263 ms |
| `string.rep` 15 MiB / 16 MiB | ok / memory-cap | 31.1 / 19.3 MiB | 0 / 0, 2 / 0 | 95 ms |
| uncaught 40 MiB, uncaught table growth | memory-cap | 16.0, 33.1 MiB | 1 / 0, 2 / 0 | 0, 25 ms |
| `pcall(string.rep,'x',40 MiB)` then return | ok `survived:false:not enough memory` | 16.0 MiB | 1 / 0 | 0 ms |
| accumulator with pinned rows (3000 x 4 KiB) | ok | 57.6 MiB | 616 / 0 | 2973 ms |
| fragmentation 1 MiB + i*4 KiB x400 | memory-cap | 119.6 MiB (v2: ok, 172 MiB) | 0 / 2 | 3200 ms |
| fragmentation 2 MiB + i*8 KiB x400 | memory-cap | 119.6 MiB (v2: ok, 429 MiB) | 0 / 2 | 4023 ms |
| fragmentation 2 MiB + i*4 KiB x4000 | memory-cap | 119.6 MiB (v2: 2048 MiB) | 0 / 2 | 1620 ms |
| fragmentation 8 MiB + i*64 KiB x1000 | memory-cap | 124.5 MiB | 0 / 2 | 1705 ms |
| fragmentation caught, `return 'kept'` | ok `kept` | 119.6 MiB | 0 / 2 | 4336 ms |
| fragmentation caught, `return 'after:' .. tostring(ok)` or `return 7` | memory-cap | 119.6 MiB | 0 / 4 | 4275, 1353 ms |
| fragmentation caught, `error(e, 0)` / `error(e)` | memory-cap / memory-cap | 119.6 MiB | 0 / 2, 0 / 4 | 2854, 2612 ms |
| `error(string.rep('e', 8 MiB))` | lua-error, detail bounded | 25.1 MiB | 0 / 0 | 52 ms |

The gate's literal threshold on the same shapes: memory-cap with peaks 143.6 MiB (three shapes) and 149.4 MiB (8 MiB shape); the accumulator is identical under both rules. Count seeding: Lua's own `collectgarbage('count') * 1024` equals the allocator count exactly when seeded (167645 = 167645) and differs by the seed when not (149791, seed 17854).

Consequences (Risks):
- Wasm memory never shrinks, so once a linear refusal happens every later growing request in that call is refused too (the second refusal in each caught row). A script that catches the error can finish only without allocating: returning text it already holds works; building new text, returning a number (the runner's `tostring` allocates) or re-raising with a position prefix ends as `memory-cap`. This satisfies "only an uncaught memory error ends the call"; the call ends because the script's next allocation is uncaught.
- Linear refusals start between about 95 MiB and 107 MiB of current linear memory, depending on the request size (glue.out boundary rows); the end size stays at or under 128 MiB.
- N9 (heap cap): a caught heap refusal re-raised with `error(e)` reports `lua-error` with a position prefix (gate1r2 frag.out); `error(e, 0)` reports `memory-cap`. Under the linear bound both report `memory-cap` (table above). Only the label differs; the call ends either way.
- `error('not enough memory', 0)` still reports `memory-cap` (Lua 5.4 `lua_error` with the memory message, v2).
- Memory errors inside `__gc` finalizers are swallowed by Lua 5.4; the 10 s cap bounds the script (v2).

### 4. Worker and host (Stage A)
As v2 section 4, with:
- Protocol in: `{type:'run', source, args, schema, caps:{heapBytes, linearBytes, resultBytes}}`. Out unchanged.
- `ScriptRunRequest.caps` gains `linearBytes`; `SCRIPT_CAPS = {timeMs: 10_000, heapBytes: 32 MiB, linearBytes: 128 MiB, resultBytes: 64 KiB}`.
- The scriptHost.ts module comment states the Lua contract (v2) with the memory sentence replaced: "32 MiB of counted Lua heap and 128 MiB of Worker linear memory, both hard; growth past either is refused; only an uncaught memory error ends the call; after a linear refusal no further growth succeeds in that call."
- `script.worker.ts` passes the `?url` glue location unchanged; it never constructs `LuaFactory` itself.
- `scriptMeasure.ts`: as v2; its `caps` argument may raise `timeMs` (used by D5's linear leg) and is MEASURE-only.

### 5. Tool registration and the gate (Stage C1)
As v2 section 5, with C11 replaced (N2):
- `util/checkScriptWorkerDist.mjs`, run in the "Check, build and release check" job next to `pnpm check:dist` (ci.yml:136-137): (a) exactly one script worker chunk exists in the build output; (b) it names exactly one `glue-<hash>.wasm` asset; (c) that asset exists and its SHA-256 equals `node_modules/wasmoon/dist/glue.wasm`; (d) the chunk contains no `createObjectURL` (0 occurrences in wasmoon, gate1r2 N2). It does not test for `unpkg`: wasmoon's `LuaFactory` constructor keeps that literal in its branch for an undefined location (index.js:1664-1673), so a correct build holds it.
- No CDN at run time is pinned by A15 (no engine without a bundled location), P1 (request filter) and D1 (Wi-Fi off).
- C11t: a Node test of the script itself on synthetic dist folders, so the CI step cannot pass vacuously (below).

### 6. UI (Stage C2)
As v2 section 6, with:
- The approval dialog and the Scripts section's caps line name both memory bounds and the time cap. Meaning to convey, wording per docs/workflow/ui-copy.md and the `ui-copy` skill: "A script runs for at most 10 seconds and can use up to 32 MiB of memory; the app never gives it more than 128 MiB in total." The translator writes the 7 locales (MC-058).
- Revoke refused with a newer file shows "update the app"; with a corrupt file it points to the reset banner (N3).
- The source field strips one leading U+FEFF before validation (N11); the stored character rule is unchanged, and a BOM anywhere else is still refused at write. The approval dialog shows the stored, stripped source, so the hash covers what the user sees.

### 7. Stage table
As v2 section 7, unchanged in stages, coders, reviewers and dependencies. Stage A content adds `growthRefusal` and `installBoundedAllocator` inside scriptSandbox.ts (no new file). Stage A device rows include D5's linear leg. Stage C1 adds C11t next to util/checkScriptWorkerDist.mjs.

## Expected files
As v2 "Expected files". Additions: `util/checkScriptWorkerDist.test.ts` (or the repository's existing location for util script tests, chosen by the C1 coder after a glob; C11t). No other new or changed file.

## Invariants and compatibility
- I1 to I5, I7 to I11, I13 as v2.
- I6 (replaced) Bounds: one Worker per call, terminated exactly once, never closed or reused; 10 s from call start by terminate; one sandbox-owned allocator installed right after `createEngine`, with its count seeded from the traced count, refuses any growing request that would pass 32 MiB of counted Lua heap or that could take the Worker's wasm linear memory past 128 MiB; shrinks and frees are never refused; only an uncaught memory error (status `LUA_ERRMEM`) ends a call as `memory-cap`; at most 64 KiB of result and 4 KiB of error text are read from the heap and cross `postMessage`; only strings or finite numbers become results; no main-thread fallback.
- I12 (restated) Approvals file: every ordinary write goes through `writeApprovals`, which writes only over `absent` or `ok`; a newer file is replaced only by the restore clear; a corrupt one only by the restore clear or the confirmed reset; Revoke all never touches it.
- I14 No CDN: the sandbox never constructs `LuaFactory` without a non-empty bundled glue location.
- Compatibility: as v2. No persisted format changes in v3 beyond rule A-f, which constrains future builds only.

## Acceptance scenarios
AC1 to AC6, AC8 to AC21 as v2. Changed and added:
- AC7 (replaced) A script that allocates past 32 MiB of Lua heap without catching the error ends with the memory message; one that catches it keeps running under the same caps; a script whose live data stays under the cap finishes even when the collector had to recover refused allocations; a script that fragments memory ends with the memory message before the Worker's linear memory passes 128 MiB.
- AC22 Revoking an approval, removing a script or deleting a workspace while the approvals file is newer or corrupt leaves the file byte-equal and completes the rest of the action.
- AC23 Scripts run with the glue the app ships, with no network (PC filter and device Wi-Fi off).

## Required tests
Classes, bases and fixtures rule (MC-329): as v2. Rows not listed are as v2 with the same id. Memory legs that run the allocator in-process set a per-test timeout of 60 s (executed times above are 1.6-4.5 s on an i9; CI shards are slower).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| A4 | AC7, I6 | NM | n/a | v2 legs, with every leg also reading `opts.onMemory`; plus: fragmentation `2 MiB + i*4 KiB x4000` at `SCRIPT_CAPS` -> `memory-cap`, `linearBytes <= 128 MiB`, `refusedLinear >= 1`; fragmentation caught then `return 'kept'` -> ok `kept`; caught then `return 7` -> `memory-cap` (comment: memory never shrinks); churn, accumulator with pinned rows and 12 MiB `..` -> ok with `refusedLinear === 0` |
| A5 | I6 | NM | n/a | (replaced) (a) on an engine without the prelude, after `installBoundedAllocator` with the seed from `getMemoryUsed()` and a chunk that builds 2000 rows, the allocator's `used` equals `collectgarbage('count') * 1024` exactly; (b) `installBoundedAllocator` with a stub whose `lua_setallocf` does nothing returns null; (c) `runSandbox` with `opts.installAllocator` returning null -> `unavailable`, and a user chunk that sets a global never ran (checked through `onMemory` absent and the reply kind) |
| A9 | AC2 | NM | n/a | v2 legs with the long error at 8 MiB (N5: `error(string.rep('e', 8 MiB))` -> `lua-error`, detail at most 1000 code points, reply object at most 8 KiB; executed status 2 with 16 MiB used) |
| A11 | I6, I14 | NM | n/a | v2 scan, changed: exactly one `addFunction(` and one `lua_setallocf(` in scriptSandbox.ts and none elsewhere in the script folder; no `setMemoryMax`, `lua_sethook`, `loadString(`, `doString` or `runSync(`; exactly one `new LuaFactory(` (scriptSandbox.ts); `luaL_loadbufferx` calls pass `'t'` |
| A14 | I6 | NM | n/a | table test of `growthRefusal` with `heapBytes` 32 MiB, `linearBytes` 128 MiB (rows executed in glue.out): linear 95 MiB, nsize 32 MiB -> null; 95 MiB, 32 MiB + 1 -> `linear`; 106 MiB, 64 B -> null; 107 MiB, 64 B -> `linear`; 120 MiB, 1 MiB -> `linear` (the gate's literal rule allows this row); 16 MiB, 32 MiB with `used` 0 -> null; `used` = heapBytes - 2, fresh block of 3 bytes (`ptr` 0, `osize` 4, the string type tag) -> `heap`; plus one allocator-level leg on a stub module: a shrink (`nsize < osize`) and a free at linear 127 MiB are passed to `_realloc`/`_free`, never refused |
| A15 | I14, AC23 | NM | n/a | `vi.mock('wasmoon')` wrapping `LuaFactory` to record constructor arguments: `runSandbox('', req)` and `runSandbox(undefined as unknown as string, req)` -> `unavailable`, constructor never called; `runSandbox(realGlue, req)` -> constructor called once with exactly that string. Executed in Node (glue.out): `''` and `undefined` both load and run `2+2` from the package directory, so without the guard the leg sees `ok` and a recorded constructor call |
| T1 | AC6-AC8, I6 | NM | n/a | v2 legs; plus (N8) tests/nodeScriptWorker.mjs throws `Error('T1 needs Node with module.registerHooks and type stripping (CI uses 24)')` when `typeof module.registerHooks !== 'function'` or `process.features.typescript` is falsy; the test fails on that error and never skips |
| P1 | AC6, AC23, I6, I14 | acceptance (PC) | n/a | v2 legs; plus a network filter: CDP `Fetch.enable` with pattern `*` fails every request whose origin is not the loopback server and records all URLs; `return 2+2` returns `4`; the glue request path equals the asset name C11 checked; the filter failed zero requests during the run |
| B6 | AC5, AC16, AC22, I3, I12 | NM | n/a | v2 legs; plus `revokeScriptApproval` over a `v:2` file and over each corrupt fixture (`{`, `[]`, `{"v":"1"}`, `{"v":1,"approvals":[]}`) -> refusal `newer` / `unreadable`, bytes unchanged, promise resolves; over an absent file -> ok and nothing written (a delta that changes nothing writes nothing; the key stays absent) |
| B11 | AC22, I12 | NM | n/a | v2 leg (removes that workspace's approvals, keeps others'); plus `removeWorkspaceScriptApprovals` over `v:2` and over each corrupt fixture -> `false`, bytes unchanged, never rejects; `deleteWorkspaceSettled` with such a file -> `true` and the workspace gone from `DBState.db.utilityWorkspaces`; `removeScript` with such a file removes the entry from `config.scripts` and leaves the approvals bytes unchanged |
| C11 | I6, I14 | NM (build, CI) | n/a | util/checkScriptWorkerDist.mjs after the build (a)-(d) above; no `unpkg` assertion |
| C11t | I14 | NM | n/a | synthetic dist folders in a temp directory: chunk naming `glue-abc.wasm` with the real glue bytes -> exit 0; same with one byte changed -> non-zero; asset missing -> non-zero; chunk with `createObjectURL` -> non-zero; no worker chunk -> non-zero; a chunk that also contains the literal `https://unpkg.com/wasmoon@1.16.0/dist/glue.wasm` -> exit 0 (pins the N2 fix) |
| U1 | AC13-AC20, AC22 | NM | n/a | v2 legs; plus a refused revoke shows the "update the app" text for `newer` and the reset pointer for `unreadable`; a pasted source with one leading U+FEFF is accepted and stored without it, a U+FEFF elsewhere is refused (N11) |
| U2 | AC2 | NM | n/a | v2 legs; plus the dialog's caps line contains both memory figures and the time cap from `SCRIPT_CAPS` (no hard-coded copy of the numbers) |

All other rows (A1-A3, A6-A8, A10, A12, A13, B1-B5, B7-B10, B12-B15, C1-C10, C12, C13, U3, U4, P2): as v2.

## Mutants to kill
v2 mutants stand with their killers, except where changed. M4' is re-targeted; M5' stands (killed by the A4 churn and `..` legs).

| id | stage | breaks | killed by |
|---|---|---|---|
| M4' | A | allocator not installed, or installed after the user chunk ran | A4 uncaught 40 MiB leg (wasmoon's traced allocator has no maximum, so it returns ok) |
| M53 | B | revoke, workspace delete or the revoke in `removeScript` writes a fresh v1 file over a newer or corrupt file (gate1r2 N3) | B6 and B11 new legs |
| M54 | A | linear check removed | A14 rows; A4 fragmentation leg (executed under v2's mechanism: ok `pins:400`, 429 MiB) |
| M55 | A | gate-literal threshold (refuse only when linear memory already exceeds `linearBytes`) | A14 row 120 MiB / 1 MiB; A4 fragmentation leg's end-size assertion (executed: 143.6 MiB) |
| M56 | A | count not seeded (starts at 0) | A5(a) (executed: 149791 vs 167645) |
| M57 | A | linear size read once at install instead of on each call | A4 fragmentation leg (the size read at install, 16 MiB, never refuses) |
| M58 | A | fresh block measured as `nsize - osize` with the type tag (wasmoon's quirk) | A14 3-byte row |
| M59 | A | shrink or free refused in the linear zone | A14 allocator-level leg |
| M60 | A | `glueLocation` guard removed (empty or undefined reaches `LuaFactory`) | A15 |
| M61 | A | `lua_getallocf` check removed (null from the installer ignored) | A5(c) |
| M62 | C1 | C11 hash comparison skipped, or an `unpkg` assertion re-added | C11t changed-byte leg; C11t unpkg-literal leg |
| M63 | C2 | leading BOM not stripped, or stripped anywhere in the text | U1 BOM legs |

Removed: none beyond v2. M4 and M5 of v1 stay removed.

## Device and PC rows owed
As v2 "Device and PC rows owed", with:
- D1 (A): unchanged; it is the runtime proof that the glue loads from the app with Wi-Fi off.
- D5 (A), legs added (gate1r2 N1): (i) fragmentation `8 MiB + i*64 KiB x1000` through `__risuScriptMeasure.run` with `caps.timeMs` raised to 60 000 (MEASURE-only) so that the linear bound, not the time cap, ends it: `memory-cap`, time to it, renderer RSS by pid at baseline, peak and end; (ii) the same shape at the real `SCRIPT_CAPS`: record which ending came first (`memory-cap` or `time-cap`) and the RSS peak; (iii) control `return 2+2` RSS peak for the same session. Binding pass rule for (i) and (ii): the renderer survives, and the RSS peak above baseline is at most the control's peak above baseline plus 128 MiB. Soft: the time to `memory-cap` (MC-7895 perf bars are soft). RSS returns near baseline after terminate.
- D4 (A): unchanged (12 MiB ballast, kill cycles); its RSS reading now also sanity-checks that ordinary shapes stay far below the linear bound.
- D6 (C2): the maintainer sees the approval dialog with both memory figures (approval copy, brief).
- Minimum repeat set when WebView, Tauri or the build pipeline changes: D1, shape D of D2, one D5 case, plus D5(i) when wasmoon is updated.
- If any hang shape survives `terminate()` on the device, or D5 exceeds the binding RSS rule, stop the ticket; never fall back to main-thread Lua.

## Risks and trade-offs
As v2 "Risks and trade-offs", with these replaced or added:
- (replaced) The approval text names both bounds: up to 32 MiB of script memory and never more than 128 MiB for the Worker, plus 10 s. The Worker's wasm instance itself adds a fixed footprint beyond linear memory (code, tables); D5(iii) measures it through the control run.
- (replaced) v2's line about wasmoon's tag quirk is gone: the sandbox's own allocator counts fresh blocks in full (A14, M58).
- (new) After a linear refusal, no further growth succeeds in that call, because wasm memory never shrinks. A well-behaved script never reaches the bound (zero linear refusals in every ordinary shape executed); a fragmenting one ends as `memory-cap`. Accepted as inherent to a single wasm instance; a per-call fresh Worker resets it.
- (new) The linear rule encodes emscripten's growth policy (1.2x, 64 KiB alignment) from the bundled glue. A wasmoon update that changes it fails A4's end-size assertion and A14 stays a pure check; D5(i) is in the repeat set for wasmoon updates.
- (new) Refusals start between about 95 and 107 MiB of linear memory, below the stated 128 MiB, so that the stated figure is a true ceiling (derived rule, Open items).
- (new) The allocator is a JavaScript function called from wasm for every Lua allocation, the same call path as wasmoon's traced allocator, which v2 already used, plus one property read and a few comparisons per growing request. Executed times vary between runs of the same shape on the same i9 (churn 2968 ms here, 1788-1953 ms in gate1r2) and are best-case hardware; they are soft (MC-7895) and D5 records the device figure.
- (N9) A caught heap refusal re-raised with `error(e)` reports `lua-error` with a position prefix; with `error(e, 0)` it reports `memory-cap`. Under the linear bound both report `memory-cap`. Only the label differs.
- (N8, known limitation) T1 needs Node with `module.registerHooks` and type stripping; package.json `engines.node` is `>=22.13.0`, CI uses 24 (ci.yml:87, :120, :155). T1 fails with a clear message on an older Node and never skips.
- (N10) In CI after merge, only C11 and C11t pin the built chunk and asset; `script.worker.ts`, the `?url` import and Vite's worker bundling run only in P1, D1 and P2. Accepted (gate1r2 N10): the shell is a few lines and the repeat set re-runs D1 when the pipeline changes.

## Rewrite alternative
Not required: the Gate 1 round 2 "Simpler path" section found none beyond N1, and the brief does not ask for one.

## Finding dispositions

### Gate 1 round 2 (gate1r2.md)
| finding | disposition | where |
|---|---|---|
| N1 linear memory unbounded | ADDRESSED per the maintainer's answer (MC-9731 second amendment), with one deviation shown by execution: own allocator via `lua_setallocf` right after `createEngine`, count seeded from `getMemoryUsed()`, linear size read on each growth call, shrinks and frees never refused. The gate's literal threshold overshoots to 143.6-149.4 MiB (alloc.out), so the rule refuses when one growth step could pass 128 MiB (peaks 119.6-124.5 MiB). I6, approval copy, A4, A5, A11, A14; M4', M54-M59, M61; D5 legs; Risks | sections 3, 4, 6; tests; D5 |
| N2 C11 fails on a correct build | ADDRESSED: `unpkg` assertion dropped; positive checks (one hashed glue asset with equal SHA-256, no `createObjectURL`); A15 (no engine without a bundled location, executed: without the guard Node loads from the package directory); P1 request filter; D1 kept; C11t pins that the unpkg literal does not fail the step | sections 3, 5; A15, C11, C11t, P1; M60, M62 |
| N3 revoke and workspace delete over newer or corrupt file | ADDRESSED by one guarded write step used by every ordinary writer; delete completes; leftover entries inert (fresh UUID ids, workspaceModel.svelte.ts:44); B6, B11 legs; M53 | section 2 |
| N4 forward format rule for the approvals key | ADDRESSED: rule A-f in `Agents/mc/1447-b.md` | section 1 |
| N5 A9 margin | ADDRESSED: 8 MiB (executed in v3scratch: status 2, 16 MiB used) | A9 |
| N6 stack order | ADDRESSED: arguments pushed after the user chunk loads; allocator first, so the count is order-independent | section 3 steps |
| N7 typing of `_lua_tolstring` | ADDRESSED: `SandboxModule` intersection type; `pnpm check` confirms `@types/emscripten` resolves | section 3 |
| N8 Node without registerHooks | ADDRESSED: T1 throws a clear error, never skips; Risks | T1, Risks |
| N9 `error(e)` label | ADDRESSED in Risks, extended with the linear case (executed) | section 3, Risks |
| N10 T1 plus browser rows | No change needed (gate's own answer); recorded in Risks | Risks |
| N11 leading BOM | ADDRESSED: one leading U+FEFF stripped in the source field; stored rule unchanged; U1; M63 | section 6 |

### Gate 1 round 1 (gate1r1.md)
Dispositions as in v2 (all confirmed fixed by gate1r2, F12a rebuttal ACCEPTED). Summary of the v2 table with v3 changes:

| finding | disposition | v3 change |
|---|---|---|
| F1 settled items not in body | ADDRESSED | N3 extends the guarded write to revoke and delete |
| F2 memory fixtures | ADDRESSED | re-executed under the own allocator (same outcomes) |
| F3 heartbeat unreachable | ADDRESSED by removal | none |
| F4 reserved name corrupt | ADDRESSED | none |
| F5 S3 unreachable | ADDRESSED | none |
| F6 binary chunks | ADDRESSED | none |
| F7 unbounded error read | ADDRESSED | A9 fixture 8 MiB (N5) |
| F8a-e test gaps | ADDRESSED | none |
| F9 untagged ok result | ADDRESSED | none |
| F10 restore clear over newer file | ADDRESSED as a derived rule | rule A-f added (N4) |
| F11 tap trips on recovered refusals | ADDRESSED (moot) | none |
| F12a audit `ws: null` | REBUTTED, ACCEPTED by gate1r2 | none |
| F12b harness in Stage A | ADDRESSED | none |

### Senior-advisor (advisor1.md)
As v2's table, with one row changed:

| flag | disposition | v3 change |
|---|---|---|
| 1 device evidence late | ACCEPTED | D5 legs added |
| 2(a) own allocator via `lua_setallocf` | ACCEPTED (v2 decline reversed): the decline's reason (count starts at zero) is removed by seeding from `getMemoryUsed()` (executed: exact equality with Lua's count), and its conclusion (nothing needs the allocator) is falsified by gate1r2 N1. The allocator holds both bounds (MC-9731 second amendment) | section 3 |
| 2(b) trip question | DONE (MC-9731 amended) | none |
| 2(c) pin churn | ACCEPTED | re-executed: 58 heap refusals, 0 linear |
| 2(d) collector pause | DECLINED (gate1r2: SOUND) | none |
| 3 policy violations corrupt | ACCEPTED | none |
| 4 character rule holes | ACCEPTED | N11 BOM strip at input only |
| 5 contract in Lua terms | ACCEPTED | memory sentence in the contract updated |
| 6 cut the heartbeat | ACCEPTED | none |
| 7 CI regression over a real thread | ACCEPTED | C11 reshaped (N2), C11t added |
| 8 S-e and #1272 note | ACCEPTED | none |
| 9 background row | ACCEPTED (D9) | none |
| 10 D8 vacuous | ACCEPTED | none |
| 11 budget | ACCEPTED | none |
| 12 facts for D6 | ACCEPTED | D6 shows both memory figures |
| Missed insight, N-1 to N-4 | as v2 | none |

## Side-effect check of the v3 changes
- Own allocator: replaces wasmoon's allocator for every Lua allocation after `createEngine`. wasmoon's traced allocator stays registered but is never called again, so `getMemoryUsed()` is stale after the swap; only the seed reads it (A11 bans `setMemoryMax`, nothing else reads it). The engine is never closed (Worker terminate), so no `removeFunction` or close path meets the swapped state.
- The prelude, runner and arguments now count under the own allocator rather than the traced one; the totals are equal (A5(a)).
- Heap refusal counts are unchanged from v2 for every ordinary shape (churn 58, accumulator unchanged between rules), so M5' and the A4 legs keep their numbers.
- `growthRefusal` refuses some requests dlmalloc could have served from free space once linear memory is near the bound; executed ordinary shapes never get near it (peak 57.6 MiB).
- `caps.linearBytes` is a new protocol field; the Worker and host are new in this ticket, so no existing caller changes.
- C11 reshaped: the CI step no longer depends on wasmoon's bundle text; C11t is one new test file in the existing unit run.
- Guarded approvals writes: `removeScript` and workspace delete keep their own success over an unreadable approvals file; the only lost behaviour is cleaning approvals of a deleted workspace in that case, which is inert.
- BOM strip: the stored source of a pasted script can differ from the clipboard by one leading U+FEFF; the approval dialog shows the stored text.
- Approval copy grows by one clause; the key count stays about 30.
- None of these touches `hooks`, F-a..F-d, the `.bin` path, toolGrants.ts, the audit entry shape or the restore order.

## Premises
- P-1 to P-25: as v2 (REOPENED or INHERITED there). P-17 (traced allocator with `setMemoryMax`) is superseded as the mechanism by P-26; its load, call, read and number-text results still hold (re-executed under the own allocator: same statuses and texts).
- P-26 REOPENED by execution (v3scratch/alloc.mjs, alloc.out): own allocator seeded from `getMemoryUsed()` (seed 17854) matches Lua's count exactly; strict rule peaks 119.6-124.5 MiB; gate-literal rule 143.6-149.4 MiB; ordinary shapes unchanged with zero linear refusals; caught-refusal rows as in section 3.
- P-27 REOPENED (source): emscripten growth policy and 2 GiB limit in the bundled glue (index.js:1353); `Module.HEAPU8` rebuilt on growth (index.js:1262); wasmoon traced allocator and its tag quirk (index.js:399-428, :411-413); `getMemoryUsed` (:516-518); same `_realloc`/`_free` for both allocators (:407, :416); no `lua_gc` export and no `mallinfo` export (grep of the glue exports: only `free`, `realloc`, `fflush`, `malloc` besides Lua symbols).
- P-28 REOPENED (source and execution): `LuaFactory` constructor's unpkg branch for an undefined location in a browser (index.js:1664-1673); `locateFile` falls back to the script directory for a falsy location (:1395-1399); in Node, `''` and `undefined` both load and run (v3scratch/glue.out).
- P-29 REOPENED (source): `LuaEmscriptenModule` (luawasm.d.ts:3-15) lacks `_lua_tolstring`; typed `lua_setallocf`/`lua_getallocf` (:139-140), `luaL_loadbufferx` (:44), `lua_tonumberx` (:83), `lua_createtable` (:111), `lua_pcallk` (:125).
- P-30 REOPENED (source): `deleteWorkspaceNow` calls `void removeWorkspaceToolGrants` (workspaceModel.svelte.ts:203-218); workspace ids from `crypto.randomUUID()` (:44); `removeWorkspaceToolGrants` returns `Promise<boolean>` (toolGrants.ts:391); unreadable grant bytes kept (toolGrants.ts:290-315).
- P-31 INHERITED FROM GATE 1 ROUND 2 (executed by the reviewer, consistent with alloc.out): v2's mechanism reaches 2048 MiB on the 4000-iteration shape in 46 s (frag3.out); `error(e)` after a heap refusal reports status 2 (frag.out).
- P-32 REOPENED (source): `package.json` `engines.node` `>=22.13.0`; CI Node 24 (ci.yml:87, :120, :155); `pnpm check:dist` step (ci.yml:137); `MEASURE_MARKERS` (util/checkReleaseDist.mjs:14).
- Derived rules (for Gate 1 and the orchestrator, not product choices): the linear threshold accounts for one growth step so 128 MiB is a ceiling (section 3); rule A-f (section 1); the F10 restore rule (v2).

## Open items
- Orchestrator: confirm the linear-threshold reading. MC-9731 says the second bound "caps the Worker's whole wasm linear memory at 128 MiB"; v3 makes 128 MiB the ceiling (refusals start at about 95-107 MiB). If the orchestrator reads the decision as "refusals start at 128 MiB", the gate-literal rule applies, the peak is about 150 MiB (executed 143.6-149.4; up to `128 * 1.2` or 128 MiB plus one request in principle) and the approval copy must say so. Recommended: the v3 reading, which keeps the stated figure true. If disputed, it becomes a maintainer question before Stage A.
- Orchestrator: confirm the F10 reading (v2 Open items), now with rule A-f (N4), which the gate said lets the orchestrator confirm F10 without a maintainer question.
- Stage A session owes: as v2 (T1 inside Vitest's fork pool, worker chunk in a normal build, MEASURE block on the Android APK); plus re-running alloc.mjs's shapes inside its sandbox (A4, A14) and recording the D5 linear legs.
- Stage C1 coder: where util script tests live (glob before placing C11t).
- Device lease for the Stage A rows (D1-D5, D9) on the Note 9 phone, as v2.
- Conditional maintainer question only if D9 fails, as v2.

## Commands run
- PowerShell: listing of `%TEMP%/risu-b715/1447r` and g1r2scratch; created `v3scratch`; `node --version` (v24.19.0); `node v3scratch/alloc.mjs <worktree>` -> v3scratch/alloc.out (26 result lines plus 2 count-check lines; emscripten "Cannot enlarge memory" lines were filtered from the file, and none can occur under the bounds; the unfiltered v2-mechanism rows end at 172 and 429 MiB, below the 2 GiB limit); `node v3scratch/glue.mjs <worktree>` -> v3scratch/glue.out (2 glue-location lines, 6 boundary rows).
- Bash (read only, worktree): `git rev-parse HEAD` (8ababbf11fbdbb94d4134efde9d203b30171552b), `git status --short` (`?? Agents/mc/1447-replan.md`); greps and `sed -n` of node_modules/wasmoon/dist/index.js (:395-434, :510-531, :1262, :1353, :1366-1377 exports, :1395-1406, :1660-1676) and luawasm.d.ts (:1-20, lua_setallocf, typed calls); workspaceModel.svelte.ts (:40-46, :195-222); toolGrants.ts (:290-320, :385-397); package.json engines; ci.yml node-version and `check:dist` lines; checkReleaseDist.mjs `MEASURE_MARKERS`.
- Read: gate1r2.md (whole), plan2.md (whole), Agents/mc/1447-replan.md (whole), g1r2scratch frag.mjs, frag2.mjs, frag2.out, plan1b.md :60-119.
- Not read (by brief): the full Maintainer-Context log, handoffs, the ledger. gate1r1.md and advisor1.md were not reopened; their dispositions are carried from v2 as confirmed by gate1r2.
- Not run: Vitest, pnpm, any build, any browser or device, any repository write.

Artifacts: this file; `%TEMP%/risu-b715/1447r/v3scratch/{alloc.mjs, alloc.out, glue.mjs, glue.out}` (scratch, mine).
