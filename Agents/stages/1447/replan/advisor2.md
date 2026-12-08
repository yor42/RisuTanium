RECOMMENDATION: v4 keeps the v3 mechanism and adds gate1r3 option (b) (power-of-two request rounding for blocks of 4 KiB or more) together with the text corrections of option (a); no maintainer question is needed on that path, and every "never / every ordinary shape" claim is replaced by a pinned corpus plus one stated non-guarantee.

# #1447 senior-advisor direction 2 (three-reject escalation)

[workflow-dispatch:1447r-advisor-2]. Trigger: three consecutive substantive Gate 1 rejects (gate1r1.md, gate1r2.md, gate1r3.md). Read only, no repository writes. Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-replan` at 8ababbf11, `git status --short` = `?? Agents/mc/1447-replan.md`. Probes: Node v24.19.0 on Windows 11 (i9), wasmoon 1.16.0 from that worktree's node_modules. Everything executed is Node V8 in-process, not a WebView and not a device; peaks are wasm linear memory sizes, not RSS.

## Summary

- Chosen: (a) + (b). Rounding is two or three lines inside the allocator v3 already owns. On a 28-shape corpus of naive Lua it turns all 7 linear-bound failures of v3 into ok with 0 linear refusals and changes no other outcome (corpus.out).
- Option (a) alone is not tenable as the shipped behaviour: v3 ends very ordinary scripts, for example "1 MiB of text built in 1 KiB steps while keeping an index" and "a 120 KB `string.format` report with a key table" (both memory-cap at 119.6 MiB with 2.2 and 0.7 MiB of Lua data). A limitation that hits the default idiom of pasted and model-written Lua is a defect, not a limit.
- A larger or absent linear bound does not help: growth is quadratic in the text size. 256 MiB moves the failing size of the gate's `lines` shape from about 105 KB to under 150 KB; no bound needs 899 MiB for 215 KB and passes 2 GiB at 450 KB (stair.out).
- Pre-sizing, a fixed `WebAssembly.Memory` and a custom glue are not feasible without forking the build, and none of them changes block layout, which is the cause.
- The text of option (a) is mandatory in both options, and it must go further than gate1r3 asked: no non-moving allocator can make "live data under the cap finishes" true under a fixed linear bound, and the heap-cap half of AC7 is not universal either (see MISSED INSIGHT).
- Under rounding, none of v3's fragmentation fixtures reaches the linear bound any more (round.out: every pow2 row has refL=0). The linear-bound tests, three mutant killers and D5(i) must be re-based. Two replacement fixtures were executed here.

## ROOT CAUSE

Of R1 (confirmed by execution, mine and gate1r3's):
- Each `..` on a growing text asks dlmalloc for a block slightly larger than every block freed so far. With one small live block between consecutive copies, freed copies cannot merge, so every copy comes from the top of memory. Linear memory grows with the sum of all copies (quadratic in the text size) while live data stays under 1 MiB.
- Rounding requests of 4 KiB or more to a power of two makes consecutive copies the same size for long runs, so a freed copy fits the next request exactly. That removes the quadratic term for this class.

Of the three-reject pattern (interpretation):
- r2 and r3 are the same finding twice: the plan made a universal claim about memory ("the cap bounds memory", then "a well-behaved script never reaches the bound"), and the reviewer needed one probe to falsify it. A universal claim over all Lua programs cannot be pinned by a test and can always be attacked by the next probe. v4 must stop making such claims, or round 4 repeats the pattern with a new shape.

## MISSED INSIGHT

1. AC7's sentence "a script whose live data stays under the cap finishes" cannot be made true by any mechanism in this design. Reasoning, not executed: for an allocator that never moves blocks, the worst-case memory needed for live data M with block sizes from n to N grows with M * log2(N/n) (Robson's bound). With M = 32 MiB and blocks from tens of bytes to 16 MiB, that is several hundred MiB, above any bound the Note 9 floor could accept. So the sentence must be deleted, not narrowed to one named pattern. Executed support: a "staircase" script (pinned blocks of each size 4 KiB to 4 MiB, 10 MiB per stage, earlier stages thinned) reaches the linear bound at 119.6 MiB with at most 22.1 to 28.1 MiB of counted Lua memory, identically with and without rounding because its blocks are already just under powers of two (gc.out).
2. The heap-cap half of AC7 ("finishes even when the collector had to recover refused allocations") is also not universal. The same staircase as a bare main chunk ended `memory-cap` on one heap refusal with no linear refusal (stair.out: refH=1, refL=0, peak 99.7 MiB, counted 31.1 MiB including uncollected garbage). One refusal and no retry is the buffer path that advisor1 flag 2 already measured (`pcall(string.rep, ...)`: exactly 1 refusal): `string.rep`, `table.concat`, `gsub` and `format` grow their buffer through the allocator directly and raise without an emergency collection. That the script's reachable data was under the cap at that point is INFERRED from its construction (about 20 MiB plus a 4 MiB buffer), not measured.
3. Fixtures near either bound are sensitive to collector state. The staircase ended on the heap cap as a main chunk and on the linear bound when the same code ran as a function under `pcall`. gate1r3 R6 saw the same effect on the accumulator. Tests on hostile shapes must assert only what is stable: the reply kind and the end size.
4. Raising the bound and tuning the collector are not levers. Quadratic growth defeats any bound value (stair.out), and with the collector pause at 100 or in generational mode the staircase still reaches 119.6 MiB (gc.out).

## RECOMMENDED STRATEGY

Chosen mechanism: v3's sandbox-owned allocator with both bounds (MC-9731 unchanged), plus a size-class step: a request of 4 KiB or more is passed to `_realloc` rounded up to the next power of two. The counted heap stays in Lua's own sizes. The linear rule is evaluated with the rounded size. Nothing else in the mechanism changes.

Why this and not (a) alone (execution, adv2scratch/corpus.out, 28 shapes, each in a fresh instance, heap 32 MiB, linear 128 MiB):

| group | v3 rule (strict) | with rounding at 4 KiB |
|---|---|---|
| `lines` x5000, x7000, x10000, x20000 (105 to 450 KB of text) | memory-cap, 119.6 MiB, 4 of 4 | ok, 16.0 MiB, 4 of 4 |
| `string.format` report with a key table, 6000 entries | memory-cap, 119.6 MiB | ok, 16.0 MiB |
| 1 MiB text by 1 KiB steps with an index table | memory-cap, 119.6 MiB | ok, 16.0 MiB |
| 4 MiB text by 4 KiB steps with an index table | memory-cap, 119.6 MiB | ok, 48.0 MiB |
| rows 100 B to 20 KB kept in a table while a text grows (5 shapes) | ok, 16.0 to 99.7 MiB | ok, 16.0 to 69.2 MiB |
| two growing texts, CSV parse and rebuild, JSON-like serializer, `gsub` loop with history, char-by-char 60k with marks, unique-word count, sliding window, `table.concat` control, table of 1e6 integers (9 shapes) | ok, 16.0 to 33.1 MiB | ok, same peaks |
| 100k small objects then a report | ok, 33.3 MiB | ok, 48.0 MiB |
| churn 8 MiB x60 | ok, 33.1 MiB, 58 heap refusals | ok, 49.3 MiB, 58 heap refusals |
| 12 MiB by `..` (per-iteration piece / hoisted piece) | ok, 46.0 / 57.6 MiB | ok, 54.4 / 60.3 MiB |
| accumulator with pinned rows x2000 | ok, 48.0 MiB | ok, 58.4 MiB |
| 25 MiB live in 5 strings plus churn; 3 x 9 MiB live | memory-cap by the heap cap (2 refusals), 40.0 / 28.1 MiB | same ending, 59.2 / 49.1 MiB |

Counts: 28 shapes listed, 28 run, COMPLETE. Strict: 9 end `memory-cap`, 7 by the linear bound and 2 by the heap cap. Rounding: 2 end `memory-cap`, both by the heap cap and both identical to strict; 0 linear refusals in 28; highest peak 69.2 MiB. Times do not differ beyond run-to-run noise.

Cost of rounding, measured: up to about 21 MiB more linear memory on scripts that hold multi-MiB blocks (28.1 to 49.1 MiB is the largest step seen), always under the 128 MiB ceiling. gate1r3's "142 s of emergency collections" row is not a cost of rounding: that script copies about 40 GB in total and under v3 only stopped early because it hit the linear bound; with rounding it lives long enough for the 10 s cap to end it as `time-cap`, which is the honest outcome for a quadratic script.

Threshold (thresh.out): 256 B, 1 KiB and 4 KiB give identical outcomes on the corpus; 64 KiB leaves the `format` shape failing at 119.6 MiB. Keep 4 KiB: it is the value gate1r3 executed, and it leaves small blocks exact.

Product: this is not a product trade-off. Both figures of MC-9731 and the approval copy stay true, and no user-visible number changes. The premise MC-9731's 128 MiB was chosen on ("ordinary accumulators unaffected") is restored for the pinned corpus and is now tested. The residual (a deliberately staircase-shaped script ends with the memory message under 32 MiB of data) is what MC-9731 already says about the 128 MiB bound.

## Rejected alternatives

| alternative | verdict | evidence |
|---|---|---|
| (a) alone: keep v3, correct the claims, tell the maintainer | REJECTED as the shipped behaviour; its text changes are kept | corpus.out strict rows: 7 of 28 naive shapes end memory-cap with 0.7 to 9.6 MiB of Lua data |
| Larger linear bound | REJECTED | stair.out: `lines` at 256 MiB still fails at x7000 (peak 248.2 MiB); 1 MiB and 4 MiB texts still fail |
| No linear bound | REJECTED | stair.out: `lines` x7000 429.0 MiB, x10000 899.3 MiB, x20000 2048 MiB and a memory error; 1 MiB text 514.8 MiB; 4 MiB text 1098.6 MiB. Freed blocks were written, so these pages are committed (reasoning). A Note 9 renderer measurement would not change the decision: the growth is decided inside the wasm module |
| Pre-sizing / fixed `WebAssembly.Memory` | NOT FEASIBLE without forking | source: the module takes its memory from the wasm exports (`ra=L.memory`, node_modules/wasmoon/dist/index.js:1364); the glue asserts against a supplied `wasmMemory` and a runtime `INITIAL_MEMORY` ("Use -sIMPORTED_MEMORY", grep hits in index.js); the 2 GiB maximum is a literal in `emscripten_resize_heap` (index.js:1353); `LuaFactory` passes no module options through. Also beside the point: growth policy does not change block layout |
| Custom glue build | REJECTED | it is a fork of wasmoon's emscripten build (new toolchain or a vendored binary) against MC-9737's "the Worker the spike proved"; it does not address layout either |
| Intercepting `WebAssembly.Memory.prototype.grow` to enforce the bound exactly | REJECTED, not executed | the Memory object is private to the glue closure (index.js:1364), so only a global prototype patch reaches it; the assertion build prints on every failed growth; `emscripten_resize_heap` tries only 1.2x, 1.1x and 1.05x (index.js:1353), so a dead zone remains near the bound; v3's rule was verified by two independent executions (gate1r3 sweep) and should not be reopened |
| Quarter-power classes | REJECTED | gate1r3 round.out: pin x6000 peaks at 83.1 MiB (48.0 with powers of two); `2 MiB + 8 KiB` and `2 MiB + 4 KiB` still end at the linear bound |
| Own slab or arena allocator in JavaScript for small blocks | REJECTED, not executed | a new allocator is a new correctness surface in the sandbox; rounding already clears the corpus with a few lines |
| Per-block or text-size cap below the heap cap | REJECTED; would be a product decision | it would end the 12 MiB accumulators that the 32 MiB choice was made for; input and output caps (64 KiB) cannot bound intermediate text |
| Collector tuning (pause 100, generational) | REJECTED as a fix | gc.out: the staircase still reaches 119.6 MiB in both; gate1r2 already judged declining 2(d) SOUND |

## Exact changes v4 must make

Body (section 3):
1. Allocator order per growing request: heap check on Lua's own `delta` first; then the block class of `nsize`; then the linear rule with the class size in place of `nsize`; then `_realloc(ptr, classSize)`. Frees and shrinks stay unrefused. `used` changes by Lua's `delta` only.
2. The class function is pure and exported next to `growthRefusal`: identity under 4096, next power of two from 4096 up, never smaller than its input. Compute it with integer bit arithmetic (count leading zeros), not a floating logarithm: an inexact logarithm at an exact power of two would double or halve a block. The heap check runs first, so the input never exceeds 32 MiB.
3. No skip branch for "same class, no call": always pass the class size to `_realloc`. It is a no-op inside dlmalloc and saves a mutant.
4. Replace the memory table with rows re-executed in the real sandbox (prelude and runner) under rounding. Use the rows above as the expectation; the peaks will differ by the prelude's fixed bytes.
5. Rewrite "Consequences": after a linear refusal no further growth succeeds (unchanged). Remove "executed ordinary shapes never get near it (peak 57.6 MiB)" and "A well-behaved script never reaches the bound". Replace both with: "the A4 corpus (list it) finishes with zero linear refusals and a highest linear size of N MiB; the sandbox guarantees the two ceilings, not completion".
6. State the two non-guarantees in Risks, with the executed staircase as the example: a script can end with the memory message while its reachable data is under 32 MiB when (i) its allocation pattern fragments memory to the linear bound, or (ii) uncollected garbage fills the count and the refused request is a buffer growth (`string.rep`, `table.concat`, `gsub`, `format`) that Lua does not retry.
7. gate1r3 R2 to R8 are EDITORIAL and still owed as written there. R8 is superseded by the fixture change below. R6: the accumulator leg uses 2000 rows (executed ok in both modes, 92 heap refusals).

Acceptance:
- AC7 becomes four checkable sentences: (1) an uncaught allocation past 32 MiB of Lua heap ends with the memory message; (2) a script that catches it keeps running under the same caps; (3) the Worker's linear memory never passes 128 MiB, and a script that reaches that bound gets a memory error; (4) the corpus shapes of A4 finish. Delete "a script whose live data stays under the cap finishes".
- The approval copy and U2 are unchanged.

Tests:
- A4 corpus legs at `SCRIPT_CAPS`, each asserting ok and `refusedLinear === 0`: `lines` x5000 and x20000, the `format` report with a key table x6000, 1 MiB text by 1 KiB with an index, 4 MiB text by 4 KiB with an index, churn 8 MiB x60, accumulator with pinned rows x2000, 12 MiB by `..` (name which piece fixture, R5). The first five are the killers of "rounding removed" (executed: all five end memory-cap at 119.6 MiB without it). Assert a loose ceiling on `linearBytes` (for example 96 MiB), not the exact peak.
- A4 linear-bound leg, replacing `2 MiB + i*4 KiB x4000` (under rounding that shape runs 142 s on the i9 and ends on the heap cap, round.out, so it would break the 60 s test timeout): churn 8 MiB x60 with `caps.linearBytes` lowered to 40 MiB -> `memory-cap`, `refusedLinear >= 1`, `linearBytes <= 40 MiB`. Executed: status 4, 2 linear refusals, peak 25.1 MiB, 52 ms; the same shape without a linear bound peaks at 49.3 MiB, so the end-size assertion has teeth.
- A4 caught legs ("caught then `return 'kept'`", "caught then `return 7`") move onto the lowered-bound leg's shape. Not executed here; Stage A re-executes them.
- A4 hostile leg at `SCRIPT_CAPS`: the staircase (adv2scratch/stair.lua) -> `memory-cap` and `linearBytes <= 128 MiB`. Do not assert which bound ended it. Say in the test that it is a compatibility guard for the ceiling.
- A5(a): the count-equality chunk must hold at least one block of 4 KiB or more whose size is not a power of two (for example a 5000-byte string); 2000 short rows and their table array do not distinguish Lua sizes from class sizes.
- A14: add a table test of the class function (4095, 4096, 4097, 8192, 8193, 16 MiB + 1, 32 MiB; result never below the input). Add one allocator-level row on the stub module where the class size and `nsize` give different linear verdicts: about 96 MiB of linear memory and a fresh block of 16 MiB + 1 byte must be refused as `linear` (class 32 MiB), which the unrounded size would allow. The designer recomputes the exact boundary.
- A11 unchanged.

Mutants:
| id | breaks | killed by |
|---|---|---|
| M64 | rounding removed (`_realloc` gets `nsize`) | A4 corpus legs `lines` x5000 and the 1 MiB text (executed: memory-cap without rounding) |
| M65 | counted heap uses the class size | A5(a) with the 5000-byte block |
| M66 | linear rule evaluated with `nsize` instead of the class size | A14 allocator-level row above |
| M67 | class function wrong at a boundary (4096, exact powers, result below input) | A14 class table |
| M54, M55, M57 | as v3 | re-targeted to the lowered-bound leg: M54 and M57 make it finish ok; M55 is expected to let it pass 40 MiB (the unbounded peak is 49.3 MiB; the gate-literal rule itself was not run on this leg). A14 rows stay |
Run M54, M55 and M57 against the new leg before claiming the kill; under rounding the v3 killer no longer applies.

Device rows:
- D5(i) and (ii): replace `8 MiB + i*64 KiB x1000` (under rounding it ends on the heap cap at 81.1 MiB, round.out) with the staircase. Binding rule unchanged: the renderer survives and the RSS peak above baseline is at most the control's plus 128 MiB. Record the linear end size with the RSS and which bound ended the run.
- D5(iv), new: `lines` x20000 (450 KB) and the 1 MiB text at the real `SCRIPT_CAPS`: record ok or `time-cap`, the time and the RSS peak. Soft on time (MC-7895); binding only that the ending is not `memory-cap`.
- D4 and the repeat set unchanged; D5(i) stays in the repeat set for wasmoon updates.

Open items in the plan: record as derived rule 3, not asked: "blocks of 4 KiB or more are requested from dlmalloc in power-of-two sizes; the 32 MiB count stays in Lua's sizes; the 128 MiB ceiling is unchanged".

## Maintainer question

None on the recommended path: no decided figure, copy or behaviour changes, and the consequence gate1r3 wanted disclosed (ordinary text building ends at about 100 KB) no longer occurs.

Only if the session takes (a) alone instead, this AskUserQuestion is required before Gate 1:
- Question: "With the 128 MiB limit, a script that builds more than about 100 KB of text with `..` while keeping a list of strings stops with the memory message, although it uses under 1 MiB. How should scripts handle this?"
- Option 1 (Recommended): "Reuse memory blocks so these scripts finish" - measured: all 7 affected shapes finish; scripts holding multi-MiB blocks use up to about 21 MiB more, still under 128 MiB.
- Option 2: "Keep it and document it" - measured: 7 of 28 ordinary shapes stop, including 1 MiB of text built in 1 KiB steps.
- Option 3: "Raise the limit to 256 MiB" - measured: the failing size moves from about 105 KB to under 150 KB of text.

## NEXT INVESTIGATION

1. Stage A re-executes the A4 corpus inside the real sandbox (prelude, runner, `SCRIPT_CAPS`).
   - All corpus legs ok with zero linear refusals: proceed.
   - Any corpus leg fails: stop and report the row. Do not tune the threshold or the class shape in place.
2. Stage A runs the staircase inside the real sandbox.
   - Ends `memory-cap` with the end size at or under 128 MiB: keep the leg as written.
   - Finishes ok (collector state differs under the runner): raise the per-stage size until it does not, or drop the leg and keep the lowered-bound leg as the only linear proof in Vitest; D5(i) then uses the highest-linear fixture found and records its end size.
3. D5 on the Note 9: if the RSS peak above baseline exceeds the control's plus 128 MiB, the v3 stop rule applies unchanged.

## DO NOT

- Do not write "never", "always" or "every ordinary shape" about memory anywhere in v4. Name the corpus and the two ceilings. This is what ended rounds 2 and 3.
- Do not keep "a script whose live data stays under the cap finishes" in any narrowed form. No mechanism here can satisfy it.
- Do not raise or drop the linear bound, and do not reopen MC-9731. The growth is quadratic.
- Do not replace v3's linear rule. It was verified twice; only its size argument changes.
- Do not use quarter-power classes, a 64 KiB threshold or a floating logarithm for the class.
- Do not keep `2 MiB + i*4 KiB x4000` or `8 MiB + i*64 KiB x1000` as linear-bound fixtures. Under rounding neither reaches the bound, and the first runs for minutes.
- Do not assert exact peaks, refusal counts or the ending bound on hostile fixtures. Collector state moves them.
- Do not add a block-size or text-size cap, or expose `collectgarbage`. Both are product or contract changes that nobody asked for.

## UNCERTAINTY

- All executions are Node V8 on an i9. Block layout is decided inside the wasm module and is engine-independent (reasoning); time and RSS on the Note 9 are unmeasured. D5 owns that.
- The corpus is 28 shapes, not a proof. Another naive shape may still fragment under rounding. The plan must say so, which is why the claims change from universal to pinned.
- The Robson-bound argument is reasoning from allocator theory, supported by one executed staircase.
- The staircase's ending depends on collector state (heap cap at 99.7 MiB as a main chunk, linear bound at 119.6 MiB under `pcall`). Its behaviour under the real runner is not executed.
- The "buffer growth is not retried" cause of the heap-cap ending is inferred from one refusal count and advisor1's measurement; Lua's C source is not in the tree and was not read.
- The caught legs on the lowered-bound shape and the A14 boundary row are computed, not executed.
- The slab allocator and the `grow` interception were rejected on source reading and reasoning, without a probe.

## Commands run

- PowerShell: listing of `%TEMP%/risu-b715/1447r` and the g1r2/g1r3 scratch folders; `git -C <worktree> log --oneline -3`, `git status --short`.
- Read: gate1r3.md (whole), Agents/mc/1447-replan.md (whole), d-advisor-2.json, g1r3scratch/round.mjs and round.out (whole), plan3.md :43-98 and :128-199 plus a heading grep, gate1r2.md N1 (grep with context), advisor1.md :1-40. Not read: plan2.md and gate1r1.md beyond grep hits, plan3.md sections 1, 2 and 4 to 7.
- Bash, read-only in the worktree: `grep` of `wasmMemory`, `INITIAL_MEMORY`, `2147483648`, `.grow(` and `memory` in node_modules/wasmoon/dist/index.js; `sed -n 1345,1356p` of the same file (`emscripten_resize_heap` at :1353, memory export at :1364); `grep` of pause, emergency and buffer terms in plan2.md and plan3.md.
- Execution (scratch, `C:/Users/yor42/AppData/Local/Temp/risu-b715/1447r/adv2scratch`):
  - `node corpus.mjs <worktree> strict,pow2` -> corpus.out (56 rows, exit 0).
  - `node corpus2.mjs <worktree> strict,pow2,pow2none staircase`; `... pow2L40,pow2 'churn 8'`; `... none,strict256 'lines x'`; `... none,strict256 'text by'` -> stair.out (17 rows).
  - `node gc.mjs` then `node corpus3.mjs <worktree> strict,pow2 staircase` -> gc.out (6 rows: default pause, pause 100, generational). The result text of these rows is empty because the script's last allocation was refused; only status and counters are used.
  - `node corpus.mjs <worktree> pow2s,pow2k,pow2x` -> thresh.out (84 rows, exit 0).
  - `console.error` and `console.warn` were silenced in the probes to drop the glue's "Cannot enlarge memory" lines.
- Not run: Vitest, pnpm, any build, any browser or device, any repository write.

## Artifacts

- C:/Users/yor42/AppData/Local/Temp/risu-b715/1447r/adv2scratch/: corpus.mjs, corpus2.mjs, corpus3.mjs, gc.mjs, stair.lua, gc.lua, gc-defaultpause.lua, gc-setpause100.lua, gc-generational.lua, corpus.out, stair.out, gc.out, thresh.out (scratch, mine).
- This file.
