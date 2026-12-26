# Stage handoff: batch #2951 + #2938, interim, 2026-12-26 (PC restart)

- **State:** nothing is committed. Everything is in the worktree `folderfix` (branch `claude/folderfix`, HEAD 723b4f049), uncommitted.
- **Done:** sizing, plan-r2 plus `addendum.md`, Gate 1 round 1 ([EDITORIAL], `gate1-r1.md`), stages 1 to 3 implemented with tests (report: scratch `impl\result.md`), 3 texts in 7 locales (localeParity passed).
- **Decisions:** MC-16630 to MC-16639 in `Agents/mc/folderfix.md`. The block is used up. Follow-up #2983 filed (scope cut MC-16633).
- **In progress:** the per-file rule of MC-16636, extended by MC-16637 to MC-16639. `plan-r3-part.md` is the previous version. The designer of the extension (dispatch `folderfix-design-4`) was stopped before it wrote `result.md`. Its scratch work is in `%TEMP%\risu-b715\folderfix\design4\`: `proto.diff`, `tests.diff`, `proto4.py`, `tests4.py`, `mutants4.py` and logs. It is unreviewed.
- **Next:**
  1. Start a fresh designer with the brief of `folderfix-design-4`. It checks the scratch work above, finishes the mutants and writes the report.
  2. Gate 1 round 2 of that part (fresh `opus-reviewer`).
  3. One `sonnet-coder`; the translator for "Some files can't be restored" and the changed `chained` text; the wiki sentences.
  4. Merge main (it moved in `src/lang` and `src/lib/Utility`), targeted tests, Gate 2 of the whole diff (`opus-reviewer`).
  5. Commit, push, PR with "Closes #2951, closes #2938", CI, then one message to lane A.
- **PR body must name:** the extra place in `toolLoop.ts` (lane A agreed), the MC-16316 cause that ends, known limitations, the owed phone rows P1 and P2.
