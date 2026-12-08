[REJECT]

# #1447 Gate 1 round 3 (opus-reviewer, fresh): plan3.md

## Summary
Plan v3 fixes N1-N3 in the body, the tests, the mutants and the device rows. N4-N11 are dispositioned correctly. The linear rule works: I re-executed it with my own implementation of the plan text, and a random sweep of 362 memory-growth events found no step that overshoots the rule's bound. The two orchestrator-confirmed derived rules (128 MiB is a true ceiling; F10 with rule A-f) are carried consistently through I6, I12, A14, M55, the approval copy and D5.

It is rejected on one SUBSTANTIVE finding (R1). Ordinary naive Lua that builds a growing text with `..` while keeping one new small string per iteration in a table ends as `memory-cap` with less than 1 MiB of Lua data. In my probes that happened from about 100 KB of built text. This falsifies AC7 ("a script whose live data stays under the cap finishes"). It also falsifies the plan's Risks premise ("A well-behaved script never reaches the bound") and its side-effect claim ("executed ordinary shapes never get near it"). A4 has no such shape, so the suite would not reveal it.

The cause is dlmalloc fragmentation, not the v3 threshold:
- Without any linear bound (v2), the same scripts grow wasm memory to 143.6-899 MiB.
- The gate-literal rule would end them at about 143 MiB.

The smallest fix needs no mechanism change:
- Correct AC7, the Risks text and the contract sentence.
- Pin the shape in A4.
- Have the orchestrator put the consequence to the maintainer. MC-9731's 128 MiB was chosen on gate1r2 evidence that said ordinary accumulators were unaffected.

An optional mechanism mitigation was executed; see the Simpler path section.

This is the third consecutive substantive rejection. AGENTS.md requires advisor escalation before a fourth revision.

## Findings

### R1 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (section 3 "Consequences"; Risks "(new) After a linear refusal..."; Side-effect check bullet 4; AC7; A4; scriptHost contract sentence)
Claim under test:
- Risks: "A well-behaved script never reaches the bound (zero linear refusals in every ordinary shape executed)".
- Side-effect check: "executed ordinary shapes never get near it (peak 57.6 MiB)".
- AC7: "a script whose live data stays under the cap finishes".

Evidence (execution; g1r3scratch/pinned.mjs, pinned.out, round.mjs, round.out). Setup: Node v24.19.0, wasmoon 1.16.0 from the worktree, the plan's allocator rule. `none` means the heap bound only, as in v2.

| script | rule | result | Lua used | linear peak |
|---|---|---|---|---|
| `local out, names = '', {} for i = 1, N do local name = 'item' .. i names[#names+1] = name out = out .. name .. ': value ' .. (i * 3) .. '\n' end return #out` with N=3000 (about 60 KB) | strict | ok | 0.4 MiB | 19.3 MiB |
| same, N=4000 (about 84 KB) | strict | ok | 0.5 MiB | 69.2 MiB |
| same, N=5000 (about 105 KB) | strict | memory-cap | 0.4 MiB | 119.6 MiB |
| same, N=5000 | none | ok | 0.7 MiB | 143.6 MiB |
| same, N=10000 (about 215 KB) | strict / none | memory-cap / ok | 0.4 / 1.6 MiB | 119.6 / 899.3 MiB |
| `t[#t+1] = ('%d,'):format(i) s = s .. t[#t] .. string.rep('x', 400)` x700 / x1000 | strict | ok / memory-cap | 0.6 / 0.3 MiB | 99.7 / 119.6 MiB |
| same x1000 | none | ok | 0.8 MiB | 206.8 MiB |

Why: every iteration pins one new small string between successive copies of the growing text. The freed copies cannot coalesce, so each next, larger copy takes fresh memory from the top. The control rows show the pinning is the cause:
- The same append without a side table ran 20000 iterations at a 16.0 MiB peak (r3.out "x naive append 20k").
- A tokenizer whose pinned words repeat (interned) stayed at 16.0 MiB up to a 60 KB input (tok.out).

Consequence:
- The v3 mechanism is faithful to MC-9731: the bound holds, and the call ends on an uncaught memory error.
- The plan states the opposite of the observed behaviour for a common pattern. Pasted and model-written Lua builds text with `..` routinely.
- AC7 as written fails under the plan's own mechanism, and no A4 leg would show it.
- Scripts whose built text stays within the 64 KiB result range passed in every probe I ran (N=3000 and N=4000, tokenizer). The exposure is to intermediate texts above about 100 KB. Device speed does not change this, because the layout is decided inside the wasm module.

