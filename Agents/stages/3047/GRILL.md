STATUS: DONE

# #3047 grilling: choices no ruling settles

## Summary

Three open questions, most important first. The plan's "No product question" holds for the start limit, the no-restart rule, the policy "skip" and Save, but not for the three below. Source reads only at 130b328ca; nothing was run.

S = `src/ts/process/utility/schedules`.

## Q1. The wording of the new program warning

- **What the user sees:** they turn on "Local programs" on a card and read one warning. Every user of the feature sees it. No ruling approves the English text (MC-16198 approved the online texts by asking).
- **Gaps in the draft:**
  - It does not say that hidden instructions can make the run misuse the tools. With File operations off, no text on the card says this for programs; the file warning (MC-17331) is then not shown.
  - "Programs started with npx, uvx or docker may download a newer version each time" overstates it. As far as I know (general knowledge, not checked), docker and uvx normally reuse what they already downloaded.
- **Options:**
  - A (recommended): switch it on with this warning. Same length, one more sentence in 8 languages.
    "A ticked program starts at each run, while nobody is present, and the run can use all its tools without asking you. Hidden instructions in a message, a web page or a program's reply can make the run misuse them. The program has all your rights on this PC: it can read, change and delete your files and use the internet. Folder access and Undo in this app don't apply to it. It gets this app's environment variables, which may hold API keys or passwords. Programs started with npx, uvx or docker may download a newer version."
  - B: the draft as written. No cost; the two gaps stay.
  - C: a shorter text: first, hidden-instructions and rights sentences only. Easier to read, but MC-17330 says the warning names the environment variables, so that sentence must stay; only the npx sentence can go.
- **Changes in the plan:** the text of `cardProgramsWarning`.

## Q2. No time limit for one program call

- **What the user does and sees:** nothing to do. If a program never answers, the run waits until its minutes are over (5 by default, at most 15 today), then ends with no reply ("reached its time per run") and a notice. An online server is different: after 120 s it is dropped, and the model can still reply.
- **How often:** occasional at most (a hung or very slow program). Calls longer than 2 minutes (builds, container jobs) are legitimate and work only without the limit.
- **Options:**
  - A (recommended): no per-call limit, as drafted and as in chats (no timer found for a chat call in `workspaceStdio.ts` or `mcplib.ts`). Cost: one hung call loses that run's reply and the tokens spent.
  - B: 120 s as for online servers. The reply still arrives. Cost: longer jobs fail every time, and the user cannot raise it.
  - C: the limit ends some time before the run's minutes do, so the model can still reply. Cost: a new rule with its own number, more code and tests.
- **Changes in the plan:** A nothing (T13, M10 stay). B removes T13 and M10. C replaces them.
- **For #3058, not a question now:** MC-17084 removes the run's maximum, with 0 for no limit. A hung program call would then end only by Stop. Inferred, not verified: it could also hold back other schedules, because a pass awaits its run. The PR body or #3058 should name this.

## Q3. The report heading for a program says "External services"

- **What the user sees:** they turn on only "Local programs", with "External services" off. Each reply then carries a block headed "External services" listing the program, its calls, or why it was left out. Every such run shows it, also under "skip" (MC-16192, MC-16197).
- **Why it is open:** MC-16198 chose the heading as the switch name over "MCP servers" when only one switch existed. The draft keeps one heading (`servicesHeading`, `ScheduledReplyServices.svelte`) and now has two switches.
- **Options:**
  - A (recommended): rename the heading to "MCP servers" for all these reports. One changed value in 8 languages; the failure dialog already says "MCP servers in scheduled runs". Old replies show the new heading too.
  - B: keep "External services". No cost; a program appears under the name of a switch that is off.
  - C: separate headings for programs and online servers. The saved report would need to record the kind (not checked whether the address can supply it); most code.
- **Changes in the plan:** A adds `servicesHeading` to the changed values.

## Dropped

- Start limit (the user's MCP setting, at least 120 s for a first start): the chat rule, MC-17083; a slow start reads "took too long to answer" and the run goes on.
- A program that exits is not started again in that run: a dropped online server is not retried either; the next run starts it.
- Left out under "skip": MC-16192 says it is reported anyway.
- Save with a switch off drops that switch's ticks: same as online servers today.
- A deleted program's old tick can show "External services" as on, with "1 ticked server is no longer in the server library": rare, and Save writes nothing for it.
- An unlisted program can be ticked and is left out at each run: a line on the card and in the report says so.
- A program may stay running after a crash, an in-app update or a reload: rare, loses nothing, listed as a known limit.
- Every ticked program starts at each run even if unused: listing its tools needs it, and the report says "was not needed".
- Saving the card on 0.1.4 to 0.1.6 removes the ticks: the safe direction, same as online.
- Environment, file warning, off by default, tick on the card: settled.

## Evidence

- Draft: `Agents/stages/3047/DESIGN.md` (Card, "No time limit for one call").
- `S/runServices.ts`: `SERVICE_CALL_BUDGET_MS = 120_000`; a call that reaches it puts the server out as `timed-out`.
- `S/scheduleLedger.ts` `CAP_RANGES.minutes`: fallback 5, min 1, max 15.
- `src/lang/en.ts`: `servicesHeading: 'External services'`, `servicesDialogTitle`, `pauseThenTimeout`; no existing "newer version" program text.
- `src/lib/Utility/ScheduledReplyServices.svelte` renders `servicesHeading` for every row.
