# #1807 stage handoff: lazy first-run Welcome flow (audit rank 3, C4)

- PR: branch `claude/1807`, "Closes #1807". Base e4ab351e0. Decision: MC-11090 (`Agents/mc/1807.md`). Tier 1 (gating logic unchanged).
- Changed: `src/App.svelte` (WelcomeRisu via `{#await}`, reload-retry on failure), new `src/lib/Others/loadWelcomeFlow.ts`; tests `loadWelcomeFlow.test.ts`, `welcomeEagerGraph.test.ts` (red on base), `App.themeGate` row 6 waits for the chunk. No en.ts keys (reuses `chatShellRetry`).
- Results: vitest App*, WelcomeRisu*, Studio.mobileGui, overlayColourRoles pass (App.studioMount flaked once under load, passes alone); svelte-check 0 errors. `.bin`/`.rtb` tests untouched.
- Owed device rows (not run; Note 9 via lease, synthetic data, never the Fold 7):
  1. Fresh install first launch: Welcome appears after at most one chunk load, restore/backup from Welcome still works.
  2. Chunk withheld at first launch: error alert plus "Try again" button; after the chunk is available, the button reloads into Welcome.