Smallest fix (either is enough for Gate 1):
- (a) Text, test and decision, with no mechanism change:
  - Narrow AC7 to "...finishes, unless its allocation pattern fragments memory past the linear bound; building text with `..` while keeping a new string per step is such a pattern above about 100 KB".
  - Correct the Risks and side-effect lines.
  - Add an A4 leg that pins `lines N=5000 -> memory-cap, linearBytes <= 128 MiB` and `N=3000 -> ok`. It is a compatibility guard, so say so.
  - Add one sentence to the scriptHost contract: build long text with `table.concat`.
  - The orchestrator asks the maintainer for an informed acceptance with AskUserQuestion. This is a consequence of MC-9731 that the maintainer did not see; it does not reopen the decision.
- (b) A mechanism mitigation inside `installBoundedAllocator`. See the Simpler path section; it has trade-offs and needs its own A4/A14 rows and mutants.

### R2 non-blocking, EDITORIAL (N7 typing)
- `LuaEmscriptenModule` is a non-exported `interface` in luawasm.d.ts (line 3, no `export`; the only exports are `default class LuaWasm` and `export {}`). index.d.ts exports `LuaWasm`, not the interface.
- Write the type as `type SandboxModule = LuaWasm['module'] & { _lua_tolstring(L: number, idx: number, lenPtr: number): number }`.
- `@types/emscripten` resolves under `node_modules/.pnpm/wasmoon*/node_modules/@types` (listed).

### R3 non-blocking, EDITORIAL (M56 killer placement)
- The signature reads `installBoundedAllocator(lua, L, seed = engine.global.getMemoryUsed(), ...)`, and A5(a) calls the installer "with the seed from `getMemoryUsed()`". If the seed is a parameter, a mutant at the `runSandbox` call site (passing 0) survives A5(a).
- The effect is about 17 KiB of extra heap (seed 17854). That is small, but it exceeds the stated hard 32 MiB.
- Fix: let the installer read `getMemoryUsed()` itself (pass the global), or add a `runSandbox`-level leg on `onMemory.used`.

### R4 non-blocking, EDITORIAL (mutant table)
- The A14 3-byte row (`ptr` 0, `osize` 4) must drive the allocator function on the stub module, not `growthRefusal`, which receives `delta` already computed. Otherwise M58 survives. Say so in the row.
- M61 "lua_getallocf check removed" is killed by A5(b), not A5(c). A5(c) kills "null from the installer ignored". Both legs exist.

### R5 non-blocking, EDITORIAL (v2 comparison)
- "12 MiB `..` ... behave exactly as in v2" does not hold for refusals:
  - v2's fixture hoisted the piece (`local piece = string.rep('k', 65536)`, v2scratch/v2.mjs:27) and had 35 heap refusals.
  - v3's fixture calls `string.rep` per iteration (alloc.mjs:93) and has 0.
- Both finish. Name the fixture A4 uses.

### R6 non-blocking (A4 accumulator margin)
- The accumulator leg (3000 x 4 KiB, final 12 MiB) is near the heap cap. With the runner (alloc.mjs, re-run: acc-rerun.out) it is ok with 616 refusals. As a main chunk without the runner (round.out "accumulator pinned rows strict") it ends memory-cap at used 32.0 MiB with 102 refusals.
- The prelude changes the GC state again. Use 2000 rows (8 MiB) for margin, as N5 did for A9. Stage A's re-run inside the sandbox is already owed.

### R7 non-blocking, EDITORIAL (P1 filter)
- With Chrome's dedicated-worker network handling, a page-session `Fetch.enable` may not see the Worker's own requests (reasoning; not executed).
- Name `Target.setAutoAttach` (flatten) and `Fetch.enable` on the worker session.
- The leg "the glue request path equals the asset name" makes a missed interception visible, so the row cannot pass vacuously.

### R8 non-blocking, EDITORIAL (mutant run cost)
- Under M54 or M57, the A4 `2 MiB + 4 KiB x4000` leg runs toward 2 GiB (gate1r2 frag3: 46 s on the i9). It is still killed, by the end-size assertion or the 60 s timeout, but the run is slow and memory-heavy.
- The `2 MiB + 8 KiB x400` shape ends ok at 429 MiB in 5-9 s under the mutant and kills it faster.

