# Stage handoff: #3057 part 1 (limits of files, MCP servers and tools)

- Deliverable: the PR of branch `claude/limits2`, "Refs #3057". Rows L13, L28, L30 and L31. The issue stays open for parts 2 and 3.
- Rulings: MC-17130 to MC-17133 in `Agents/mc/limits2.md`; whether to lift the limits: MC-17082, MC-17083.

## What each row does

| Row | Result | Where |
|---|---|---|
| L13 | The assistant reads, searches and edits folder files up to 5 MiB. Undo copies and the write guards are the same ones as before | `folderclient.ts`, `folder/folderGate.ts` |
| L28 | An http server at a host name or in 100.64/10 works after one warning for that server and origin; also in Import MCP | `library/mcpServerRecord.ts`, `mcpServerNetworkConsent.ts`, `moduleAddress.ts`, `mcp.ts` |
| L30 | Settings for tools per server, tools per reply, result size and start time; 2 minutes until a program has started once | `mcpLimits.ts`, `McpLimitsSetting.svelte` |
| L31 | The tool rounds setting also counts in chats and scheduled runs | `request.ts`, `unattendedRun.ts`, `toolLoop.ts` |

## Decisions in the code

- `admitServerUrl(url, lanAllowed, confirmed)`: the local network permission never replaces `confirmed`, and `confirmed` never admits a private IP address. A public IP address over http stays refused.
- Consent for a module's server is stored as `module:<module id>` with its origin in `consent/mcp-server-network.json` on the device. Only Import MCP writes it, after the warning. Only then does `moduleSend` use the native path that reaches private addresses, and that path refuses a redirect to another origin. Cards, plugins and all other modules keep the untrusted path.
- The limits are in `consent/mcp-limits.json` on the device. A file this build cannot read is never overwritten.
- The Node server ends a program that never answered its first request after 11 minutes (was 2), so the page's own start time decides.
- No database field and no Rust change.

## For part 2 (L14, L29)

- L30's file and settings block are the place for more per-device MCP values.
- L14: all workspace text loads at start, so a value must never stop the app from starting.
- L29: a command that comes with a module, card or restored backup still asks.
- Start only after the maintainer is asked (MC-3621, MC-3622).

## Review

One independent review of 221b9ef07 (reject with three small findings and two editorial ones, all fixed in one round; nothing on saved data, keys or outsiders). The five changes that broke no test at the review now each fail a test.

# Part 2a: own programs (L29)

- Deliverable: the PR of branch `claude/limits3`, "Refs #3057". Row L29 only. L14 follows in its own PR, because it touches how workspaces are saved (Tier 2). The issue stays open.
- Rulings: MC-17210, MC-17211 in `Agents/mc/limits3.md` (L14: MC-17212, MC-17213); whether to lift the limits: MC-17083.

## How it works

- The user adds a program in Advanced Settings, "Own programs", after one warning. An entry is one bare name or one full path, never arguments, a `.cmd` or a `.bat`. Being listed is not consent: every question that existed before is still asked.
- Desktop: the list is `consent/mcp-own-programs.json` on the device (`ownPrograms.ts`). `mcp_own_program_allow` (`src-tauri/src/own_programs.rs`) reads that file itself at every start and then adds one runtime `shell:allow-spawn` capability for exactly that program. No capability file changed. The permission lasts until the app ends; a removed program is refused at its next start.
- Node server: the list is `save/__mcp-own-programs.json`, changed by the `own-*` routes of `/api/mcp-programs/`, only with `RISU_MCP_PROGRAMS=1`. `start` reads it every time (`mcpPrograms.cjs`, `mcpProgramLaunch.cjs`).
- Backups leave both lists out. A restore neither changes nor clears them. A file that cannot be read admits nothing and is never overwritten.
- The entry rules exist three times (page, native, server); `ownProgramVectors.json` holds the shared cases. Change all three together.

## For #3047 (local programs in scheduled runs)

- The check for "may this program start at all" is `programListed(command)` on the page and `mcp_own_program_allow` natively; `spawnStdioClient` already calls the native one. A scheduled run needs both, and its own consent on top.

## For part 2b (L14) and part 3 (L15, L16)

- L14: see part 2b below.
- L15 and L16 are not started. Start only after the maintainer is asked (MC-3621, MC-3622).

