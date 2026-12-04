# #1267 stage S5 handoff: screens and locales

PR from `claude/1267-s5`, `Refs #1267`. Plan: `Agents/stages/1267/PLAN.md` section 6, Amendment 3 section 3, Amendment 5 E7. MC entry: `Agents/mc/1267-s5.md` (MC-7700; 7701-7709 unused).

## Done
- `WorkspaceManager.svelte`: Skills section, remembered-preset select and note, deny editor (tools and paths), unreadable-config notice, "Skill library" button.
- New `LibrarySheet.svelte` (one-tap Add/Added) and `LibraryPage.svelte` (Import .zip, delete, limits with the loosen confirm). LibraryPage loads lazily so UtilityScreen's test mocks stay valid.
- `WorkspacePicker.svelte`: one-tap New workspace when none is bound; `applyWorkspacePreset` on pick; preset-missing note.
- `en.ts` block `language.utility.library` plus the same block in the 7 locales.
- Carry-ins: `clearLibraryReadMemo()` after every Copy; deny editor hints (workspace-root anchoring, `read_skill`/`read` blocks library skills).

## Evidence
See the PR body for the final test, source-scan and svelte-check numbers on the rebased branch, the mutants and the Gate 2 verdict.

## Not done
- Folder import (MC-7220, N2).
- Instruction toggles UI (`instructions.agentsMd`, `workspaceSkills`): not required by the plan row.

## Device rows owed
- S3b-D1 (Note 9, leased device-runner, synthetic data): import a synthetic skill zip through the library page, restart, Copy into workspace, save time with 200 records. The picker tap is the maintainer's.
- S5 Note 9 at 360 px: picker create, sheet, library page, zip import, update badge.