## Round 2 findings: fixed in the body?
| finding | verdict | where verified |
|---|---|---|
| N1 | fixed | section 3 allocator, order, I6, A4/A5/A11/A14, M4', M54-M59, M61, D5 (i)-(iii), Risks. Re-executed (r3.out): fragmentation peaks 119.6 / 124.5 MiB, `over128=0` on every Lua allocation, churn ok (58 heap refusals, 0 linear), 12 MiB `..` ok, caught rows as in alloc.out. Sweep (sweep.out): 60 fresh instances x 400 random malloc/realloc/free; 362 growth events, 0 above `align64k(max(b + n + 1 MiB, 1.2 b))`, largest request-driven padding 63649 B (< 64 KiB, so the 1 MiB slack is ample); 273 events the rule would allow, 0 ending above 128 MiB. Source: `emscripten_resize_heap` first tries `max(a, min(1.2 b, a + 96 MiB))` aligned to 64 KiB, then 1.1x and 1.05x (index.js:1353), so no step exceeds the first attempt; `ya()` rebuilds `HEAPU8` after `grow` (:1262). The glue has no `saveSetjmp`/`testSetjmp` (grep counts 0), so no malloc'd setjmp tables grow memory outside the Lua allocator (reasoning from the grep). The new gap R1 is a consequence of the bound, not a defect of the rule. |
| N2 | fixed | C11 (a)-(d) positive checks, no `unpkg` assertion; the literal is still in the bundle (index.js:1664-1673, read); A15 meaningful (glue.out: `''` and `undefined` both load in Node); C11t pins the unpkg-literal case; P1 filter (R7); D1 kept |
| N3 | fixed | `writeApprovals` guarded step, refusals `newer`/`unreadable`, no write on a no-op delta; workspace delete stays `void` (workspaceModel.svelte.ts:203-218, read) and ids are `crypto.randomUUID()` (:44); precedent `applyDelta` keeps unreadable bytes (toolGrants.ts:290-315); B6, B11, M53 |
| N4 | fixed | rule A-f in `Agents/mc/1447-b.md` (section 1) |
| N5 | fixed | A9 at 8 MiB (r3.out not re-run for it; alloc.out status 2, 16.0 MiB) |
| N6 | fixed | steps 5-7 order runner, function, table |
| N7 | fixed with R2 wording | |
| N8 | fixed | T1 throws, never skips; engines `>=22.13.0`, CI Node 24 (ci.yml:87, :120, :155, read) |
| N9 | fixed | Risks; linear case executed |
| N10 | no change, as answered | Risks |
| N11 | fixed | section 6, U1, M63 |

## Rebuttals from the previous round
- Deviation from the N1 proposal's literal threshold (refuse only once linear memory already exceeds the bound): ACCEPTED. MC-9731 says the bound "caps the Worker's whole wasm linear memory at 128 MiB". The literal rule peaks at 143.6-149.4 MiB (alloc.out). The v3 rule keeps 128 MiB as a ceiling (r3.out, sweep.out), and the orchestrator confirmed that reading.
- No other rebuttal was made.

## Orchestrator-confirmed derived rules: implemented consistently?
- (1) 128 MiB as a true ceiling: `growthRefusal` (section 3), I6, A14 row 120 MiB / 1 MiB -> `linear`, M55, approval copy ("never gives it more than 128 MiB in total"), D5 binding rule (control + 128 MiB), Risks ("refusals start between about 95 and 107 MiB"). Consistent. Note: from about 106.7 MiB every growing request is refused, because 1.2 x linear > 128 MiB, even when dlmalloc has free space. That is stated ("after a linear refusal no further growth succeeds") and follows from the ceiling.
- (2) F10 with rule A-f: the restore clear writes any file; `writeApprovals` refuses while sealed and over `newer`/`corrupt`; I12 names the restore clear as the only writer over a newer file; rule A-f restricts the key's content. Consistent with MC-8522, MC-9738 and the toolGrants precedent (`clearToolGrantsForRestore`, toolGrants.ts read).

## Simpler path (advisory, MC-777)
The R1 class comes from the subsystem's structure: dlmalloc never moves blocks, Lua strings are immutable, and a wasm memory never shrinks. Neither threshold rule can remove it. One cheap mitigation sits inside the same allocator:
- Request blocks of 4 KiB or more from dlmalloc rounded up to a power of two.
- Keep the counted heap in Lua's own sizes, and apply the linear rule to the rounded size.

