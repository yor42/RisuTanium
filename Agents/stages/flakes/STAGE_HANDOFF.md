# Stage handoff: flakes (#1975, #1954)

- Branch `claude/flakes`; files changed: `src/ts/characterBulk.export.svelte.test.ts` (T-B6 pins `Date.now`), `src/lib/Studio/StudioLorePane.svelte.test.ts` (`beforeAll` loads `process/modules`, `moduleLorebookRepair` and the parser to the end), `Agents/mc/flakes.md` (MC-11460).
- Evidence: CI run 48974683557 attempt 1, shard 2/4, T-B6: `Ann_export.json:1315115141` vs `:3260876729` (card JSON `modification_date` from `Date.now()` crossed a second). Runs 48984393535, 48986022213, 48997199921 shard 3/4: `ReferenceError: Cannot access '__vite_ssr_import_26__' before initialization` from the parser's `$effect` into `modules.ts`, always in "a later copy shows its own rows...".
- Reproducers: T-B6 with a clock advancing 1.5 s per read fails with the same CRC assertion; the Studio file with a 25 s transform delay on a late `modules.ts` import fails a module-host test (T30g) on the unfixed file and passes fixed. The exact CI TDZ was not reproduced locally in about 8 loaded or delayed runs; the mechanism is from the stack and the parser's own comment.
- After: T-B6 30/30 green; Studio file 124/124 with the two module-host tests repeated 30 times, and 66/66 under the 25 s delay. Property mutant (json export passes the stream deflater) still fails T-B6 (`expected 1 to be +0`).
- Unresolved: none. Next stage: none.
