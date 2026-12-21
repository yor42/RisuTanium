# Stage handoff: #2407 assistant delete notice

- **Branch / PR:** `claude/smalltools2` (Closes #2407; Refs #2150).
- **Changes:** `assistantDeleteSteps.ts` (`AssistantDeleteNote`, `remove` may return it), `assistantLifecycle.ts` (`notes` in the ok result, only when non-empty), `folderGrants.ts` (grants step returns `grants-not-saved` on a refused, unsaved or thrown revoke), `assistantActions.ts` (`deleteFromManager` maps it to the notice), `ManagerAssistantDetail.svelte` (`alertNormal` before leaving the view), `en.ts` plus 7 locales (`utility.manager.deleteGrantsNotSaved`), `Agents/mc/smalltools2.md` (MC-14502).
- **Tests:** `assistantDeleteGrants.svelte.test.ts` T6b now expects the note for all four failure shapes (T6a keeps the plain `{ ok: true }`); `assistantManage.svelte.test.ts` T3.3 covers the notice.
- **Unresolved:** the confirm dialog's step line (L2 in the 2246 handoff) is still not built; the grants step's `describe` returns null.
