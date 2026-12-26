STATUS: PLAN READY

# #2623 plan r2: stdio MCP servers as processes of the Node server

Base 66426b22a, worktree `C:/Projects/RisuTanium/.claude/worktrees/nodestdio` (read only here). Tier 2. Designer: nodestdio-design2. This file replaces r1 completely.

## Summary

- One new server module owns the programs: it checks `RISU_MCP_PROGRAMS=1`, keeps the remembered yes in `save/__mcp-programs.json`, starts programs without a shell and ends them.
- It knows an **owner** (`ws:<workspace id>` or `mod:<module id>`), not only a workspace. Library servers and module programs therefore use the same routes, grants, limits and process end.
- Pages are followers over plain signed-in requests, with a long poll only while an answer is awaited. No WebSocket, no ticket.
- The page keeps `spawnStdioClient`, `workspaceStdio.ts`, `mcp.ts` and the consent prompt. On a Node page only the place of the yes and the injected shell change, plus one short module branch in `mcp.ts`.
- Module programs need no paired runner. The runner's key gets 403 on every route, for both kinds.
- Docker: one cache volume in the runner file, the variable passed through both compose files, no `init`.
- One PR, four steps. No open product question.

## Requirements and scope

In (`Kind: product ruling`, MC-16890 to MC-16896; they build what the scope cut MC-14767 deferred):
- Utility and Hybrid runs on attended Node pages use the stdio servers of the library.
- Modules that name a program (`stdio:` URLs) work on attended Node pages wherever the desktop uses them.

Out:
- Scheduled runs and the schedule runner's page, for both kinds.
- Sandboxing, `${NAME}` substitution in a program's environment, the Utility gate (paired runner), any change to `schedules/**`, `scheduleOutbox.cjs`, `schedulePauses.cjs` or `src-tauri`.

| Rule | Enforcing step on the server | Test |
|---|---|---|
| S1 off by default | `start()` returns `off` before it reads the request; it is the only caller of `spawn` | P1, L2, L8 |
| S2 signed-in pages only | `authBeforeBody(checkViewerKey)` on every route | L3 |
| S3 no start without a yes on this server | `start()` hashes what it is about to run and looks for a grant of that hash for one of the named owners; `restoreClear()` drops all grants and ends all programs | P2 to P5, P18, L4, L8, C1 |
| S4 no shell, five names | `resolveLaunch()` maps an exact name to a file; `spawn` gets a file, a list and `shell: false` | P6 to P8 |
| S5 secrets | `childEnv()` allow list; answers and log lines are built from fixed codes only | P9, P10 |
| S6 life and bounds | `sweep()`, `stopTree()`, the `exit` hook, the line and queue limits | P11 to P16, L1, L5, L7 |
| S7 compatibility | new file outside the key names; capability read by value | C2 to C5, N6 |

### Product restrictions

| Restriction | Authority | Protects against | Normal use affected | Least restrictive alternative and MC-8040 check |
|---|---|---|---|---|
| Off until the server's owner sets the variable | MC-16890 | a signed-in device or page getting the server's rights | the owner sets it once | ruled |
| A yes per owner and program | MC-16891, MC-16895 | an imported record or a shared card's module that runs by itself | one prompt | ruled |
| A restore also clears the yes of modules | MC-16891 ("restoring a backup clears it"), MC-16895 | a restored module that runs under a yes given to the replaced profile | one prompt per module program after a restore | ruled; the desktop keeps module rows and stays as it is |
| Five programs | MC-16893 | - | other launchers do not run; same as desktop | ruled |
| Basic environment only | MC-16896 | server secrets reaching a program | see "Environment" | ruled; any variable can be added to the entry |
| Runner key refused | MC-14241; brief: attended only | an unattended start with nobody to ask | none, scheduled runs have no programs today | a later ticket can add a class of its own |
| At most 16 programs | design choice | a small host running out of memory | the 17th ends the one unused longest, which starts again at its next use. A refusal comes only when all 16 are answering a call | ending an idle program instead of refusing is the weaker restriction |
| One output line at most 16 MiB, 32 MiB of unread answers per follower | design choice | the memory of the server, which holds everybody's open work | a tool that returns a larger file | a warning cannot help: the server would already have ended |

There is no limit of its own on the number or length of arguments or variables. The desktop has none for modules, and `SERVER_LIMITS` binds only the writer of a record, not its reader. The body limit of `start` (2 MiB) and the operating system bound them.

## User workflow

**Library server (needs a paired runner, as Utility does today)**
1. The owner starts the server with `RISU_MCP_PROGRAMS=1`.
2. The library lists program servers, offers the type "Program (stdio)" and the Filesystem starter.
3. The user enables the server in a workspace and sends a message. The prompt shows the exact command: Once, This session, Remember, Decline.
4. The server starts the program and the reply uses its tools. A reload or a second device joins the running program.

**Module program (no runner needed)**
1. The user has a module with a `stdio:` program, for example from a shared card, and it is active in the chat.
2. At the next message the prompt names the module, the command, every argument and every environment value, as on the desktop.
3. After a yes the server starts the program and the model gets its tools. A tool call asks its own approval, unchanged.
4. After Decline the reply is made without these tools, as on the desktop.

**Both**
- 2 minutes after the last page is gone the program ends; with a page open after 30 minutes without use. The next use starts it again, without a question if it was remembered.
- Settings, Advanced, "Remembered programs" lists the server's approvals of modules and workspaces. Revoke makes the next use ask again.

**Slow first download** (first use of an `npx` package). The page sends 10 pings one second apart and stops waiting after about 10 seconds, as on the desktop.

| | What the person sees at about 10 s |
|---|---|
| Library server | the reply goes on; notice "Could not connect to X. Its tools are unavailable in this reply." |
| Module | the send ends with the error "MCP did not respond", as a failed module program ends a send on the desktop |

The page then leaves the program without ending it. The server lets it go on until 2 minutes after its start, so the next message joins it. A download longer than that starts again (known limitation). The page's 20-second bound only applies to a program that answers a ping and then hangs in the handshake. The desktop's bounds stay as they are.

What the server can prove about a yes: a signed-in page that is not the runner reported a yes for exactly this command, these arguments, this environment and this owner. It cannot prove that a person pressed the button. The owner's setting is the boundary against a page that misbehaves. This goes into the module's head comment and the readme.

## Module programs: what the desktop does and what a Node page does

**Every start on the desktop** goes through `beginMCPActivity` in `mcp.ts`, which asks `admitStdio` before `ensureMCP`.