Executed (round.out, pinned.out):
- `lines` N=5000 / N=20000 / pin x6000 become ok at peaks of 16.0 / 16.0 / 48.0 MiB (plan rule: memory-cap at 119.6).
- The `1 MiB + 4 KiB` and `2 MiB + 8 KiB` fragmentation shapes finish ok (27.8 / 49.3 MiB).
- The 8 MiB shape and a power-of-two-hostile shape (`1 MiB * 1.01^i`) end memory-cap through the heap cap (81.1 / 73.1 MiB).

Costs:
- Churn peaks 49.3 MiB instead of 33.1 (up to 2x waste on large blocks).
- `2 MiB + 4 KiB x4000` spends 142 s in repeated emergency collections (1677 heap refusals). In the product the 10 s cap ends it as `time-cap` instead of `memory-cap`.
- Quarter-power classes (q4) were not reliably better: pin x6000 peaks at 83.1 MiB, and `2 MiB + 8 KiB` still hits the linear bound.

So rounding is a real option with trade-offs, not a free fix. Choose it or option (a) of R1 knowingly. Its rows and mutants would need designing.

## Evidence
- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-replan`, HEAD 8ababbf11fbdbb94d4134efde9d203b30171552b, `git status --short` = `?? Agents/mc/1447-replan.md`. wasmoon 1.16.0 from that worktree's node_modules; Node v24.19.0 on Windows 11 (i9).
- All executions are Node V8 in-process, not a WebView or a device. Peaks are linear memory sizes, not RSS.

## Commands run
- PowerShell: listing of `%TEMP%/risu-b715/1447r`, g1r2scratch and v3scratch; `git -C <worktree> rev-parse HEAD`, `git status --short`; created `g1r3scratch`; `node --version`.
- Read: plan3.md (whole), gate1r2.md (whole), Agents/mc/1447-replan.md (whole), v3scratch alloc.mjs/alloc.out/glue.mjs/glue.out, plan2.md :60-100 plus grep hits.
- Bash/Grep (read-only, worktree):
  - node_modules/wasmoon/dist/index.js: :395-434, :510-520, :1262 (`ya`), :1353 (`emscripten_resize_heap`), :1395-1406, :1660-1676; the counts of SJLJ symbols.
  - luawasm.d.ts :1-20 and the allocf/load/pcall lines; index.d.ts exports.
  - The `@types/emscripten` location; grep of `LuaFactory|glue.wasm|wasmoon` in src (an existing `new LuaFactory(luaWasmUrl)` in src/ts/process/scriptings.ts:1505, outside the script folder).
  - vite.config.ts (whole); workspaceModel.svelte.ts :40-46, :186-222; toolGrants.ts :285-320, :385-445; ci.yml node-version and `check:dist`; package.json engines; util test file names.
- Execution (scratch, Node v24.19.0, wasmoon 1.16.0):
  - `node g1r3scratch/r3.mjs <worktree>` -> r3.out (21 rows): the plan's rule, implemented independently from the plan text.
  - `node g1r3scratch/sweep.mjs <worktree> 60 400` -> sweep.out (growth-step bound check).
  - `node g1r3scratch/pinned.mjs <worktree>` -> pinned.out (13 rows, R1).
  - `node g1r3scratch/round.mjs <worktree>` -> round.out (48 rows; R1, R6, Simpler path).
  - `node g1r3scratch/tok.mjs <worktree>` -> tok.out (9 rows; control). It was derived from round.mjs; the first run was a syntax error, fixed by inserting a newline.
  - `node v3scratch/alloc.mjs <worktree> accumulator` -> g1r3scratch/acc-rerun.out (2 rows, identical to alloc.out).
  - Emscripten "Cannot enlarge memory" / "growMemory" lines were filtered from the outputs.
- Not run: Vitest, pnpm, any build, any browser or device, any repository write.

## Artifacts
- C:/Users/yor42/AppData/Local/Temp/risu-b715/1447r/g1r3scratch/: r3.mjs, r3.out, sweep.mjs, sweep.out, pinned.mjs, pinned.out, round.mjs, round.out, tok.mjs, tok.out, acc-rerun.out (scratch, mine).
- This file. No repository writes.
