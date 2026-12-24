STATUS: PLAN READY

# Plan r2: HTTP MCP tools for scheduled runs (#2612)

Designer, 2026-12-24, base origin/main `217e128bf` (worktree `schedmcp`). Replaces r1 after Gate 1 round 1. Read from source; no test was run. Short paths: `Sch/` = `src/ts/process/utility/schedules/`, `U/` = `src/ts/process/utility/`, `M/` = `src/ts/process/mcp/`, `R/` = `src/ts/process/request/`, `S/` = `server/node/`. "Pick" = one server ticked on one schedule. "Page" = a page a person has open. "Runner" = the headless runner page.

## Summary

- The schedule's device-local arm stores the picks beside `tools` and `files`: server id plus definition hash. No new store. An older build reads the switch as off.
- The review's simpler path is adopted. One run-owned object, `RunServices`, is created before the tool loop is built. It holds one row per pick with its client, state and counters. Listing, calls, revokes and the report all go through it.
- Authority is read again right before the first connection and right after the listing, and twice around the log entry of each call. Any read that shows a revoke closes that server's connection.
- The object talks to servers through public parts of the existing client. `mcplib.ts`, `libraryTransport.ts` and `runServerClients.ts` do not change, so attended results stay as they are.
- Every pick has a row on every exit the runner survives. If the runner dies or the reply cannot be delivered, the page reads the approval log.
- No change to server-side request rules. One PR, three stages. No open product question.

## Requirements and scope

In scope: MC-15072 and MC-16190 to MC-16197, under MC-14240, 14242, 14696, 14697 (as amended), 14216, 14831, 14633, 14823.

Out of scope: #2611, #2613, #2824 (sign-in servers), #2623 (program servers), #2610, and a limit on the number of calls. The 25 rounds, the day-token check, the reply token cap and the run's minutes already apply.

One gap is about time. A single server call has no limit today and the server route is idle for up to 600 s, so one silent server could use up the run's minutes, against MC-16192. A4 adds a limit for unattended calls only.

## Approach and stages

### Stage A: authority, `RunServices`, call check

**A1. Storage and hash.** The arm's `auth` gains an optional `services: [{ id, hash }]`.
- Written only when "May use tools" is on and at least one server is ticked. Absent means off.
- `armAuthOf` accepts at most 64 entries (`SERVER_LIMITS.records`), each with a non-empty string id and a 64-character hex hash, no duplicate id. Anything else reads as no services; `tools` and `files` keep their own values.
- `hash` is `defHash` of the record the card showed when the person ticked it, not recomputed at save. A changed address, key slot or key needs a new tick; a changed name does not (MC-16194).
- The picks never enter the schedule item, its hash, `.bin` or `.rtb`. Restore drops arms whole. An older build that edits the schedule writes an arm without the member, so the switch ends off.

**A2. The object.** `createRunServices` in the new `Sch/runServices.ts`. Its static imports hold no platform module; transport, client and key code load when it connects.

`produce` (`Sch/scheduledRun.ts`) creates it for an item marked `tools` on the runner, before `loopFor`, and does the first arm read. It is kept on the run context, so a failed import or a throwing builder cannot lose it. `LoopRun` passes it on, and `LoopRun.readAuth` hands every arm read to `sync`.

| Member | What it does |
|---|---|
| `sync(read)` | The first readable arm defines the rows, in library order, with names taken from the raw library list. Later reads never add a row. A row whose pick is gone, has another hash, or whose switch is off goes out as `turned-off`. An unreadable read changes no row |
| `open(readAuth)` | Prepares, connects and lists (A3). Returns the tools to offer. Never rejects |
| `ready(url)` | Synchronous: the row is open, and the live record is unique, http, not OAuth-bound and has the pick's hash. A changed record goes out as `changed` |
| `call(url, name, args)` | Sends one call, counts it and judges its result (A4) |
| `report()` | The `external` member (B1), or null when there are no picks and the arm was readable |
| `close()` | Closes every client. Idempotent |

- A row is `waiting`, `open` or `out`. One private function moves a row out: it stores the reason, closes the transport and drops the client. The first reason wins, and a row never comes back in the same run.
- A Stop or the time limit (`run.signal`) closes every client.
- `close()` runs before the reply is delivered and again in `runClaimed`'s `finally`.
- The object does not use the workspace client registry (`runServerClients.ts`). The registry is keyed by workspace and reacts to edits made on the same page, which the runner page does not make. The live hash check in `ready` covers a changed record whatever changed it.

