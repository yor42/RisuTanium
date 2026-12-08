[EDITORIAL]

# #1447 Gate 1 round 4 (opus-reviewer, fresh): plan4.md

Token note: the brief asked for `[ACCEPT]` or `[REJECT]`. The report uses the token from docs/workflow/gates.md and this role's profile. `[EDITORIAL]` means accepted. It has no SUBSTANTIVE finding, and its editorial items go to the Orchestrator as MC-329 checklist items. The plan is not rewritten.

## Summary
- Plan v4 carries out advisor2's binding direction:
  - It keeps the v3 allocator and both MC-9731 bounds.
  - It adds power-of-two rounding for blocks of 4 KiB or more, with the count kept in Lua's own sizes and the linear rule applied to the class size.
  - It replaces every v3 universal memory sentence with a pinned corpus and two stated non-guarantees.
- gate1r3 R1-R8 are addressed in the body, the tests, the mutants and the device rows.
- I wrote my own implementation of the section 3 text (`blockClass`, `growthRefusal`, allocator steps 1-5) and re-ran the plan's fixtures with it. Every number the plan states came out exactly the same. That covers:
  - the A4 corpus and the 30-shape wider corpus;
  - the M64 rows;
  - the lowered-bound and caught legs, with M54, M55 and M57;
  - the staircase, the count equality and the seed;
  - the largest `createEngine` request (1536 bytes);
  - the A14 rows and boundaries.
- Independent checks under rounding:
  - A random allocator sweep: 1418 growth events, 0 above the rule's one-step bound, 0 above 128 MiB, 0 failed shrinks.
  - 10 extra naive shapes that are not in the plan's corpus all finish `ok` with 0 linear refusals.
- No SUBSTANTIVE finding. Six EDITORIAL items:
  - F1 is the one remaining unscoped memory sentence, and execution contradicts it.
  - F2 is the AC7(1) wording.
  - F3-F6 are gaps in the stop rules, the mutant list, the D5 row and the installer interface.

## Findings

### F1 EDITORIAL, non-blocking, known-limitation (Orchestrator checklist item): one unscoped memory sentence remains, and execution contradicts it
- Where: "Side-effect check of the v4 changes", bullet 2: "up to about 21 MiB more for scripts holding multi-MiB blocks". The Risks bullet limits the same figure to "in the corpus"; this bullet has no such limit.
- Evidence (execution, g1r4scratch/extra.out): `six 4 MiB+1 strings kept then 2 MiB churn` ends `ok` at 71.1 MiB with rounding and at 40.0 MiB without it, which is 31.1 MiB more. Structurally, a block just above a power of two takes up to twice its Lua size, so large live blocks under the 32 MiB count can occupy about 64 MiB before any fragmentation.
- Consequence: no test, AC, decision or device bar depends on the figure, because the 128 MiB ceiling and the D5 RSS rule are unchanged. But this is the kind of universal claim the advisor's DO NOT list bans.
- Smallest fix: change the bullet to "in the executed corpus up to about 21 MiB more". Add one sentence: "a block of 4 KiB or more can occupy up to twice its Lua size (executed: six strings of 4 MiB + 1 byte, 40.0 -> 71.1 MiB)".

### F2 EDITORIAL, non-blocking, known-limitation (checklist item): AC7(1) wording contradicts MC-9731 when read literally
- AC7(1) reads: "A script whose uncaught allocation would take the Lua heap past 32 MiB ends with the memory message."
- MC-9731 says: "A refused allocation that Lua recovers from does not end it."
- The pinned churn leg makes uncaught allocations that would pass 32 MiB, as counted, and finishes `ok` with 58 heap refusals (executed, corpus.out).
- Non-guarantee 2 also shows the counted heap including garbage, not reachable data.
- The intended meaning is clear from I6 and the A4 uncaught-40-MiB leg.
- Smallest fix: "An allocation still refused by the 32 MiB bound after Lua's own recovery raises a memory error; if the script does not catch it, the call ends with the memory message."

### F3 EDITORIAL, non-blocking, known-limitation (checklist item): Stage A stop rules leave two cases open, and the mutant lists disagree
- Rule 2 (staircase) has branches only for "`memory-cap` with end size at or under 128 MiB" and "finishes `ok`".
  - Any other ending, or an end size above 128 MiB, would be a ceiling defect. It should stop and be reported, not be tuned.
  - Add: "any other ending or an end size above 128 MiB: stop and report".
