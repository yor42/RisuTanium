[PASS]

Summary: the helper-only change is sound. No blockers.

Findings
1. Diagnosis (loader.ts): CONFIRMED by reading. startLoad sets 'loading' and leaves it only in settle() after import('./engine') and loadEngine() resolve. The state can stay 'loading' only if lastEffective is false and a drop keeps failing, or if the token is stale. The helper never turns effective off before the wait, so neither is reachable. 'loading' -> 'off' (a gen bump) cannot happen during the wait. If it did, the loop would exit and the existing check would throw with the state. The 45 s deadline bounds the rest.
2. Hook arithmetic: all 8 boot callers use a 60_000 ms beforeAll timeout (reentry, dateTap, probeVectors, displayReactive, rcbsDisplay, rcbsGen, rcbsGrayhall, rcbsTable engineDiff). budget.diag does not call bootRealEngine. The deadline starts after the module imports in bootRealEngine, so the 45 s ceiling leaves about 15 s for those imports. EDITORIAL, known-limitation: a pathologically slow runner could still hit the hook timeout before the clear state error, which only changes the failure message.
3. Deterministic: yes. The wait is on the loader state itself, not on a turn count. The timeout is only a failure bound.
4. Hygiene: only realEngine.test-helpers.ts differs from HEAD (git diff --stat shows 1 file). The file is LF (0 CR bytes) and ends with a newline (last byte 10). The comment states an invariant and has no line numbers. The old settle() helper is replaced. The `typeof import('../loader')` parameter type is fine.
5. Execution: `node node_modules/vitest/vitest.mjs run` on the 8 files plus budget.diag with --maxWorkers=4 gave 9 files passed, 414 tests passed, exit 0 (log at %TEMP%/risu-b715/rcbs4/g2r3/run.txt). A fast local machine does not reproduce the CI load, so this is a regression check only. Determinism rests on the reasoning in point 3.
6. Shard 4 inlays: CONFIRMED unrelated. src/ts/process/files/tests/inlays.test.ts has a fast-check property with `fc.string(...).filter(ext => !allSupportedExts.includes(ext))`. That filter is case-sensitive, so a generated "MkV" slips through as an "unsupported" extension. `git diff --name-only 88eba0c0d HEAD` shows S4 touched nothing under process/files. The test was last changed by older commits (46c0b4605, e2fe44da2). It is a pre-existing flake.

Scratch written: %TEMP%/risu-b715/rcbs4/g2r3/run.txt
