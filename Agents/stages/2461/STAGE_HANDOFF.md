# Stage handoff: #2461, schedules change characters and settings

Date 2026-12-29. Sizing (`SIZING.md`, `check1.md`) is done; where the plans below differ from it, the plans win. Rulings: MC-17390 to MC-17392, MC-17395, MC-17470 to MC-17473 (`Agents/mc/irisauto.md`).

Path keys: S = `src/ts/process/utility/schedules`, I = `src/ts/iris`, U = `src/ts/process/utility/conversations`, T = `src/ts/studio`.

| Part | State |
|---|---|
| 1. Undo on applied persona, settings and preset cards | merged, PR #3126 |
| 2. The switch on a schedule, desktop | built, PR #3129 |
| 3. Paused runs keep and apply their cards (MC-17472) | sketch in `PLAN-schedule.md` |
| 4. Server: applied when a page fetches the reply (MC-17392) | not planned |

## Part 1: decisions in the code

Plan: `PLAN-undo.md`; `CHECKLIST-undo.md` wins over it. Reviews: `g1-undo.md`, `g2-undo.md`.

- **The old value** is the member `undo` of a decided card with outcome `applied` (I/irisUndoRecord.ts). `kept: false` means that it didn't fit. `state` stays `applied`, because older versions know only a closed set.
- **No "undone" mark.** `undoStateOf` (I/irisUndoState.ts) compares the live values with the stored ones each time. Undo writes only the values, never the chat.
- **Reading back** goes through `readUndo`, which allows only what the same card's tool can change. A new settings key, persona or preset field must be known there, else its card has no Undo.
- **Room:** `irisOutcomeFits` (U/conversationStore.ts). No turn may pass `turnBudget`: one unit that is too large would stop saving.
- **For part 2:** `requireUndo` in the deps of `applyHybridCard` answers `no-undo-room` before anything is changed, and the card stays pending.
- `irisCardNote` reaches Studio code through `irisUndoState`, so it is loaded only when needed. `irisUndoState` must not import `irisSettingsProposal`.

## Part 2: decisions in the code

Plan: `PLAN-schedule.md`; `CHECKLIST-schedule.md` wins over it. Reviews: `g1-schedule.md`, `g1-schedule-r2.md`, `g2-schedule.md`, `g2-schedule-fix.md`. Running app: `WINDOWS-ROWS.md`.

- **The switch** is `auth.appData?: true` in the schedule's state file on this device (S/scheduleState.ts). Only the user's own save sets it, and a restore clears it. It is not part of the arm hash.
- **Off means nothing is offered.** The loop gets app data only when the switch is on, the assistant may read app data, and the run isn't in a server folder. `advertisedForAppData.test.ts` is a closed list of the files that may carry the switch; extend it on purpose.
- **Permission** is read again before every call and once more in the write step.
- **Applying** happens after the reply is saved: `applyRunCards` (S/runCardApply.ts), started by `pageReport` in S/scheduledRunBoot.ts, which doesn't wait for it. Each card's change and its "applied" mark go into one save (`writeInOneSave`, I/irisCardApply.ts).
- **Cards that stay** get `left`, a reason; `full` marks a reply that reached the suggestion limit; `stamp` tells whether a character is still the one the delete was suggested for (I/irisDeleteStamp.ts). All are optional members of the saved turn.
- **Closed characters** are written through T/edit/characterWriteGrant.ts and closed again.
- **Choices the plan didn't settle:** suggestion limits count only the cards of the same reply. While a popup editor is open, edits stay cards, and so does a delete of the open character.

## Part 3: what to do next (paused runs, MC-17472)

Start from a main that has PR #3129. The sketch is "PR 3 sketch" in `PLAN-schedule.md`; it still needs a plan and Gate 1, because it adds a member to the pause entry.

1. Today the first part of a run that pauses loses its suggestions, and a run that goes on after a question changes nothing. `cardAppDataPauseNote` tells the user so; remove it in all 8 languages.
2. Keep the cards in the pause entry, seed the next part's sink with them, and call the same `applyRunCards` when the reply lands.
3. After a restart, rebuild the held facts from the entry and read the switch again.
4. Open for the maintainer: should the suggestions stay visible when the question is denied or expires?

## Part 4: what to do next (server, MC-17392)

Not planned. The server doesn't run the app-data tools, and the loop keeps the switch off for server folders. The sizing for a page that applies on fetching the reply is in `SIZING.md`. Settle first which page applies when two are open.

## Facts from tracing that the sizing left open

- **Two pages, the sync folder:** an applied card is an ordinary edit. On the Node server, a record changed on both sides is asked about; the sync folder asks for the whole store. The desktop app has one window.
- **0.1.3** keeps the cards of a reply and members it doesn't know. 0.1.4 to 0.1.6 keep them, too. Read in the code, not run.
- **Presets** had Undo only in memory, not in the browser's store as the sizing said.

## Not tested

A phone, a screen reader, opening the data in an older version, and what `WINDOWS-ROWS.md` lists as not covered.
