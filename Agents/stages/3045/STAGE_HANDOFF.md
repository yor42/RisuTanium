# Stage handoff #3045: the desktop app runs schedules that use tools (stage A of #2603)

PR 3079, branch `claude/desktoolsa`. Plan: `PLAN.md`. Reviews: `GATE2.md` (826160fab), `GATE2B.md` (db96ff8a8). Windows rows: `WINDOWS-ROWS.md`. Process: MC-17180.

Path key: S = `src/ts/process/utility/schedules`.

## Decisions in the code

- **The seams of the runner mean one thing each.** `loopFor` is the right to use tools. `nodeRunner` is delivery to the outbox and pause. `pageReport` is what the desktop page is told about a run. Only the desktop branch of `bootPage` (S/scheduledRunBoot.ts) sets `loopFor` and `pageReport`; `continueBoot` and Android never do.
- **One decision per tool call.** The desktop uses the same `unattendedLoopFor`, gate and service decision as the server's runner page. Nothing decides a second time.
- **Servers on the desktop.** A private address needs the app-wide switch or that server's own permission, read for every request. An http host name needs its own permission, read when the server is connected. A run never asks.
- **What a reply stores.** `external`, `steps` and `stepsOmitted`, the members an imported server reply already has. `fitExternalMember` (S/schedExternal.ts) keeps the member inside the reader's limits.
- **Notices.** `warning` toasts have no timer, so they are still there when the window comes back from the tray. A failed tools run on the desktop is a `warning`; tool-free runs keep `info`.
- **Plugin models** get no tool loop and open no server; the ticked servers read "not tried".
- `scheduleHostKind()` (S/scheduleToolHost.ts) answers `node`, `desktop` or null and chooses the words of the card.

## For the next stages

- **#3046, pause:** `pauseAvailable` answers false on the desktop, and a stored `pause` acts as `deny`. Pause hangs on `nodeRunner`, so it needs a seam of its own, as `loopFor` got one. `cardPauseUnavailable` then goes.
- **#3047, local programs:** ticked servers are `http` records only (`ScheduleRunServices.svelte`, S/runServices.ts, reason `program`).
- **#2679, files:** `fileOperationsAvailable` answers false on the desktop, and the card saves `files: false`. With files the assistant's folder permissions count again, so `cardToolsNoteDesktop` must name them.
- **#3058, limits (MC-17084, MC-17085):** this PR adds no new maximum for a run. The rounds and tokens of a desktop tools run come from the shared unattended loop.

## Known limits

- Notices live in memory. After the app closes, the reply, the reason in Settings and the approval log remain.
- After a crash only calls to servers can be named; built-in tools and sub-tasks are not in the approval log.
- A tools schedule turned on by an older desktop build has no tool permission stored, so it runs without tools until the card is opened and saved. The server's runner treats it the same way.
- A failed run with ticked servers can show two staying notices, three if a step was refused as well.
