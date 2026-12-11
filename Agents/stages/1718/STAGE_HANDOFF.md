# #1718 stage handoff: trigger-Lua 5 s time cap (sizing, plan, implementation), 2026-12-11

## What this stage was

Rung 0 of the #1651 plan (`Agents/stages/1651/PLAN.md` C, rung 0): size and build a count-hook time cap for trigger Lua, including the top-level-chunk gap, from TL-1's Note 9 per-call maxima (`Agents/Findings-2026-12-11-1715-lua-memory.md`: longest legitimate call 143 ms warm, 210 ms worst). Tier 2, critical contract security-boundary (trigger-Lua containment). The PR closes #1718.

## Completed

- Branch `claude/1718` from origin/main `7e0535e23`.
- Production: `src/ts/process/luaTimeCap.ts` (new: app-owned wasmoon count hook, per-engine latch, per-stretch clock, sticky re-raise, synchronous access revoke at the latch, app-owned chunk resume loop with a closed check); `src/ts/process/scriptings.ts` (installs the cap per engine, settles every chunk and handler call through the trip check, discards a tripped engine, posts the notice); `src/lang/en.ts` plus the 7 locales (`luaTriggerStopped`).
- Tests: `src/ts/process/luaTimeCap.test.ts`, `src/ts/process/scriptings.timeCap.test.ts`.
- Records: `Agents/stages/1718/PLAN.md` (plan v4, as approved), `Agents/stages/1718/gates/` (sizing, grill, Gate 1 r1-r3, Gate 2 r1, verbatim), `Agents/mc/1718.md` (MC-10440..10449).

## Architectural decisions

- Mechanism: wasmoon's own `functionTimeout` was refuted by measurement: it does not cover the top-level chunk, a trip in a resumed `async()` step leaves the handler promise unsettled with the mode mutex held, wasmoon's global `setTimeout` aborts the wasm module on `doString`, and its timeouts are plain `Error`s. An app-owned hook raises on its own `L` and never on the main state.
- Time is counted per synchronous stretch: awaits (LLM, request, sleep, alert dialogs) never count (MC-10440, MC-10448).
- A trip is decided only by the engine's latch, checked after each Lua call settles, so a script that swallows the stop with `pcall` is still stopped.
- At the latch, the run's access id is revoked synchronously, so other branches of the run cannot write, call an LLM or open dialogs after the stop (MC-10449).
- A tripped engine is discarded only after nothing of it is suspended; the chunk runs through an app-owned resume loop with a closed check, so no freed Lua state is resumed (Gate 1 r2 N1).
- Product (maintainer): 5 s (MC-10440); short notice, action carries on, earlier writes stay (MC-10441); always on, no setting (MC-10442); overhead accepted (MC-10443); retry on every call (MC-10444); edit and display modes the same (MC-10445); `debug.sethook` escape accepted (MC-10446); generic error dialog for script-built promise chains and cut-off branches accepted (MC-10447, MC-10449).

## Gates

| Step | Role | Result |
|---|---|---|
| Sizing | investigator (Sonnet) | complete; 4 premises refuted (R1-R4) |
| Plan v1, v2 | designer (Opus) | v2 after the maintainer answers |
| Grilling | adversarial-reviewer (Sonnet) | 6 designer questions assessed, 9 added; 5 asked, rest derived (MC-10448) |
| Gate 1 r1 | opus-reviewer | `[REJECT]`: a swallowed trip counted as success; a post-latch window with a live access id |
| Gate 1 r2 | fresh opus-reviewer | `[REJECT]`: a chunk trip closed the engine under a suspended `doString` (freed-state resume) |
| Gate 1 r3 | fresh opus-reviewer | `[APPROVE]` with A-1..A-6; mechanism reconsidered at the second reject, patch path kept |
| Implementation | sonnet-coder, translator (Sonnet) | done |
| Gate 2 r1 | fresh opus-reviewer | `[APPROVE]`, 4 editorial items |

Reject streak: two substantive rejects, then approve; no advisor escalation was due.

## Test results

- Targeted vitest (worktree, `node node_modules/vitest/vitest.mjs run`): the two new files plus the existing scriptings, script-run-abandon, trigger engine-cache, Lua memory/measure and localeParity suites: all pass after the translator (the implementer's run before the locales had 227 passing and localeParity's 7 expected failures; localeParity, `luaTimeCap.test.ts` and `scriptings.timeCap.test.ts` re-run at 51 of 51).
- Red before green: 20 of 22 `scriptings.timeCap` tests fail on the base `scriptings.ts` (T-6, T-7 are compatibility guards that pass both ways).
- Mutants: 33 of 33 killed (U-4b added for the no-sticky-re-raise mutant). `svelte-check`: 0 errors.
- Full CI runs on the PR.

## Known limits (stated in the PR)

`debug.sethook` escape (MC-10446); the generic error dialog for script-built promise chains and cut-off branches (MC-10447, MC-10449); a `return false` that settles while tripped is discarded; a stray trip in an `async()` step the chunk started gives a script-built unhandled rejection; long single C-library calls, long synchronous JS API calls, microtask-only loops, `xpcall` handlers and `__gc` are not stopped; a chunk tripped while awaiting a promise that never settles keeps its closure; the chunk loop copies about 20 lines of wasmoon 1.16.0's resume loop (U-11 pins it). Overhead about 1.6x on tight pure-Lua loops on PC (MC-10443).

## Owed and leftovers

- Device rows, Note 9, run by a lane A device batch (not this session): D-1 the L1 heavy fixture (one cold, three warm sends, MEASURE build): per-call Lua maxima against TL-1's baseline, no notice, report the ratio. D-2 synthetic runaway cards (sync handler, resumed `async()` step, chunk): the notice appears about 5 s after send, the send continues, the UI recovers, the next send works.
- L-1 (proposed follow-up ticket): `scriptings.ts` sets the engine's `code` before the chunk runs, so a chunk error that is not a trip leaves a half-initialised engine that is reused.
- Possible later ticket: a per-card switch to disable a script that keeps tripping (MC-10444).

## Next stage

None for #1718 beyond the device rows. Read this file and `PLAN.md`, not this session's transcript.
