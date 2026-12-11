# #1671 (#1661 T3) character change log: stage handoff (2026-12-11)

PR `Closes #1671`. Tier 2, Sonnet gates; no critical contract changed (writes only through the merged T2 `appendLog`).

## Completed
- Branch `claude/1671`, base origin/main 2cde42755. Plan: designer (Sonnet), Gate 1 fresh Sonnet reviewer round 1 [REJECT] (F1: `makeGroupImage` avatar writer missing; F2 to F4 editorial), folded into the plan as amendments G1-1 to G1-4 and implemented. Gate 2: fresh Sonnet reviewer (verdict in the PR body).
- Decisions: `Agents/mc/1671.md` MC-10190..10194.

## What it adds
- `src/ts/characterMetaLog.ts`: kinds, `logChange`, `logChanges`, `logOwnerAvatar`, `logRows` (view model).
- Event rows at: `createNewCharacter`, `createNewGroup`, `convertModuleRow` (new); `addImportedCharacter` (import); `runCardUpdate` (update); `selectCharImg`, `changeCharImage`, `makeGroupImage`, classic icon-remove, Studio portrait intents (avatar); `removeChar` normal, `trashSlotsNow`, `trashFolderMembers` (trash); `restoreCharacterFromTrash` (restore); `duplicateCharacter` (dup).
- UI: `CharacterLogDialog.svelte`, "Change log" in the Grid bulk menu for one pick (`charMetaMenu.ts`, `GridCatalog.svelte`); 12 strings in en plus 7 locales (Korean written by the translator; the maintainer reviews).
- Studio: optional `onPortraitChange` dep in `ownerHistory.svelte.ts`, wired lazily in `studioHistoryService.svelte.ts`.

## Amendments A1 to A6 (PLAN)
A1 to A5 concern T5 and T6 (module unload, stub skips, commit waits): not applicable, T3 loads no module and runs no library-wide import. A6 (senior-advisor before T2) belongs to T2 and was met by #1670.

## Known limitations
- A trashed character's log cannot be opened from the Trash list.
- A pre-update card or an avatar change made through Studio Undo leaves the earlier row (the log records actions).
- The classic icon-remove hook has no component test (no cheap harness); Gate 2 read it.

## Owed
- Device rows: none required by the plan; an optional Note 9 look at the dialog (360 dp, 20 rows) was not run (no lease).

## Test and gate results
See the PR body.
