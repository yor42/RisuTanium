# #2928 stage handoff, 2026-12-26

## State
- One PR, #3032, branch `claude/tabfolder`. It closes #2928. There is no further stage.
- Gate 2: round 3 `[PASS]` on the guard, round 4 `[REJECT]` on one missing extension, round 5 `[EDITORIAL]`; its two wording fixes are in. Reports: `GATE2-R3.md`, `GATE2-R4.md`, `GATE2-R5.md`. Proof: `PROOF.md`.
- After round 5 only the merge with main, one README sentence and these records were added.

## Decisions
- MC-16440 to MC-16449, MC-16810, MC-16811 in `Agents/mc/tabfolder.md`. 16812 to 16819 are unused.
- The permission to run the checks without asking starts when the PR is merged (MC-16441). It covers only the `tabfolder` steps.
- The session runs the steps itself. `.claude/agents/device-runner.md` and `device-tester.md` still forbid the tablet, on purpose.

## Changed files
- Guard: `Agents/Tools/device-guard/adbg.mjs`, `tabfolder.mjs`, README, tests and stand-ins.
- App: `src/ts/saveDialogTypes.ts`, used by `src/ts/downloadFile.ts` and `LocalWriter.init` in `src/ts/globalApi.svelte.ts`.
- Docs: `docs/workflow/live-checks.md`, `gates.md`, `ownership.md`.

## Tests
- `tabfolder.test.mjs`, `tabfolder-steps.test.mjs`, `tabfolder-m0.test.mjs`, `AlertComp.tabfolder.svelte.test.ts`, `saveDialogTypes.test.ts`, `downloadFile.test.ts`, `backuplocalFileName.test.ts`. The PowerShell guard suites passed by hand (27) before the last changes, which do not touch `adbg.mjs`; CI does not run them.

## For later changes
- The guard finds the app's controls by `data-` attributes. `AlertComp.tabfolder.svelte.test.ts` fails when one of them goes.
- An Android update on the tablet can make the steps refuse. A new measuring visit is then asked.
- When the new Settings screen becomes the only one, drop the hand step from the README.

## Leftovers
- `CLAUDE.md` rule 2 says "Tab S9 asked" without the exception of MC-16441. Governance item for lane A.
- Known limitations are in the PR body. No follow-up issue.
