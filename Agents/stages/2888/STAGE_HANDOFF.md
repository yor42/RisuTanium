# Stage handoff: #2888 (Undo this reply, older changes gone), 2026-12-25

- **Stage:** single stage, the PR of branch `claude/undonote` that closes #2888. Content commit 1afa48eff. Tier 2, critical contract (Undo journal ids).
- **Decisions:** MC-16310 to MC-16317 in `Agents/mc/undonote.md`. Accepted plan: `plan-r4.md`; `addendum.md` wins where they differ.
- **Mechanism:** a new entry id may end in the id part of the same reply's previous landed change. `olderGoneRuns` (`folderUndoPlan.ts`) follows these links; an unknown link means older changes are gone. The pre-check then answers `older-gone` and holds no ticket and no pins; "Undo the rest" runs the pre-check again with `rest: true`.
- **Changed:** the Undo engine and controller, the panel, the chat step list's and scheduled runs' Undo, the assistant's change list, the failed-run message, four keys in 8 languages, the server readme.
- **Gates:** Gate 1 rounds r2 and r3 rejected, r4 editorial. Gate 2 round 1 rejected (two findings), round 2 editorial on the final code except one comment, corrected afterwards.
- **Checks here:** targeted tests, reproducers failing on the base, mutants, 16 of 16 live rows (`rows.md`). `pnpm check`, the full tests and the build run in the PR's CI.
- **Not run:** the desktop window, a folder grant in a real browser, a screen reader, a phone.
- **Leftover:** #2951 (scope cut MC-16317).
- **Next stage:** none. #2949 changes `folderUndo.ts` and `folderUndoUi.ts` after this merges. Lane A folds the MC entries, merges and removes the worktree.
