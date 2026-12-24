# #2612 Stage B hand-back

Dispatch schedmcp-code-b. Checkout C:\Projects\RisuTanium\.claude\worktrees\schedmcp (branch claude/schedmcp, base bb26b6dcc). No git writes. No independent review claimed.

pnpm check, svelte-check, a build and the full suite have NOT run.

Sch = src/ts/process/utility/schedules.

## Files changed by Stage B

New:
- Sch/schedExternal.ts (member types, fitting to the limits, field-by-field reader)
- Sch/heldRunServices.svelte.ts (held notice state)
- src/lib/Utility/ScheduledReplyServices.svelte
- src/lib/Utility/ScheduledServicesDialog.svelte
- Sch/tests/schedExternal.test.ts
- src/lib/Utility/tests/ScheduledReplyServices.svelte.test.ts

Changed:
- server/node/scheduleOutbox.cjs (only KNOWN_NEEDS gains external-transfer)
- Sch/schedTools.ts (recordNeeds, exceptionReportHeader takes the member)
- Sch/scheduledRun.ts (deliverNode, reportWithoutReply)
- Sch/scheduleIntake.ts (token, reader on import, summaryUnreadable seam)
- Sch/nodeIntakeHost.ts, Sch/scheduleToolReport.ts, Sch/runNotices.ts
- src/lib/Utility/UtilityScreen.svelte, src/App.svelte, src/lang/en.ts

Tests changed: src/ts/process/mcp/tests/gateBypassInventory.test.ts, src/ts/storage/tests/nodeOutboxToolOutcomes.test.ts, Sch/tests/{nodeRunnerRun,nodeIntake,schedRunHeader,runNotices,scheduleRunChanges,scheduleToolReport}.test.ts, Sch/tests/runServices.svelte.test.ts, src/App.runNotices.svelte.test.ts.

Stage A changes are kept. Agents/mc/schedmcp.md, Agents/stages/2612/ and the ignored t.py (present before I started) are untouched. All changed source and test files are CRLF (nodeRunnerRun.test.ts and schedExternal.test.ts were LF at the end of my work and were converted; both re-run afterwards, 59 passed).

## Checklist items

