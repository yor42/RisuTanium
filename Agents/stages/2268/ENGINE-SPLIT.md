# B1c engine slice (session b1ce): split and delta to PLAN.md rev 4

Rule (maintainer, 2026-12-19): ticket lanes build engines; screens come from separate frontend-design sessions. Refs #2268 and #2150, no closing keyword. Base origin/main 24e49c2d1 (B1a #2266, B1b #2283, M3 #2311 merged). MC block MC-13560..13569, file `Agents/mc/b1ce.md`.

## In this slice (no `.svelte` file, no `en.ts` key, no locale file)

| File | Content | PLAN source |
|---|---|---|
| `src/ts/process/utility/assistants/memoryStore.ts` (+) | `setRecallCount`, `changeLegacyChoice` with the ordered row tables | B1c-3 item 1, MC-13361, F2, U5, M31-M39, M60 |
| `src/lib/Utility/memory/memoryDialogs.svelte.ts` | host registry (`registerHost`, `unregisterHost`, one host, token), one pending request, closed string unions, `'no-host'`; exposes the pending request and `answerRequest(token, value)` for the future host component; all non-consent outcomes | B1c-1 item 1, U3, U11 |
| `src/lib/Utility/memory/memoryRefusalKey.ts` | `(operation, reason, ctx)` -> `{ key, params }` as data: closed key names (the `language.utility.memory` names of PLAN section 4/5), no English text | B1c-1 item 5, section 4, E2, S4 |
| `src/lib/Utility/memory/assistantMemoryView.ts` | per-assistant notes, unreadable entries carrying the id, container and answer state, `capHit(view, op)`, search + All/Active/Turned off filter, paging constants (50) | B1c-1 item 6, B1c-2 items 4, 8, MC-13367/13368 |
| `src/lib/Utility/memory/memoryActions.ts` | the consent-ordered actions the screens call: `turnMemoryOn` (busy guard per id, `ask` seam, try/finally, no-host and throw -> `refusal.failed` key), `turnMemoryOff`, `deleteNote`/`deleteAllNotes` (strict `=== 'confirm'`, Delete all = `clearAssistantNotes`, readable only, MC-13364), `changeAnswer` (Included asks first via `requestInclude`, strict `=== 'include'`; Left out writes at once; same value does nothing), `setRecall(inputText)` (digit string in 1..32, else invalid; `null` only from `resetRecall`) | B1c-1 item 4, B1c-2 item 5, B1c-3 item 2, N1, S3, S4, E-b |
| tests | T-1b (registry/unions part, no DOM), T-1c, T-1d, T-2d, T-3a, new `memoryActions.test.ts` (covers T-1a/T-2a/T-3b logic without a component) | PLAN tests |

Quick Chat (MC-13540): `hybridEntry.ts` already binds Quick Chat through `defaultAssistant()` + `canStartHybrid` (persona rule, MGR-R9), and recall reads `findAssistant(id).memory` under the bound id. No change; a guard test pins that the switch of the bound assistant governs it.

## Held for the UI session (not built here)

- `MemoryDialogHost.svelte`: renders `PatternWarning` from the pending request; calls `registerHost` in `onMount`/`$effect`, `unregisterHost` in teardown; Back handler; maps buttons to `answerRequest` values (`confirm`/`secondary`/`cancel` per PLAN item 2).
- `AssistantMemoryControls.svelte` (switch, effective-state line): calls `turnMemoryOn`, `turnMemoryOff`, `readView`.
- `AssistantNotesManager.svelte`, `AssistantExcluded.svelte` (`unsuppressSource`), `ProfileMemorySettings.svelte`: call `filterNotes`, `capHit`, `deleteNote`, `deleteAllNotes`, `changeAnswer`, `setRecall`, `resetRecall`; drafts, editor, Escape/Back, notice region, focus.
- All `language.utility.memory` en keys + 7 locales, `pluralCounts.test.ts`, F6 mounts, component tests T-1a/T-1b (DOM)/T-1e/T-2a/T-2b DOM/T-2c/T-2e/T-3b, visual and device rows.

## Delta to plan to review at Gate 1