# Part 2b: workspace limits (L14)

- Deliverable: the PR of branch `claude/limits3b`, "Refs #3057". Row L14 only. The issue stays open for part 3 (L15, L16).
- Rulings: MC-17212, MC-17213 in `Agents/mc/limits3.md`; whether to lift the limits: MC-17083.

## How it works

- The user sets four limits in the workspace manager, "Workspace limits". They are in `consent/workspace-limits.json` on the device (`workspaceLimits.ts`), never in the database, `.bin` or `.rtb`. A file this build cannot read is never overwritten.
- The limits only stop growth, in `commitWorkspaceChange`. Nothing that loads, restores, syncs or merges workspaces reads them, so larger data stays whole and an over-limit file, workspace or total can still shrink. Keep it that way: a check in a load path could stop the app from starting or lose data.
- Callers read the limits and pass them in; a call without limits takes the starting values.
- The save encoder's workspace memo has no cap. The pruning at each adoption bounds it to the text the database holds. A cap below the stored text makes every save hash the pushed-out files again.
- A workspace can hold 10,000 files. Code that reads every file uses `readWorkspaceFiles`, never a lookup by path per file.
- No saved format changed.

## Phones

- `WORKSPACE_PHONE_MAX_MIB` is the highest workspace size and total on a phone or tablet. It is 500, the largest size tried on a Note 9 (Android 10, 6 GB RAM, 2026-12-27, release build of 9d2bd5700). Change the wiki table with it.
- 100, 250 and 500 MiB in workspaces of 25 MiB, and 100 MiB in one workspace of 10,000 files, each restored from an `.rtb` and then started 3 of 3 times without losing the app. At 500 MiB the restore took about 2 minutes, a start 33 to 36 s until the page answered, and the page's memory peaked at 1.8 GB.
- That text was half English, half Korean. One curly quote or emoji makes the page hold a whole file at two bytes per character. 500 MiB of such text, on the second Note 9, restored and started 5 of 5 times, 36 to 43 s until the page answered, with a peak of 2.4 GB.
- Not tried on a phone: one workspace above 100 MiB, sizes above 500 MiB, and phones with less memory.

# Part 3b: skills and servers without a workspace (L16)

- Deliverable: the PR of branch `claude/limits8`, "Refs #3057". Row L16 only. The issue stays open until L15 (`claude/limits7`) is done too.
- Rulings: MC-17310, MC-17311 in `Agents/mc/limits8.md`; that it is built at all: MC-17082. Sizing: `SIZING-L16.md`.

## How it works

- "Skills and servers" beside the workspace choice opens one list for all Utility and Hybrid chats without a workspace (`LooseTools.svelte`). It is `consent/loose-tools.json` on the device (`library/looseTools.svelte.ts`), never in the database, `.bin` or `.rtb`. A file this build cannot read offers nothing and is never overwritten.
- A tick holds the content hash. A server or own skill changed since, by an edit, a restore or a sync, offers nothing until it is ticked again, so a restored or synced change needs a new tick (for an own skill the hash in its record is compared). Bundled skills follow app updates.
- `LOOSE_SCOPE` (`library/looseRun.ts`) stands where a workspace id stands: server clients, program start and its approval, saved "always" grants. It is never put on `toolLoop.workspace`, so these runs have no workspace file tool, script, deny rule or hook. Keep it that way.
- `markLooseRun` is the only way a run gets the scope, and only the attended conversation calls it. `loose` is its own input of `assembleRunScope` and `advertisedFor`, so `skills` and `servers` still offer nothing without a workspace.
- Every question of before is still asked. A chat with something ticked is hidden from request plugins the user did not allow, like a workspace chat; the hint of that plugin setting says so.

## Checked

- One independent review of 9db6ba27d (two blocking points, both about CI and one hint text; nothing on saved data, keys or outsiders), all fixed in one round.
- Real app on Windows, own identifier and empty profile, synthetic skill, program server and model, 2026-12-28: panel, program and tool questions, "always", skill file, untick, Hybrid, restart, workspace chat with its own list, server changed after its tick.

## For #3046 (scheduled runs)

- A scheduled run gets nothing from this list; `unattendedRun.test.ts` proves it for Utility and Hybrid. A schedule keeps its own ticks. Do not call `markLooseRun` there.
