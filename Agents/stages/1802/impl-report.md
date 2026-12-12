DONE (implemented, all green)

## Summary
#1802 option A applied. Red before green shown on unmodified scriptings.ts. CRLF preserved in all three files (CR count equals LF count).

## Diff
- src/ts/process/scriptings.ts: deleted the early `ScriptingEngineState.code = code` in the Lua build branch; in the chunk catch's non-trip, non-back-off branch added `forgetLuaState(modeRecord, code)` before `throw error`, with a two-line invariant comment (F-1 wording: the commit point alone makes the next call rebuild; the forget leaves no open engine or cache slot). Trip and back-off branches untouched.
- scriptings.engineCache.test.ts: `factoryControl.failCreateNext` knob (reset in beforeEach, throws 'synthetic createEngine failure' before super.createEngine); new describe with T-1802-1, -2, -6 (own IDLE const and afterEach for fake timers).
- scriptings.timeCap.test.ts: new describe with T-1802-3, -4, -5.

## Red on base (command: node node_modules/vitest/vitest.mjs run src/ts/process/scriptings.timeCap.test.ts src/ts/process/scriptings.engineCache.test.ts; output impl/red.txt)
5 failed, 74 passed:
- T-1802-1: AssertionError expected undefined to be 1 (third call)
- T-1802-2: expected undefined to be 1
- T-1802-6: "A1: expected true to be false" (A2's engine closed on base)
- T-1802-3: expected false to be true (engine 0 open after call 1)
- T-1802-4: expected 'base+half+Y' to be 'base'
- T-1802-5 passed (compatibility guard).

## Green after fix (impl/green.txt)
Same two files plus scriptings.test.ts, scriptings.accessIds.test.ts, tests/scriptings.luaMemory.test.ts, tests/scriptRunAbandon.test.ts: 6 files, 135 tests passed. No flake seen.

## Check
node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --threshold error: exit 0, 11302 files, 0 errors, 9 warnings in 6 files (pre-existing, not examined individually).

## Not done
Mutants MU-1..MU-7 were not re-run by me (Gate 1 executed them); no scratch mutant run in this session.
