# #1385 stage handoff (single stage)

- Issue: #1385, workspace instruction sources ignore deny paths. Branch `claude/fix-1385`, one PR, `Closes #1385`. Tier 2 because it changes a security enforcement point.
- Decision: MC-8230 (`Agents/mc/fix-1385.md`). Denied `AGENTS.md`/`SKILL.md` files are not read and are named in one model-facing line: `Skipped because they are not allowed in this workspace: <paths>`. No UI change.
- Change: `buildWorkspaceInstructions` (`src/ts/process/utility/workspace/instructionSources.ts`) takes the policy view once, right after `listFiles`. In each toggled loop it checks `denyPathMatches` before `readText`, and it appends the skipped line after the damaged line, inside the 48 KiB cap. The return shape is unchanged.
- Tests: `src/ts/process/utility/workspace/tests/instructionSources.test.ts`, 10 new cases. On the pre-fix base aa886b0be, 7 regression reproducers fail and 4 compatibility guards pass; with the fix all 29 pass. Mutants M1-M11 are killed (implementer), and 12 of 13 independent Gate 2 mutants are killed (the 13th is equivalent).
- Gates: Gate 1 (opus-reviewer) and Gate 2 (opus-reviewer) both passed, with editorial findings only.
- Known limitations (accepted):
  - A deny rule saved while instructions are being built applies from the next request.
  - When the text is cut at 48 KiB, the truncation note still says to read the rest with read_file, even where that is refused.
  - The comma-joined path list is ambiguous for paths that contain commas.
  - The instructions panel does not list denied files.
  - The T3 test name says "root first", but its fixture pins only AGENTS.md before SKILL.md; root-first order inside each group is pinned by the existing ordering test.
  - Tool-deny entries such as `read_file` do not suppress instruction sources; that would need a new ticket if wanted.
- Device rows owed: none. The change affects request text only and has no platform path.
- Next stage: none.
