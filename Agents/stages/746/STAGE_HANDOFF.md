# Stage handoff: #746 drag-and-drop reorder of Studio scripts events and effects

Branch `claude/746-drag`, closes #746. Tier 1: a gesture layer over the existing move planners; no history op, registry row or dirty-tracking change.

## Decisions
- Maintainer (2026-12-02, option 1): drag by a handle for mouse and pen only; touch reorders through the row menu and Alt+Up/Down. One undoable step per drop. Keyboard and menu paths unchanged.
- A drop reuses the planners: events call `buildEventMove` with the post-removal index (the one Move up/down lands on), effects call `moveEffect` through `effectDropPlan` (`triggerMenus.ts`), which is `moveEffectUp/Down` with a free target. A drop onto `start - 1` equals Move up and onto `end + 2` equals Move down (tested over the block corpus).
- A drop the planner refuses (kind never moves, `canMoveEffect`, own block, header row 0) resolves to no drop: no line, no write. Refusals that only the write can know (mode change, changed elsewhere) show the form's usual line.
- V1 rows: the form has only an interim read-only V1 row list (the V1 editor is SC-10/SC-11, not on main), so no V1 drag is added; it belongs with that editor.

## Changed files
- `src/ts/studio/edit/triggerMenus.ts`: `eventDropTo`, `effectDropPlan`.
- `src/lib/Studio/StudioTriggerEvents.svelte`, `StudioTriggerEffects.svelte`: handle, `createListDrag`, drop line.
- `src/lang/en.ts` + 7 locales: `studioScriptsDragHandle`. Korean wording is provisional (reused from `studioPresetDragHandle`): `${name} 순서를 바꾸려면 드래그해요`.
- Tests: `triggerMenus.test.ts`, `StudioTriggerEvents.drag.svelte.test.ts`.

## Owed
PC pointer-drag row in a real browser (jsdom has no layout or pointer capture). No phone row.

## Source-scan guard
`StudioScriptsForm.parts.test.ts` lists every `studio-scripts-*` data-part in the seven form sources; a new part trips it. This ticket added five (`event-list`, `event-drag-handle`, `event-drop-line`, `effect-drag-handle`, `effect-drop-line`), so the list and its count (59 to 64) were updated. Include the file in the pre-push source-scan set.
