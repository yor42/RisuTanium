# #1278 STAGE_HANDOFF

- Tier 1 (contained UI/logic, no persisted change). Branch claude/fix-1278.
- Decision: MC-8190 (confirm on close, not keep-across-reopen).
- Change: `requestCloseIris()` in `src/ts/iris/irisSession.svelte.ts` asks (`closeDiscardConfirm` / `assistantCloseDiscardConfirm` by persona) when a card is pending or applying; Close buttons (IrisSheet, IrisModal), Escape and Back use it. `irisCloseAsking()` lets the Back handler count the open confirm as handled. Two new en keys with 7 locales.
- Tests: `irisSession.svelte.test.ts` T-C1..T-C4.
- Device rows owed: Note 9, open Iris, get a pending card, tap Close and system Back: confirm shows, cancel keeps the card, confirm closes.