| Trigger | Path | On a Node page |
|---|---|---|
| A model request without its own tool list: chat reply, emotion request, translation, memory summary, suggestions, subtitles, LLM call tool, image translation | `requestChatData` -> `getTools(subject)` -> every program of the active modules | same |
| A tool call of the model | `callMCPTool` -> `dispatchToClient` -> only that program | same |
| Playground, MCP page | `initializeMCPs`, `getMCPMeta`, `getMCPTools`, `callMCPToolByUser` | same |
| "Import MCP" with a typed `stdio:` address | `importMCPModule` -> `getMCPMeta`; the yes belongs to the id the new module gets | same |
| Module switched on, chat opened, module or card file imported, Settings list | starts nothing | same |
| Utility and Hybrid runs, scheduled runs | their own tool lists; modules are not read | same |

A module from a shared card gets a new id at import (`v4()`), or the id of the module it replaces. In both cases it carries no yes for its command, so nothing starts before the prompt.

**Every end or restart**

| Event | Desktop today | Node page |
|---|---|---|
| Module switched off, other chat | the first activity after 5 idle minutes ends the client (`sweepMCPs`) | the same sweep; the page then leaves the program, and the server ends it 2 minutes after the last follower |
| Program exits by itself | the dead client stays in the registry | the client is dropped from the registry; the next use starts the program again after admission |
| Handshake fails | the program is left running | the page leaves it; the server ends it by the start bound |
| A call is open when the program ends | waits until Stop | the call gets an error at once |
| Page reload, app exit | session answers end | session answers of that page end; the program may be joined within 2 minutes |
| Server end, restore, 30 idle minutes | - | the server ends it |

**Rules**
- **Owner:** the module id, as in the desktop's file.
- **Module updated or replaced:** the yes is bound to owner and hash. Same id and same program keep it. A changed command, argument or variable asks again. The old program is left at the sweep and ends by the rules above.
- **Two modules that name one program:** the page sends all owners of the address. The server admits the start when one of them has a yes, and asks through the first one otherwise. This is the desktop's rule. Module programs are keyed by hash alone, so they share one process across modules and pages. A chat in which only the other module is active needs that module's own yes, even while the program runs.
- **Restore:** the server clears the yes of modules and workspaces alike and ends all programs. On the desktop, module rows stay in the file and only `ws:` rows go (`clearWorkspaceStdioApprovalsForRestore`); that code path is not changed. On a Node page the restore seal also covers module answers, so a prompt left open during a restore stores nothing.
- **Environment values of a module** are plain text in the prompt and in "Remembered programs", as on the desktop.

**Runner and scheduled runs stay without module programs**
1. Server, decisive: `checkViewerKey` answers 403 to the runner's key on every route, so its page can neither store a yes nor start.
2. Page: the runner's caps say `0`, so `mcp.ts` refuses before any prompt, as today.
3. A scheduled run brings its own tool list (`scheduledRequestRest`, `tools: []` by default), so module tools are never listed, and `unattendedGate` answers `class` for a `stdio:` address.

## Mechanism

### Transport: plain requests, long poll only while waiting

| Option | Why not, or why |
|---|---|
| WebSocket with ticket | Needs a ticket, a second branch in the upgrade listener (which destroys every other path), a heartbeat, and still a cursor and replay for reconnects. Some reverse proxies need extra settings |
| Streamed HTTP answer | Holds one of the browser's six connections per host for each program and tab all the time; proxies may buffer it |
| **Polling (chosen)** | Uses the existing sign-in header and route order. Works through any proxy. A reconnect is the same request again. A connection is held only while an answer is awaited |

An idle page sends a beat every 30 seconds per program. Browsers slow the timers of a hidden tab to about one per minute, which is inside the 2 minutes. A phone that freezes the tab for longer loses the program; the page notices before the next use and starts it again.

### Server files

`server/node/mcpProgramLaunch.cjs` (pure, every input injected):
- `programHash(command, args, env)`: same text and digest as the page's `stdioSpecHash`. A test holds the two equal.
- `resolveLaunch(command, args, { platform, execPath, env, fs })` returns `{ file, args }`, `'not-allowed'` or `'not-installed'`:

| Name | Windows | Linux, macOS |
|---|---|---|
| `node` | `process.execPath` | same |
| `npx`, `npm` | `process.execPath` with `node_modules/npm/bin/npx-cli.js` or `npm-cli.js` as first argument; looked up next to `execPath`, then in each `PATH` folder | the executable in the folder of `execPath`, then in each `PATH` folder |
| `uvx`, `docker` | `uvx.exe`, `docker.exe` in a `PATH` folder; never `.cmd` or `.bat` | the executable in a `PATH` folder |

  Only the server's own `PATH` counts, and only its absolute entries, so the working folder and the request take no part. The name is compared exactly: `NPX`, `npx.cmd` and a path are `not-allowed`.
- `childEnv(serverEnv, pairs, { platform, execPath })`: the allow list, then the entry's variables on top (on Windows a variable replaces a base one whose name differs only in case). The folder of `execPath` is appended to `PATH` when missing.

