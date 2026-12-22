### MC-14770 — Sizing and design tickets: file the stage issues, then close the concept issue

- Tag: decisions (maintainer ruling). Date: 2026-12-22.
- Kind: product ruling.
- Source: maintainer, 2026-12-22.
- Alternatives rejected: leaving a finished sizing issue open (it is re-offered as a candidate although only its stages remain); closing a concept issue on a docs PR that filed no stage issues.
- Related: `MC-14550`, `MC-2747`, `MC-2775`.

**What was decided (maintainer).** When sizing is done, each stage is split into smaller tickets. Docs PRs do not close the concept issue by themselves, so the concept issue stays open and later becomes a candidate again. It is safe to close the sizing ticket once sizing is done and has become an actionable series of tickets.

**Consequences recorded.** (1) A sizing or design PR files one issue per build stage first, lists them in its PR body and closes the concept issue with its own keyword (`Closes #N`, one keyword per issue, MC-2775). (2) Tracker and umbrella issues (campaign trackers such as #2150, #2305, #2377) stay open until their stages are done. (3) A design that concludes "do not build yet" files a trigger-condition issue, or keeps the issue open and says why. (4) A closed sizing issue is never re-offered as a candidate; its stage issues are. (5) This refines the AGENTS.md "Tickets and PRs" practice, the completion rule in docs/workflow/records.md (MC-2747) and the lane-A candidate rule: before offering a ticket lane A checks that it is not a sizing issue whose stages are already filed, and if the sizing PR merged without closing it, lane A closes it by hand (maintainer's standing permission for exactly this case) and names it in the handoff.