- 8: met as a named limitation, not built. If a failed run's report cannot be stored but the claim settles with a reason other than interrupted or not-delivered, the page shows no server information; the approval log has the calls. To be named in the PR body.
- 9: met. key-rejected reads "refused access with the saved key"; it does not say the key is wrong.
- 10: met. T33b lists runServices.ts in both lists and pins that the file names none of the unpoliced natives, never calls .callTool(, never calls libraryNativeFetch( itself, and mentions it on exactly the two expected lines.
- 12: met. runServices test: an event stream that ends before the result goes out as timed-out at the limit.

## T2 to T4 before the source change

Run on the worktree with Stage A applied (nodeRunnerRun, nodeIntake, nodeOutboxToolOutcomes): 3 failed, 90 passed. Stage A did not change these behaviours.
- T2: "expected [] to have a length of 1" (no record appended under "skip").
- T3: the append answered 400 instead of 200 (token unknown to the server).
- T4: the event was {kind:'intake-held', reason:'needs'} instead of none.

## T28 numbers (B3 size claim)

Member limit 12288 bytes, header line limit 32768.

| Case | Member before | Member after | Header line | Server rows | rest |
|---|---|---|---|---|---|
| Ordinary: 64 servers, 16 tool rows each, full 16-row tools member, 4000-char pad | 65836 | 12283 | 18480 | 64 | none |
| Hostile: 64-code-point escaped and multi-byte names, long tool names | 247796 | 8480 | 8532 | 64 | none |

## Test runs

All with node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2, one run at a time.
- 165 affected test files in 14 batches: all passed except src/lang/localeParity.test.ts, 7 failures (ko, cn, zh-Hant, vi, de, es, ja). Expected: the new en.ts keys have no translations yet (the brief says not to touch them). The translator must add them before the PR.
- schedExternal and nodeRunnerRun after the line-ending fix: 59/59.
- Scratch-copy baseline of the 9 mutant test files: 233/233.

## Mutants

Scratch copy %TEMP%\risu-b715\schedmcp\mut-b (node_modules junction removed with rmdir). Script: mutants-b.py. The first pass reported ERROR for several because the copy lacked version.json and src-tauri/tests/fixtures; they were re-run after adding these, with a green baseline.

| Id | Mutation | Result |
|---|---|---|
| X26 | ctx.services assigned only after loopFor resolves | killed (2) |
| X27 | close removed from the finally | killed (1) |
| X28 | close before delivery removed | killed (1) |
| X29 | unreadable arm reported as no picks | killed (1) |
| X31 | fitting drops the whole member | killed (4) |
| X33 | reply needs without external-transfer | killed (2) |
| X34 | skip returns early in reportWithoutReply | killed (1) |
| X35 | import saves the raw member | killed (1) |
| X36a | log fallback ignores the run id | killed (1) |
| X36b | log fallback ignores revoked | killed (2) |
| B1 | reader does not clean a server name | killed (1) |
| B2 | server does not know the token | killed (2) |
| B3 | page does not know the token | killed (10) |
| B4 | unreadable member not said | killed (7) |
| B5 | a held run is listed twice | killed (2) |
| B6 | services-off does not name the token | killed (1) |
| B7 | report path holds no summary | killed (3) |
| B8 | log fallback also for other reasons | killed (1) |
| B9 | summary rendered as markup | killed (1) |
| B10 | names not shortened before folding | killed (1) |

No survivors.

## English strings added (drafts for the maintainer), src/lang/en.ts under scheduledRuns

- toolBlockedReason['services-off']: this server isn't allowed for this schedule
- servicesHeading: External services
- servicesUnread: Couldn't read this run's permissions, so no tools or servers were used.
- servicesUnreadable: Couldn't read the report on a scheduled run's MCP servers
- serviceRemovedName: A removed server
- serviceUse: "N call(s), F failed, about X KB sent" or "nothing sent"
- serviceToolUse: "name: N calls, F failed"
- servicesMoreTools: "1 more tool was called" / "N more tools were called"
- servicesLeftOut: "1 tool wasn't offered" / "N tools weren't offered"
- servicesRest: "1 more server: ..." / "N more servers: ..."
- serviceWhy: couldn't be reached; took too long to answer; refused access with the saved key; its saved key couldn't be used; needs a sign-in; runs as a local program, which scheduled runs can't use; is at a private address this server doesn't allow; its address can't be used; answered with an error; changed since you allowed it; is no longer in the server library; offered no usable tools; was turned off during the run; the run's permissions couldn't be read; wasn't tried before the run ended; was not needed in this run
- serviceWhyOther: could not be used
- servicesNotice: "A scheduled run ended without a reply" / "N scheduled runs ended without a reply"
- servicesNoticeLine: See what happened with its MCP servers.
- servicesReview: Review
- servicesDialogTitle: MCP servers in scheduled runs
- servicesLetThrough: These calls were allowed to go out. Their results and the amount sent aren't known.
- servicesNotListed: "1 more run isn't listed here." / "N more runs aren't listed here."

The exact wording and interpolation are in en.ts.

## Omissions and assumptions

- If a reply's header cannot fit even a fully reduced summary (only possible when the reply's own blob is at the header limit), the reply is sent without it rather than lost.
- The "couldn't read the report" warning is wired in the Node seams only, where records are imported.
- A row read from an unreadable arm or a removed server has an empty name and is shown as "A removed server".
- Closing the held-servers dialog keeps the notice, so the details can be opened again (my reading of the notice-with-a-details-button ruling; to be confirmed in review).
- T32's .rtb and .bin parts have no new test; the existing export tests cover those paths unchanged.
- src/App.runNotices.svelte.test.ts and the new ScheduledReplyServices test are beyond the plan's named test list.
- The other seven locales are untouched (localeParity fails until translated).

No amendment requested. No write-guard refusal.
