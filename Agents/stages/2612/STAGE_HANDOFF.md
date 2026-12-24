# #2612 stage handoff: HTTP MCP tools for scheduled runs

Branch `claude/schedmcp`, Tier 2, one stage in the PR (built as A authority, B record and report, C card and copy). Rulings: MC-15072 and MC-16190 to MC-16198 (`Agents/mc/schedmcp.md`). MC-16199 is unused.

## What it does
A schedule has a third switch, "External services", off by default. With it on, the person ticks HTTP MCP servers of the library one by one. A run may then list and call the tools of those servers. Every reply names each ticked server with its calls, failures and the amount sent, or the reason it was not used. A run without a reply gives one staying notice with the same details.

## Decisions in the code
- The permission is `auth.services` in the schedule's arm: a list of `{id, hash}`. It is device-local, cleared by a restore, and not part of the schedule item, so existing schedules, older builds and backups come out as off.
- `src/ts/process/utility/schedules/runServices.ts` owns the servers of one run: connections, permission checks, counts, reasons and closing. A run gets no workspace, real or pretended.
- A call is sent only after: a fresh arm read and gate, a stored log entry, then a second arm read and gate. A changed address or key gives another hash, so the server must be ticked again.
- `src/ts/process/utility/schedules/schedExternal.ts` holds the report member `external`, its size fitting and the reader that rebuilds it. Records that carry it name the token `external-transfer`, so a page without the reader keeps the record until it is reloaded.
- `mcplib.ts`, `libraryTransport.ts`, the proxy route and the `.bin` code are unchanged.

## Evidence (this folder)
- Plan and gates: `SIZING.md`, `PLAN.md`, `CHECKLIST.md`, `g1-r1.md`, `g1-r2.md`, `g2-r1.md`, `g2-r2.md`.
- Work reports: `impl-a.md`, `impl-b.md`, `impl-c.md`, `l10n-1.md`, `rem-1.md`, `rem-2.md`.
- Live check: `LIVE.md`.

## Limits
- If a failed run's report cannot be stored and the run settles with a reason other than `interrupted` or `not-delivered`, the page shows no server information. The approval log has the calls.
- Permission taken away takes effect at the next arm read, not at once.
- A 403 stops the use of that server for the rest of the run, also when only one tool was refused. A call has a limit of 120 seconds.
- An edit of the server library during a run is seen by the runner only at its next load of the data.
- An edit on a page without the full card controls drops the picks with the other tool permissions.
- The notice lives in the page's memory: a reload removes it. The approval log stays.
- The amount counts what the run tried to send, so an unreachable server can show about 1 KB.
- `mcplib.ts` prints the server address with its query to the browser console at each handshake, now also on the runner page.
- The new turn member has no `.rtb` round-trip test; the path was checked by reading.
- Rollback: an older build ignores `auth.services` and keeps, but does not show, the `external` member. Records that name `external-transfer` wait unread in the outbox.

## Next
OAuth servers are #2824 and stdio servers #2623. Both plug into `recordReason` in `runServices.ts`, which skips them today with `sign-in` and `program`.
