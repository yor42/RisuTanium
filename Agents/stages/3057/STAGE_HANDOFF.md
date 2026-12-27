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
