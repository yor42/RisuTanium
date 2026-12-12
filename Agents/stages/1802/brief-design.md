# #1802 designer brief: sizing packet plus Tier 2 plan

Ticket: GitHub issue #1802 on yor42/RisuTanium, "Lua engine left half-initialised after a non-trip chunk error (#1715 L-1)". Maintainer approved the ticket 2026-12-12. Critical contract: Lua engine lifecycle in `runScripted`.

Worktree: `C:/Projects/RisuAI/.claude/worktrees/1802`, branch `claude/1802`, base origin/main `ce59f1d97` (contains #1864 TL-2 and #1879 cap-trip back-off). `S` = `src/ts/process/scriptings.ts`.

Write exactly one file: `Agents/stages/1802/PLAN.md`. Do not edit any other file. Scratch experiments go under `%TEMP%\risu-1802\` only (absolute path), never in the repository. Never run `pnpm` through a junction copy; in this worktree run tests with `node node_modules/vitest/vitest.mjs run <file>` if node_modules exists, else say so.

## Authority (read only these parts)
- AGENTS.md "Implementation traps" and "Gates and evidence".
- `Agents/mc/1824.md` (MC-10730..10733): the trip record and back-off rulings. Do not change them.
- `Agents/stages/1824/PLAN.md`: I-1..I-13, A7 ("a non-trip chunk error is unchanged: it rejects in every mode and is not recorded"), R4 (the #1802 overlap checklist: the `backedOffMidChunk` branch must keep returning the skip; P2-P4 end in `forgetLuaState`).
- `Agents/stages/1718/gates/sizing.md` Q4 (error handling today).

## Known premise (verify, do not trust)
S:289-296 sets `ScriptingEngineState.code = code` before `createEngine` and before the chunk runs (S:1401). A chunk error that is not a trip and not a back-off rethrows at S:1413 and leaves the state with `code` set and the engine open after a partial chunk. The next call of that code in that mode sees `code === state.code`, skips the chunk and calls handlers on the half-run engine. Also check: `createEngine` throwing (S:301), anything between S:296 and the chunk that can throw (declareAPI, wrapper), and the Python path (S:1428-1430).

## Sizing packet (section 1 of PLAN.md, short)
Trigger; load-bearing source premise with `file:line`; every endpoint/mode affected; what the user sees today on the first and the second call after a chunk error (trace how a rejection from `runScripted` surfaces through `triggers.ts` and the `runLuaEditTrigger`/button paths: toast, console, aborted send, unchanged text); what upstream RisuAI does here if visible from the same code (we must not change upstream-compatible script-visible behavior without a maintainer decision, MC-175); smallest coherent correction; stages.

## Plan (rest of PLAN.md)
1. The correction. Expected shape: a non-trip chunk error (and a failed engine build) leaves no reusable state for that code in that mode, so the next call rebuilds and re-runs the chunk, which rejects again as on the first call. Say exactly where `code` gets committed and what is closed or forgotten on each failure path, under the mode mutex. Keep the #1824 trip/back-off branches byte-identical in behavior.
2. Product questions: list any user-visible choice that is not settled (for example retry every call vs remember the error) with a recommended option and its consequence. Do not decide them; the orchestrator asks the maintainer.
3. Invariants, acceptance items, and required tests: a regression reproducer that fails on base `ce59f1d97` (second call of an errored chunk runs a handler defined before the error, or similar observable), compatibility guards (#1824 trip/back-off tests still pass, A7 still holds, `luaCallsInFlight` balanced, no engine leak: the errored engine is closed), and named mutants the tests must kill (for example: move the `code` commit back before the chunk; skip the close on error).
4. Expected files, size estimate, risks, device rows owed (Note 9; id DV-1802-n; they will be listed in the PR, not run by this session).

Keep PLAN.md under about 15 KB; cite by reference rather than pasting code. Hand back three lines: path, status, blockers.
