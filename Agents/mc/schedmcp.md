### MC-16190 — #2612: the MCP servers a scheduled run may use are picked on each schedule, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), refining MC-15072. Question: which MCP servers a run with the "External services" switch may use, given that HTTP servers are enabled per workspace, assistants have no server list and scheduled runs refuse workspace conversations. Offered "Pick on each schedule (Recommended)", "One list per assistant" and "All servers in the library", the maintainer chose "Pick on each schedule": turning the switch on shows the HTTP servers of the server library on the schedule card, the person ticks the ones this schedule may use, and none is ticked at first. The choice stays on this server and a restore clears it, like the other two switches.

### MC-16191 — #2612: a scheduled run may call every tool of an allowed MCP server, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Question: which tools of an allowed server a run may call with nobody present, given that some change or delete data and a server's read-only mark cannot be checked. Offered "All tools of that server (Recommended)", "Pick single tools", "Only tools marked read-only" and "All now, single tools later", the maintainer chose the first: allowing a server allows all its tools, also ones it adds later; the card says plainly that these tools may send, change or delete data there without asking.

### MC-16192 — #2612: a scheduled run continues without an MCP server it cannot use and always reports it, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option). Question: what a run does when one of its servers is unreachable, rejects its key, needs a sign-in (#2824) or is a local program (#2623). Offered "Continue, always report (Recommended)", "Continue, follow the setting" and "End the run as failed", the maintainer chose the first: the run goes on without that server and the report names the server and the reason, also when the schedule is set to "Skip it without reporting". For an unusable server this is an exception to the `skip` part of MC-14697. The question stated that a call that would need a confirmation is refused the same way, as nobody can answer it.

### MC-16193 — #2612: the reply of a scheduled run carries a summary of what went to MCP servers, without the sent content, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), settling "visible in the report" of MC-15072. Offered "Summary on the reply (Recommended)", "Summary plus sent content" and "One-time notice only", the maintainer chose the first: the reply shows, per server, which tools were called, how often, how many failed and roughly how much data was sent, plus each server that was not used and why. It is saved with the conversation. The sent content is not shown; keys and sign-in data are never shown. A run that fails without a reply gives the same information in the failure notice.

### MC-16194 — #2612: a changed MCP server must be ticked again on the schedule, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question Q1 (`Agents/stages/2612/PLAN.md`). Question: whether a schedule keeps using a ticked server after its address is edited or its key is replaced. Offered "Tick again after any change (Recommended)" and "A replaced key keeps working", the maintainer chose the first: the run leaves the server out and reports it as changed since it was allowed, until it is ticked again. Renaming a server is not a change. Accepted cost, stated in the question: after replacing an expired key the server must be ticked again on every schedule that uses it.

### MC-16195 — #2612: a run that used MCP servers and ended without a reply gives one staying notice with a details button, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question Q2, giving the form of the failure notice of MC-16193. Offered "Notice with a details button (Recommended)" and "Short warning only", the maintainer chose the first: the notice stays until closed and its button opens the full summary per server, as it would appear on a reply.

### MC-16196 — #2612: after a runner crash the page names the servers and tools from the approval log, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), plan question Q3. Offered "Name servers and tools from the log (Recommended)" and "Only that it was interrupted", the maintainer chose the first: when no summary was written, the notice lists which servers and tools were called and says that the results and the amount sent are not known.

### MC-16197 — #2612: a ticked MCP server that worked but was not called is listed as not needed, 2026-12-24

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), settling how the plan read MC-16193. Offered "List it as not needed (Recommended)" and "Leave it out", the maintainer chose the first: every ticked server always appears in the summary, so a run that called nothing still shows it.

### MC-16198 — #2612: the English wording for External services on scheduled runs is approved, 2026-12-25

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, three questions, recommended option each). Approved: the switch, its warning and hints; the notes under each server; the report, its reasons and the notice for runs without a reply. The warning keeps the part about tools a server adds later (offered: a shorter warning). The local-network note names `RISU_PROXY_ALLOW_PRIVATE` (offered: leave it out). The report heading is the switch name "External services" (offered: "MCP servers"). The text is in `src/lang/en.ts` under `scheduledRuns` (`cardExternal*`, `service*`, `toolBlockedReason['services-off']`).
