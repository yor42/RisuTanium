STATUS: PLAN ACCEPTED at Gate 1 round 4 (`[EDITORIAL]`, 2026-12-09); senior-advisor challenge and the three-reject escalation are done. The six editorial items are carried in `STAGE_REPLAN_HANDOFF.md` as the MC-329 implementation checklist; the plan text below is unchanged from the designer's v4.

> How to read this plan. v4 keeps much of v3, v2 and v1 by reference ("as v3 section 7", "as v2 Expected files"). Those earlier versions, every Gate 1 verdict, both advisor reports, the sizing packet and the executed scratch probes are committed next to this file in `Agents/stages/1447/replan/` under their original names: `plan1b.md` (v1 as reviewed), `plan2.md`, `plan3.md`, `gate1r1.md` to `gate1r4.md`, `advisor1.md`, `advisor2.md`, `sizing.md`, and the folders `advscratch/`, `g1scratch/`, `probe/`, `g1r2scratch/`, `g1r3scratch/`, `g1r4scratch/`, `v2scratch/`, `v3scratch/`, `v4scratch/` and `adv2scratch/`. A file name such as `plan3.md`, or a scratch path such as `adv2scratch/stair.lua`, cited below therefore resolves inside `replan/`. Absolute `%TEMP%` paths in these files name where they were written. The scratch probes are evidence, not maintained code. TypeScript scratch files were not copied.

# #1447 plan v4: utility scripts as tools (pure Lua in a killable module Worker)