**A3. `open`, in this order.** After every await it checks for a Stop.

1. For each waiting row: record unique and readable, else `removed`; kind http, else `program`; hash equals the pick, else `changed`; not `oauthBoundShape`, else `sign-in`. Only then address, key slots and a final hash check. This entrance has no bearer parameter.
2. A `${NAME}` reference in a key or address is refused with the existing `assertNoSecretRef`, before any request.
3. Fresh arm read, then `sync`. Unreadable: every remaining row goes out as `permission-unread`. Then the first connection starts, with no other await between.
4. All remaining rows connect and list in parallel under the existing 20 s budget. A row not ready in time is `timed-out`.
5. Second fresh arm read, then `sync` and the hash check. A row that fails is closed and offers nothing. Unreadable is handled as in step 3.
6. Tools are taken in library order. Every built-in tool name is reserved, whether or not this run offers it. Existing caps and name rules stay (`admitTools`). Tools left out are counted per row. A server with no usable tool is `no-tools`.

The address and key checks of step 1 are shared: the notice-free part of `prepareHttpRef` (`U/runServerTools.ts`) becomes an exported function that returns a code. The workspace listing keeps its signature, maps each code to today's notice, and builds its bearer after it as today.

`assembleRunScope` and `advertisedFor` gain a separate `services` input. It is honoured only without a workspace and not read-only, only for `wsmcp:http`, and is appended last. Sub-tasks are read-only and never get it. If a later step of the builder throws, the clients are closed by `runClaimed`.

**A4. One call.** `UnattendedRun` gains an optional `services` port (`ready`, `call`); `UnattendedSnapshot` gains the picks.

1. Budget check and classification, as today.
2. Fresh arm read, which also runs `sync`: a revoked server is already closed here. Unreadable: `tools-off`, as today.
3. Gate. Tools off: `tools-off`. `wsmcp:http/<id>/<hash>` continues only when a pick has the same id and hash; else the new reason `services-off`. `wsmcp:stdio` and all other network classes stay `class`.
4. Advertised, not read-only, not winding down, as today.
5. Separate branch for an unattended `wsmcp` call, before any workspace policy, saved approval or dialog. A loop with a workspace is refused `class`. `ready` must be true; if not, the model is told the server is not available for the rest of this run, the call is `refused`, and no exception row is added because the server's own row reports it.
6. Not stopped. Awaited log entry with existing values: `covered`, `settings`, `srv` = id and hash. Not writable: `log-unwritable`, nothing is sent.
7. Fresh arm read and gate again, then `ready` again. A failure here writes a second entry with the existing decision `revoked` (`settings`), which marks that the allowed call was not sent.
8. `dispatchGate`, then `call`, with no other await in between.

A revoke during a call does not recall it (MC-14243).

**What `call` does.** It uses the client's public `checkHandshake` and `request('tools/call', ...)` instead of `callTool`, so it sees the whole JSON-RPC answer, `isError` included. The object also passes its own `fetch` to `createLibraryTransport` (existing parameter). That function counts the request body's UTF-8 bytes and notes the HTTP status or thrown error of the latest request. A POST whose body has no `method`, which is an answer to a server's `ping`, is not noted. Model tool calls run one at a time in every provider path, so the note belongs to the call. It is cleared before each call.

The call counts as failed when it starts and is corrected only by a success:

| What happened | Row | Loop outcome | Counted |
|---|---|---|---|
| Nothing sent, or the request threw | out: `unreachable`, `private-address` or `bad-address` | `refused` | failed |
| No answer after `SERVICE_CALL_BUDGET_MS` (120 s) | out: `timed-out` | `refused` | failed |
| 401 or 403, own key sent | out: `key-rejected` | `refused` | failed |
| 401, no own key | out: `sign-in` | `refused` | failed |
| 403 without a key, any other HTTP error, a JSON-RPC error, no `result`, or a cut answer | stays open | `error` | failed |
| Result with `isError: true` | stays open | as today, from its text | failed |
| Any other result | stays open | as today | success |
| Stop or run time limit during the call | closed by the signal | `stopped` | failed |

- `refused` does not count toward the five-errors limit, so a dead server cannot end the run. Later calls to an out server stop at step 5 without a send.
- The status decides before the body is read, so a 401 with a JSON body and no `error` is not a success.
- The same status rules apply to the listing. There, any other HTTP error or a failed handshake is `server-error`.
- Error texts to the model are the ones attended runs use. `callWorkspaceServer` in `mcp.ts` hands an http call to the port only when the loop is unattended.

