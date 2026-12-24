# #2612 Stage C hand-back (card and English copy)

Dispatch schedmcp-code-c. Checkout C:\Projects\RisuTanium\.claude\worktrees\schedmcp (claude/schedmcp). No git writes. No independent review claimed.

NOT run: pnpm check, svelte-check, a build, any whole test folder, the full suite. Type correctness of the changed .svelte and test files is unchecked.

## Files changed by Stage C (all CRLF)

- src/lib/Utility/ScheduleRunServices.svelte (new): server list, states, count lines; module export `keptPicks`.
- src/lib/Utility/ScheduleRunCard.svelte: third switch, warning, picks state, `servicesInput`.
- src/ts/process/utility/schedules/scheduleToolHost.ts: `libraryServersAvailable` and `libraryPrivateAllowed` (both `nodeLibraryCaps`, lazy import, failure = false).
- src/lang/en.ts: 13 new keys.
- Tests: ScheduleRunCard.svelte.test.ts (T35 block), schedules/tests/scheduleToolHost.test.ts, ScheduledRunsSection.svelte.test.ts.

ScheduledRunsSection.svelte.test.ts was not named in the brief. Its mock of scheduleToolHost lacked the two new exports, which broke 3 tests; I added them and one case (the row's picks reach the card and come back on Save). ScheduledRunsSection.svelte itself needed no change. runCopy.ts needed no change (Stage B added the `services-off` text).

Stage A and B changes are untouched.

## Card behaviour per state

- Switch "External services": after File operations, full controls only, only when the route check is true. Off for a new run; on when the arm holds picks. Disabled while "May use tools" is off; the warning and list are hidden then.
- On: readable, non-duplicate HTTP records in library order; name (bidi controls escaped) and URL host with port only. None ticked for a new run.
- Nothing ticked: hint; no `services` member is sent.
- No HTTP server: one line with where to add one. Program servers are not listed.
- Sign-in server: reason; disabled when unticked. A server ticked earlier shows ticked (also if its definition changed since) and can be unticked.
- Key missing / private address not allowed: tickable, warning. Private rule is `rowRunState`, the same as the server library (http: private addresses).
- Edited since tick: unticked, "Changed, tick again." The old pick stays in the saved arm until ticked again (new hash), or the switch is turned off.
- Deleted ticked servers: one count line; filtered out of the save.
- Ticked server that exists but cannot be listed (newer-version record, duplicate id): one count line, kept. This state is not in the plan's table; I added it so a kept pick is not invisible.
- Unreadable library (not a list): one line; picks kept.
- Warning (MC-16191) shown while tools and the switch are on; the server group carries aria-describedby to it.
- Accessibility: each checkbox has aria-label = server name, aria-describedby = host plus reason/warning ids, label min-h-11, risu-focus-ring-peer. Rows use a native checkbox because CheckInput cannot take aria-describedby. The switch is a CheckInput with min-h-11.
- Save stays disabled until both capability answers are in.

## Item 6 decision

runCommands writes the arm only from `authority`: with `services` omitted, the new arm has no picks (they are dropped, not kept). So the card holds the picks from `editing.auth.services` with their stored hashes and sends them back:
- route check false or failing: stored picks sent unchanged (deleted ones too);
- library unreadable: same;
- tools off, or switch off: none sent (the person's choice).
No hash is computed at save. This grants nothing new (the run still requires an equal hash). runCommands.ts was not changed.

Remaining limit (pre-existing shape, optional amendment): when the card has no full controls (tool host answers false, or no assistant / preset preview refused) and "Use tools" is left on, it sends no `authority`, and `editRun` then writes an arm with no `auth` at all. That drops the picks together with the tools and file permissions, as it already did for files before this ticket. Fixing it needs a decision plus a change in runCommands.ts or in the MC-15311 rule "leaving the switch on sends no authority"; neither was done.

Turn on again: a "Needs confirmation" row has `auth` = off (readRunState), so nothing is ticked, same as File operations. An Edit of a confirmed row carries `services`. UtilityScreen only creates.

## Help text

I searched en.ts for MCP, server and scheduled: no existing string says or implies that scheduled runs cannot use MCP servers. Nothing corrected. `toolBlockedReason.class` still holds for program and other network tools. `key-rejected` (Stage B) reads "refused access with the saved key" and does not say the key is wrong (checklist item 9: met).

## English strings added (drafts), src/lang/en.ts under scheduledRuns

| Key | Text |
|---|---|
| cardExternalLabel | External services |
| cardExternalNote | Lets the run use the MCP servers you tick. |
| cardExternalWarning | The run can use every tool of a ticked server, including tools the server adds later. These tools may send, change or delete data there without asking you. |
| cardExternalServers (aria label of the list) | MCP servers |
| cardExternalNoneTicked | No server is ticked, so External services will be saved as off. |
| cardExternalNoServers | The server library has no HTTP servers. To add one, choose Manage workspaces in Utility, open a workspace, then choose Server library. |
| cardExternalListUnreadable | This version of the app can't read the server list. Servers you ticked before stay saved while External services is on. |
| cardExternalSignIn | Needs a sign-in, which scheduled runs can't use. |
| cardExternalKeyMissing | Its key is missing. Runs go on without this server until you enter it. |
| cardExternalPrivate | This server doesn't allow its private address. Runs go on without it until the host allows local addresses. |
| cardExternalChanged | Changed, tick again. |
| cardExternalDeleted(count) | 1 ticked server is no longer in the server library. Saving removes it. / N ticked servers are no longer in the server library. Saving removes them. |
| cardExternalHidden(count) | 1 ticked server can't be shown here. It stays saved while External services is on. / N ticked servers can't be shown here. They stay saved while External services is on. |

Copy notes for the maintainer: "This server doesn't allow..." in cardExternalPrivate means the RisuTanium host, next to a list of MCP "servers"; it may read ambiguously. The "where to add one" path comes from WorkspaceManager (the Server library button sits inside a selected workspace) and needs a workspace to exist.

## Test runs (node vitest, --maxWorkers=2)

- ScheduleRunCard, scheduleToolHost, runCopy, utilityEagerGraph: 187 passed, 1 failed (my markup test used a bad selector; fixed). Card alone afterwards: 90/90.
- ScheduledRunsSection, RemindersSettings, UtilityScreen.schedule, runDormancy, scheduleModuleGraph: 163 passed, 3 failed (the missing mock exports above; fixed).
- Final: ScheduledRunsSection, ScheduleRunCard, UtilityScreen.schedule, gateBypassInventory, utilityEagerGraph: 206/206.
- localeParity: 7 failed (ko, cn, zh-Hant, vi, de, es, ja), expected; the lines shown for the new keys are the 13 above. The failure lists also contain Stage B's untranslated keys.

## Mutants

Scratch copy %TEMP%\risu-b715\schedmcp\mut-c (node_modules junction removed with rmdir; the real node_modules is intact). Script mutants-c.py. Baseline 90/90 and 7/7. All killed, no survivor.

| Mutant | Result |
|---|---|
| X37 hash recomputed at save | killed (4 failed) |
| switch default on | killed (11) |
| switch enabled with tools off | killed (2) |
| sign-in row tickable | killed (2) |
| warning text removed | killed (1) |
| changed row kept ticked | killed (2) |
| host line shows the full address | killed (4) |
| tools off still saves picks | killed (1) |
| switch off still saves picks | killed (1) |
| deleted pick kept on save | killed (1) |
| no route drops picks | killed (2) |
| unreadable list drops picks | killed (1) |
| program server listed | killed (2) |
| key warning removed | killed (1) |
| private warning ignores the host setting | killed (2) |
| row description unlinked | killed (4) |
| save does not wait for the route check | killed (20; the mutant also forces the answer true) |
| card reads a route failure as true | killed (1) |
| card reads a private-check failure as true | killed (1) |
| capability failure answers true (seam) | killed (1) |
| private check failure answers true (seam) | killed (1) |

After the mutant run one test line changed (the bidi name is now built with String.fromCharCode to silence a build warning); the card test was re-run in the final batch.

## Omissions and assumptions

- No device or browser look at the layout.
- Six other locales and Korean are untouched.
- A key that is a `${NAME}` reference gets no warning on the card; the run reports it as key missing.
- "Temporarily unavailable" keys count as present (connectionHasKey), as in the workspace server list.
- No amendment is required for this stage; the one above is optional. No write-guard refusal.
