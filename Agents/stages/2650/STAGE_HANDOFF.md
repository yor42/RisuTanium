# Stage handoff: #2650 (paused 2026-12-26 for a PC restart)

- Branch claude/irisgrants at 98adb4fd9, nothing committed; all work is uncommitted in this worktree.
- Done: sizing, rulings MC-16790 to MC-16793, plan (design 2), Gate 1 round 1 [EDITORIAL], CHECKLIST.md. Part A source and tests written, report `implA-1.md`.
- Not done in Part A: mutants (none run, none applied), about half of the sweep over importing tests, type check. Two existing tests fail because of Part A: `restoreClearsNodeWorkspaces` (expects 5 stores) and `irisOwnedModule` target-B (needs a permission first).
- Open for the orchestrator: `appDataOwner.ts` was changed outside the dispatch's file list (audit of `covered` for delete suggestions). Accept and add it to the file list, or revert it as the report describes.
- Next: finish the dispatch record irisgrants-implA-1 as partial, decide appDataOwner.ts, dispatch a fresh coder for the rest of Part A, then Part B, translator, draft PR, live check, Gate 2.
