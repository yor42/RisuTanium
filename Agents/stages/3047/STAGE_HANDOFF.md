# Stage handoff #3047: desktop schedules may start local MCP programs (stage D of #2603)

PR 3106, branch `claude/schedprog`. Plan: `DESIGN.md` (r2), `CHECKLIST.md` wins over it. Reviews: `g1-r1.md`, `g1-r2.md`, `g2-r1.md` (c9a964fd3). After Gate 2: one comment, one test case (1dac070f8) and a pinned line in `gateBypassInventory.test.ts` (1b5366667). Windows rows: `WINDOWS-ROWS.md`. Rulings: MC-17054, MC-17330 to MC-17334 (`Agents/mc/schedprog.md`).

Path keys: S = `src/ts/process/utility/schedules`, M = `src/ts/process/mcp`.

## Decisions in the code

- **One list of servers per run.** S/runServices.ts holds online servers and programs. A program has a small stand-in for the HTTP transport; its `close` kills the process tree. Every end of a run goes through `drop`.
- **The permission** is the same saved `auth.services: [{id, hash}]`. There is no new saved member. The hash covers command, arguments, plain environment, secret names and the revision of secret values.
- **Last check.** `beforeCreate` reads the permission and the record again, with no await between that and `Command.create`.
- **Never a question.** In M/mcp.ts the branch for unattended runs comes before the one for workspace programs. Schedules do not use the loose server list of #3099.
- **Input pipe (Windows, 4 KiB).** A write that does not fit blocks the app. A start writes at most 30 pings, chats included (`START_PINGS_MAX` in M/stdioSpawn.ts). A run writes more than 4,000 bytes only after the program answered a ping (`countProgramWrites`).
- **No time limit for one call (MC-17333).** The run's minutes and Stop end a hanging call.

## For the next stages

- **#3058, L43 (no maximum for minutes):** with minutes set to "no limit", a program that hangs in a call ends only by Stop or Quit. Decide there whether that needs a word on the card.
- **#3058, L50 (local programs on a server):** the run side refuses programs off the desktop at one point, `stdioSpawnRefusal()` in `connectAll`. The Node server has its own program host (M/nodePrograms.ts), which `loadShell` can pass in. The card shows the block only for `hostKind === 'desktop'`.
- **#2679, sub-tasks:** sub-tasks of a run have no servers today, and the size rule of the input pipe relies on calls going one after the other. If sub-tasks may use servers in parallel, two small calls could meet in the pipe: put a queue per program first.

## Tests

S/tests/runServicesRig.ts has the fake shell and `addStdio`. New files: `runServicesPrograms`, `desktopPausePrograms`, `stdioSpawnPings`, `scheduleRunCardPrograms`.

## Known limits

They are in the PR body and in `DESIGN.md`, "Risks and trade-offs".

## Leftovers

- The note of the switch "External services" could say "online MCP servers" now that programs have their own list (Gate 2, optional, 8 strings).
- Chats have no ping before a large call. A program that has stopped reading can still freeze the window there, as before.

## Release note, proposed

Schedules in the desktop app can now start local MCP programs that you tick on the schedule's card. A program that doesn't respond while it starts no longer freezes the app.
