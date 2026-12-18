# #2222 D2-0 stage handoff (2026-12-18)

Ticket: #2222 (D2-0 of campaign #2150), branch `claude/d20`, base `origin/main` `11b27bac6`. MC block 12990..12999; MC-12990..12992 used (`Agents/mc/d20.md`).

## Completed

The turnScope seam, with no behaviour change. `src/ts/process/utility/turnScope.ts` (new):
- `buildTurnScope(input)` is pure. It takes `advertisedFor`'s input plus an optional `streamingPolicy` and returns `{tools, advertised, folder, useStreaming}`.
- `streamingPolicy(tools)` defaults to `tools.length === 0`.
- `applyTurnScope(toolLoop, scope)` is synchronous and is the only Utility/Hybrid writer of `advertised`/`folder`.

`utilityConversation.svelte.ts` builds and applies at the old position. The main request takes `scope.tools` and `scope.useStreaming`.

## Architectural decisions (MC-12990)

- `pure` is computed by the owner.
- `folder` is passed through as given.
- A null folder leaves the loop's folder untouched.
- `grants` is not typed yet; D1-3/D2-1 add it to `TurnScope` and `applyTurnScope` only.
- `TurnScopeInput.streamingPolicy` is D2-3's interface.
- Iris is excluded.

## Changed files

- `src/ts/process/utility/turnScope.ts` (new)
- `src/ts/process/utility/utilityConversation.svelte.ts`
- `src/ts/process/utility/tests/turnScope.test.ts` (new, E0)
- `src/ts/process/utility/tests/turnScopeSource.test.ts` (new, S0)
- `src/ts/process/utility/tests/requestScopeCheck.ts` (new, the I1 helper)
- I1 added to the top-level `afterEach` of `hybridSend`, `hybridFlip`, `utilityWorkspaceRun`, `utilityFolderRun`, `utilityScriptListing` and `utilityServerListing` (`.svelte.test.ts`)
- `Agents/mc/d20.md`, this file

## Test results

- Pre-fix base: S0 failed 4/4 on the intended defect; I1 passed (100 tests in 6 suites; compatibility guard).
- After the change: the utility test directory passes (77 files, 1742 tests).
- svelte-check: 0 errors.
- Mutants: 12 of 12 killed (M1-M9 and Gate 1's C3/C4).
- Gate 1 (opus-reviewer): accept with editorial changes, all applied (MC-12991).
- Gate 2 (opus-reviewer): [EDITORIAL], fixed (MC-12992).
- Local runs used the shared `node_modules`, which has vite 8.3.5 while the lock pins 8.3.7; CI runs the lock.

## Unresolved

- The sizing's 12.6 mutant cite (folder not applied → `utilityWorkspaceRun`) is stale. The right suite is `utilityFolderRun`; correct it when the D2 sizing is next edited.
- I1 reads the loop after the run, so D2-2 (which swaps the scope between requests) must snapshot at call time.

## Next stage

D2-1, which needs D2-0, D1-3 and D1-4 merged, or D2-3. Both extend `turnScope.ts`. Keep `applyTurnScope` the only writer: S0 fails otherwise. Add `grants` to `TurnScope` and set it in `applyTurnScope`.
