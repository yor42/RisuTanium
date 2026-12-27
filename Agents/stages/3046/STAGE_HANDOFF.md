# Stage handoff #3046: a desktop schedule can pause at a file change and ask (stage C of #2603)

PR 3094, branch `claude/schedpause`. Plan: `DESIGN.md` (r3), `CHECKLIST.md` wins over it. Reviews: `g1-r1.md`, `g1-r2.md`, `g2-r1.md` (020e0498b), `g2-r2.md` (the fixes after it). Windows rows: `WINDOWS-ROWS.md`. Rulings: MC-17055, MC-17084, MC-17085.

Path key: S = `src/ts/process/utility/schedules`.

## Decisions in the code

- **One runner, two stores.** The desktop hands the runner its own seam, `ScheduledRunSeams.pagePause` (S/desktopPauses.ts). The runner uses `pagePause ?? nodeRunner`. Android and the Node page never set `pagePause`. S/toolPauses.ts answers with the bodies and status codes of the server's `schedulePauses.cjs`, so the question window and the resume are one implementation.
- **The file.** `consent/tool-pauses.json` in the app's store (S/toolPausesFile.ts), `{v:1, items}`. Never in the database, a `.bin` or a `.rtb`. A file or entry this build can't read is kept and never written over. A restore turns every readable entry into `{state:'dropped', id}`, and the next start says so.
- **Order.** The claim is on disk before the change is made. An entry leaves the file only after a save that covers the landed reply.
- **The conversation (MC-14709).** A paused run's own message is taken out again. Message and reply land together at the end (S/pauseLanding.ts, `withdrawScheduledTurn`). The turn ids come from the run, so a second landing adds nothing.
- **What an approval holds for.** `desktopPauseBinding` hashes the assistant's remembered folders, and the entry keeps the key of the folder it asked about. The key is compared again right before the change, so a folder that took the name is never changed.
- **Start.** `startDesktopPauseWatch` runs before the first pass and loads the watcher only when a call waits.
- **Boundaries.** Nothing pauses while auto-approve is on (MC-17071, MC-17072).

## For the next stages

- **#3047, local programs:** a run never asks to start a program, so the pause needs nothing for it. A program's calls must not reach the pause: only `folder-write` pauses, and the entry has no field for a program. When a run goes on after an answer, its tools are built again: a program ticked on the card must be opened again there and checked again against its stored permission, as the folders are. An "Allow once" binds folders only. If a change to a program's permission should void a waiting approval, add it to `desktopPauseBinding`.
- **#3058, deletes (L50):** the question window is fixed to `folder-write` (`buildView` in S/pauseAnswer.ts), and "Always" covers changes only. If deletes may pause, widen the class there, in what the run stores, and in the server's `schedulePauses.cjs`. The Undo sentence needs its own wording. Without that work a delete is refused, not asked.
- **#3058, limits:** the pause's limits are in `LIMITS` in S/toolPauses.ts: 8 waiting, 1 hour to 7 days; 3 questions a run is `RUN_ASKED_MAX` in S/pausedCall.ts. The server holds the same numbers in its own file. Change both.
- **#2461, #2458, #2715:** they share S/scheduledRun.ts. A model or character path that ends a run must go through the same end, so that the paused run's message is taken back or landed.

## Tests

`S/tests/desktopPauseRig.ts` is the shared rig (real store format, fake model and folder). The other files are named `desktopPause*`, `toolPauses*` and `withdrawScheduledTurn`.

## Known limits

They are in the PR body and in `DESIGN.md`, "Known limitations".

## Release note, proposed

Schedules in the desktop app can now stop at a file change, ask you and go on after your answer. Choose this on the schedule under what happens when something isn't allowed.
