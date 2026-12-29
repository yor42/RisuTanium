# Stage handoff: #2461, schedules change characters and settings

Date 2026-12-29. Sizing (`SIZING.md`, `check1.md`) is done; where the plans below differ from it, the plans win. Rulings: MC-17390 to MC-17392, MC-17395, MC-17470 to MC-17473 (Agents/Maintainer-Context.md) and MC-17530 (Agents/Maintainer-Context.md), MC-17580 and MC-17581 (`Agents/mc/irissrv.md`).

Path keys: S = `src/ts/process/utility/schedules`, I = `src/ts/iris`, U = `src/ts/process/utility/conversations`, T = `src/ts/studio`.

| Part | State |
|---|---|
| 1. Undo on applied persona, settings and preset cards | merged, PR #3126 |
| 2. The switch on a schedule, desktop | merged, PR #3129 |
| 3. Paused runs keep and apply their cards, desktop (MC-17472, MC-17530) | merged, PR #3136 |
| 4. Server: applied when a page fetches the reply (MC-17392, MC-17580, MC-17581) | built, PR #3138 |
| 5. Suggestions of paused runs on a server | open, see the end of part 4 |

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
- **Off means nothing is offered.** The loop gets app data only when the switch is on, the assistant may read app data, and, until part 4, the run wasn't in a server folder. `advertisedForAppData.test.ts` is a closed list of the files that may carry the switch; extend it on purpose.
- **Permission** is read again before every call and once more in the write step.
- **Applying** happens after the reply is saved: `applyRunCards` (S/runCardApply.ts), started by `pageReport` in S/scheduledRunBoot.ts, which doesn't wait for it. Each card's change and its "applied" mark go into one save (`writeInOneSave`, I/irisCardApply.ts).
- **Cards that stay** get `left`, a reason; `full` marks a reply that reached the suggestion limit; `stamp` tells whether a character is still the one the delete was suggested for (I/irisDeleteStamp.ts). All are optional members of the saved turn.
- **Closed characters** are written through T/edit/characterWriteGrant.ts and closed again.
- **Choices the plan didn't settle:** suggestion limits count only the cards of the same reply. While a popup editor is open, edits stay cards, and so does a delete of the open character.

## Part 3: decisions in the code

Plan: `PLAN-pause.md`; `CHECKLIST-pause.md` wins over it. Reviews: `g1-pause.md`, `g2-pause.md`. Running app: `WINDOWS-ROWS-pause.md`.

- **The entry** of a waiting call has the optional member `cards`: `{readsEpoch, member}`, where `member` is what `irisCardsMember` returns (S/pausedCall.ts). At most 512 KiB. The sink of a run that can pause refuses more, so nothing has to be dropped later. An entry over 1 MiB could never be read or removed again.
- **Every part suggests.** The sink starts from the earlier cards (`earlier`), so numbers and limits cover the whole run. A suggestion equal to one of an earlier part isn't stored again, and the continuation note names the earlier ones.
- **The landing** (S/pauseLanding.ts) puts the cards on the turn `<key>/a`. A later part hands its cards over as the last argument of `finish`; without it, the entry's cards count.
- **Only a landing with a reply applies**, once, after its first covered save, through `holdRunCards` and `applyRunCards`. None of its facts depends on the run's own loop, so a restart before the answer changes nothing. Any other ending leaves the cards (MC-17530).
- **One epoch per run**, the one of the first suggestions: turning "Read app data" off and on again leaves the cards.
- **Older versions:** v0.1.4 to v0.1.6 don't contain the code of the desktop's pause file, so they neither read nor write it.

## Part 4: decisions in the code

Plan: `PLAN-server.md`; `CHECKLIST-server.md` wins over it. Reviews: `g1-server.md`, `g1-server-r2.md`, `g2-server.md`. Running app: `ROWS-server.md`. N = `server/node`.

- **The hidden browser changes nothing.** After the reply it posts the run's cards as an outbox record of their own (S/cardsRecord.ts, kind `cards`, attempt 11). Cards the server doesn't take are lost; the reply is safe.
- **Which page applies:** the one that holds the server's *take* of the record (`POST /api/schedule/outbox/:key/take`, N/scheduleOutbox.cjs). It is in memory and lasts 60 s; the page stops itself 45 s after it last sent a request for it. The page proves its tree current after it got the take.
- **The import** (S/cardsIntake.ts) stores the cards in the reply turn (`storeRunCards`) and applies them with `applyRunCards`. The record stays until a save that covers every change is confirmed. A page that couldn't finish is followed by a later pass: every 15 s while the page is visible, with the usual triggers, or on the next visit.
- **Newest wins (MC-17580):** `overtakenCards` (S/cardsOrder.ts) leaves an older card, reason `overtaken`, when a later waiting card that will really be tried sets one of the same single values. Lists, scripts, create and delete are not compared. I/irisCardLive.ts reads such a card against the text that is there now, so Apply keeps working.
- **"Could not ask" is not "off":** `halt` in `RunCardFacts` (S/runCardApply.ts) ends the run's cards and writes nothing. The desktop doesn't set it.
- **Plain http (MC-17581):** `unattendedMayWrite` (I/irisApply.ts) lets a run's change through when the history can't be stored only because the page has no Web Locks.

**What is left of #2461, part 5:** a run on a server that suggests changes and then stops to ask loses its suggestions, and the part that goes on gets no suggestion tools (`suggests` in S/unattendedRun.ts requires `!serverFolder`). To build it, the server's waiting entry and landing need the member `cards`, which the desktop has since part 3; the server's `finish` ignores its fifth argument today. The landing could then post the same `cards` record. `cardAppDataPauseNoteServer` says that these changes are not made and goes away with it.

## Facts from tracing that the sizing left open

- **Two pages, the sync folder:** an applied card is an ordinary edit. On the Node server, a record changed on both sides is asked about; the sync folder asks for the whole store. The desktop app has one window.
- **0.1.3** keeps the cards of a reply and members it doesn't know. 0.1.4 to 0.1.6 keep them, too. Read in the code, not run.
- **Presets** had Undo only in memory, not in the browser's store as the sizing said.

## Not tested

A phone, a screen reader, opening the data in an older version, and what `WINDOWS-ROWS.md`, `WINDOWS-ROWS-pause.md` and `ROWS-server.md` list as not covered. For part 4 the server and import code of 0.1.6 and of main at 3c4f690bd was run against the new record; the app itself was not opened in an older version.
