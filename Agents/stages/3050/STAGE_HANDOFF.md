# #3050 stage handoff

- PR: #3076, branch `claude/rolenotice`, Tier 1, single stage. Lane A merges.
- Decisions: MC-17200 to MC-17202 (`Agents/mc/rolenotice.md`); 17203 to 17209 unused.
- Architecture: `dialogWaitNotice.ts` follows `unsettledPrompts` (`alertPrompts.ts`) and holds one `waitUnseen('dialog')` while any prompt is open. `waitUnseen` (`utilityWaitingNotice.ts`) keeps one notice for run and dialog waits while the window is in the tray or minimized, or the document is hidden. On Android the dialog and the Utility keep-alive share the needs-you notice through `android/needsYouNotice.ts`.
- Minimized is its own fact in `trayState.svelte.ts`; `isPageVisible()` does not read it. Saving, the keep-alive token and schedules must not read the tray or minimized facts.
- Changed files: `git diff --stat origin/main...claude/rolenotice`.
- Tests: targeted tests pass, mutants of the new behavior fail them; the full run is the PR's CI.
- Gate 2 on e23b790bb: [EDITORIAL], no blocker. No Gate 1 (Tier 1). No application code changed after the review.

Unresolved: not run on a real desktop (minimize) or Android build. Known limits are in the PR body.

Next stage: none.