### Stage B: record, import, report

**B1. Member `external`** on the record's blob, beside `tools`:

`{ v: 1, servers: [{ name, calls, failed, bytes, tools?: [{ name, calls, failed }], moreTools?, left?, why? }], rest?: { servers, calls, failed, bytes }, unread?: true }`

One row per pick, also for servers never called. At most 16 tool rows per server. Names go through `clipToolName`. No id, hash, address, header, argument or error text. `bytes` covers request bodies only, including handshake, listing and re-sends.

| `why` | When |
|---|---|
| `unreachable` | no answer, or the server route is not available |
| `timed-out` | listing or call limit passed |
| `key-rejected`, `key-missing` | refused by the server; or absent, unreadable or a `${NAME}` reference |
| `sign-in` | OAuth-bound, or 401 with no key of its own (#2824) |
| `program` | local program (#2623); defensive, the card offers none |
| `private-address` | the host does not allow private addresses |
| `bad-address` | invalid, plain http to a public host, or a refused redirect |
| `server-error` | the server answered the connection or listing with an error |
| `changed`, `removed` | definition differs from the tick; or no longer in the library |
| `no-tools` | connected, but offers no usable tool |
| `turned-off` | revoked after the run started |
| `permission-unread` | the arm could not be read around the listing |
| `not-tried` | still waiting or not yet offered when the run went on or ended |
| `not-needed` | offered, never called (MC-16197) |

A row may have calls and a `why`.

**B2. What each way of ending reports** (F2)

| How the run ends | What the person sees |
|---|---|
| Skipped, missed or stopped before the work starts | Nothing new; no server was contacted |
| Loop not built (import, folder step or builder throws) | Failure notice: every pick; `not-tried`, or the reason it already has |
| Arm unreadable at the start and again in the builder | The run goes on without tools, as today. The reply or notice carries `unread`: permissions could not be read, no tool and no server was used. This line also appears on schedules without picks, because the picks are unknown |
| Switch or pick gone at the first read | Nothing; the person turned it off. Gone at a later read: `turned-off` |
| Stop or time limit during listing | Failure notice: servers not yet offered are `not-tried`; failed ones keep their reason |
| Reply | Summary on the reply |
| No reply for any other reason (provider error, rounds, tool errors, day tokens, Stop, time limit) | Failure notice with the same summary, under every policy |
| Restore during the run | Nothing, as today |
| Runner killed, or reply not delivered | Notice from the approval log (B7) |

**B3. Limits.** The member is at most 12 KiB. While it or the 32 KiB header line is too large, in this order: drop tool rows from the last server up (into `moreTools`); move `tools.exceptions` rows into `more` as today; shorten server names to 16 code points; last, fold rows from the end into `rest`. 64 servers with ordinary names fit before the last step. The reply is always sent and totals are never dropped. A member the turn budget cannot hold beside the full text shortens the text, as today.

**B4. New token.** A record with `external`, or with a `services-off` exception, names `external-transfer` in `needs`. Both `KNOWN_NEEDS` lists learn it (`S/scheduleOutbox.cjs`, `Sch/scheduleIntake.ts`). A page from before the update then holds the record. `exception-report` still requires `tool-outcomes` and carries both. When no tool report exists, it carries an empty `tools` member. Records without external data are byte-identical to today.

**B5. Import.** The page rebuilds the member field by field: types, ranges, at most 64 servers and 16 tool rows, names clipped again. An unknown `why` that is a short lower-case token is kept and shown as "could not be used". A malformed member imports the reply without a summary and shows a warning. The rebuilt member is saved as `external` on the assistant turn. It never reaches a model prompt.

**B6. Run without a reply.** `reportWithoutReply` also sends when `report()` answers a member, whatever the policy. Under `skip` the refused calls stay unshown. The page holds these reports in one staying notice whose button opens a dialog with the same summary component as the reply (MC-16195). At most 20 are held, by run id; more are counted.

**B7. No record possible.** For a failed outcome with reason `interrupted` or `not-delivered`, `reportRunServers` reads the approval log by run id and lists the servers and tools of `covered` entries for `wsmcp:http`, using the notice of B6 (MC-16196). A `revoked` entry cancels the `covered` entry of the same tool and server before it. The text says these calls were let through and that results and amount are not known. Names come from the library, else "a removed server". If the log has nothing for the run, nothing is shown: servers that could not be used are never in the log. A full summary of the same run replaces this entry.

### Stage C: card and copy

"External services" is the third switch, shown with the other full controls when the page's server offers the library route (new check in `scheduleToolHost.ts`), and disabled while "May use tools" is off.

| State | Card |
|---|---|
| Turned on | Library HTTP servers in library order, name and host only, none ticked |
| On, nothing ticked | Hint; saved as off |
| No HTTP server in the library | One line saying so and where to add one |
| Needs sign-in | Listed, cannot be ticked, with the reason. One ticked earlier can be unticked |
| Key missing, or private address not allowed by the host | Can be ticked, with a warning |
| Edited since the tick | Shown unticked with "changed, tick again" |
| Ticked server deleted | One line with the count; gone after the next save |
| Program servers | Not listed |

Strings (English under `scheduledRuns`; wording per `docs/workflow/ui-copy.md`):
- Card: label, help, every state above, and the MC-16191 warning (allows all tools of a server, also ones it adds later; they may send, change or delete data there without asking).
- Summary: heading; per server the tools, calls, failures and "about N KB sent"; tools left out; folded totals; one line per reason; the generic reason; permissions not read; summary could not be read.
- Notice: title, button, dialog heading, the "not known" text; the reason text for `services-off`.

The translator writes the seven other locales in this PR. Help text that says scheduled runs cannot use MCP servers changes with it.

## Expected files

- **A:** new `Sch/runServices.ts`; `Sch/scheduleState.ts`, `Sch/runCommands.ts`, `Sch/scheduledRun.ts`, `Sch/unattendedRun.ts`, `U/runServerTools.ts`, `U/runScope.ts`, `U/advertisedFor.ts`, `M/unattended.ts`, `M/toolAuthorize.ts`, `M/mcp.ts`, `R/toolLoop.ts`.
- **B:** new `Sch/schedExternal.ts` (type, fitting, strict reader); `Sch/schedTools.ts`, `Sch/scheduledRun.ts`, `S/scheduleOutbox.cjs`, `Sch/scheduleIntake.ts`, `Sch/nodeIntakeHost.ts`, `Sch/scheduleToolReport.ts`, `Sch/runNotices.ts`, new `Sch/heldRunServices.svelte.ts`, new `src/lib/Utility/ScheduledReplyServices.svelte` and a dialog, `src/lib/Utility/UtilityScreen.svelte`, `src/App.svelte`.
- **C:** `src/lib/Utility/ScheduleRunCard.svelte`, `ScheduledRunsSection.svelte`, `Sch/scheduleToolHost.ts`, `Sch/runCopy.ts`, `src/lang/en.ts` and `cn`, `de`, `es`, `ja`, `ko`, `vi`, `zh-Hant`.
- **Must not change:** `M/mcplib.ts`, `M/libraryTransport.ts`, `M/runServerClients.ts`, `M/toolAudit.ts`, `S/libraryProxy.cjs`, `S/runnerWriteGuard.cjs`, `applySecretRefs` and the proxy route in `S/server.cjs`, `.bin` code.

## Invariants and compatibility

1. A tool call is sent only with all of: `tools`, a pick with equal id and hash, a live record with that hash, an open client, and a log entry already written.
2. Connection traffic (handshake, tool list, `ping` answers) needs a pick seen by the arm read just before the first connection. It has no log entry. It stops when any later arm read shows a revoke.
3. A run never holds a workspace id because of picks. Attended results, texts and files are unchanged.
4. No key, token, header, address or argument in a log entry, record, turn, notice or console line added here. New console lines carry a reason code only.
5. A sign-in server is skipped before any token read, key read or send.
6. Every pick appears in the reply summary or the failure notice, whatever the policy, except where no record can arrive (last two rows of B2). There the log is the limit MC-16196 accepts.
7. The summary never costs the reply, and a reply is never imported without a sign that its summary was unreadable.
8. Upstream `.bin`: utility conversations are already left out whole and named in the warning. store2 and `.rtb` carry the turn member as it is; it contains server and tool names. An older fork build keeps it and does not show it.
9. The runner's writes stay the log and Undo copies (MC-14823).

## Acceptance scenarios

- **S1** A schedule made before the update, or edited in an older build: external off, run as before.
- **S2** Two servers ticked: the run calls both; the reply shows calls, failures and amount per server.
- **S3** Without any one of tools, services, the pick or the matching hash: nothing is sent to that server.
- **S4** A revoke before the listing: nothing is sent. During the listing: no tools offered, connection closed. During the run: the next arm read closes the connection and the call is refused, also when the change lands during the log write.
- **S5** Approval log not writable: no call is sent.
- **S6** Each reason of B1: the run continues, the reply names server and reason, also under `skip`.
- **S7** A sign-in server is ticked by hand-edited state: skipped with no send.
- **S8** A server dies, hangs or rejects its key mid-run: the run ends with a reply, the server is not called again. A tool error keeps the server and counts as failed.
- **S9** A server offers `folder_write` or `delegate_task`, or two offer the same name: built-ins and the first server win.
- **S10** A sub-task sees no server tool.
- **S11** Each row of B2.
- **S12** Page from before the update is open: the record waits and is imported completely after reload.
- **S13** 64 servers, long names, many tools: the reply arrives and every server has its reason.
- **S14** Restore: picks are gone, the switch is off.
- **S15** Card states of stage C.
- **S16** Workspace conversations use their servers as before.

## Required tests

**RR**: regression reproducer on base `217e128bf`, through exports that exist there. All five are DESIGNED, NOT DEMONSTRATED; they reproduce the missing behaviour, not a crash. **CG**: compatibility guard, may pass before and after. **NEW**: guard for a new rule; its proof is its mutant.

New files: `runServices` = `Sch/tests/runServices.svelte.test.ts` (the real object, client, transport and key checks over a scripted `fetch`, as in `runServerToolsNode.svelte`). `gateServices` = `M/tests/unattendedServices.test.ts` (real `callMCPTool`, authorization and log around the real object).

| Id | Scenario | Class | Test file; expected base failure (RR) or what it proves | Fixture |
|---|---|---|---|---|
| T1 | S2, S3 | RR | `M/tests/unattendedGate`: `wsmcp:http` with an equal pick continues. Base answers `class` | Real `buildWorkspaceServerUrl` and `defHash` |
| T2 | S11 | RR | `Sch/tests/nodeRunnerRun`: arm with a pick, `skip`, no refused call, run fails: one `exception-report` with both tokens and the server's row. Base appends none | That file's rig and loop seam |
| T3 | S12 | RR | `src/ts/storage/tests/nodeOutboxToolOutcomes`: a reply and a report naming both tokens are stored and listed. Base answers 400 | Headers from the real builders |
| T4 | S2, S12 | RR | `Sch/tests/nodeIntake`: a listed reply naming both tokens is imported and its turn has `external`. Base holds it as `needs` | The file's listed-record fixture; a second NEW case uses the real server |
| T5 | S1, S2 | RR | `Sch/tests/runCommandsStateFile`: create with services writes them into the arm and reads them back; item and hash do not change. Base arm has no `services` | Real command |
| T6 | S3 | NEW | `M/tests/unattendedGate`: tools off with an equal pick, no pick, other id, other hash, `wsmcp:stdio` with the pick's own id and hash, and every other network address are refused with the exact reason | As T1 |
| T7 | S1 | NEW | `Sch/tests/scheduleStateNode`: malformed, partly valid, duplicate and 65-entry lists read as no services; `tools` and `files` survive | State JSON as the server stores it |
| T8 | S1, S14 | CG | Same file: an arm without the member reads as today. `scheduleRestoreClearNode`: clear leaves no picks | Base-shaped arm; arm from T5 |
| T9 | S4 | NEW | `runServices`: pick removed between the first read and the connection: zero sends, `turned-off` | Arm changed while a key read is held |
| T10 | S4 | NEW | same: pick removed while `tools/list` is held: no tool offered, client closed, `turned-off`. An unreadable second read: `permission-unread` | Held answer |
| T11 | S4 | NEW | same: legacy SSE server open, `sync` with the pick gone, then a server `ping`: no POST | SSE part of the reviewer's probe |
| T12 | S4 | NEW | `gateServices`: pick removed, or record edited, while the log write is pending: nothing sent; the log has `covered` then `revoked` | Held log write |
| T13 | S5 | NEW | same: unwritable log gives `log-unwritable`, nothing sent; on success the entry is stored before the send | Failing and recording store |
| T14 | S3 | NEW | same: record edited after listing: refused, nothing sent, `changed`. A loop whose workspace offers the server and holds a saved "always" for the tool: `class`, nothing sent, no dialog | Raw record edit without `invalidateServerClients`; for the workspace case the run's workspace clients are begun and the grant is saved by the real writer |
| T15 | S8 | NEW | same: a throw, 401 as text, 401 JSON without `error`, 403 JSON: one send over six calls each, right reason, `refused`, error count stays 0 | Synthetic key; probe responses |
| T16 | S8 | NEW | same: HTTP 500 with `{"code":500,"message":"Internal Error"}`, a JSON-RPC error and a JSON answer without `result`: `error`, failed, server kept | As T15 |
| T17 | S8 | NEW | `runServices`: during a good SSE call a `ping` answer gets 401 or throws: the call succeeds, the server stays | As T11 |
| T18 | S8 | NEW | same: a call without an answer ends at 120 s as `timed-out` | Fake timers |
| T19 | S6 | NEW | same: each listing reason gives its exact code while a healthy second server is listed; 401, 403 and 500 covered; a `${NAME}` key sends nothing | Records from the library model |
| T20 | S7 | NEW | same: OAuth-bound pick: `sign-in`, zero sends, no token read | Record as `mcpServerModel` writes it after sign-in |
| T21 | S9 | NEW | same: reserved names left out though this run does not offer them; one name from two servers goes to library order when the second answers first; `left` right; 128 cap holds | Two scripted servers |
| T22 | S10 | NEW | `U/tests/advertisedForUnattended`: services only without workspace, never when read-only, `stdio` dropped | Existing inputs |
| T23 | S2, S6, S8 | NEW | `runServices`: one row per pick with right counts for success, `isError: true`, JSON-RPC error, dead, revoked and never called; bytes equal the UTF-8 length of every POST body | Multi-byte arguments |
| T24 | S11 | NEW | `nodeRunnerRun`: `loopFor` rejects before `open`, and after a server connected: one report naming every pick, clients closed | Rig; second case opens the real object |
| T25 | S11 | NEW | same: arm unreadable from the claim on: the reply carries `unread` and no servers | Port seam whose snapshot fails |
| T26 | S11 | NEW | `runServices`: Stop and time limit while one server is connected, one waits and one has failed: `not-tried`, `not-tried`, own reason | Held answer |
| T27 | S11 | NEW | `nodeRunnerRun`: clients are closed before the append starts, and after a failure | Held append; closed state read from the object |
| T28 | S13 | NEW | `Sch/tests/schedExternal`: 64 servers with 64-code-point names, 128 tools, escaped and multi-byte names: every name and reason present within limits; order of B3; a full header keeps totals in `rest` | Real producer |
| T29 | S2, S6 | NEW | `runServices`: a marker used as key, header value, address query, argument, tool result, HTTP status text, plain error body, JSON-RPC error message and thrown error, for a listing and a call failure, is in no member, log entry or new console line | Scripted server |
| T30 | S12 | CG + NEW | `Sch/tests/schedRunHeader`: without external data the header is today's (CG); with it, both tokens as needed (NEW) | Existing capture |
| T31 | S6, S12 | NEW | `nodeIntake`: a damaged member imports the reply without a summary and warns; extra keys, bidi and long names are cleaned in the saved turn; unknown `why` kept | Real member, then damaged |
| T32 | S2 | CG | `rtbExportConversations`, `binExportConversations.svelte`, `nodeIntake`: `.rtb` keeps the member, `.bin` names the left-out conversations, the next prompt has no `external` data | Imported turn |
| T33 | S11 | NEW | `Sch/tests/scheduleToolReport`: a `skip` report with `external` holds one notice and shows no refused calls; the same run is held once | T2's record |
| T34 | S11 | NEW | `Sch/tests/scheduleRunChanges`: `interrupted` and `not-delivered` list let-through servers and tools; a `covered` cancelled by `revoked`, another run's entries, `timeout` or an empty log show nothing | Entries from the real `appendAuditAwaited` |
| T35 | S15 | NEW | `ScheduleRunCard.svelte.test.ts`: every card state; nothing ticked at first; saved hash is the one shown, also when the record changes before save | Records as T19 |
| T36 | S2 | NEW | new `src/lib/Utility/tests/ScheduledReplyServices.svelte.test.ts`: rows, reasons, generic reason, markup in a name shown as text | Member from the real producer |
| T37 | S16 | CG | Unedited: `runServerTools.svelte`, `runServerToolsNode.svelte`, `runServerOAuth.svelte`, `toolAuthorizeWorkspaceMcp`, `runServerClients`, `libraryTransport*`, `mcplib.*`, `nodeLibraryProxy`, `nodeLibrarySender`, `nodeRunnerBackstop`, `localeParity` | None new |
| T38 | S16 | CG | `M/tests/mcp.workspaceServer`, new cases: attended results for `isError: true`, a throw, 401 JSON without `error` and a slow call are exactly today's text and outcome | The file's `store` helper |

## Mutants to kill

Each was checked against its fixture by reasoning: the last column says what the named test sees when the rule is broken.

| Id | Mutant | Must fail | Why the fixture fails |
|---|---|---|---|
| X1 | Gate compares only the id | T6 | other hash continues |
| X2 | Gate judges the pick before `tools` | T6 | tools off with an equal pick continues |
| X3 | Gate lets `wsmcp:stdio` through | T6 | same id and hash, so only the kind can refuse |
| X4 | `armAuthOf` keeps the valid part of a list | T7 | partly valid list returns picks |
| X5 | Arm read before the first connection removed | T9 | the handshake is sent |
| X6 | Arm read after the listing removed | T10 | tools are offered |
| X7 | `sync` marks a row but does not close it | T11 | the `ping` is answered with the key |
| X8 | Arm read after the log entry removed | T12 | the call is sent |
| X9 | `ready` after the log entry removed | T12, record case | the call is sent; the arm is unchanged |
| X10 | Log entry not awaited, or its failure ignored | T13 | sent before or without the entry |
| X11 | Hash comparison removed from `ready` | T14 | sent; the edit bypasses the registry and nothing else compares |
| X12 | Unattended branch falls through to workspace policy | T14 | the saved "always" covers the call and it is sent |
| X13 | OAuth check removed | T20 | such a record has no own key, so the server is contacted |
| X14 | Names reserved only when offered | T21 | `folder_write` is taken with files off |
| X15 | First server to answer wins a name | T21 | the second one holds it |
| X16 | Services advertised when read-only | T22 | the list is not empty |
| X17 | Dead server stays in the run | T15 | six sends |
| X18 | Dead-server call tagged `error` | T15 | error count is 1 |
| X19 | Status ignored, only the JSON-RPC answer judged | T15 | 401 JSON without `error` is not `key-rejected` |
| X20 | `ping` answers noted like calls | T17 | the server goes out |
| X21 | A JSON-RPC error with code 500 read as a throw | T16 | the server goes out |
| X22 | Call time limit removed | T18 | the call never ends |
| X23 | `isError` ignored | T23 | failed is 0 |
| X24 | Bytes counted as string length | T23 | multi-byte total differs |
| X25 | Never-called pick left out | T23 | row missing |
| X26 | Object created inside the loop builder | T24 | no report when `loopFor` rejects |
| X27 | `close` removed from the `finally` | T24, second case | client still open |
| X28 | `close` before delivery removed | T27 | open while the append is held |
| X29 | Unreadable arm reported as no picks | T25 | no `external` |
| X30 | Waiting rows reported `unreachable` | T26 | exact code differs |
| X31 | Fitting drops the whole member | T28 | rows missing |
| X32 | `why` or a console line built from the server's text | T29 | marker found |
| X33 | Reply `needs` without `external-transfer` | T30 | header checked at the producer |
| X34 | `skip` still returns early | T2 | no append |
| X35 | Import saves the raw member | T31 | extra key in the turn |
| X36 | Log fallback ignores the run id, or ignores `revoked` | T34 | a foreign or unsent call is listed |
| X37 | Card recomputes the hash at save | T35 | the new hash is stored |
| X38 | `isError` or the time limit applied to attended calls | T38 | outcome or text changes |

r1's X9, X17 and X22 are replaced: the OAuth mutant now removes the check, the null-owner rule no longer exists, and `needs` is checked where the header is built.

## Risks and trade-offs

- **Revoke latency.** A revoke is seen at the next arm read: around the listing, and at each tool call of any kind. Until then an open connection may finish the listing or answer a `ping` with its key.
- **403 closes the server.** A key that is valid but not allowed for one tool drops the server for that run. The alternative keeps calling with a rejected key.
- **120 s limit** can cut a slow but working tool. It is one constant. A timed-out call may still have run on the server; it counts as failed and the run is not retried.
- **Library edits on another page** reach the runner only after its current run. Unticking, turning a switch off, or Stop works during a run.
- **Older SSE servers.** One page holds at most two such streams (`NODE_LIBRARY_GET_STREAMS`). A third such server is reported as `unreachable`.
- **Best effort without a reply.** If the `exception-report` cannot be stored after three tries, its details are lost; the log still has the calls. The notice is held in page memory, so a reload before it is read loses the details too.
- **Refactor of attended code.** Splitting `prepareHttpRef` touches the workspace listing. T37 guards it.
- **Rollback.** An older server refuses the new token (400) if a newer runner page is still loaded; that reply ends `not-delivered`. Stored records are kept.
- **Unattended data flow.** A tool result can steer the model toward another ticked server. MC-16191 accepts this; the card's warning is the control.
- **Existing console and request log.** The client already logs the server address, the tool list and SSE events, tool results included. The request log keeps call arguments in page memory, with key headers masked. The runner's output is not stored today and must not be stored without removing those lines.

## Finding dispositions

| Finding | Disposition |
|---|---|
| F1 | ADDRESSED. Reads before the first connection and after the listing (A3 steps 3 and 5); any later read closes the client (`sync`); invariant split in two, without a log entry for connection traffic; T9 to T11, X5 to X7 |
| F2 | ADDRESSED. Object created before `loopFor` (A2); table B2 with `not-tried` and `unread`; T24 to T26, X26, X29, X30 |
| F3 | ADDRESSED. Own `fetch` plus the public `request`, in stage A (A4); 401 and 403 settled for listing and calls; `call` receives server and tool, so `dispatchGate` needs no arguments; T15 to T17, X17 to X21 |
| F4 | ADDRESSED. The object reads `isError` itself and counts the call as failed; the loop outcome and all attended outcomes stay; T23, T38, X23, X38 |
| F5 | ADDRESSED. OAuth mutant removes the check (X13); T14 edits the raw record and no registry stands behind it (X11); T29 has error body, JSON-RPC message, status text and thrown error (X32). Whole table rechecked: r1's X22 would also have survived, because the `nodeIntake` fixtures build their own header (now X33 at the producer). r1's X8 was visible only through spies and now has a fixture that would send (X12). r1's T4 would have failed on the base with a 400 from the server, not as a held record; its fixture is changed |
| E1 | ADDRESSED. Invariant 6 |
| E2 | ADDRESSED. `revoked` entry and "let through" wording (A4 step 7, B7) |
| E3, E4, E5 | ADDRESSED. Named under Risks |
| E6 | ADDRESSED. Status line and Open items |
| Simpler path | ADOPTED, and taken one step further: the object owns its clients, so the workspace registry and shared client files stay untouched. Patching r1 would have needed a null owner, a transport hook, a change to `callTool` and a separate report path |
| Non-blocking notes | ADDRESSED in S4 and T28 |

## Premises

REOPENED in source at `217e128bf`:
- `MCPClient.request` turns a throw into a normal answer; `callTool` returns only `content`; `request` and `checkHandshake` are public; `ping` answers carry no `method`.
- `createLibraryTransport` accepts a `fetch` and calls it once per attempt, after its own refusals.
- Every provider path awaits one tool call before the next.
- `loopFor` imports the builder on demand; a rejection returns before `ctx.report` is set; `reportWithoutReply` returns early for a null report, `skip` and zero rows.
- `readAuth` answers null both for an unreadable state and for the switch being off; the plan tells them apart for `unread`.
- `unattendedGate` answers `class` for network servers; an unattended call that reaches the dialog also ends in `class`, so a mutant that only falls through is visible only with a saved approval.
- `defHash` covers address, user slots and `rev`; `oauthBoundShape` is false for a record with its own key.
- `appendAuditAwaited` is true only after the write; the log view already has text for `covered`, `revoked` and `settings`.
- Both `KNOWN_NEEDS` lists hold only `tool-outcomes`. The same page function serves imported replies and reports, so stage B splits it.
- Imported turns keep unknown members; `boundAssistantTurn` shortens the text first.

INHERITED FROM SIZING, r1 or the Gate 1 verdict: the proxy route accepts the runner's key and never resolves `${NAME}` for it; the log write fits the runner's allow-list; scheduled runs refuse workspace conversations; `.bin` leaves utility conversations out; turn limit minimum is 16 KiB; the runner's console is not stored; after a restore no failed outcome of the old run is shown.

## Open items

- No open product question. Q1 to Q3 and the `not-needed` reading are settled by MC-16194 to MC-16197.
- Technical choices that need no entry: the 120 s limit, "out for the rest of the run", 403 as a rejected key, the 12 KiB limit, and the `unread` line on schedules without picks.
- Not demonstrated: the five reproducers, all mutants, and the size claim of B3 (T28 must confirm it).
