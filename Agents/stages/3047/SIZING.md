# #3047 sizing: a desktop schedule starts local MCP programs ticked on its card

Date 2026-12-28, source 130b328ca. Written by the ticket session from the code named here. Tier 2 (a new kind of saved permission, and the unattended gate changes). S = `src/ts/process/utility/schedules`, M = `src/ts/process/mcp`.

## Settled

MC-17054 (off by default; the card shows the exact command; the tick is the permission for this schedule only), MC-14241 (execution is its own opt-in), MC-16192 (left out and reported), MC-17330 (environment as in chats), MC-17331 (the file warning counts programs), MC-17084 (no new maximum for a run). Node and Android are unchanged. A run never asks to start a program.

## How it works today

- The tick of an online server is `auth.services`, a list of `{ id, hash }` in the schedule's arm (S/scheduleState.ts), in `consent/schedule-state.json`. `hash` is `defHash` of the library record: for a stdio record it covers the command, the arguments in order, the plain environment entries, the names of the secret ones, and `rev`. Typing a secret value moves `rev` too (M/library/mcpServerModel.svelte.ts), so a new secret also needs a new tick.
- A restore empties `arms`. The file is never in the database, a `.bin` or a `.rtb`. Only the card's save writes an arm's `auth`.
- S/runServices.ts holds the ticked servers of one run. `recordReason` answers `program` for a stdio record. Each arm read goes to `sync`, which drops a server that is no longer ticked. `ready` checks the live record's hash again before each call.
- A stdio address is stopped in four places: `rowsOf` builds `kind: 'http'` addresses only; `advertisedFor` filters `services` to http; `unattendedGate` (M/unattended.ts) answers `class`; `callWorkspaceServer` (M/mcp.ts) sends stdio to `workspaceStdio` before it looks at `unattended`.
- `letThrough` in S/scheduleToolReport.ts reads only `wsmcp:http/` rows of the approval log, so a program called before a crash would not be named.
- The card lists http records only (`ScheduleRunServices.svelte`).

## Smallest coherent correction

- **Storage:** the same `auth.services` list. A pick's hash already fixes the kind, because `defHash` covers it. No new member and no new file shape.
- **Start:** S/runServices.ts starts a run-owned program with `spawnStdioClient` (M/stdioSpawn.ts), not through the shared map of M/workspaceStdio.ts, which belongs to workspaces, has a 30 minute idle life and can ask. `programListed` and the secret values are checked as in a chat. The hash and the arm are read again right before `Command.create`.
- **End:** the client dies with the run's signal and with `close()`, which every end of a run already calls. `processGroup: true` (plugin-shell 2.6.0, both sides) makes the kill take the whole tree, so `npx.cmd` leaves no `node`. The plugin kills its children at `RunEvent::Exit`. For schedules only; chats keep their start options.
- **Gate:** a stdio address passes only when a pick of the fresh arm read names its id and hash, on a desktop run.
- **After a pause:** the part that goes on builds its loop, and with it its services, again (S/scheduledRun.ts), so the program is checked and started again there.
- **Card:** its own switch "Local programs" with its own warning and list (MC-14241), each row with the exact command, arguments and environment entries (`programDetailLines`), secret values never shown.

## Points for the plan

1. Host: a Node page or Android must never reach the start, also with an arm that holds a stdio pick. There it stays `program`.
2. `transport` is not null for an http server that is open; a program has none. `ready`, `call`, `drop` and the reasons after a call use it.
3. A program that exits during the run: reported, not started again.
4. Reasons: `EXTERNAL_WHY` is stored in chats. A new word reads as "could not be used" in older versions (`readServerRow` accepts any short word), so a new one is possible where needed, for example for a program that is not on the list.
5. The text of `program` says that scheduled runs can't use local programs. It must stay true for Node.
6. `bytes` counts request bodies; a program needs the same count or none.
7. `stdioSpawn.ts` logs each message to the console; a scheduled run's log lines carry no arguments elsewhere.
8. An app crash (not a quit): the job object does not end with its handle, so a program can stay. It normally ends when its input closes. Known limit unless the plan finds a cheap answer.
9. A page reload during a run (a restore reloads).

## Older versions

Corrected by the plan (`DESIGN.md`, Data): 0.1.3 has no schedules. 0.1.4 to 0.1.6 on the desktop skip a schedule with tools as a whole, and saving its card there removes all ticks. On a Node server they leave a stdio pick out and report `program`, but no Node card can write one.

## Size

| Part | Lines |
|---|---|
| S/runServices.ts: start, call, end, reasons | 130 to 200 |
| Gate, `advertisedFor`, `mcp.ts`, spawn option, log report | 25 to 50 |
| Card and list, words in 8 languages | 150 to 250 |
| Total | 300 to 500 |

One PR, under the limit of 1400.
