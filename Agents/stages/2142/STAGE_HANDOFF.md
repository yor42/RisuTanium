# #2142 stage handoff: yield between triggerlua runs (2026-12-17)

Branch `claude/yield2142` from origin/main `052df5eae`. PR: `Closes #2142` (the Note 9 row ran), refs #1651, #1717.

## Completed
- `src/ts/process/triggerLuaYield.ts` (new): 50 ms soft budget (`createYieldBudget` + `yieldToEventLoop`, skipped on a hidden page).
- `src/ts/process/triggers.ts` (+13): the budget is created at the pass's first `triggerlua` run; before each later trigger that holds a `triggerlua` effect the pass awaits `maybeYield()`, placed before the abort/`refreshSubject` check and the conditions. Order, arguments and results of every run unchanged; display and request never run `triggerlua`, so they never yield.
- `src/ts/process/tests/triggers.luaYield.svelte.test.ts` (new, 13 tests T1-T8): order/args/results identical with and without the yield, fake-scheduler yield placement, a writer inside the yield sees/changes state and the next run reads the fresh chat, abort inside the yield stops the chain, display/request never yield, hidden page, real Lua over the real yield.

## Decisions
- Maintainer ruling OQ-1 = A (MC-12440): the widened same-chat writer window is accepted (manual clicks, message remove/truncate/edit save, DevTool variable editor, Send during a manual pass); no refusal behavior, no UI change, no strings.
- `getFullChat` per copy is left alone (sharing would need invalidation on every Lua or UI write between runs).

## Gates
- Gate 1: designer plan `PLAN.md`; independent adversarial-reviewer r1 [REJECT] (F1 M4 not killed by T4, F2 M2 equivalent under the fake clock; F3-F5 editorial), plan revised (r2); delta review r2 [EDITORIAL], accepted, Gate 1 passed.
- Gate 2: fresh opus-reviewer r1 [EDITORIAL], no substantive finding (T5 clock was dead so mutant M8c survived, T7 mislabel, an unneeded `as never` cast, an overstated comment); all four fixed (M8c now killed, re-run 13/13).
- Mutants M1-M9 plus M8c each fail the intended test; red-before-green on the pre-fix base for T2, T2b (30 ms), T4, T8 (T3, T6, T7 also fail there).

## Tests and checks
`node vitest.mjs`-equivalent (`node node_modules/vitest/vitest.mjs run`) on the new file and `triggers.luaEngineCache.svelte.test.ts`: 14/14; coder ran 13 neighbouring files (173 tests) green; `svelte-check` (what `pnpm check` runs) 0 errors. `pnpm check` itself was not run through the junction; PR CI is the full run.

## Device
Note 9 phone 2, MEASURE build of `3dd8308ef`: longest task per send 301-389 ms (median 315.5, n=12) against 936-1,067 ms before; no task >= 1 s. See MC-12441, MC-12442 and `evidence/per-send.csv`.

## Unresolved
- One phone, one fixture, cool phone; background-during-chain observation not run.
- CI covers the app files; `Agents/**` is skipped by CI.
