[APPROVE]

PR #2941 (#2699), fix re-check (MC-3767), `[workflow-dispatch:convconflict-g2-fix1]`. Scope: `git show fc176de80` only (one test file, no app code). Worktree clean before and after.

## Summary
- All 10 CI errors are resolved (reasoned from the source types, and reproduced then cleared in a standalone snippet).
- Runtime behaviour is unchanged. No contract test is weakened, and the fix does not touch the persisted, dirty-tracking or security contracts.
- No new type or lint-like failure found. `pnpm check` itself was not run (brief); CI is the confirmation.

## Findings
None, SUBSTANTIVE or EDITORIAL.

## Evidence
**1. The 10 errors.** `ci-check.log` has 10 `Error:` lines, all in `workspaceFastForward.test.ts`: lines 142-150 (the nine edits that return nothing) and 187.
- `Edit = ... => Extras | void` accepts the nine `void` arrows under `strict: false`.
- `Extras = ReadonlyMap<string, JsonObject>` equals the declared type of `index.objects.workspaces` (`store2/codec/types.ts:208`), so line 187's argument is accepted. `withExtras` writes it back into that same field.
- Snippet in `fix1/` with TypeScript 5.9.3 and `--strict false`: `old.ts` gives TS2322 and TS2345 with the CI messages; `new.ts` exits 0. The snippet copies the type shapes; it does not import the real modules.

**2. Runtime.**
- Every edit except `record extras changed` has a block body and returns `undefined`. That one returns a `Map` built in the same test realm, so `instanceof Map` is true. `??` and `extrasOr` therefore pick the same value for every row, in W-R1 and in the random chain.
- The one difference: the chain's fallback (`head.index.objects.workspaces ?? new Map()`) is now evaluated on every step, not only when needed. It is a property read or an empty allocation. `edit(db)` still runs first, and neither `serial` nor the random sequence is affected.
- W-R3 discards the edit's answer and is unaffected. No assertion, filter or fixture changed.
- Run through `lightrun.mjs`: `vitest run src/ts/storage/tests/store2/workspaceFastForward.test.ts --maxWorkers=2`, exit 0, 1 file, 40/40 passed (`fix1/vitest.log`).

**3. Elsewhere.**
- `Extras`, `Edit` and `extrasOr` are local and not exported. `grep -rn workspaceFastForward src` shows no importer.
- No caller mutates an `Extras` value (`.set`/`.delete`), so the read-only type breaks nothing.
- `instanceof` on `ReadonlyMap | void` compiles (snippet).

## Limitations
- No `svelte-check` or `pnpm check`, and no mutants (no assertion or app code changed).
- The earlier Gate 2 report's remaining requirements (live rows LV1-LV10, MC-16345 follow-up issue) are outside this re-check and stay open as recorded there.

## Scratch
`C:/Users/yoonc/AppData/Local/Temp/risu-b715/convconflict/fix1/`: `old.ts`, `new.ts`, `vitest.log`.