Probe (r1, Windows, Node v26.13.0, `design/npx.cjs`): `node npx-cli.js -y <local package>` ran without a shell of ours, and difficult arguments (`a b`, `x&calc`, `"q"`, `%PATH%`, `^|>`, `C:\t\`) arrived unchanged.

**Environment (MC-16896).** Everything not listed stays out, including `RISU_*`, `NODE_OPTIONS`, the proxy variables and every other `npm_config_*`.

| Platform | Passed on |
|---|---|
| all | `PATH`, `LANG`, `LANGUAGE`, `LC_*`, `TZ`, `TERM`, `SSL_CERT_FILE`, `SSL_CERT_DIR`, `NODE_EXTRA_CA_CERTS`, `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_CONFIG`, `DOCKER_CERT_PATH`, `DOCKER_TLS_VERIFY` |
| all, cache folders | `npm_config_cache`, `NPM_CONFIG_CACHE`, `UV_CACHE_DIR` |
| Linux, macOS | `HOME`, `USER`, `LOGNAME`, `SHELL`, `TMPDIR`, `XDG_CACHE_HOME`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME`, `XDG_RUNTIME_DIR` |
| Windows (names in any case) | `SystemRoot`, `windir`, `SystemDrive`, `ComSpec`, `PATHEXT`, `TEMP`, `TMP`, `USERPROFILE`, `USERNAME`, `USERDOMAIN`, `HOMEDRIVE`, `HOMEPATH`, `APPDATA`, `LOCALAPPDATA`, `ProgramData`, `ProgramFiles`, `ProgramFiles(x86)`, `ProgramW6432`, `CommonProgramFiles`, `CommonProgramFiles(x86)`, `COMPUTERNAME`, `NUMBER_OF_PROCESSORS`, `PROCESSOR_ARCHITECTURE`, `OS` |

What may break against the desktop: a download behind a proxy set only by `HTTPS_PROXY`, a private registry set only by `npm_config_*`, a program that reads a key such as `GITHUB_TOKEN` from the server's environment. Remedy: add the variable to the server entry or the module. npm's and uv's configuration files in the home folder still apply. The readme says this.

`server/node/mcpPrograms.cjs`: `createMcpPrograms({ enabled, saveDir, fs, spawn, spawnSync, kill, env, platform, execPath, homedir, tmpdir, now, setInterval, clearInterval, randomBytes, goneMs, log })`. Every handler returns `{ status, body }`.

### State on the server

**Owner:** the string `ws:<workspace id>` or `mod:<module id>`. The prefix is always present, so a module whose id starts with `ws:` cannot be taken for a workspace.

**Remembered yes:** `save/__mcp-programs.json`, `{"v":1,"entries":[{"owner","hash","at"}],...unknown members kept}`. Temp file, fsync, rename; memory changes after the rename. It holds no command and no value. The name is not whole hex, so no storage route can read, list or write it and no backup includes it. A file that cannot be parsed, has another version or a wrong shape admits nothing and is kept; the next Remember or restore clear renames it to `__mcp-programs.json.unreadable` (pattern of `mcpTokens.cjs`). An I/O error admits nothing and is read again at the next call.

**Grants in memory**, by page id, owner and hash:

| Choice | On the server | Ends |
|---|---|---|
| Once | one grant | with the first start it admits, or after 60 seconds |
| This session | a grant for this page id | page reload (new page id), restore clear, server restart |
| Remember | an entry in the file | Revoke, restore clear |
| Decline | nothing; the page remembers it as today | page reload, or "Ask again" for a workspace server |

At most 500 session grants are held; the oldest is dropped and simply asks again.

**Program:** `{ id (128-bit random), key, child, followers, pending, init, spawnedAt, lastContact, lastUse, ended }`. The key is owner + hash for a workspace and hash alone for modules. States: starting, running, ended (kept 30 seconds so that queued answers can still be fetched).

### The server as the one client of a program

- **Answers go to the page that asked.** Message ids are the page's own UUIDs. An answer to an id nobody waits for is dropped.
- **A program is initialized once.** The first `initialize` goes to the program and its result is kept. A later page gets that result under its own id; one that arrives meanwhile waits for it. Only the first `notifications/initialized` is forwarded. An error answer is not kept.
- **Requests from the program** are answered by the server: `ping` with an empty result, anything else with -32601, as the page's client does today.
- Everything else from the program is ignored, by the rules of `classifyStdioLine`.

### Routes

All under `/api/mcp-programs`, POST with JSON, in this order: own rate limiter (6000 a minute), `noStore`, `authBeforeBody(checkViewerKey)`, `express.json({ limit })`, a handler that turns a body-parser error into a fixed 400 or 413 (the parser's message can quote the body), then `asyncRoute`. The limit is 16 MiB for `send` and 2 MiB elsewhere.

| Route | Request | Answer 200 | Refusals |
|---|---|---|---|
| `approved` | `{page, owners, hash}` | `{approved}`: Remember or This session of any named owner | 404 `off` |
| `approve` | `{page, owner, hash, choice: once, session or remember}` | `{ok:true}` | 404 `off`, 500 `io` |
| `start` | `{page, follower, owners, command, args, env: [name, value][]}` | `{program}` | 404 `off`, 403 `approval-needed`, 403 `not-allowed`, 409 `not-installed`, 429 `too-many`, 502 `start-failed` |
| `send` | `{program, follower, n, message}` | `{ok:true}` | 404 `gone`, 429 `busy` |
| `follow` | `{program, follower, after, waitMs}` (at most 20 s) | `{messages: [{n, text}], ended?}` | 404 `gone` |
| `stop` | `{program, follower, now}` | `{ok:true}` | - |
| `list` | `{}` | `{rows: [{owner, hash, at}], unreadable}` | - |
| `revoke` | `{owner, hash}` | `{ok:true}` | 409 `unreadable`, 500 `io` |
| `restore-clear` | `{}` | `{ok:true, removed}` | 500 `io` |

- `owners` is exactly one `ws:` owner, or one or more `mod:` owners. Anything else is 400 `bad-request`, as is a repeated variable name.
- A refusal is `{ok:false, code}`. No answer carries a path, an argument, a name or a system message.
- `list`, `revoke` and `restore-clear` work with the setting off, so that a yes from an earlier time can be seen and is cleared. They start nothing.
- **No lost and no doubled message:** `after` confirms what the page has, and unconfirmed answers are sent again. `n` counts the page's messages; a repeated `n` is confirmed and not written again.
- `start` checks in this order: setting, shape, `resolveLaunch`, a grant of the hash of the received values for one of the owners, then join or spawn. A join needs the grant too. It answers after the `spawn` or `error` event.
- `/api/caps` gets `mcpPrograms`: `1` when on and the caller is not the runner, else `0`. An older server has no field.

### Life of a process

- **Spawn:** `spawn(file, args, { shell: false, cwd: home folder or temp folder, env, stdio: ['pipe','pipe','ignore'], windowsHide: true, detached: platform !== 'win32' })`. The home folder keeps `npx` from picking up the server's own `node_modules`. stderr is discarded. A listener on `stdin` `error` keeps a dead program from ending the server.
- **`stopTree(pid)`:** Linux and macOS send SIGKILL to the process group, also when the root exits by itself. Windows runs `%SystemRoot%\System32\taskkill.exe /T /F` without blocking the server, and ends the root alone if that fails. `createKillTree` waits up to 3 seconds synchronously, so it is not reused for ordinary stops.
- **Server end:** `process.on('exit')` stops everything synchronously. `installReleaseOnSignals` turns SIGTERM, SIGINT and SIGHUP into an exit, and an uncaught exception ends in the same event. On Windows one `taskkill` call gets all pids (four trees took 1.2 s, none of 8 processes left; r1 probe `design/exit2.cjs`).
- **Hard kill of the server:** nothing of ours runs. The program's stdin closes, and a stdio server ends on that.
- **`sweep()`** every 5 seconds while a program runs:

| Condition | Effect |
|---|---|
| no contact from any follower for 2 minutes (a held poll counts) | end (MC-16892) |
| no message either way for 30 minutes and nothing pending | end (MC-16892) |
| `initialize` not answered 2 minutes after the spawn | end (start bound) |
| a follower not heard from for 2 minutes | its queue and pending ids are dropped |

- **`stop` with `now: true`** ends the program for everybody; **`now: false`** only leaves it.
- An over-long line ends the program. An answer that does not fit a follower's queue becomes a JSON-RPC error for that call. More than 32 MiB waiting on stdin answers `busy`.

### Page: shared part

New `src/ts/process/mcp/nodePrograms.ts`:
- one request function (with a test seam for address and sign-in, like `nodeCaps`), the page id (random per load), the approval calls, the restore clear;
- `nodeProgramState()`: `on`, `off` or `absent`, from `nodeCaps`; `absent` on the runner page, with failed caps and off a Node page;
- `createNodeProgramLink({ owners, endForAll })`, which gives `spawnStdioClient` a `loadShell` with the few methods it uses. `ShellModule` in `stdioSpawn.ts` becomes that narrow structural type; the real plugin still fits it. Nothing else in `stdioSpawn.ts` changes.

The link sends with `n`, long-polls while an id is awaited, beats every 30 seconds otherwise, and retries a failed request for up to 2 minutes after the last contact. When the program is gone it first reports `close` and then answers every awaited id with a JSON-RPC error. Without the second step an open module call would wait until Stop, because the module path does not race a call against the program's end.

**How the reason for a stop reaches the link.** `child.kill()` carries none, so the owner of the start hands the link a function at creation, and the link calls it inside `kill()`:
- Workspace: `endForAll: () => life.end === 'killed' || life.end === 'changed'`. `endEntry` sets `life.end` before `life.ctl.abort()`, and both ways from the abort to `child.kill()` (the start's abort listener, or `client.destroy()`) run in the same turn, because `detach` runs its task at once. So the reason is always set when it is read.
- `now: true` therefore follows an edited, disabled or removed server and a changed secret. `now: false` follows the idle end, a failed or refused start and the 20-second bound (`life.end` is `idle`, `expired`, `failed` or still empty), and the restore seal, where the server ends the program itself.
- Module: always `false`. The desktop ends no module program for a reason that must reach other pages.

`stdioApproval.ts` on a Node page: "is it granted" asks the server, an accepted answer is sent with `approve`, list and revoke go to the server. The page's own file is not used there.
- An answer after the restore seal is `sealed` for modules too.
- If the server cannot be asked, no prompt appears. A workspace server gets the outcome `failed`; a module start throws, as any failed module start does.
- **A server-side revoke writes `auditSpawnRevoked`** after the server confirmed it, with the workspace id, or null for a module. Decisions are logged by the existing `auditSpawnDecision`.

`clearWorkspaceStdioApprovalsForRestore` also sends `restore-clear` on a Node page. The call depends on the page alone, not on caps or page mode, like the workspace clear in `folderConsent.ts`. 404 means an older server and counts as cleared. Any other failure is this function's existing failure: an `.rtb` restore stops before anything is replaced (MC-3415), a `.bin` import keeps the page sealed and names it. All four restore entries already call this function, so none is edited.

### Page: library servers

- `workspaceStdio.ts` `runOnEntry` accepts a Node page with programs on. The desktop path gets no new await.
- The admission key there is `stdioSpecHash` of the final command, arguments and environment instead of `workspaceSpawnHash`, because the server can compute only the first.
- Before admission, an entry not heard from for 15 seconds is checked with one `follow`. If the program is gone, the entry ends and a new start follows. The check comes before the synchronous recheck, which stays as it is.
- A refusal code from `start` becomes its own outcome: `notInstalled`, `notAllowed`, `hostBusy`. Every other code is `failed`.
- `runServerTools.ts` `listInto`: on the `node` route a stdio reference is listed when programs are on and skipped silently otherwise, as today.

### Page: module programs (`mcp.ts`)

- `beginMCPActivity` reads `nodeProgramState()` only when this build cannot start programs itself and one of the addresses names a program. The desktop and activities without a program get no new await.
- With `on`, admission is the existing `admitStdio` call, and `ensureMCP` and `createMCPClient` get one more argument that says the server runs it.
- `createMCPClient` then calls `spawnStdioClient` **with** options: its own abort signal with the 20-second bound, the link as shell, `beforeCreate: () => true`, and `onClose` that drops the client from `MCPs` and `registry` if it is still the one registered. The desktop keeps calling it without options, so "no hooks, no bound, no kill" stays true only there.
- `ensureMCP` checks a live program client not heard from for 15 seconds with one `follow`, as above, and builds a new one if it is gone.
- `notInstalled`, `notAllowed` and `hostBusy` throw the localized text with the module's name. No answer to the pings throws the desktop's text. These errors are thrown outside the "Failed to parse MCP JSON" wrapper.
- With `off`, the refusal stays before any prompt, and its text names the setting. With `absent` it is exactly today's.

### What the UI shows

| State | Library, sheet, editor, workspace |
|---|---|
| on | program servers, the program type and the Filesystem starter, without "Desktop app only"; folder label and rights note worded for the host; "Ask again" works |
| off (`0`) | hidden, plus one muted line in the library that names the setting (MC-16894) |
| absent, or caps unreadable | hidden, exactly as today |
| program not installed on the host | the reply's notice names the server and the program |

- The prompt on a Node page has its own two headers and two questions (workspace, module). They say "this MCP server", the rights of the RisuTanium server, and that the program is not limited to the granted folders. `StdioConsentPrompt.svelte` shows the Node help text for "This session".
- "Remembered programs" on a Node page lists the server's rows for modules and workspaces, matched by `stdioSpecHash`, with a help text that says they are kept on the host.

### Docker

| File | Change | Why |
|---|---|---|
| `docker-compose.runner.yml` | volume `risutanium-npm-cache:/root/.npm`; `RISU_MCP_PROGRAMS: "${RISU_MCP_PROGRAMS-}"` | the root is read-only. The server runs as root with the home `/root`, `HOME` reaches the program, and npm's default cache is `$HOME/.npm`. So the volume alone is the cache path, without another variable |
| `docker-compose.yml` | the same variable line under a new `environment:` | module programs work there without a runner. Its root is writable, so npx needs no volume; the cache is lost when the container is recreated |

No `init: true`. The runner image has `tini`. In the plain container Node is PID 1, and ended grandchildren stay as defunct entries: no function is lost, so it is a known limitation and the readme names `init`.

CI can prove: the compose files hold these lines (vitest), and `npx` with a local package runs inside the real read-only runner container (new row R-10 in `docker-check.yml`, between R-8 and R-4). CI does not prove a download from the public registry through the app.

## Expected files

| File | Change |
|---|---|
| `server/node/mcpProgramLaunch.cjs`, `server/node/mcpPrograms.cjs` | new |
| `server/node/server.cjs` | wiring, limiter, routes, cap, `exit` hook, log lines |
| `server/node/readme.md` | `RISU_MCP_PROGRAMS`, the test-only `RISU_MCP_PROGRAMS_GONE_MS`, section "MCP programs", the volume in "Docker runner" |
| `docker-compose.runner.yml`, `docker-compose.yml`, `.github/workflows/docker-check.yml` | as above |
| `docs/wiki/Utility-Mode.md`, `docs/wiki/Modules.md` | the rows that say programs do not run on Node pages; one sentence for modules |
| `src/ts/process/mcp/nodePrograms.ts` | new |
| `src/ts/process/mcp/{stdioSpawn,stdioSpec,stdioApproval,stdioApprovalList,workspaceStdio,mcp}.ts` | as above |
| `src/ts/process/utility/runServerTools.ts` | listing branch, three notices |
| `src/ts/storage/nodeStorage.ts` | `mcpPrograms: 'on' \| 'off' \| 'absent'` in `NodeCaps` |
| `src/lib/Utility/nodeProgramState.svelte.ts` | new; the cap as state for the four pages |
| `src/lib/Utility/{McpServerLibrary,McpServerSheet,McpServerEditor,WorkspaceServers}.svelte`, `mcpServerRows.ts` | show and label |
| `src/lib/Others/StdioConsentPrompt.svelte`, `src/lib/Setting/Pages/Advanced/RememberedPrograms.svelte` | help texts |
| `src/lang/en.ts` and 7 locales | strings below |
| tests | below; exact expectations change in `nodeGuardedRoutes.test.ts`, `nodeListPrefix.test.ts`, `runnerDockerFiles.test.ts` |

**Start-up log.** With the setting on, one line: signed-in pages may start `node`, `npm`, `npx`, `uvx` and `docker` with this server's rights; programs of modules work on every page; programs of the Utility server library need a paired schedule runner. With the variable set to anything but `1` or empty, one line says that MCP programs stay off, without the value.

**readme.md**, in plain words:
- Set `RISU_MCP_PROGRAMS=1` to let signed-in pages start local MCP servers on this machine. Off by default. A started program has the server's own rights: it can read and change the save folder, including chats and saved keys. It is not sandboxed.
- Modules work without a runner. Library servers need Utility, and so a paired runner.
- The prompt and what it proves; where approvals are kept; a restore clears them all, also those of modules.
- The times; one program is shared by all pages and devices that use it.
- The environment list and its remedy.
- Docker: the image has only node, npm and npx. Programs run as the server's user, which is root in the container. In the runner container they can also read the runner profile, and only `save`, `/tmp` and npm's cache are writable. A container that gets the Docker socket gives programs control of the host.

## Approach and stages

One PR on `claude/nodestdio`, one writer at a time.

1. Server: launch and program modules with owner keys, routes, cap, log lines, P tests, L2 and L3, compose files, R-10. Nothing uses it yet.
2. Page, library servers: `nodePrograms.ts`, approval and owner changes, listing, restore clear; N1 to N6, N10, C1, L1, L4 to L6.
3. Page, modules: the branch in `mcp.ts`; N7 to N9, L7, L8.
4. UI, strings, 8 locales, wiki, readme; U tests.

Owner keys come in step 1, so step 3 adds no server code. Steps 2 and 3 share `nodePrograms.ts` and `stdioApproval.ts`, so they stay in this order.

Estimated size: server about 550 lines, page about 550 (the module part about 150 of them), UI, strings and documents about 300, tests about 2,200. That is near #2824 (3,500 lines, one PR). MC-16895 asks for one PR.

Then the mutants, `pnpm check`, the P, L and N files on Windows, Gate 2 (opus-reviewer: security enforcement). CI runs the same files on Linux.

## Invariants and compatibility

- I1 `spawn` for a program has one call site, behind the setting and the grant.
- I2 The hash the server checks is computed from the values it passes to `spawn`, never taken from the start request.
- I3 No log line or answer holds an argument, an environment name or value, a path, a message or a system error text. Node's `ERR_INVALID_ARG_VALUE` message quotes the value, so only `error.code` is used.
- I4 No database, `.bin`, `.rtb` or byte-store format changes. Records and modules are never written by this feature.
- I5 Desktop: same prompt, file, hash, awaits and module behavior. Its suites pass unchanged.
- I6 New page with an old server: hidden or refused as today, and a restore completes. Old page with a new server: as today.
- I7 The schedule runner sees `mcpPrograms: 0` and gets 403 on every route.
- I8 Every module start on a Node page passes `admitStdio` and then the server's own check.

## Acceptance scenarios

| Id | Scenario | Expected | Tests |
|---|---|---|---|
| A1 | Setting off; a signed-in client sends a hand-written `start` for a program with a remembered yes | 404 `off`; no process | P1, L2 |
| A2 | No sign-in, or the runner's key, on every route, with workspace and module owners | refused before the body is read; no process | L3 |
| A3 | A server that came in by `.bin` import, or a module from an imported card, is used | the prompt appears; Decline starts nothing | N2, N8, C1 |
| A4 | Start with one changed argument, value or owner | 403 `approval-needed` | P2, L8 |
| A5 | Once, This session, Remember, Decline; then a reload; then a second device | as in the grant table | P3, N2, N8, L4 |
| A6 | Restore by `.bin` (page, start-up) and `.rtb` (page, start-up) while a program runs | program ended, every yes gone, modules included | P5, C1, L4, L8 |
| A7 | `npx` on Windows with `&`, `%`, quotes and spaces in arguments | arguments arrive unchanged; no shell of ours | P6, L6 |
| A8 | Program not on the host; program not one of the five | its own notice (library) or error (module) | P7, N4, N9 |
| A9 | A program prints its environment | no `RISU_*`, no unlisted name | P9, L1 |
| A10 | Reload during use | the new page joins the same process and its tools work | P12, L1 |
| A11 | Last page gone for 2 minutes; 30 idle minutes; server stopped by signal | no process of the tree left | P13, P14, L1, L5, L7 |
| A12 | Connection lost for 30 seconds during a call | the answer arrives; the tool ran once | P11, N3 |
| A13 | A phone tab returns after 3 minutes | the next reply has the tools, library and module | N5, N9 |
| A14 | Two devices use the same workspace server at once | one process; each gets only its own answers | P12, L4 |
| A15 | Older server; desktop app | unchanged | C2 to C5, N6, U2 |
| A16 | A module program in a chat, no runner paired | prompt, start, tool call, end | N7, L7 |
| A17 | Two modules name one program | one yes starts it when both are active; the other module alone still asks | P18, N8 |
| A18 | A package needs 60 s for its first download | the page stops at about 10 s with its message; the next message joins the same process | P13, N10 |
| A19 | A library server is edited or disabled while another device uses it | the program ends for both; an idle end or failed start on one page does not end it for the other | P14, N10 |
| A20 | The Docker runner container with its read-only root | `npx` runs a package | D1, D2 |
| A21 | A module program dies during a call | the call ends with an error; the next use starts it again | N9 |

## Required tests

Classes: **RR** regression reproducer, **NR** new rule (no such code at the base, so it is proven by its mutant and not by a pre-fix failure), **CG** compatibility guard (passes before and after), **DG** diagnostic. Every RR is **DESIGNED, NOT DEMONSTRATED**.

Fixtures:
- `src/ts/process/mcp/tests/fixtures/syntheticMcpServer.cjs`, a real newline-framed MCP server. It answers `ping`, `initialize` (a second one with an error), `tools/list` and `tools/call`, starts one child of its own that ignores stdin, and can delay its first answer. Its tools report pids, arguments, environment names and a call counter, send a server-side `ping`, answer late, or exit.
- `startNodeServer` (the real `server.cjs`), `loginAndPair` from `nodeScheduleKeys.ts` for the runner's key.
- Rows, modules and restores come from the real writers and importers, not from hand-made shapes (MC-329).

Module tests, `src/ts/storage/tests/nodeMcpPrograms.test.ts` (real files in a temp folder; injected clock, `spawn` and platform where named). All NR.

| Id | Checks |
|---|---|
| P1 | Off: `start` with a remembered row calls `spawn` 0 times; only the exact value `1` turns it on |
| P2 | After a yes for one hash, a changed command, argument, argument order, value, added variable or owner is refused |
| P3 | Once admits one start and expires after 60 s; This session is bound to the page id; Remember survives a new module instance; a join needs a yes too |
| P4 | Unreadable, newer-version and wrong-shape files admit nothing and keep their bytes; Remember renames them; a failed write answers 500 and admits nothing |
| P5 | `restoreClear` empties the file and all grants of both owner kinds and ends every program, also with the setting off |
| P6 | `resolveLaunch` for Windows and Linux with injected files: npm and npx become `execPath` plus the script on Windows; `spawn` gets `shell: false` and the list unchanged |
| P7 | `NPX`, `npx.cmd`, `./node`, a path, `bash` and an empty name are refused; an absent program is `not-installed` |
| P8 | Empty and relative `PATH` entries and the entry's own `PATH` are not searched (a matching file lies in the working folder) |
| P9 | `childEnv` equals the table for both platforms given `RISU_X_KEY`, `NODE_OPTIONS`, `HTTPS_PROXY`, `npm_config__authToken` and `npm_config_cache`: only the last passes; entry variables win, in any case on Windows |
| P10 | Marker secrets in arguments, values and messages appear in no log line and no answer across start, failure (NUL, too long, missing file), exit and refusal |
| P11 | `follow` repeats unconfirmed answers and drops confirmed ones; a repeated `n` is written once |
| P12 | Two followers: one process, answers only to the asker, one `initialize` and one `initialized` reach the program |
| P13 | Injected clock: alive at 119 s and ended at 120 s without contact; a held poll counts; ended at 30 min idle; not ended with a pending call; ended 2 min after the spawn when only pings were answered; a second start at 60 s joins |
| P14 | `stop` with `now` ends it for all; without `now` the other follower keeps it |
| P15 | The 17th start ends the longest-unused program; with 16 pending it answers `too-many` |
| P16 | A line over the limit ends the program; a queue overflow answers that call with an error; a program that closed its stdin does not end the server; its `ping` is answered while no page polls |
| P17 | `programHash` equals the page's `stdioSpecHash` for a table with Unicode, empty lists and unsorted names |
| P18 | Two `mod:` owners: a yes of either admits the start, and both get one process. One of them alone without a yes is refused although the program runs. A `ws:` owner never shares it. A module id `ws:x` does not use the yes of workspace `x`. Mixed or empty owners are `bad-request` |

Live tests with the real server, real page code and the real synthetic program (Linux in CI, Windows in the session and at Gate 2). L1 to L6: `src/ts/process/mcp/tests/nodeProgramsLive.test.ts`. L7 and L8: `src/ts/process/tests/mcpModuleNodeLive.svelte.test.ts`, with the real `mcp.ts`, `modules`, `stdioApproval` and `nodePrograms`; only the dialog's answer and the platform flags are mocked.

| Id | Checks | Class |
|---|---|---|
| L1 | Start through `spawnStdioClient` with the Node link, list, call, drop the page and join with a new one (same pid), then end by the last-page rule with `RISU_MCP_PROGRAMS_GONE_MS=1500`. The program, its child and the root are gone. The environment it reports is on the allow list | NR |
| L2 | Setting unset: every route that could start or feed a program answers 404 to a signed-in client; the program's marker file is absent | NR |
| L3 | No header, bad token and the runner's key on all nine routes, with `ws:` and `mod:` owners: refused, with a body that was never finished; the runner's caps say `0` | NR |
| L4 | Two signed-in clients: a yes by one with Remember admits the other; `restore-clear` ends the running program and both must ask again | NR |
| L5 | Server ended by signal (Linux: SIGTERM and SIGKILL; Windows: the fixture's hard kill): no process of the tree left. On Windows the `exit` hook is run in a child process that calls `process.exit` with two running trees | NR |
| L6 | `npx` offline with a local package folder: difficult arguments unchanged, tree ended. Skipped with a named reason when npm is not installed next to Node | DG |
| L7 | **Module end to end:** a module with a `stdio:` program, no runner paired. `getMCPTools` shows one prompt with command, arguments and environment value; Remember; the tool is listed and `callMCPTool` returns its result; after the client is destroyed the last-page rule ends the tree. A second page starts without a prompt | NR |
| L8 | **Module refused:** (a) setting unset: rejected with the text that names the setting, no prompt, marker file absent; (b) after a remembered yes one argument of the module changes: it asks again, Decline starts nothing, and a hand-written `start` with the new argument gets 403; (c) after the real `clearWorkspaceStdioApprovalsForRestore`: the program is gone and the next listing asks again | NR |

L5 with a hard kill uses a program that ends on stdin end; it documents the known limit and does not claim more.

Page tests:

| Id | File | Checks | Class, base and expected failure |
|---|---|---|---|
| N1 | `runServerToolsNode.svelte.test.ts` | Caps with programs on and a request seam that plays the server: the stdio server's tools are offered | **RR**, base 66426b22a: the assertion on the tools fails with an empty list, because `listInto` skips stdio on the `node` route. Uses only exports of the base |
| N2 | `workspaceStdioNode.svelte.test.ts` (new) | Four choices give the right `approve` and `start`; Decline sends neither; an unreachable server shows no prompt | NR |
| N3 | `nodePrograms.test.ts` (new) | No poll is held while nothing is awaited; one beat per 30 s; a lost `send` answer is repeated with the same `n`; after `gone` or 2 min without contact `close` comes first and then an error for each awaited id | NR |
| N4 | as N2 | `not-installed`, `not-allowed` and `too-many` give their notices | NR |
| N5 | as N2 | An entry last heard from 3 min ago whose program is gone is replaced before use | NR |
| N6 | `runServerToolsNode.svelte.test.ts`, `nodeCaps.test.ts`, N7's file | No field, `0`, `true` or failed caps: nothing listed, no notice, no program request; for a module no prompt and no request, and without the field today's text | CG |
| N7 | `src/ts/process/tests/mcpStdioNode.svelte.test.ts` (new) | A Node page whose global `fetch` plays the server: `getMCPTools` returns the module program's tool | **RR**, base 66426b22a: `getMCPTools` rejects with "stdio MCPs are only supported in Local Version". Uses only exports of the base |
| N8 | as N7 | The desktop consent rows on a Node page: the four choices; Once asks again at the next activity; a changed argument or value asks; another module asks on its own; two active owners share one prompt and one start; a module with approval fields of its own still asks; a tool call whose address no active module owns asks nothing; the typed import approves the new module's id; an answer after the seal stores nothing | NR |
| N9 | as N7 | A client whose program ended leaves the registry and the next activity starts a new one; an open call ends with an error; a 20 s handshake hang ends the start; a client last heard from 3 min ago is checked; refusal codes give the module texts | NR |
| N10 | as N2 | `stop` carries `now: true` for edit, disable and changed secret, and `now: false` for the idle end, no pong at 10 s and the 20 s bound. No pong gives the outcome `failed` ("Could not connect") at 10 s, not `timedOut` | NR |
| C1 | `restoreClearsNodeWorkspaces.test.ts` | The four real restore entries each send one `restore-clear` to `/api/mcp-programs`; a 500 stops the `.rtb` restore with nothing replaced; 404 passes | **RR**, base 66426b22a: count is 0 where 1 is expected |
| C2 | existing `workspaceStdio`, `stdioSpawn`, `stdioApproval*`, `stdioConsent*`, `restoreClearsStdioApprovals` suites | Desktop behavior, module rows kept by a desktop restore included; edited only where a type needs it | CG |
| C3 | existing `mcpStdioConsent`, `mcpRegistry`, `toolDispatchRefusal`, `mcpImport*` suites | Desktop module path; **no edit** | CG |
| C4 | `mcpStdioBinRoundTrip.svelte.test.ts` | Records unchanged through `.bin` | CG |
| C5 | `nodeGuardedRoutes`, `nodeListPrefix` | Exact caps with `mcpPrograms: 0`; `__mcp-programs.json` in neither list | CG, changed expectation |
| U1 | `McpServerNodePage.svelte.test.ts` | On: records, type choice and starter visible, host wording, no "Desktop app only" | **RR**, base 66426b22a: the record's row is not found |
| U2 | same | Off and absent: hidden, records byte-equal; the muted line only with `0` | CG for hidden, NR for the line |
| U3 | `RememberedPrograms.svelte.test.ts`, `stdioApprovalList.svelte.test.ts` | On a Node page the server's module and workspace rows are named by the current record; Revoke calls the server and then writes one `revoked` log entry, none after a failed revoke; no secret value is shown | NR |
| U4 | `stdioConsentPrompt.svelte.test.ts`, `stdioConsentDialog.svelte.test.ts` | Both host questions have no blank line in any locale; names keep their quoting; "This session" shows the Node help on a Node page and today's text elsewhere | NR, CG for elsewhere |
| D1 | `runnerDockerFiles.test.ts` | Runner file: volumes plus `risutanium-npm-cache:/root/.npm`, settings exactly the time zone and `RISU_MCP_PROGRAMS`; plain file: the variable; the root stays read-only | CG, changed expectation |
| D2 | `docker-check.yml` row R-10 | In the running runner container, `npx -y` on a local package folder prints its marker and `/root/.npm` holds the cache | **RR**, base 66426b22a: npm cannot write under the read-only root, so the marker is missing |

## Mutants to kill

| # | Break | Must fail |
|---|---|---|
| M1 | remove the setting check in `start` | P1, L2 |
| M2 | `checkAuth` instead of `checkViewerKey` | L3 |
| M3 | start without looking for a grant; join without a grant | P2, P3, P18 |
| M4 | leave the environment, or the owner, out of the grant's key | P2 |
| M5 | do not consume Once | P3 |
| M6 | `restoreClear` keeps memory grants, running programs, or `mod:` rows | P5, L4, L8 |
| M7 | the page skips `restore-clear` | C1 |
| M8 | `shell: true` | P6 |
| M9 | accept any program found on `PATH`; search relative entries | P7, P8 |
| M10 | pass `process.env`; pass every `npm_config_*` | P9, L1 |
| M11 | log `error.message` | P10 |
| M12 | kill the root only | L1, L5 |
| M13 | remove the `exit` hook | L5 |
| M14 | remove the last-page rule; the idle rule; the start bound; let a ping answer satisfy the start bound | P13 (one row each) |
| M15 | remove the count limit; remove the line limit | P15, P16 |
| M16 | send answers to every follower; forward every `initialize` | P12, L1 |
| M17 | drop answers when they are sent instead of when they are confirmed; ignore `n` | P11 |
| M18 | treat a missing cap as on | N6 |
| M19 | hold a poll all the time | N3 |
| M20 | drop the check of a stale entry (workspace); of a stale client (module) | N5; N9 |
| M21 | the module branch skips `admitStdio` | N8, L8 |
| M22 | admit only by the first owner; key module programs by owner | P18, N8 |
| M23 | drop the owner prefix | P18 |
| M24 | `endForAll` always true; always false | N10 |
| M25 | do not drop the ended client; do not answer awaited ids after `close` | N9; N3, N9 |
| M26 | apply the restore seal only to workspaces on a Node page | N8 |
| M27 | revoke on the server without the log entry | U3 |
| M28 | remove the cache volume | D1, D2 |

## Risks and trade-offs

- **A started program can read the save folder.** Accepted by MC-16890; stated in the prompt, the editor and the readme.
- **Sharing one process** means that devices, and chats with the same module program, share its state, for example one browser session. It follows from "the last page that uses it" and matches the desktop.
- **A failed module program ends the send.** This is the desktop's behavior. It also holds today on a Node page with the setting off, where only the text changes.
- **A new admission key on Node pages.** No migration is needed: Node pages have no rows today.

Known limitations (one line each in the PR body):
- A server killed hard on Windows, or a program that ignores the end of its stdin, can leave a process. No pid file is kept, because acting on a reused pid would be worse.
- On Linux a child that starts its own session is not ended. On Windows children of a root that exited by itself are not ended.
- A page frozen for more than 2 minutes during a call loses that call.
- A hung program is joined again until it has been unused for 2 minutes. For a library server, disabling and enabling it ends the program at once.
- A call the person stopped keeps its program running until it answers or the page closes.
- Several programs answering at the same time each hold one browser connection.
- A download longer than 2 minutes starts over.
- In a plain Docker container ended grandchildren stay as defunct entries unless the container has an init process (inferred, not run).
- In the runner container a program that writes elsewhere in its home folder fails, because the root is read-only.
- Programs start in the server user's home folder, so a relative path in an argument is read from there.
- A copied save folder carries its remembered approvals; the setting on the new machine still decides.

## Brief items and grilling findings

| # | Item | Answer |
|---|---|---|
| 1 | MC-16895, module programs | Done: "Module programs", owner keys, `mcp.ts` branch, N7 to N9, L7, L8 |
| 1 | Runner's page and scheduled runs | Done: enforcing step `checkViewerKey`; L3 |
| 2 | E1 Docker | ADDRESSED: cache volume at npm's default folder, variable in both files, `init` dropped, readme, D1, D2 |
| 3 | E2 waiting time | ADDRESSED: about 10 s, both messages, next use joins; P13, N10 |
| 4 | Reason for a stop | Done: `endForAll` read inside `kill()`; N10, M24 |
| 5 | D2 help, D3 wording, D5 revoke log, D1 readme and log line | ADDRESSED: strings, U3, U4, "Start-up log" |
| 6 | MC-16894, MC-16896 | Done: muted line fixed; cache folders in the table |
| 7 | Build order and size | Done: four steps, one PR; the owner key replaces the workspace id in the server module |

Two statements of r1 were wrong in source and are corrected: `SERVER_LIMITS` is applied only by the writer, so per-field limits on `start` could have refused an imported record or a module; and "no answer at all" as start bound would never have ended a program that answers pings but not `initialize`.

## Premises

REOPENED = read in source for this plan. R1 = reopened by the r1 designer at the same base and not read again.

| Premise | Source | Status |
|---|---|---|
| Every module start goes through `beginMCPActivity` and `admitStdio` | `mcp.ts:270-273`, `:328-347`, `:713-734`, `:825` | REOPENED |
| `getTools` is called only for requests without a tool list; its rejection ends the send | `request.ts:315-335`; `composerActions.svelte.ts` `sendChatMain` | REOPENED |
| A Node page refuses a module program by a thrown error | `stdioSpawn.ts:12-17`, `mcp.ts:208-230` | REOPENED |
| The module path has no hooks, bound or kill on failure | `stdioSpawn.ts` `spawnStdioClient` without `opts` | REOPENED |
| Ten pings one second apart, then "MCP did not respond" | `stdioSpawn.ts:226-243` | REOPENED |
| `life.end` is set before the abort; `detach` runs its task at once | `workspaceStdio.ts:99-113`; `abortRace.ts:53-62` | REOPENED |
| Imported modules get a new id; a replace keeps the target's id and never targets an MCP module | `modules.ts:660`, `:835`; `moduleDuplicates.ts` | REOPENED |
| A desktop restore keeps module rows | `stdioApproval.ts` `clearWorkspaceStdioApprovalsForRestore` | REOPENED |
| Scheduled runs send their own tool list | `scheduledRequestRest.ts:33`; `scheduledRun.ts:1290`; `unattended.ts` `unattendedGate` | REOPENED |
| `checkViewerKey` admits every known key except the bound runner's and fails closed | `server.cjs:2605-2625` | REOPENED |
| `authBeforeBody` refuses before the parser; the final handler logs `error.message` | `server.cjs:98-109`, `:4025` | REOPENED |
| Only whole-hex names are keys | `server.cjs`, `keyFileNamePattern` | REOPENED |
| The upgrade listener destroys every path but the stream jobs | `server.cjs`, `setupProxyStreamWebSocket` | REOPENED |
| Signals end in `process.exit` | `scheduleLease.cjs:507-522`, `server.cjs:416` | REOPENED |
| The proxy routes drop `risu-*` headers | `proxyPolicy.cjs:291` | REOPENED |
| All four restore entries call one clear function | `deviceConsentClear.ts:39`, `backuplocal.ts:3930,3993`, `rtbBootRestore.ts:169`, `rtbRestoreInstall.ts:129` | REOPENED |
| Record limits bind only the writer | `mcpServerRecord.ts:44-56` | REOPENED |
| Utility on Node pages needs a paired runner | `utilityAvailable.ts` `utilityAllowedIn` | REOPENED |
| Runner container: read-only root, writable `save`, profile and `/tmp`; the server is started with the entry's user and environment | `docker-compose.runner.yml`; `runnerContainer.cjs:103`; `Dockerfile` (no `USER` in `runner`) | REOPENED |
| npm's default cache is `$HOME/.npm`; Docker creates the mount point under a read-only root | general knowledge; `/app/save` is mounted the same way today; D2 decides | NOT RUN |
| Node refuses `npx.cmd` and does not find `npx` on Windows; exit and tree timings | probes in `design/` | R1 |
| The desktop app passes its whole environment on | tauri-plugin-shell source | INHERITED FROM SIZING |

No probe and no vitest run was made for this plan. The r1 probe of the process-group kill under WSL printed nothing, so L1 and L5 must show it in CI.

## Open items

No open product question, and no new decision to record: MC-16890 to MC-16896 cover every choice above.

For the orchestrator:
- `notices` (#2667) may edit `server/node/readme.md` and `pauseb2` (#2601) edits the locale files: merge order only.
- `docker-check.yml` runs on this PR because `docker-compose.runner.yml` changes, so D2 is part of green CI.

### New strings (English; the translator writes the 7 locales)

| Key | Text |
|---|---|
| `alerts.mcpHostStdioConsent(server, workspace)` | The MCP server ${server} in the workspace ${workspace} wants to start a program on the computer that hosts RisuTanium. |
| `alerts.mcpHostStdioConsentQuestion` | Start this program with these arguments? Only allow it if you trust this MCP server: the program runs with the rights of the RisuTanium server and can read and change its files, including the save folder with your chats and saved keys. It is not limited to the folders you've granted access to. |
| `alerts.mcpHostStdioModuleConsent(module)` | The module ${module} wants to start a program on the computer that hosts RisuTanium to provide MCP tools. |
| `alerts.mcpHostStdioModuleConsentQuestion` | Start this program with these arguments? Only allow it if you trust where this module came from: the program runs with the rights of the RisuTanium server and can read and change its files, including the save folder with your chats and saved keys. It is not limited to the folders you've granted access to. |
| `alerts.mcpHostStdioConsentSessionHelp` | Don't ask again until this page reloads or the server restarts. |
| `errors.mcpHostProgramsOff(module)` | The module ${module} needs to start a program, but the host doesn't run programs. Its operator can turn this on with RISU_MCP_PROGRAMS=1. |
| `utility.servers.notInstalled(server, program)` | ${server} needs ${program}, which isn't installed on the computer that hosts RisuTanium. |
| `utility.servers.notAllowed(server)` | ${server} can't start here. The host runs only node, npm, npx, uvx and docker. |
| `utility.servers.hostBusy(server)` | ${server} wasn't started because the host is already running 16 programs. Try again when one has finished. |
| `utility.servers.page.programsOff` | Program servers are hidden because the host doesn't run programs. Its operator can turn this on with RISU_MCP_PROGRAMS=1. |
| `utility.servers.page.folderLabelHost` | Folder on the host that the server may access |
| `utility.servers.page.folderRightsNoteHost`, `utility.servers.editor.programRightsNoteHost` | The program runs with the rights of the RisuTanium server and can read and change its files, including the save folder. It is not limited to the folders you've granted access to. |
| `utility.rememberedPrograms.helpHost` | Programs you chose to remember when a module or Utility workspace asked to start them. Revoke one and you're asked again the next time it starts. A program that's already running keeps running. These approvals are kept on the host and apply on every device you use it from. |

`notInstalled`, `notAllowed` and `hostBusy` are used with the module's name for modules. Everything else reuses existing strings (`timedOut`, `unreachable`, `declinedOnPage`, `askAgain`, `mcpStdioApprovalsClearFailed`, the prompt's buttons).