Provenance: designer (Opus), fourth revision after the three-reject advisor escalation ([workflow-dispatch:1447r-designer-4]). Inputs: plan3.md (v3), gate1r3.md (round 3 [REJECT]) and its scratch g1r3scratch/, advisor2.md (BINDING direction) and its scratch adv2scratch/, Agents/mc/1447-replan.md (MC-9730..9739; MC-9731 unchanged). Source: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-replan`, HEAD 8ababbf11fbdbb94d4134efde9d203b30171552b, `git status --short` = `?? Agents/mc/1447-replan.md`. Repo paths are relative to that worktree. "v3 section N" means plan3.md section N; v3 in turn keeps v2 and v1 text by reference; text kept by reference is unchanged unless this file says otherwise. Read-only design; scratch probes under `%TEMP%/risu-b715/1447r/v4scratch` (Commands run). Every reproducer and mutant kill below is DESIGNED, NOT DEMONSTRATED in the repository; the numbers are from scratch executions in Node, not from the real sandbox.

## What changed from v3 (advisor direction 2)
- Mechanism: v3's sandbox-owned allocator and both MC-9731 bounds are kept. One step is added inside it: a request of 4 KiB or more goes to dlmalloc rounded up to the next power of two (block class). The 32 MiB count stays in Lua's own sizes; the linear rule is evaluated with the class size. Nothing else in the mechanism changes.
- Claims: every universal memory statement of v3 is deleted. Each memory statement in v4 is either a pinned test (named fixture, named assertion) or one of two stated non-guarantees (Risks). AC7 is rewritten as four checkable sentences.
- Fixtures: the v3 linear-bound fixtures (`2 MiB + i*4 KiB x4000`, `8 MiB + i*64 KiB x1000`) no longer reach the bound under rounding and are removed. The linear-bound leg is churn under a lowered bound, the hostile leg is the advisor's staircase, and the A4 corpus pins the shapes that ended v3.
- Re-execution in v4scratch (my own implementation of the plan text, with v3's runner chunk) moved three advisor numbers; each is answered in "Advisor direction 2 dispositions": the lowered bound is 36 MiB (not 40), the M64 killers are named from runner results, and the caught "return 7" leg is replaced.

## Summary
1. Unchanged from v3 Summary items 1, 5, 6 and 7 (consent store, C11, approvals writes, N4-N11).
2. Caps: 10 s by `Worker.terminate()` (MC-9730). Memory (MC-9731 as amended twice, unchanged): the sandbox allocator refuses a growing request when the counted Lua heap would pass 32 MiB, or when one wasm growth step from the current linear size, taken for the request's block class, could pass 128 MiB. Blocks of 4 KiB or more are requested in power-of-two sizes. Shrinks and frees are not refused. Only an uncaught memory error ends the call.
3. Pinned, executed in scratch: the A4 corpus (9 named shapes, including both gate1r3 R1 shapes) finishes `ok` with zero linear refusals and a highest linear size of 54.4 MiB; without rounding, four of them end `memory-cap` at 119.6 MiB.
4. Guaranteed by the mechanism: the two ceilings. Not guaranteed: completion. Two non-guarantees are stated in Risks, with the executed staircase as the example.
5. gate1r3 R1 ADDRESSED by advisor2's option (b) plus the option (a) text; R2-R7 ADDRESSED; R8 superseded. No open product question (advisor2: none on this path); one more derived rule for the orchestrator (Open items).

## Requirements and scope
- As v3 "Requirements and scope". MC-9731 is read exactly as in v3 (32 MiB counted Lua heap; 128 MiB Worker linear memory; both hard; refused growth gives a memory error; only an uncaught one ends the call). Block-class rounding changes neither figure nor any copy.
- In scope adds: the pure `blockClass` function next to `growthRefusal`, its table test, the A4 corpus legs, the lowered-bound and hostile legs.
- Out of scope: as v3. Not added (advisor2 DO NOT): a block-size or text-size cap, exposing `collectgarbage` tuning, a larger or absent linear bound, quarter-power classes, a custom glue build.

## Approach and stages

### 1. Persisted shape: `config.scripts` (Stage B)
As v3 section 1 (rule A-f included). Unchanged.

### 2. Consent store (Stage B)
As v3 section 2 (guarded `writeApprovals`). Unchanged.

### 3. Sandbox (Stage A)
Modules, allowlist, prelude, runner chunk, argument mapping, bounded reads, string and pattern hazards, engine order steps 0-7: as v3 section 3. Changed below.

Typing (gate1r3 R2): `type SandboxModule = LuaWasm['module'] & { _lua_tolstring(L: number, idx: number, lenPtr: number): number }`, with `import type { LuaWasm } from 'wasmoon'`. `LuaEmscriptenModule` is not exported (luawasm.d.ts:3 has no `export`); `LuaWasm` is (index.d.ts:7) and declares `module: LuaEmscriptenModule` (luawasm.d.ts:18). No `any`. The installer takes a narrow structural parameter type (only `addFunction`, `HEAPU8.buffer.byteLength`, `_realloc`, `_free`, `lua_setallocf`, `lua_getallocf`, and the global's `address` and `getMemoryUsed`) so that the A14 stub needs no cast.

Installer signature (gate1r3 R3): `installBoundedAllocator(lua, global, bounds)`. It reads `L = global.address` and the seed `global.getMemoryUsed()` itself; no caller passes a seed. Step 2 of v3's engine order calls it right after `createEngine`. It returns null when `lua.lua_getallocf(L, null)` does not return the new function pointer (fail closed), and `runSandbox` then refuses `unavailable` before any user code (v3).

Allocator function `fn(ud, ptr, osize, nsize)` (advisor2 body items 1-3):
1. `nsize === 0`: when `ptr`, `used -= osize` and `_free(ptr)`; return 0.
2. `delta = ptr ? nsize - osize : nsize` (a fresh block counts in full; with a null `ptr`, `osize` is Lua's type tag).
3. When `delta > 0`: `growthRefusal(used, delta, nsize, linearNow, bounds)` with `linearNow = module.HEAPU8.buffer.byteLength` read on this call. A refusal returns 0 and counts it by kind.
4. `p = _realloc(ptr, blockClass(nsize))`, for growths and shrinks alike. There is no "same class, skip the call" branch; dlmalloc treats an unchanged size as a no-op.
5. On success `used += delta` (Lua's own sizes, not class sizes). Return `p`.

`growthRefusal(used, delta, nsize, linearNow, bounds)`, pure, exported:
- `'heap'` when `used + delta > heapBytes` (checked first, so the class input is at most 32 MiB on every path that reaches the linear check);
- otherwise `size = blockClass(nsize)`; `'linear'` when `align64k(max(linearNow + size + 1 MiB, linearNow * 1.2)) > linearBytes`;
- otherwise null.

`blockClass(n)`, pure, exported next to it: `n` when `n < 4096`; otherwise the next power of two at or above `n`, computed with integer bit arithmetic (`Math.clz32(n - 1)`), not a floating logarithm. Its result is at least `n` (a smaller block would let Lua write past it). Executed (pure.out): 4095 -> 4095, 4096 -> 4096, 4097 -> 8192, 5000 -> 8192, 8192 -> 8192, 8193 -> 16384, 16 MiB -> 16 MiB, 16 MiB + 1 -> 32 MiB, 32 MiB - 1 -> 32 MiB, 32 MiB -> 32 MiB.

Why shrinks are safe under rounding (Lua 5.4 assumes a shrink does not fail): a block allocated after the swap has dlmalloc size `blockClass(osize)`, and `blockClass` is monotone, so a shrink passes a size at or below the block's real size. Blocks allocated before the swap (inside `createEngine`) are all under 4096 bytes: executed, the largest request during `createEngine` was 1536 bytes and none reached 4096 (count.out `preMax=1536 preBig=0`), so their shrinks pass `nsize` unchanged. A wasmoon update that allocates a pre-swap block of 4 KiB or more would make such a shrink a dlmalloc growth outside the linear rule; A5(d) pins the premise.

Why the linear rule is a ceiling: as v3 section 3 (emscripten grows to `max(requested, min(1.2 * old, requested + 96 MiB))` aligned to 64 KiB, index.js:1353, re-read; one dlmalloc request adds under 1 MiB of padding, INFERRED and bounded by gate1r3's sweep). With rounding, `size` is the class size actually handed to dlmalloc, so the same argument applies to it. Executed in v4scratch (sweep.out): 83 memory-growth events across 44 runs under the v4 rule, 0 ending above the rule's worst case for that step.

Property of the rule (pure, A14 row): `align64k(max(b + s + 1 MiB, 1.2 b))` does not decrease when `b` or `s` grows, and WebAssembly linear memory only grows within a call. So a request refused as `linear` stays refused for the rest of the call, and so does any request of the same or a larger class. A smaller request is decided by the rule at the current size. At the 128 MiB bound no growing request is granted once the current size passes about 106.7 MiB (`1.2 b > 128 MiB`).

`heapBytes` 32 MiB and `linearBytes` 128 MiB come in `caps` (v3 section 4). Test seam: as v3 (`runSandbox(glueLocation, req, opts?)`, test-only `opts.onMemory` with `{used, linearBytes, refusedHeap, refusedLinear}` and `opts.installAllocator`; `script.worker.ts` never passes `opts`).

Memory behaviour, executed with the v4 allocator (v4scratch; Node v24.19.0, wasmoon 1.16.0, heap 32 MiB, linear 128 MiB unless stated, v3's runner chunk and the raw load and call path, no prelude; the prelude adds fixed bytes and can move collector state, so Stage A re-executes every row in the real sandbox). `m64` is the same code without rounding (v3's rule). These rows are the expectations for the tests named in the last column; they are not claims about other scripts.

| script | v4 result, end linear size, heap / linear refusals | without rounding (m64) | pinned by |
|---|---|---|---|
| `return 2+2` | ok `4`, 16.0 MiB, 0 / 0 | not run | A4 control |
| `lines` x5000 (105 KB) | ok, 16.0, 0 / 0 | ok, 27.8 | A4 corpus |
| `lines` x20000 (445 KB) | ok, 16.0, 0 / 0 | memory-cap, 119.6, 0 / 2 | A4 corpus, M64 |
| `format` report with key table x6000 | ok, 16.0, 0 / 0 | memory-cap, 119.6, 0 / 2 | A4 corpus, M64 |
| 1 MiB text by 1 KiB with index | ok, 16.0, 0 / 0 | memory-cap, 119.6, 0 / 2 | A4 corpus, M64 |
| 4 MiB text by 4 KiB with index | ok, 40.3, 0 / 0 | ok, 48.0 | A4 corpus |
| gate1r3 pin 400 B x1000 | ok, 16.0, 0 / 0 | memory-cap, 119.6, 0 / 2 | A4 corpus, M64 |
| churn 8 MiB x60 | ok, 41.1, 58 / 0 | ok, 25.1, 58 / 0 | A4 corpus |
| accumulator with pinned rows x2000 | ok, 49.3, 92 / 0 | ok, 48.0, 92 / 0 | A4 corpus |
| 12 MiB by `..`, per-iteration piece (`string.rep('c', 65536)` each step) | ok, 54.4, 0 / 0 | ok, 46.9, 0 / 0 | A4 corpus |
| 12 MiB by `..`, hoisted piece | ok, 60.3, 35 / 0 | ok, 57.6, 35 / 0 | diagnostic only |
| uncaught `string.rep` 40 MiB | memory-cap, 16.0, 1 / 0 | not run | A4, M4' |
| `pcall(string.rep,'x',40 MiB)` then return | ok `survived:false:not enough memory`, 16.0, 1 / 0 | not run | A4 |
| `string.rep` 15 MiB / 16 MiB | ok, 33.1 / memory-cap, 19.3 (2 heap refusals) | not run | A4 |
| `error(string.rep('e', 8 MiB))` | lua-error, detail `script:1: eee...`, 41.1 | not run | A9 |
| staircase (adv2scratch/stair.lua) | memory-cap, 119.6, 2 / 2 | memory-cap, 119.6, 2 / 2 | A4 hostile, D5(i) |
| churn 8 MiB x60 at linear 36 MiB | memory-cap, 25.1, 0 / 2 | not run | A4 lowered |
| same, caught, then `return 'kept'` | ok `kept`, 25.1, 0 / 2 | | A4 lowered |
| same, caught, then the same 8 MiB `string.rep` again | memory-cap, 25.1, 0 / 4 | | A4 lowered |
| same, caught, then `return 7` / `return 'after:' .. tostring(ok) .. ...` | ok `7` / ok `after:false:not enough memory`, 25.1, 0 / 2 | | diagnostic only (depends on the linear size at the catch) |
| same, caught, then `error(e, 0)` / `error(e)` | memory-cap / lua-error `script:1: not enough memory`, 25.1 | | diagnostic only |

Wider corpus (v4scratch/corpus.out: advisor2's 28 shapes plus gate1r3's pin x1000 and x6000; 30 listed, 30 run, COMPLETE): v4 ends 28 `ok` and 2 `memory-cap`, both by the heap cap (`live 25 MiB in 5 strings + 3 MiB churn`, `live 3 x 9 MiB`, 2 heap refusals each), 0 linear refusals in 30, highest end size 69.2 MiB (`rows 20 KB x300`). m64 ends 7 shapes by the linear bound. Two shapes that advisor2 saw end `memory-cap` without rounding as bare main chunks (`lines` x5000, 4 MiB text) finished `ok` under m64 with the runner, which is the collector-state sensitivity advisor2 MISSED INSIGHT 3 describes; the M64 killers below are the shapes that ended `memory-cap` in both setups. Count check (count.out): after a chunk that keeps 2000 rows and one 5001-byte string, Lua's `collectgarbage('count') * 1024` equals the allocator's `used` (187282 = 187282); with the count in class sizes it is 193631.

Consequences (Risks):
- After a linear refusal, the refused request and any request of the same or a larger class stay refused for the rest of the call (property above). A script that catches the error can go on with smaller allocations while the rule grants them; executed at 25.1 MiB under a 36 MiB bound, the caught script built new text and `error(e)` got its position prefix. At the 128 MiB bound past about 106.7 MiB, no growth is granted, so a caught script can finish only without allocating (v3 rows at 119.6 MiB).
- The ending label of a caught and re-raised memory error depends on whether the re-raise allocates and whether that allocation is granted: `error(e, 0)` reports `memory-cap`; `error(e)` reports `lua-error` with a position prefix when the prefix is granted and `memory-cap` when it is refused (v3 rows at 119.6 MiB; v4 row at 25.1 MiB). The call ends either way. This replaces v3's N9 sentence "Under the linear bound both report `memory-cap`".
- `error('not enough memory', 0)` reports `memory-cap` (v2). Memory errors inside `__gc` finalizers are swallowed by Lua 5.4; the 10 s cap bounds the script (v2).

### 4. Worker and host (Stage A)
As v3 section 4, with the scriptHost.ts contract sentence replaced: "32 MiB of counted Lua heap and 128 MiB of Worker linear memory, both hard; growth past either is refused with a memory error; only an uncaught memory error ends the call; a request refused by the 128 MiB bound stays refused for the rest of the call; the bounds are ceilings, and a script under them is not guaranteed to finish."

### 5. Tool registration and the gate (Stage C1)
As v3 section 5. Unchanged.

### 6. UI (Stage C2)
As v3 section 6. The approval copy and the caps line are unchanged (advisor2: no figure or copy changes).

### 7. Stage table
As v3 section 7. Stage A content adds `blockClass` inside scriptSandbox.ts (no new file). Stage A owes the re-execution in "Open items" before its gate.

## Expected files
As v3 "Expected files". No addition: `blockClass` lives in scriptSandbox.ts, its tests in the existing Stage A sandbox test file.

## Invariants and compatibility
- I1 to I5, I7 to I14 as v3.
- I6 (replaced) Bounds: one Worker per call, terminated exactly once, never closed or reused; 10 s from call start by terminate; one sandbox-owned allocator, installed right after `createEngine` with its count seeded by the installer from the traced count, refuses a growing request that would take the counted Lua heap past 32 MiB, or for which one wasm growth step taken from the current linear size for the request's block class could pass 128 MiB; requests of 4 KiB or more reach dlmalloc as their power-of-two class, and the count stays in Lua's sizes; shrinks and frees are not refused; only an uncaught memory error (status `LUA_ERRMEM`) ends a call as `memory-cap`; at most 64 KiB of result and 4 KiB of error text are read from the heap and cross `postMessage`; only strings or finite numbers become results; no main-thread fallback.
- Compatibility: as v3. No persisted format changes beyond rule A-f.

## Acceptance scenarios
AC1 to AC6, AC8 to AC23 as v3. Changed:
- AC7 (replaced, advisor2) Four checkable sentences:
  1. A script whose uncaught allocation would take the Lua heap past 32 MiB ends with the memory message.
  2. A script that catches that error keeps running under the same caps.
  3. The Worker's linear memory stays at or under 128 MiB, and a script whose growth would pass that bound gets a memory error.
  4. The A4 corpus shapes finish.
  Not part of AC7, stated in Risks: completion of other scripts whose data stays under 32 MiB. v3's sentence "a script whose live data stays under the cap finishes" is deleted in every form.

## Required tests
Classes, bases and fixtures rule (MC-329): as v3 (NM = test of code new in this ticket, so the pre-fix base is n/a; compatibility guards are named as such). Rows not listed are as v3 with the same id. Memory legs that run the allocator in-process keep a per-test timeout of 60 s (v4 executed times 1 ms to 2.0 s on an i9; CI shards are slower). Fixtures near a bound assert only the reply kind, `refusedLinear` being zero or at least one, and the end size against a ceiling; not exact peaks, refusal counts or which bound ended a hostile run (advisor2).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| A4 | AC7, I6 | NM; hostile leg is a compatibility guard | n/a | v3 legs other than the removed fragmentation legs, each also reading `opts.onMemory`. (a) Corpus legs at `SCRIPT_CAPS`, each asserting reply `ok`, `refusedLinear === 0` and `linearBytes <= 96 MiB`: `lines` x5000 and x20000, the `format` report with a key table x6000, 1 MiB text by 1 KiB with an index table, 4 MiB text by 4 KiB with an index table, gate1r3's pin 400 B x1000, churn 8 MiB x60, accumulator with pinned rows x2000 (R6), 12 MiB by `..` with the per-iteration piece (R5). Sources exactly as in v4scratch/v4.mjs `corpus`. (b) Lowered-bound leg: churn 8 MiB x60 with `caps.linearBytes` 36 MiB -> `memory-cap`, `refusedLinear >= 1`, `linearBytes <= 36 MiB`. (c) Caught legs on (b)'s shape and bound: caught then `return 'kept'` -> ok `kept`; caught then the same 8 MiB `string.rep` again -> `memory-cap` (comment: a refused class stays refused because linear memory only grows). (d) Hostile leg at `SCRIPT_CAPS`: the staircase (adv2scratch/stair.lua verbatim) -> `memory-cap`, `linearBytes <= 128 MiB`; the test comment says it is a compatibility guard for the ceiling and does not assert which bound ended it |
| A5 | I6 | NM | n/a | (a) (replaced) On an engine without the prelude, after `installBoundedAllocator(lua, global, bounds)`, a chunk keeps 2000 short rows and one string of 5001 bytes (`string.rep('q', 5000) .. 'x'`, class 8192) and returns `collectgarbage('count')`; the allocator's `used` equals `count * 1024` exactly (executed 187282 = 187282). (b) Installer with a stub whose `lua_setallocf` does nothing returns null (kills M61, R4). (c) `runSandbox` with `opts.installAllocator` returning null -> `unavailable`, and a user chunk that sets a global did not run (kills M68). (d) (new) The largest allocation request during `createEngine` is under 4096 bytes: wrap `module._realloc` before `createEngine`, restore it after, assert the recorded maximum `< 4096` (compatibility guard for the shrink premise; executed 1536) |
| A9 | AC2 | NM | n/a | As v3 (executed under v4: status 2, detail starts `script:1: eee`) |
| A11 | I6, I14 | NM | n/a | As v3 (advisor2: unchanged) |
| A14 | I6 | NM | n/a | Pure and stub rows (executed in pure.out). (1) `blockClass` table: 1, 4095, 4096, 4097, 5000, 8192, 8193, 16 MiB, 16 MiB + 1, 32 MiB - 1, 32 MiB with the results listed in section 3, plus for each input: result `>= n`, and result equals `n` below 4096 or is a power of two. (2) `growthRefusal(used, delta, nsize, linear)` at heap 32 MiB, linear 128 MiB: (0, 32 MiB, 32 MiB, 95 MiB) -> null; (0, 32 MiB, 32 MiB, 95 MiB + 64 KiB) -> `linear`; (0, 16 MiB + 1, 16 MiB + 1, 96 MiB) -> `linear` (class 32 MiB; with `nsize` itself the first refused size is 106.6875 MiB, with the class 95.0625 MiB); (0, 64, 64, 106 MiB) -> null; (0, 64, 64, 107 MiB) -> `linear`; (0, 1 MiB, 1 MiB, 120 MiB) -> `linear` (the gate-literal rule allows it); (0, 32 MiB, 32 MiB, 16 MiB) -> null; (32 MiB - 2, 3, 3, 16 MiB) -> `heap`; (0, 32 MiB + 1, 32 MiB + 1, 16 MiB) -> `heap` (heap first). (3) Monotonicity: on a grid of linear sizes 16..128 MiB in 1 MiB steps and `nsize` in {64, 4096, 5000, 1 MiB, 8 MiB + 1, 16 MiB + 1}, a `linear` verdict at (b, n) implies `linear` at every (b' >= b, n' >= n) on the grid (compatibility guard of the property in section 3; executed mono.out: 143 refused cells, 5621 implied pairs, 0 violations). (4) Allocator-level rows driving the captured `fn` on a stub module (R4): fresh block of 16 MiB + 1 (`ptr` 0, `osize` 4) at linear 96 MiB -> returns 0, `refusedLinear` 1, `_realloc` not called; fresh 5000-byte block at linear 16 MiB -> `_realloc(0, 8192)` called and `used` grows by exactly 5000; fresh 3-byte block (`ptr` 0, `osize` 4) at `used` = 32 MiB - 2 -> returns 0, `refusedHeap` 1; shrink 10000 -> 5000 at linear 127 MiB -> `_realloc(ptr, 8192)`, not refused; free at 127 MiB -> `_free(ptr)` |
| P1 | AC6, AC23, I6, I14 | acceptance (PC) | n/a | As v3, with the filter made explicit (R7): CDP `Target.setAutoAttach` with `autoAttach: true`, `waitForDebuggerOnStart: true`, `flatten: true`; on each attached worker session `Fetch.enable` with pattern `*` before `Runtime.runIfWaitingForDebugger`; `Fetch.enable` on the page session as well. Every request whose origin is not the loopback server fails and is recorded. `return 2+2` returns `4`; the glue request seen on the worker or page session has the asset path C11 checked (a missed interception leaves this leg without a glue request and fails it); zero requests were failed |

All other rows (A1-A3, A6-A8, A10, A12, A13, A15, T1, B1-B15, C1-C13, C11t, U1-U4, P2): as v3.

## Mutants to kill
v3 mutants stand with their killers except where changed below. M5' stands (killed by the A4 churn and `..` corpus legs). Each kill is DESIGNED; the scratch column is the evidence for the design, not a repository run. Stage A runs M54, M55, M57, M64 and M65 against the actual tests before claiming the kills (advisor2).

| id | stage | breaks | killed by | scratch evidence (v4scratch) |
|---|---|---|---|---|
| M4' | A | allocator not installed, or installed after the user chunk ran | A4 uncaught 40 MiB leg | v3 alloc.out (wasmoon's traced allocator has no maximum) |
| M54 | A | linear check removed | A4(b): reply `ok` instead of `memory-cap`; A14(2) rows | lowered.out m54: ok, 41.1 MiB, 0 linear refusals |
| M55 | A | gate-literal threshold (refuse only when linear memory already exceeds the bound) | A14(2) row (0, 1 MiB, 1 MiB, 120 MiB); A4(b) end size | lowered2.out m55 at 36 MiB: memory-cap with end 41.1 MiB (> 36) |
| M56 | A | count not seeded (starts at 0) | A5(a) | v3 alloc.out (149791 vs 167645); the seed is read inside the installer (R3), so no call-site variant exists |
| M57 | A | linear size read once at install | A4(b): reply `ok` | lowered2.out m57 at 36 MiB: ok, 41.1 MiB |
| M58 | A | fresh block measured as `nsize - osize` with the type tag | A14(4) 3-byte row | pure.out stub m58: `_realloc(0, 3)` called, no refusal |
| M59 | A | shrink or free refused near the bound | A14(4) shrink and free rows | design (v3) |
| M60 | A | `glueLocation` guard removed | A15 | v3 glue.out |
| M61 | A | `lua_getallocf` check removed | A5(b) (R4 corrected v3's A5(c)) | design |
| M62 | C1 | C11 hash comparison skipped, or an `unpkg` assertion re-added | C11t | design (v3) |
| M63 | C2 | leading BOM not stripped, or stripped anywhere | U1 BOM legs | design (v3) |
| M64 | A | rounding removed (`_realloc` gets `nsize`) | A14(4) row `_realloc(0, 8192)` for a 5000-byte block; A4(a) legs `lines` x20000, `format` x6000, 1 MiB text, pin x1000 (reply `memory-cap` instead of `ok`) | corpus.out m64: those four end memory-cap at 119.6 MiB; `lines` x5000 and the 4 MiB text end ok under m64 with the runner, so they are not named as killers |
| M65 | A | counted heap in class sizes | A5(a); A14(4) row `used` grows by exactly 5000 | count.out m65: 193631 vs 187282 |
| M66 | A | linear rule evaluated with `nsize` instead of the class size | A14(2) row (0, 16 MiB + 1, 16 MiB + 1, 96 MiB); A14(4) 16 MiB + 1 row | pure.out: `nsize` gives null at 96 MiB; stub m66 calls `_realloc(0, 33554432)` |
| M67 | A | `blockClass` wrong at a boundary (4096 rounded, exact powers doubled, result below input, floating logarithm off by one) | A14(1) table and its `>= n` check | design |
| M68 | A | `runSandbox` ignores a null installer result | A5(c) | design (split from v3's M61 per R4) |
| M69 | A | the allocator skips `_realloc` when the class is unchanged (advisor2 body item 3) | none needed: the branch is forbidden by the plan and the code review checks its absence; an extra branch with no observable effect is an equivalent mutant | not run |

Removed: none beyond v3. v3's fragmentation-based kills of M54, M55 and M57 are re-targeted to A4(b) and A14 because the v3 fixtures no longer reach the bound under rounding (gate1r3 round.out, advisor2).

## Device and PC rows owed
As v3 "Device and PC rows owed", with D5 replaced (advisor2):
- D5(i) the staircase (adv2scratch/stair.lua) through `__risuScriptMeasure.run` with `caps.timeMs` raised to 60 000 (MEASURE-only): record the ending (`memory-cap` expected), the time to it, the Worker's linear end size, and renderer RSS by pid at baseline, peak and end. The linear end size comes from the MEASURE-only path; if that path cannot report it without changing the production reply protocol, Stage A records RSS only and says so (Open items).
- D5(ii) the same at the real `SCRIPT_CAPS`: record which ending came first (`memory-cap` or `time-cap`), the linear end size and the RSS peak.
- D5(iii) control `return 2+2` RSS peak in the same session.
- D5(iv) (new) `lines` x20000 and the 1 MiB text by 1 KiB with an index, at the real `SCRIPT_CAPS`: record the ending, the time and the RSS peak. Binding: the ending is not `memory-cap`. Soft: the time (MC-7895); `time-cap` is acceptable.
- Binding pass rule for D5(i) and (ii), unchanged: the renderer survives, and the RSS peak above baseline is at most the control's peak above baseline plus 128 MiB. RSS returns near baseline after terminate.
- D4 and the repeat set as v3; D5(i) stays in the repeat set for wasmoon updates. Stop rule as v3: any hang shape surviving `terminate()`, or D5 exceeding the binding RSS rule, stops the ticket; no main-thread fallback.

## Risks and trade-offs
As v3 "Risks and trade-offs", with these replaced or added:
- (replaced, v3 "(new) After a linear refusal...") The consequences in section 3: a refused class stays refused within the call; smaller requests are decided by the rule at the current size; past about 106.7 MiB nothing grows. A per-call fresh Worker resets it.
- (new, non-guarantee 1, advisor2) A script can end with the memory message while its reachable Lua data stays under 32 MiB, when its allocation pattern fragments linear memory up to the 128 MiB bound. Example, executed: the staircase (pinned blocks of each size from 4 KiB to 4 MiB, 10 MiB per stage, earlier stages thinned) ends `memory-cap` at 119.6 MiB under the runner with 2 heap and 2 linear refusals, with and without rounding. Reasoning (advisor2, not executed): for any allocator that does not move blocks, the worst-case memory for live data M with block sizes from n to N grows with M * log2(N/n), so no bound the Note 9 floor could accept removes this. The A4 corpus is 30 executed shapes, not a proof; another shape may fragment under rounding too.
- (new, non-guarantee 2, advisor2) A script can end with the memory message while its reachable data is under 32 MiB, when uncollected garbage fills the count and the refused request is a buffer growth (`string.rep`, `table.concat`, `gsub`, `format`) that Lua does not retry after an emergency collection. Executed example: the staircase as a bare main chunk ended on one heap refusal with no linear refusal (adv2scratch stair.out: peak 99.7 MiB, counted 31.1 MiB including garbage). That buffer growth is not retried is INFERRED (advisor1 flag 2 measured exactly one refusal for `pcall(string.rep, ...)`; Lua's lauxlib source is not in the tree).
- (new) Rounding cost: scripts holding multi-MiB blocks use more linear memory, up to about 21 MiB more in the corpus (`live 3 x 9 MiB` 28.1 -> 49.1 MiB; churn 25.1 -> 41.1 MiB; `error` with 8 MiB 25.1 -> 41.1 MiB), each under the 128 MiB bound in the executed rows. Some shapes use less (`rows 20 KB x300` 83.1 -> 69.2 MiB). The 32 MiB count does not change, so heap refusal counts are identical with and without rounding in every executed row (churn 58, accumulator 92, hoisted `..` 35). Times differ within run-to-run noise.
- (new) Quadratic text building is bounded by the 10 s cap, not by memory: under rounding a script that copies tens of GB in total runs until `time-cap` (gate1r3's `2 MiB + i*4 KiB x4000`, 142 s on the i9 in Node). That is the honest ending for such a script.
- (new) Threshold: 256 B, 1 KiB and 4 KiB gave identical outcomes on advisor2's corpus; 64 KiB left the `format` shape failing (adv2scratch thresh.out, INHERITED). 4 KiB keeps small blocks exact.
- (kept, v3) The linear rule encodes emscripten's growth policy from the bundled glue; a wasmoon update that changes it shows in A4(b)'s and A4(d)'s end-size assertions and in D5(i).
- (kept, v3) Refusals start below 128 MiB so that 128 MiB is a ceiling (derived rule 1). With rounding the start depends on the class: a 32 MiB class is refused from 95.0625 MiB, a small request from about 106.7 MiB.
- (kept, v3, wording corrected) N9: see section 3 Consequences; only the label differs and the call ends either way.
- (kept, v3) Allocator call cost, T1 Node requirement (N8), N10 browser-only rows.

## Rewrite alternative
gate1r3's Simpler path names a structural cause (dlmalloc does not move blocks, Lua strings are immutable, wasm memory only grows) and proposes a mitigation inside the same allocator, which v4 adopts. At the third reject, advisor2 weighed the rewrite-sized alternatives against this patch, as gates.md requires, and rejected each with source or reasoning: a custom glue build or own wasm allocator (a fork of wasmoon's emscripten build, against MC-9737's "the Worker the spike proved", and it does not change block layout), a fixed or pre-sized `WebAssembly.Memory` (not reachable without forking, index.js:1353 and :1364), intercepting `Memory.prototype.grow`, a slab allocator in JavaScript, and the native out-of-process host (MC-9737: explored separately under #1619). Bounded rewrite as gates.md defines it: none proposed; the non-moving-allocator limit stays as non-guarantee 1. No maintainer approval is needed because nothing is rewritten.

## Finding dispositions

### Gate 1 round 3 (gate1r3.md)
| finding | disposition | where |
|---|---|---|
| R1 SUBSTANTIVE: ordinary `..` text building with a pinned string per step ends `memory-cap` under 1 MiB of data; AC7, Risks and side-effect claims false | ADDRESSED by the gate's option (b) as directed by advisor2, plus option (a)'s text corrections. Rounding in the allocator: both R1 shapes (`lines`, pin 400 B) end `ok` at 16.0 MiB with 0 linear refusals (corpus.out). AC7 rewritten as four checkable sentences; the sentence the gate falsified is deleted. Risks: the v3 sentence "A well-behaved script never reaches the bound" is deleted and replaced by two stated non-guarantees. Side-effect bullet "executed ordinary shapes never get near it" deleted (see side-effect check). A4 pins `lines` x5000 and x20000 and pin x1000 as `ok` (the gate's option (a) leg `lines N=5000 -> memory-cap` would now fail by design, so it is not added). The gate's proposed contract sentence "build long text with `table.concat`" is not added: under rounding the corpus legs pin `..` building as finishing; the contract now states that the bounds are ceilings and completion is not guaranteed (section 4). The maintainer question of option (a) is not needed (advisor2: no decided figure, copy or behaviour changes) | sections 3, 4; AC7; A4, A5, A14; M64-M67; Risks; D5 |
| R2 EDITORIAL: `LuaEmscriptenModule` not exported | ADDRESSED: `LuaWasm['module']` (luawasm.d.ts:3, :18; index.d.ts:7, re-read) | section 3 Typing |
| R3 EDITORIAL: seed passed as a parameter lets a call-site mutant survive | ADDRESSED: the installer reads `global.getMemoryUsed()` itself; signature `installBoundedAllocator(lua, global, bounds)` | section 3; M56 |
| R4 EDITORIAL: 3-byte row must drive the allocator; M61 killer | ADDRESSED: A14(4) drives the captured `fn` on a stub (executed: v4 refuses `heap`; the M58 variant calls `_realloc(0, 3)`); M61 killed by A5(b); new M68 for the null-ignored case, killed by A5(c) | A5, A14; mutants |
| R5 EDITORIAL: name the 12 MiB fixture | ADDRESSED: A4 uses the per-iteration piece (`string.rep('c', 65536)` each step); executed v4: ok, 54.4 MiB, 0 heap refusals. The hoisted piece is a diagnostic row (ok, 60.3 MiB, 35 heap refusals) | section 3 table; A4 |
| R6 accumulator margin | ADDRESSED: 2000 rows; executed v4 with the runner: ok, 92 heap refusals, 49.3 MiB (advisor2 main chunk: ok, 58.4 MiB) | A4(a) |
| R7 EDITORIAL: P1 worker requests | ADDRESSED: `Target.setAutoAttach` (flatten, wait for debugger) and `Fetch.enable` on each worker session and on the page; the glue-request leg fails on a missed interception | P1 |
| R8 EDITORIAL: mutant run cost on the 4000-iteration leg | SUPERSEDED: the leg is removed; the M54/M57 runs on A4(b) take about 2 s each (lowered2.out) | A4(b) |
| Round 2 table and rebuttal | No change: gate1r3 found N1-N11 fixed and ACCEPTED the threshold deviation; the two derived rules are carried as in v3 | v3 dispositions |
| Simpler path | ADOPTED as the mechanism (rounding at 4 KiB, powers of two); quarter-power classes not used (gate1r3 round.out, advisor2) | section 3 |

### Advisor direction 2 (advisor2.md)
| item | disposition | where |
|---|---|---|
| Body 1: order heap check on Lua's delta, class, linear rule with the class, `_realloc(ptr, class)`; frees and shrinks unrefused; `used` by Lua's delta | ADDRESSED. The heap check and the class step live in the pure `growthRefusal`, so the class is computed only after the heap check passes | section 3 |
| Body 2: pure class function, integer bit arithmetic, never below its input | ADDRESSED (`blockClass`, `Math.clz32`); executed table in pure.out | section 3; A14(1); M67 |
| Body 3: no skip branch | ADDRESSED (step 4); M69 recorded as equivalent | section 3 |
| Body 4: memory table re-executed under rounding | ADDRESSED in scratch with v3's runner and without the prelude; the real-sandbox run is owed by Stage A (advisor2 NEXT INVESTIGATION 1) | section 3 table |
| Body 5: rewrite "Consequences"; remove the two universal sentences; name the corpus and its highest linear size | ADDRESSED: A4 corpus finishes with zero linear refusals and a highest end size of 54.4 MiB; whole executed corpus 69.2 MiB. Advisor2 kept "after a linear refusal no further growth succeeds (unchanged)"; REBUTTED by execution: under the 36 MiB lowered bound at 25.1 MiB the caught script built new text and `error(e)` got its prefix (lowered.out), so the sentence is replaced by the rule's monotonicity property, which holds for every request and is pinned by A14(3) and A4(c) | section 3 Consequences; section 4 |
| Body 6: two non-guarantees with the staircase | ADDRESSED | Risks |
| Body 7: R2-R8 owed; R8 superseded; R6 at 2000 rows | ADDRESSED | Gate 1 round 3 table |
| Acceptance: AC7 four sentences; delete the live-data sentence; copy and U2 unchanged | ADDRESSED | AC7; section 6 |
| Tests: A4 corpus legs with a loose ceiling | ADDRESSED with gate1r3's pin x1000 added (its second R1 shape); ceiling 96 MiB | A4(a) |
| Tests: M64 killers `lines` x5000 and the 1 MiB text "(executed: memory-cap without rounding)" | PARTLY REBUTTED by execution: with the runner, `lines` x5000 (and the 4 MiB text) end `ok` under m64 (corpus.out), so they are kept as corpus legs but not named as killers. Killers: `lines` x20000, `format` x6000, the 1 MiB text and pin x1000 (memory-cap under m64 in both setups), plus the A14(4) stub row, which does not depend on collector state | M64 |
| Tests: lowered-bound leg at 40 MiB | ADDRESSED at 36 MiB (deviation by execution): with the runner, the unbounded churn peaks at 41.1 MiB, not 49.3, so at 40 MiB M55's end-size margin is 1.1 MiB; at 36 MiB it is 5.1 MiB, and v4 still ends `memory-cap` at 25.1 MiB with 2 linear refusals; at 32 MiB M57 survives (lowered2.out). The advisor's own numbers at 40 MiB reproduce (status 4, 2 linear refusals, 25.1 MiB) | A4(b); M54, M55, M57 |
| Tests: caught legs "return 'kept'" and "return 7" on the lowered shape | `kept` ADDRESSED (ok `kept`). "return 7" REBUTTED by execution: it returns ok `7` at 25.1 MiB (lowered.out) and `memory-cap` at 119.6 MiB (v3 alloc.out), so its reply depends on the linear size at the catch, which advisor2's own fixture rule forbids asserting. Replaced by "retry the same 8 MiB" -> `memory-cap`, which follows from the rule's monotonicity (executed: 4 linear refusals) | A4(c) |
| Tests: hostile staircase leg; assert only the ending kind and the end size | ADDRESSED; executed with the runner: memory-cap, 119.6 MiB | A4(d) |
| Tests: A5(a) block of 4 KiB or more, not a power of two | ADDRESSED (5001 bytes; executed equality; m65 differs) | A5(a) |
| Tests: A14 class table and the allocator-level row at about 96 MiB with 16 MiB + 1; designer recomputes the boundary | ADDRESSED: class 32 MiB refused from 95.0625 MiB, `nsize` from 106.6875 MiB; 96 MiB distinguishes (pure.out) | A14(1), (2), (4) |
| Tests: A11 unchanged | ADDRESSED | A11 |
| Mutants M64-M67; M54, M55, M57 re-targeted; run before claiming | ADDRESSED; Stage A runs them | Mutants |
| Device rows D5(i), (ii), (iv); D4 and repeat set | ADDRESSED | Device rows |
| Open items: derived rule 3 | ADDRESSED | Open items |
| NEXT INVESTIGATION 1-3 | ADDRESSED as Stage A stop rules | Open items |
| DO NOT list | ADDRESSED: no universal memory sentence in v4 (the approval copy is kept by reference as the maintainer-approved meaning, advisor2 "unchanged"); MC-9731 not reopened; v3's linear rule unchanged except its size argument; no quarter powers, 64 KiB threshold or floating logarithm; the two v3 fragmentation fixtures removed; no exact peaks or ending bound asserted on hostile fixtures; no size cap and no `collectgarbage` exposure | whole plan |

### Gate 1 round 2 (gate1r2.md)
As v3's table (all confirmed fixed by gate1r3; threshold deviation ACCEPTED). v4 changes: N1's fixtures are replaced (A4(b)-(d)); N9's wording is corrected in section 3.

| finding | disposition | v4 change |
|---|---|---|
| N1 linear memory unbounded | ADDRESSED (v3), confirmed by gate1r3 | rounding added; fixtures re-based |
| N2 C11 on a correct build | ADDRESSED (v3) | none |
| N3 revoke and delete over newer or corrupt file | ADDRESSED (v3) | none |
| N4 rule A-f | ADDRESSED (v3) | none |
| N5 A9 margin | ADDRESSED (v3) | re-executed under v4 |
| N6 stack order | ADDRESSED (v3) | none |
| N7 typing | ADDRESSED (v3), wording fixed by R2 | `LuaWasm['module']` |
| N8 Node without registerHooks | ADDRESSED (v3) | none |
| N9 `error(e)` label | ADDRESSED (v3) | v3's "under the linear bound both report memory-cap" corrected by execution |
| N10 T1 plus browser rows | No change (v3) | none |
| N11 leading BOM | ADDRESSED (v3) | none |

### Gate 1 round 1 (gate1r1.md)
As v3's table (F1-F11 ADDRESSED, F12a REBUTTED and ACCEPTED by gate1r2, F12b ADDRESSED). v4 changes: F2 (memory fixtures) re-executed under rounding; none other.

| finding | disposition | v4 change |
|---|---|---|
| F1 | ADDRESSED | none |
| F2 memory fixtures | ADDRESSED | re-executed under v4 |
| F3-F11 | ADDRESSED | none |
| F12a | REBUTTED, ACCEPTED by gate1r2 | none |
| F12b | ADDRESSED | none |

### Senior-advisor (advisor1.md)
As v3's table. v4 change: flag 2(c) churn re-executed under rounding (58 heap refusals, 0 linear, 41.1 MiB with the runner); flag 2(d) collector tuning stays DECLINED, now also supported by advisor2 gc.out.

## Side-effect check of the v4 changes
- Rounding changes the dlmalloc size of every block of 4 KiB or more, not Lua's view: Lua's `osize`/`nsize`, its own count and its collector pacing see Lua's sizes (A5(a) equality). Heap refusal counts are identical with and without rounding in every executed row.
- Linear memory use moves in both directions (Risks): up to about 21 MiB more for scripts holding multi-MiB blocks, less for some row-building shapes. D4's 12 MiB ballast and D5's RSS rule are unchanged; D5(iii)'s control is unaffected (16.0 MiB).
- Shrinks now pass the class size of `nsize` to `_realloc`; for every block allocated after the swap that is at or below its real size, and blocks allocated before the swap are under 4 KiB (A5(d)). Frees are unchanged.
- `growthRefusal` takes the same arguments as in v3 and computes the class internally after the heap check; callers outside the allocator: none (A14 only).
- `blockClass` is one new exported pure function in scriptSandbox.ts; A11's scan counts (one `addFunction(`, one `lua_setallocf(`) are unchanged.
- `installBoundedAllocator`'s signature changes from v3's (seed parameter removed); it is new in this ticket, so no existing caller changes.
- The v3 "near the bound" side effect stays: the linear rule can refuse a request dlmalloc could serve from free space. Where that happens in the executed rows is listed (A4(b), staircase); no other row reached a linear refusal.
- Scripts that ended `memory-cap` under v3 by the linear bound now run longer in some shapes and can end `time-cap` instead (Risks, quadratic copying). The reply kinds already exist; the UI and the audit row treat both endings as v3 does.
- No change to `hooks`, F-a..F-d, the `.bin` path, toolGrants.ts, the audit entry shape, the restore order, the approval copy, `SCRIPT_CAPS` figures or the protocol.

## Premises
- P-1 to P-32: as v3 (REOPENED or INHERITED there).
- P-33 REOPENED by execution (v4scratch/corpus.out): v4 rule with `Math.clz32` classes and v3's runner on 30 shapes: 28 ok, 2 memory-cap by the heap cap, 0 linear refusals, highest end size 69.2 MiB; m64 ends 7 by the linear bound; `lines` x5000 and the 4 MiB text end ok under m64 with the runner.
- P-34 REOPENED by execution (lowered.out, lowered2.out): churn at 40 and 36 MiB ends memory-cap at 25.1 MiB with 2 linear refusals; m54 and m57 end ok at 41.1 MiB (m57 at 32 MiB ends memory-cap); m55 ends memory-cap at 41.1 MiB; caught variants as in section 3.
- P-35 REOPENED by execution (count.out): count equality 187282 with a 5001-byte string; m65 193631; seed 17854; `createEngine`'s largest request 1536 bytes, none at 4096 or more.
- P-36 REOPENED by execution (pure.out): class table, `growthRefusal` rows, the 16 MiB + 1 boundaries (95.0625 / 106.6875 MiB), stub rows for v4, m66 and m58.
- P-36a REOPENED by execution (mono.out): the linear rule with the class inside is monotone in the linear size and `nsize` on a 113 x 6 grid (0 violations); the property also follows from the formula.
- P-37 REOPENED by execution (sweep.out): 83 growth events in 44 v4 runs, 0 above the rule's worst-case end for the step. The under-1-MiB padding premise stays INHERITED FROM GATE 1 ROUND 3 (362 events, largest padding 63649 B).
- P-38 REOPENED (source): luawasm.d.ts:3 (`interface LuaEmscriptenModule`, not exported), :18 (`module: LuaEmscriptenModule`), :139-140 (`lua_getallocf`, `lua_setallocf`); index.d.ts:7 exports `LuaWasm`; index.js:399-428 (traced allocator, `_realloc`/`_free`), :514-520 (`getMemoryUsed`), :1353 (`emscripten_resize_heap`: tries `b*(1+0.2/c)` for c = 1, 2, 4, at most `a + 96 MiB`, at least `a`, 64 KiB aligned, 2 GiB limit); wasmoon 1.16.0 (package.json).
- P-39 INHERITED FROM ADVISOR 2: main-chunk corpus rows, staircase main-chunk ending (stair.out), collector tuning (gc.out), threshold comparison (thresh.out), larger and absent bounds (stair.out), the Robson-bound reasoning (not executed).
- P-40 INFERRED (advisor2, advisor1 flag 2): Lua 5.4 buffer growth in lauxlib calls the allocator directly without an emergency collection. Not read: Lua's C source is not in the tree.
- Derived rules (for the orchestrator, not product choices): (1) the linear threshold accounts for one growth step so 128 MiB is a ceiling (v3, confirmed); (2) F10 with rule A-f (v3, confirmed); (3) new, recorded and not asked (advisor2): blocks of 4 KiB or more are requested from dlmalloc in power-of-two sizes; the 32 MiB count stays in Lua's sizes; the 128 MiB ceiling is unchanged.

## Open items
- Orchestrator: record derived rule 3 (Premises). No maintainer question (advisor2).
- Stage A session owes, before its gate (advisor2 NEXT INVESTIGATION, as stop rules):
  1. Re-execute the A4(a) corpus legs inside the real sandbox (prelude, runner, `SCRIPT_CAPS`). All `ok` with zero linear refusals: proceed. Any leg fails: stop and report the row; do not tune the threshold or the class shape in place.
  2. Run the staircase in the real sandbox. `memory-cap` with the end size at or under 128 MiB: keep A4(d). Finishes `ok`: raise the per-stage size until it does not, or drop A4(d) and keep A4(b) as the only linear proof in Vitest; D5(i) then uses the highest-linear fixture found and records its end size.
  3. Re-execute A4(b) and (c) in the real sandbox; if the prelude moves the unbounded churn peak to 36 MiB or below, lower `caps.linearBytes` for A4(b) until M55's end size exceeds it and report the value.
  4. Run M54, M55, M57, M64, M65 and M66 against the actual tests and record kills before claiming them.
  5. Whether the MEASURE-only path can report the Worker's linear end size for D5(i) and (ii) without a production protocol change; if not, D5 records RSS only.
  6. As v3: T1 inside Vitest's fork pool, the worker chunk in a normal build, the MEASURE block on the Android APK, and the D5 rows (D5 on the Note 9: if the RSS peak above baseline exceeds the control's plus 128 MiB, the v3 stop rule applies).
- Stage C1 coder: where util script tests live (v3).
- Device lease for the Stage A rows (D1-D5, D9) on the Note 9 phone (v3).
- Conditional maintainer question only if D9 fails (v3).

## Commands run
- PowerShell: listing of `%TEMP%/risu-b715/1447r`, adv2scratch and g1r3scratch; created `v4scratch`; `git -C <worktree> rev-parse HEAD` (8ababbf11fbdbb94d4134efde9d203b30171552b), `git status --short` (`?? Agents/mc/1447-replan.md`); `node --version` (v24.19.0).
- Read: advisor2.md, gate1r3.md, plan3.md (whole each); Agents/mc/1447-replan.md (whole); adv2scratch corpus.mjs, corpus.out, stair.lua, stair.out; v3scratch/alloc.mjs; g1r3scratch pinned.out and the case lists of pinned.mjs and round.mjs (grep); docs/workflow/gates.md rewrite and Simpler-path lines (grep, sed of line 56).
- Bash, read-only in the worktree: `sed -n 1,20p` and greps of node_modules/wasmoon/dist/luawasm.d.ts and index.d.ts; `sed -n 399,430p`, `sed -n 1353p`, `sed -n 514,520p` of index.js; the version line of wasmoon's package.json.
- Execution (scratch, Node v24.19.0, wasmoon 1.16.0 from the worktree):
  - `node v4.mjs <worktree> pure` -> pure.out (class table, rule rows, boundaries, stub rows; exit 0).
  - `node v4.mjs <worktree> corpus '' v4,m64` -> corpus.out (60 rows; exit 0).
  - `node v4.mjs <worktree> lowered '' v4,m54,m55,m57` -> lowered.out (28 rows, bound 40 MiB).
  - `LOWER=32` and `LOWER=36 node v4.mjs <worktree> lowered ...` -> lowered2.out (18 rows).
  - `node v4.mjs <worktree> stair '' v4,m64` -> stair.out; `... misc '' v4` -> misc.out; `... count '' v4,m65,m64` -> count.out.
  - `v4sweep.mjs` (v4.mjs plus growth-step instrumentation, made by a scripted copy and replace) over corpus, stair, lowered at 36 MiB and misc -> sweep.out (44 rows, 83 growth events, 0 violations).
  - `node mono.mjs` -> mono.out (monotonicity grid of the linear rule: 143 refused cells, 5621 implied pairs, 0 violations).
  - The glue's "Cannot enlarge memory" output was silenced (`console.error` and `console.warn`); none can occur under the bounds.
- Not run: Vitest, pnpm, any build, any browser or device, any repository write.

Artifacts: this file; `%TEMP%/risu-b715/1447r/v4scratch/{v4.mjs, v4sweep.mjs, pure.out, corpus.out, lowered.out, lowered2.out, stair.out, misc.out, count.out, sweep.out, mono.mjs, mono.out}` (scratch, mine).
