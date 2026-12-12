# #1805 stage handoff: lazy Utility screen (audit rank 1)

- PR: branch `claude/1805`, "Closes #1805" (see PR for number). Base ce59f1d97.
- Decision: MC-10920, MC-10921 (`Agents/mc/1805.md`). Tier 1; in-session plan, one independent Gate 2 review.
- Changed: `src/lib/ChatScreens/DefaultChatScreen.svelte` (lazy `{#await}`), new `src/lib/Utility/loadUtilityScreen.ts`, tests `loadUtilityScreen.test.ts`, `utilityEagerGraph.test.ts` (red on base: UtilityScreen reachable from main.ts), adjusted `DefaultChatScreen.utility` and `.slash` tests for async timing.
- Results: `src/lib/ChatScreens`, `src/lib/Utility`, `src/lib/UI/Home` vitest 211 files / 2678 tests pass; `svelte-check` 0 errors. CI runs the full suite.
- Owed device rows (not run; Note 9 via lease only, synthetic data, never the Fold 7):
  1. Cold open Utility from Home, PlusSheet and MainMenu: screen appears with no blank flash beyond the first chunk load; header (#1873) intact.
  2. Hardware Back inside Utility (#1793) returns as before, on the first open and on a repeat open.
  3. Offline or blocked chunk: Utility closes, error alert shows, Home usable (needs a build with the chunk withheld).
- Unresolved: none known. Next hygiene tickets #1806 to #1812 touch other entry files.
