# STAGE_HANDOFF: #2268 B1c engine slice (session b1ce, 2026-12-19)

Branch `claude/b1ce` from origin/main 24e49c2d1. Refs #2268, #2150 (no closing keyword: the screens stay open under #2268). MC-13560 in `Agents/mc/b1ce.md`. The base STAGE_HANDOFF.md (b1cdesign) stays as the design record.

## Completed (engine only: no `.svelte`, no `en.ts` key, no locale file)

- `memoryStore.ts`: `setRecallCount(value | null)`, `changeLegacyChoice(choice)` (ordered row tables, raw-value semantics, MC-350).
- `src/lib/Utility/memory/memoryDialogs.svelte.ts`: one-host registry, one pending request, closed unions, `'no-host'`, `answerRequest`.
- `memoryRefusalKey.ts`: `(operation, reason, ctx)` -> key + params as data (no English).
- `assistantMemoryView.ts`: `readView`, `capHit`, `filterNotes`, paging (50).
- `memoryActions.ts`: consent-ordered actions (strict equality lives here).
- Tests: `memoryStore.profile`, `memoryDialogs`, `memoryRefusalKey`, `assistantMemoryView`, `memoryActions` (incl. a recall-flag-gate GUARD: a compatibility guard of `memoryRecall`; the Quick Chat binding of MC-13540 already lives in `hybridEntry.ts` and is not tested here), `memoryImports` (U6 plus a guard that no `.svelte` under `src/lib/Utility/memory/` or `src/lib/Manager/` imports requests or raw writers).
- Gates: Gate 1 delta r4 [EDITORIAL] (`ENGINE-SPLIT.md`), Gate 2 see the PR. 62 scratch mutants killed.

## UI session: what it adds and calls

| File (UI session adds) | Calls |
|---|---|
| `MemoryDialogHost.svelte` (one per page, root) | `registerHost`/`unregisterHost` in `onMount`/`$effect`, `pendingRequest()`, `answerRequest(token, 'confirm'\|'secondary'\|'cancel')`; renders `PatternWarning`; Back handler |
| `AssistantMemoryControls.svelte` | `readView`, `turnMemoryOn(id, trigger)`, `turnMemoryOff(id)`, `refusalKey` |
| `AssistantNotesManager.svelte`, `AssistantExcluded.svelte` | `readView`, `filterNotes`, paging, `capHit`, `deleteNote(id, noteId, def, trigger)`, `deleteAllNotes(id, def, trigger)` (`def` is the `ConfirmDef` dialog text; the action builds the request itself), `unsuppressSource` (the one raw writer a screen may call), `createNote`/`editNote`/`setNoteDisabled` via the store |
| `ProfileMemorySettings.svelte` | `readView`, `changeAnswer(choice, trigger)`, `setRecall(text)`, `resetRecall()` |
| `en.ts` + 7 locales | every key in the `RefusalKey` union and PLAN section 5 |

A screen must not call `request*`, `enableAssistantMemory`, `deleteNote`, `clearAssistantNotes`, `changeLegacyChoice` or `setRecallCount` directly (the guard test enforces it). The UI session re-reads PLAN S5, T-2e and the slot table against the manager (`ManagerScreen`, `ManagerAssistantDetail`) and the `hotkey.ts` Escape path (Gate 1 r4 F11); the held mutants are listed in `ENGINE-SPLIT.md` F9.

## Unresolved

- Known limitation (Gate 2 r2 finding 9): the guard catches named imports only. A namespace or dynamic import of the dialogs, or a screen passing `options.request`, is a review-time check for the UI session's Gate 2.
- No production caller exists yet: every engine function is dormant until the UI session lands (intended, MC-13560).
- Gate 2 remarks and leftovers: see the PR.
