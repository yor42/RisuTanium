# #2612 sizing: HTTP MCP tools for scheduled runs

Session packet, 2026-12-24. Base `origin/main` 217e128bf, worktree `schedmcp`. Read from source; nothing executed. Tier 2: security enforcement (what an unattended run may send outside) and a persisted record format.

## Rulings
MC-15072 (third switch, off by default, transfer visible), MC-16190..16193 (`Agents/mc/schedmcp.md`). Still in force: MC-14240 (the schedule row is device-local, never in the definition, `.bin` or `.rtb`), MC-14242, MC-14696, MC-14697 (amended by MC-16192 for unusable servers), MC-14216 (the runner refuses `${NAME}`), MC-14831 (MCP key slots refuse `${NAME}`), MC-14633 (an older build runs tool-free), MC-14640 (no guard against plugin providers), MC-14823 (runner write allow-list).
Scope cuts that do not bind this ticket: MC-14824. Out of scope: #2611, #2613, #2824, #2623, #2610.

## Premises of the ruling, checked in merged code
| Premise | Result |
|---|---|
| Server path exists | Yes. `server/node/libraryProxy.cjs`; page sender `nodeLibraryFetch` in `src/ts/network/untrustedFetch.ts`. The route takes any key `checkAuth` accepts; the runner is not refused. `applySecretRefs` (`server.cjs`) never resolves `${NAME}` for the runner |
| Unattended loop exists | Yes. `src/ts/process/utility/schedules/unattendedRun.ts`, `src/ts/process/mcp/unattended.ts`. `unattendedGate` answers `class` for a network server |
| An assistant has servers | NO. Servers are references in a workspace's config (`resolveMcpRefs(workspaceConfigOf(id), ...)`); scheduled runs refuse a conversation with a `workspaceId` (`scheduledRun.ts`, `schedulePrepare.ts`, `scheduleIntake.ts`, `scheduleReconcile.ts`). Answered by MC-16190 |

## Obstacles the plan must resolve
1. `listWorkspaceServerTools`, `isServerOffered`, `beginRunServerClients`, `readServerStamp` and the `wsmcp:` branch of `decideToolCall` are all keyed by a workspace id, and `wsmcp` calls are refused without `toolLoop.workspace`. `advertisedFor` drops `servers` without a workspace. Giving the run a pretend workspace would also open the workspace tools: not acceptable.
2. `decideToolCall` for an unattended run ends in `class` at the dialog. A covered server call needs its own awaited audit entry before it runs (as `covered()` does for `wsmcp`); an unwritable log refuses (`log-unwritable`).
3. Arm `auth` is `{tools, files}`, read by `armAuthOf` (`scheduleState.ts`), which ignores unknown members, so an older build reads the switch as absent (off). Written only through `makeArm`/`writeArm`. The authority is read fresh per call (`readAuth`).
4. Session proposal, not a ruling: bind each ticked server to its definition hash, as an attended "always" is bound, so an edited address does not inherit the permission. The card and the report must then say why the server is off.
5. The record's `tools` member: `readToolsMember` rejects an unknown `reason` as a whole, and D0 D-13 asks for a new `needs` token for a new code (`KNOWN_NEEDS` in `scheduleOutbox.cjs` and `scheduleIntake.ts`). Unknown extra members are ignored. `TOOLS_MEMBER_BYTES` is 4096 and `fitHeader` may drop the whole member: a dropped transfer summary would break MC-16193, so the plan states what is kept.
6. The summary is saved with the imported turn: a new persisted, fork-only turn member. Trace `.bin`, `.rtb`, store2 and the leave-out warning.
7. `reportRecord` shows nothing for policy `skip` or without exceptions: MC-16192 needs its own path.
8. A run that dispatched a call is never retried (`dispatchGate`). A failed run reports through `exception-report`; a run killed with its runner cannot. The plan says what is visible then (the audit log entry is written before the call).
9. OAuth-bound servers: attended Node pages use them since #2625. The runner must skip them before any token read or refresh (#2824). stdio is skipped silently on Node today; here it must be reported if it can be ticked at all (the card offers HTTP servers only).
10. Day-token budget: tool results enlarge the prompt; the between-round check already covers it. No new limit is asked for.
11. Sub-tasks (`delegate`) are read-only and must not see server tools.
12. Server and tool names in card and report are untrusted text (`clipToolName`, bidi escape).

## Security questions for both gates
Server-side request rules unchanged and not widened; credentials never in a log, report, record or on the page; no way to a server without all of: "May use tools", "External services", the ticked server, its current definition; revoke takes effect on the next call; restore clears it.

## Stages (proposal)
A: authority (arm, gate, listing without a workspace, audit). B: record, import and report. C: card and copy, 8 locales. One PR.