1. Engine in `memoryActions.ts` centralises the strict-equality rule (N1) instead of each component.
2. `memoryRefusalKey` returns keys, not text; the UI session maps keys to en.ts.
3. `changeLegacyChoice`/`setRecallCount` as in the plan; files named by the plan unchanged since #2273 except M3 (assistants view, `assistantModel`/`assistantStore`), to be verified by the reviewer.

## Gate 1 r4 resolutions (opus-reviewer, [EDITORIAL], `b1ce-g1r4.md`; binding on the coder)

- F1: `enableAssistantMemory` returns `{ok:false, reason:'dismissed'}` on dismiss. `turnMemoryOn`: `'dismissed'` with no remembered `'no-host'` -> key `null` (no notice); with a remembered `'no-host'` -> `refusal.failed`; any other reason keeps its own key (an after-check refusal wins). The remembered flag is a per-call closure, never module state. `memoryRefusalKey` enable domain = `EnableRefusal` with `'dismissed'` mapped to `null`. Mutant: `'dismissed'` -> `refusal.failed`.
- F2: `(enable, limit)` -> `refusal.fullSize` with `kb = MAX_CONTAINER_BYTES / 1024` (first answer checks the byte cap). T-1c case + mutant.
- F3: bounds are `MAX_CONTAINER_BYTES`, `MAX_NOTES`, `MAX_NOTE_CODE_POINTS`, `MIN/MAX/DEFAULT_RECALL_COUNT`; use the exports, no literals.
- F4: correction: M3 touched only `hybridPersona.ts` in `process/utility/assistants`; `assistantModel.ts`, `backHandlers.ts` unchanged; B1a files changed only by B1a.
- F5: `setRecallCount` reads `state.raw.recallCount` (never the normalised `state.recallCount`); "present" = `!== undefined` (stored null/'many'/40 are unreadable and kept); "equals" compares raw (8 over an absent key adds the key); growth = `containerBytes(next) > containerBytes(state.raw)`, cap test `containerBytes(next) > MAX_CONTAINER_BYTES`. T-3a adds stored `null` and `'many'` with 8 and with `null`; mutant: reads effective value.
- F6: `changeLegacyChoice` no-cap rationale: growth is bounded by the `at` field's width (readChoice does not validate `at`); decision stands.
- F7: update the `memoryStore.ts` module comment (recallCount is now written by `setRecallCount`; `changeLegacyChoice` is the one grow-capable write without a cap check).
- F8: `answerRequest(token, value)`: `value` is `'confirm'|'secondary'|'cancel'`; mapped per request kind; `'secondary'` on a two-button request -> cancel; unknown token or no pending request does nothing; resolves once. Tests for each.
- F9: mutants killed here: M2, M3, M5, M6, M7, M10, M11, M12, M15-M17, M21, M23, M25, M31-M39, M44, M46-M50, M53-M57, M60 plus the F1, F2, F5, F10 mutants. Held for the UI session: M1, M4, M8, M9, M13, M14, M18-M20, M22, M24, M26-M30 (DOM), M40-M43, M45, M51, M52, M58, M59.
- F10: the view carries the profile-wide readable note count; `capHit` follows the writers' order (text length, then profile note count, then bytes); a length hit maps to `noteTooLong`. T-2d fixture splits 500 notes across two assistants; mutant: counts only this assistant.
- F11: the held UI work re-reads S5/T-2e/slot table against the manager (`ManagerScreen`, `ManagerAssistantDetail`) and the `hotkey.ts` Escape path.
- F12: MC entry in `Agents/mc/b1ce.md`.
- Advisory taken: A1 source guard (no `.svelte` under `src/lib/Utility/memory/` imports `request*`, `enableAssistantMemory`, `deleteNote`, `clearAssistantNotes`, `changeLegacyChoice`, `setRecallCount` directly); A2 key names are an exported TS union; A4 pending request in `$state.raw`; A5 `changeAnswer` reads the stored answer first (absent/unreadable/inert return their key, no dialog); A6 `(set flag, container)` -> `refusal.assistantNewer`. A3: busy state lives in the `.svelte.ts` registry as `$state` so the UI can read it.
