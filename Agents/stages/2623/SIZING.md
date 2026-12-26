# #2623 sizing: stdio MCP servers as processes of the Node server

Session nodestdio, 2026-12-26, base `origin/main` 66426b22a. Tier 2 (security enforcement: starting programs on a machine others may reach). Evidence is a source read of that commit plus one local probe; the designer and Gate 1 re-check what they rely on.

## What the desktop does today

| Topic | Today | Source |
|---|---|---|
| Who may start | Desktop app only; Node pages skip stdio references silently and hide them in the library | `stdioSpawn.ts` `stdioSpawnRefusal`; `runServerTools.ts` `listInto`; `mcpServerRows.ts` `libraryOnNodePage` |
| Which programs | Only `node`, `npm`, `docker`, `uvx`, `npx` (`npx.cmd` on Windows), any arguments | `src-tauri/capabilities/desktop.json`, `desktop-npx-*.json` |
| Start | No shell, arguments as a list, through `Command.create` of the shell plugin | `stdioSpawn.ts` `spawnStdioClient` |
| Environment | The program inherits the app's whole environment, plus the record's entries (`envs` when an env is given) | tauri-plugin-shell 2.6.0 `commands.rs:157` |
| Consent | Per workspace and per spawn hash (definition plus secret values): Once, This session, Remember, Decline. The prompt shows the command, every argument, plain environment values, and secret entries by name only | `stdioApproval.ts` `admitWorkspaceStdio`; `stdioSpec.ts` |
| Where the yes is kept | `consent/mcp-stdio-approvals.json` in the byte store; cleared and sealed by `.bin` and `.rtb` restores | `stdioApproval.ts`; `deviceConsentClear.ts`; `rtbBootRestore.ts`; `rtbRestoreInstall.ts` |
| Life | One process per workspace and definition; 20 s start bound; ends after 30 min idle, on edit, disable, restore, exit | `workspaceStdio.ts` |
| Output limits | None on the line or the message size. Stdout and sent messages go to the console | `stdioSpawn.ts` |

## What can be reused

- `spawnStdioClient` takes the shell as an injected part (`loadShell`, type `ShellModule`). A Node adapter with the same small surface (`Command.create`, `stdout.on('data')`, `on('close')`, `spawn()`, `write`, `kill`) keeps `workspaceStdio.ts` (start, join, idle, stop, seal) and the consent prompt as they are.
- Server: `authBeforeBody(checkViewerKey)` admits a signed-in page and refuses the schedule runner's key; `/api/caps` tells the page what the server can do; `createKillTree` in `scheduleRunner.cjs` is a tested process-tree kill for Windows and POSIX; the proxy-stream WebSocket shows a ticketed stream; `mcpTokens.cjs` is the pattern for a server-owned `save/__*.json` file no storage route can read or write.

## What the server needs

1. A module that starts, feeds, reads and ends processes: opt-in checked before anything else, no shell, bounded count, line, queue and message sizes, stderr never forwarded or logged as text, tree kill, end on server exit and when no page follows it.
2. A server-owned record of the yes. The page's approvals file is written through the ordinary storage route and holds only hashes, so the server cannot enforce it as it is.
3. Routes for approve, start, send, follow, stop, and a clear that restores call; a capability flag.
4. On the page: the Node adapter, the listing branch, the library, sheet, editor and workspace UI shown again when the capability is on, and the restore clears.
5. `readme.md`, 8 locales, tests with a real synthetic stdio server.

## Constraints found

- **Windows:** Node refuses `npx.cmd` without a shell (`EINVAL`) and does not find `npx` (`ENOENT`); probe on Node v26.13.0. The built-in Filesystem starter uses `npx`. `npx` and `npm` therefore have to be started as `node <npx-cli.js>` on Windows.
- **Docker image:** `node:24-slim` has node, npm and npx, but no docker or uvx.
- **Same user:** a started program runs with the server's rights and can read `save/`, including the saved keys. An environment allow list keeps the server's `RISU_*` keys out of the program's environment, but does not sandbox it.
- **What the server's yes proves:** a signed-in page both shows the prompt and reports the answer. The server can enforce that a yes for exactly this command exists; it cannot prove that a person gave it. The operator's opt-in is the boundary against a page that misbehaves.
- Scheduled runs already answer `program` for stdio picks (`runServices.ts` `recordReason`) and stay that way.
- No change to the database or `.bin` is needed.

## Size

About 500 lines on the server, 350 to 450 on the page and in the UI, and 1500 or more in tests. Comparable: #2824 (PR #3014), 3,500 lines added including tests, one PR. **One PR**, built in two steps on one branch: server first, then the page.

## Overlaps

`notices` (#2667 batch) may edit `server/node/readme.md`; `pauseb2` (#2601) edits the locale files and schedule files, which this ticket does not touch.

## Product questions

Asked together before the plan: how the opt-in is turned on, the per-server yes, processes without an open page, and which programs may start.