- Rule 3 lowers `caps.linearBytes` "until M55's end size exceeds it" but does not re-check M57.
  - Executed (g1r4scratch/lowered.out with LOWER=32, matching the designer's lowered2.out): at 32 MiB, M57 ends `memory-cap` at 16.0 MiB, the same as v4, so A4(b) no longer kills it.
  - Add: "and M54 and M57 still end `ok`".
  - On the evidence this case is unlikely. A4(b) is decided by the 16 MiB class at about 25 MiB of linear memory, which the prelude's fixed bytes do not move. So this is wording only.
- The "Mutants to kill" introduction lists "M54, M55, M57, M64 and M65" as the ones Stage A runs. Open items 4 adds M66. Make both lists the same, including M66.

### F4 EDITORIAL, non-blocking (evidence the plan can add): M66 is also killed by A4(b), and M64 is not
- Executed at the 36 MiB bound (g1r4scratch/lowered.out):
  - M66 (linear rule evaluated with `nsize`) ends `memory-cap` with an end size of 41.1 MiB, which is above the bound. It went over the bound twice, so it is a real ceiling breach. A4(b)'s `linearBytes <= 36 MiB` assertion kills it.
  - M64 ends `memory-cap` at 19.3 MiB, so A4(b) does not kill it.
- The plan's M64 killers are A14(4) plus four corpus legs, which is correct. Its M66 killers are A14(2) and A14(4). Listing A4(b) as a second, end-to-end M66 killer is optional.

### F5 EDITORIAL, non-blocking, known-limitation (checklist item): D5(i) leaves out "which bound ended the run"
- advisor2's D5 text says: "Record the linear end size with the RSS and which bound ended the run."
- D5(i) records the ending kind, the time, the linear end size and RSS, but not the bound.
- Smallest fix: under the same condition as Open item 5, the MEASURE-only path also records `refusedHeap` and `refusedLinear`, or else says it cannot.

### F6 EDITORIAL, non-blocking, known-limitation (checklist item): the installer's success return value is not named
- Section 3 defines `installBoundedAllocator(lua, global, bounds)` only by its null failure return.
- A5(a) reads "the allocator's `used`" on an engine without the prelude, and `runSandbox`'s `onMemory` reports `{used, linearBytes, refusedHeap, refusedLinear}`. So the installer must hand back a stats handle, but the plan never names one.
- This gap was carried over from v3.
- Smallest fix: one sentence naming the success return, for example a live stats object `{used, refusedHeap, refusedLinear}` that `runSandbox` passes to `onMemory`. This keeps `used` out of module scope, so two in-process runs share no state.

## Rebuttals from the previous round (gate1r3) and v4's rebuttals of advisor2
- R1, option (a) parts not adopted. The `lines N=5000 -> memory-cap` leg and the contract sentence "build long text with `table.concat`" are dropped. ACCEPTED: the gate offered (a) or (b), advisor2 directed (b) plus (a)'s text, and under (b) `lines` x5000 ends `ok` at 16.0 MiB (executed), so the (a) leg would fail by design.
- Body 5, advisor2's "after a linear refusal no further growth succeeds (unchanged)". The plan replaces it with a monotonicity statement. ACCEPTED on execution: at the 36 MiB bound and 25.1 MiB of linear memory, a caught script's `error(e)` allocated its position prefix and ended `lua-error`, and `return 7` ended `ok 7` (lowered.out). The replacement property ("a refused class stays refused; smaller requests are decided by the rule") matches the pure rule. It is monotone on a 15-size x 1793-step grid: 5688 refused cells, 0 violations (pure.out).
- M64 killers: `lines` x5000 is kept as a corpus leg but not named as a killer. ACCEPTED: under m64 with the runner it ends `ok` at 27.8 MiB (corpus.out), and the four named killers end `memory-cap` at 119.6 MiB.
- Lowered bound 36 MiB instead of 40 MiB. ACCEPTED: at 40 MiB, M55's end size of 41.1 MiB clears the bound by only 1.1 MiB; at 36 MiB the margin is 5.1 MiB. v4 still ends `memory-cap` at 25.1 MiB with 2 linear refusals.
- "Caught then `return 7`" replaced by "retry the same 8 MiB". ACCEPTED: `return 7` gives `ok 7` at 25.1 MiB, while v3 recorded `memory-cap` at 119.6 MiB, so its result depends on the size at the catch. The retry leg gives `memory-cap` with 4 linear refusals, as monotonicity predicts.

## Checks requested by the brief
- gate1r3 R1-R8 applied:
  - R1: section 3 rounding, AC7, Risks, A4/A5/A14, M64-M67 and D5.
  - R2: `LuaWasm['module']`. Verified: luawasm.d.ts:3 declares `interface LuaEmscriptenModule` without `export`; :18 declares `module: LuaEmscriptenModule`; index.d.ts exports `LuaWasm`; :139-140 hold the allocf signatures.
  - R3: the installer reads the seed itself.
  - R4: the A14(4) stub drives `fn`; A5(b) kills M61 and A5(c) kills M68.
  - R5: the per-iteration piece is named.
  - R6: 2000 rows.
  - R7: P1 uses `Target.setAutoAttach` plus `Fetch.enable` on the worker and page sessions, and the glue-request leg fails if interception is missed.
  - R8: superseded.
  - All applied.
- advisor2's required changes: body items 1-7, AC7, the tests (A4 corpus with gate1r3's pin x1000 added, the lowered, caught and hostile legs, the A5(a) 5001-byte block, the A14 class table and the 96 MiB row, A11 unchanged), mutants M64-M67, the device rows and derived rule 3. All applied, with the deviations rebutted above on execution. One device-row omission is F5. Body 4, the real-sandbox re-execution, is assigned to Stage A as stop rules, the same place advisor2's NEXT INVESTIGATION put it.
- Universal memory claims: I searched plan4.md for never, always, every, any, all, guarantee and cannot. One unscoped quantitative claim remains (F1).
  - The other memory statements are either limited to executed rows, or guaranteed by the mechanism: the 128 MiB ceiling, and the monotonicity of a refusal.
  - My sweep supports the ceiling under rounding. With the heap bound raised to 96 or 200 MiB to drive the linear bound, I saw 841 growth events up to 127.31 MiB and 0 above 128 MiB.
  - The approval copy is unchanged and kept by reference as the maintainer-approved meaning. It states the ceiling, not completion.
