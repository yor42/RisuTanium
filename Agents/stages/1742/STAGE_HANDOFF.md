# #1742 stage handoff

- Change: `src/ts/bootstrap.ts` imports `yieldToEventLoop` and awaits it between `whenVaultReady()` and `loadedStore.set(true)` (4 lines).
- Invariants: I-1 and I-4 of `Agents/stages/1619/PLAN.md` (no persisted or boot-write order change); no Tier 2 trigger.
- Guard: `bootstrap.vaultBootOrder.test.ts` "loadedStore is not set in the same task as the vault-wait callback" (held `scheduler.yield`). Mutant removing the yield: the guard fails; restored, it passes.
- Tests: bootstrap, store2, drive, android, lang directories and areaParts: 711 files, 16375 passed, 73 skipped. svelte-check: 0 errors.
- Owed: optional soft Note 9 re-profile of the cold-start long task (not leased).
