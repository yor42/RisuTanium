# #2623 stage handoff

Date: 2026-12-26. Branch `claude/nodestdio`, PR #3030 (`Closes #2623`). Reviewed commit: 2eca2136c. After it came the two Gate 2 corrections (readme, `live.md`), one test row, this folder and a merge of main.

- **Done:** with `RISU_MCP_PROGRAMS=1`, signed-in pages of the Node server can use stdio MCP servers. The server starts the program and talks to it. Servers of the Utility library and programs named by modules both work. Off by default.
- **Decisions:** MC-16890 to MC-16896 in `Agents/mc/nodestdio.md`.
- **Gates:** Gate 1 round 1 and Gate 2 round 1 both ended `[EDITORIAL]` (`g1-r1.md`, `g2-r1.md`). `PLAN.md` is the accepted plan; `G1-DISPOSITIONS.md` holds the corrections that win over it.

## Architecture
- `server/node/mcpPrograms.cjs` owns the programs, the yes and all limits. Nine POST routes under `/api/mcp-programs/` sit behind the sign-in check that refuses the schedule runner's key. `mcpProgramLaunch.cjs` finds the program and builds its environment.
- A yes belongs to an owner (`ws:<workspace id>` or `mod:<module id>`) and to the hash of command, arguments and environment. Remembered ones are in `save/__mcp-programs.json`; a restore clears all of them and ends the programs.
- `src/ts/process/mcp/nodePrograms.ts` gives `spawnStdioClient` a shell whose child is a program on the server. It holds a poll only while an answer is awaited and sends a beat every 30 s otherwise. The desktop path does not use it.
- `/api/caps` has `mcpPrograms` (1 or 0). A missing field means an older server and is read as "absent".

## Gate 2 dispositions
| Item | Disposition |
|---|---|
| F1 false sentence in `live.md`, leftover test process | corrected; process stopped |
| F2 readme on where `node` comes from | corrected against `resolveLaunch` |
| advisory: repeated answer without a test | row added in `nodePrograms.test.ts`; it fails without the check |
| advisory: Vietnamese "running" instead of "hosting" | dropped: the next sentence names the server, so the meaning is kept |

## Tests
- CI runs everything on Linux, with the real server and a synthetic program; see the PR for the final commit. The same files ran on Windows. Every planned mutant fails a test; Gate 2 rebuilt 18 of its own.
- Browser on the PC: `live.md`, 10 of 10 rows.
- Not tested: a package download from the public registry through the app, a real `uvx` or `docker` program, a phone browser, a Utility workspace's program in the browser (vitest with the real server only).

## Open
Nothing filed. The known limitations are in the PR body and in the readme, "MCP programs".

## Next
No next stage. Scheduled runs start no programs (MC-14241): a later ticket would need a way to ask, and an own rule in `checkViewerKey`'s place on these routes.