- Stage A stop rules: sound in direction. They stop rather than tune, and they keep the corpus and the ceiling as the gates. F3 lists two open branches.
- New defects introduced by v4: none of substance. I checked:
  - Shrink safety. `blockClass` is monotone, so a shrink passes a size at or below the block's real size. There were no pre-swap blocks of 4 KiB or more (preMax 1536), and 0 failed shrinks across all runs and sweeps.
  - The class input stays at or under 32 MiB because the heap check comes first.
  - `Math.clz32`, not a logarithm.
  - No skip branch.
  - The count is kept in Lua's own sizes (equality 187282 = 187282).
  - Heap refusal counts are unchanged with and without rounding in every row I ran in both modes.
  - Determinism: my corpus numbers match the designer's run exactly, byte for byte at 0.1 MiB, in a separate process. That supports D5(iv) treating the ending as binding.

## Simpler path (advisory, MC-777)
None found beyond the plan. The remaining failure classes are non-moving-allocator fragmentation and unretried buffer growth. They come from the structure (dlmalloc, Lua 5.4's lauxlib buffers and wasm memory that only grows), and advisor2's alternatives table already weighs the rewrite-sized options. A minor point: A4(b) depends on a single class decision. The 16 MiB class of an 8 MiB `string.rep` is refused at about 25 MiB under a 36 MiB bound, and the churn ends in its second iteration. The test comment could say so, which makes clear the leg does not depend on collector state.

## Evidence
- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-replan`, HEAD 8ababbf11fbdbb94d4134efde9d203b30171552b, `git status --short` = `?? Agents/mc/1447-replan.md`. wasmoon 1.16.0 (its package.json). Node v24.19.0 on Windows 11 (i9).
- Everything was executed in Node V8 in-process. None of it ran in a WebView, on a device, with the prelude or in Vitest. Sizes are wasm linear memory, not RSS.
- My allocator was written from the plan text. Only the fixture sources were read verbatim from v4scratch/v4.mjs, as the plan's A4 row requires ("Sources exactly as in v4scratch/v4.mjs `corpus`"), together with adv2scratch/stair.lua.
- Key results (EXECUTED):
  - Corpus: 30 shapes listed, 30 run, COMPLETE.
    - v4: 28 `ok`, 2 `memory-cap` (heap cap, 2 refusals each), 0 linear refusals, highest end size 69.2 MiB.
    - m64: 7 shapes end at the linear bound at 119.6 MiB.
    - The A4(a) nine all end `ok` with 0 linear refusals, highest 54.4 MiB.
  - Lowered bound at 36 MiB:
    - v4: `memory-cap`, 25.1 MiB, 2 linear refusals.
    - m54: `ok`, 41.1 MiB. m55: `memory-cap`, 41.1 MiB. m57: `ok`, 41.1 MiB. m64: `memory-cap`, 19.3 MiB. m66: `memory-cap`, 41.1 MiB.
    - Caught then `kept`: `ok`. Caught then retry: `memory-cap`, 4 linear refusals.
    - At 40 MiB: v4 25.1 MiB, m55 41.1 MiB. At 32 MiB: v4 and m57 both `memory-cap` at 16.0 MiB.
  - Staircase: v4 and m64 both `memory-cap` at 119.6 MiB, 2 heap and 2 linear refusals.
  - Kept v2 A4 legs under v4 (uncaught 40 MiB, table growth, `..` doubling, the pcall'd variants, 12/15/16 MiB `rep`, `error('not enough memory', 0)`, 8 MiB `error`, control): every expected ending holds. The `..` doubling ends `memory-cap` at 65.1 MiB.
  - Extra shapes (10 shapes, not in the plan's corpus): all `ok` under v4 with 0 linear refusals, highest 79.0 MiB. The 8 MiB, 12 MiB and 200-byte-line texts end `memory-cap` under m64.
  - Pure rows: every A14(1) and A14(2) row matches. Boundaries: 95.0625 MiB with the class, 106.6875 MiB with `nsize`. A 1-byte request is first refused at 106.6875 MiB.
  - Count: 187282 = 187282, seed 17854, preMax 1536.
  - Sweeps:
    - Heap 32 MiB: 577 growth events, 0 above the rule, 0 above 128 MiB, maximum 93.63 MiB.
    - Heap 96 or 200 MiB (stress only): 841 events, 0 above the rule, 0 above 128 MiB, maximum 127.31 MiB.
    - 0 failed shrinks in both.
- REASONING, not executed:
  - The twice-the-size rounding factor in F1 follows from the class definition.
  - Hash-seed independence of Lua's table rehash timing is inferred from 5.4's `getfreepos` design. It is consistent with the exact cross-run match.

## Open items
- None blocking. F1-F6 go to the Orchestrator as numbered checklist items.
- Stage A's owed real-sandbox re-execution, mutant runs and device rows stand as the plan lists them.

## Commands run
- PowerShell:
  - listing of `%TEMP%/risu-b715/1447r`, v4scratch and adv2scratch;
  - created `g1r4scratch`.
- Read:
  - plan4.md, gate1r3.md, advisor2.md and v4scratch/v4.mjs (whole);
  - plan3.md lines 43-66, 86-96, 141-142 and 178-198, plus greps;
  - plan2.md A4/A5/A9/M5' rows (grep);
  - Agents/mc/1447-replan.md lines 1-12 and the MC grep;
  - v4scratch outputs (corpus, lowered2, misc, count, stair, pure, mono);
  - adv2scratch/stair.lua;
  - docs/workflow/gates.md lines 48-52 and a token grep.
- Bash, read-only in the worktree:
  - `git rev-parse HEAD`, `git status --short`;
  - `sed -n 395,434p` and `sed -n 1353p` of node_modules/wasmoon/dist/index.js;
  - luawasm.d.ts lines 1-5 and 18, plus the allocf grep;
  - index.d.ts head;
  - the wasmoon package.json version;
  - grep of glue.wasm for malloc names (0 hits, so the malloc implementation is not identified);
  - `node --version`.
- Execution (scratch, `g1r4scratch`):
  - `node r4.mjs <wt> pure` -> pure.out (exit 0)
  - `node r4.mjs <wt> count '' v4,m64` -> count.out (exit 0)
  - `node r4.mjs <wt> corpus '' v4,m64` -> corpus.out (60 rows, exit 0)
  - `node r4.mjs <wt> lowered ...` at 36 MiB (v4, m54, m55, m57, m64, m66 and the caught legs), `LOWER=40` (v4, m55) and `LOWER=32` (v4, m57) -> lowered.out (exit 0)
  - `node r4.mjs <wt> stair '' v4,m64` and `... v2legs '' v4` -> misc.out (exit 0)
  - `node r4.mjs <wt> extra '' v4,m64` -> extra.out (20 rows, exit 0)
  - `node sweep4.mjs <wt> 40 400 12345`, `40 600 777`, `30 1000 4242`, then the same three with `HEAP=96` / `HEAP=96` / `HEAP=200` and 800 ops -> sweep.out (exit 0). After the first three runs, sweep4.mjs was edited in place with sed to read `HEAP` from the environment.
  - The glue's "Cannot enlarge memory" output was silenced (`console.error` and `console.warn`).
- Not run: Vitest, pnpm, any build, any browser or device, any repository write.

## Artifacts
- C:/Users/yor42/AppData/Local/Temp/risu-b715/1447r/g1r4scratch/: r4.mjs, sweep4.mjs, pure.out, count.out, corpus.out, lowered.out, misc.out, extra.out, sweep.out. These are scratch files and mine.
- This file. No repository writes.
