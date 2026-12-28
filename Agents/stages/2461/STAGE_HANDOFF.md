# Stage handoff: #2461, schedules change characters and settings

Date 2026-12-28. Sizing (`SIZING.md`, `check1.md`) is done; where the plans below differ from it, the plans win. Rulings: MC-17390 to MC-17392, MC-17395, MC-17470 to MC-17473 (`Agents/mc/irisauto.md`).

Path keys: S = `src/ts/process/utility/schedules`, I = `src/ts/iris`, U = `src/ts/process/utility/conversations`.

| Part | State |
|---|---|
| 1. Undo on applied persona, settings and preset cards | built, PR #3126 |
| 2. The switch on a schedule, desktop | plan accepted at Gate 1, not built |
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

## Part 2: what to do next

Start from a main that has PR #3126. Build `PLAN-schedule.md` in its stages; `CHECKLIST-schedule.md` wins over it. S/scheduledRun.ts needs one added line; compare its place again, because #3123 and #3124 changed the file. Gate 2 by `opus-reviewer`: commit order, the permission gate of unattended runs, the delete stamp.

## Facts from tracing that the sizing left open

- **Two pages, the sync folder:** an applied card is an ordinary edit. On the Node server, a record changed on both sides is asked about; the sync folder asks for the whole store. The desktop app has one window.
- **0.1.3** keeps the cards of a reply and members it doesn't know. 0.1.4 to 0.1.6 keep them, too. Read in the code, not run.
- **Presets** had Undo only in memory, not in the browser's store as the sizing said.

## Not tested

Part 1 in the running app, on a phone, with a screen reader, or with its data opened in an older version.
