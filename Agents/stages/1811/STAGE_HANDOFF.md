# #1811 stage handoff
- Change: `AlertComp.svelte` dynamic-imports `ts/sourcemap` in `loadTranslatedTrace` (inside existing try/catch); crash recording unchanged (Tier 1, MC-11110).
- Tests: new `src/lib/Others/stackMapperEagerGraph.test.ts` (fails on base, passes after); new load-failure test in `AlertComp.shell.svelte.test.ts`; AlertComp/TaskHost/sourcemap suites pass (696 tests + shell 77).
- Owed device rows: none required.
- Next: Gate 2 review, PR `Closes #1811`, lane A merges.
