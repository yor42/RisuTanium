# Stage handoff: #2879 operator-settable Undo limits on Node

Branch `claude/undoenv` from de795f4d7; one PR, closes #2879. Tier 2: it changes which stored Undo copies are removed. One stage, nothing follows in this ticket.

## Outcome
- `RISU_WORKSPACE_UNDO_MAX_CHANGES` (1 to 500), `RISU_WORKSPACE_UNDO_MAX_BYTES` (5 MiB or more) and `RISU_WORKSPACE_UNDO_MAX_DAYS` (1 to 3650) set the Undo limits of each assistant workspace. Defaults stay 50 changes, 50 MiB, 30 days.
- The Undo list shows every change the limit keeps.
- The approval note of a Node assistant's folder says a change can be undone while its Undo copy is kept (English and 7 locales).
- Desktop and Android keep the fixed limits.

## Mechanism
- `server/node/undoLimits.cjs` checks the variables at start. `server.cjs` logs the limits in use and sends them in `/api/caps` as `workspaceUndo` next to `workspace`.
- `nodeCaps()` gives the numbers, `'default'` (a server without the field) or `null` (unknown). `undoLimitsOf` in `folderUndo.ts` maps that; on `null` a page trims and evicts nothing.
- The selectors take the limits as a parameter that defaults to `FOLDER_UNDO_CAPS`. The selection rules, the index format and the write order did not change.

## Decisions
MC-16200 to MC-16207 (`Agents/mc/undoenv.md`). MC-16208 and MC-16209 unused.

## Gates and tests
- Plan: `plan-r1.md`, `addendum.md`, `revision-r2.md`, `revision-r3.md` (newest wins). Gate 1: r1 and r2 [REJECT], r3 [APPROVE] (`gate1-r1.md` to `gate1-r3.md`).
- Gate 2 (Opus) r1 [EDITORIAL], no substantive finding (`gate2-r1.md`). Its comment correction is applied, and so is its note on a test helper (a comment and an optional call); the two affected test files pass again.
- The regression tests fail on the base code; 46 of 46 mutants killed; 53 compatibility files pass.
- Live PC rows: `rows.md`. No model and no runner took part.

## Known limitations
- A page or a separately started schedule runner left open across a raise still trims to its old limit until it reloads (MC-16206).
- "Undo this reply" does not say when part of a reply was no longer kept (MC-16205, #2888).
- A mistyped raised limit falls back to the default, and the next page load or file change removes copies beyond it (MC-16202).
- The limit in days is applied only when a normal page loads, never by the schedule runner's page.
- Lowering a limit on many full assistants removes the copies one by one; the first page's next file change waits for it (minutes at 100 full assistants, an estimate).

## Leftovers
- #2888: say when older changes of a reply are no longer kept.
- For lane A: carry the release note in the PR body into the next release's notes.
