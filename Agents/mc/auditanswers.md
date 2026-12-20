### MC-14080 — Ticket auditanswers (records governance, refs #2150), 2026-12-20: maintainer answers on the 13 entries the Hybrid v2 scope-cut audit left unclear

- Tag: decisions (maintainer answers via chat, relayed in lane A's brief for this session). Kind: product ruling (rows 5, 6, 8, 9, 10, 11) and scope cut (rows 1, 2, 3, 4, 7, 13), per row in the table; row 12 is a confirmed fact. Date: 2026-12-20. Sweep ref: none.
- Source: the maintainer's answers to the 13 questions in `Agents/Findings-2026-12-20-mc-scope-cut-audit-hybrid-v2.md` section "Unclear - questions for the maintainer"; this session recorded the intent of each answer and re-decided none. MC-14070 (`Agents/mc/kindtags.md`) left these 13 entries untagged pending these answers. Tracker #2150.
- Alternatives rejected: editing the old entries (MC-14060 keeps them as written; this entry is the corrective note); guessing a Kind without an answer (what MC-14070 refused).
- Related: `MC-14060`, `MC-14070`, `MC-12898`, `MC-12920`, `MC-12979`, `MC-13055`, `MC-13230`, `MC-13232`, `MC-13280`, `MC-13332`, `MC-13482`, `MC-13679`, `MC-13840`, `MC-13882`, `MC-13893`.

**What was decided (maintainer).** Each old entry below now carries the Kind in the table. Where the answer changes what the old entry says (rows 1, 5, 6, 11), this entry supersedes that part of the old entry for later tickets; the rest of each old entry keeps its force. A `scope cut` row never binds a later ticket (MC-14060 item 2).

| # | Old entry | Kind | Answer | Follow-up |
|---|---|---|---|---|
| 1 | MC-12898 (Tool authorization (j) / MC-7191 status) | scope cut | "Allow for this reply" and a saved "always" are wanted for both file modification and file creation, not only the Create grant. | #2411 |
| 2 | MC-12920 (Batch approval and scoped Create) | scope cut | Deletes are not excluded from batch plans permanently; the exclusion only bounded that ticket, and deletes may be added later. | none |
| 3 | MC-12979 (#410 incremental sync, unchanged list) | scope cut | Scheduled sync and biometrics are "a neat idea, maybe later": low-priority gimmicks, not wanted now and not forbidden. | none |
| 4 | MC-13055 (Floor folders allowed as sync folder) | scope cut | No guard exists for assistant-tool reads of a sync folder holding `.ssh`-class paths; the guard is deferred and needs building. | #2412 |
| 5 | MC-13232 (Charter D3 unbound chats) | product ruling | After an unbound Hybrid chat is bound to an assistant, its earlier history counts toward that assistant's memory. Unbound chats may also have memory (casual chats). This changes MC-13232 for unbound chats. | #2413 |
| 6 | MC-13332 (#2260 N5-Q3 keys) | product ruling (security) | Once an unattended runner exists, `/api/env-secret` stops returning `RISU_*_KEY` and `*_TOKEN` values to every enrolled client. Ordering relative to D0 (#2395) is for that ticket. | #2414 |
| 7 | MC-13482 (M2 limitations accepted at Gate 2) | scope cut | Yes: #2353 and MC-13750 cover the pinned empty-URL GoogleCloud case. | #2353 |
| 8 | MC-13679 (Restore notices unchanged; run row shows state and time only) | product ruling | #2345 (merged) meets the run-row reason wording; no extra wording is owed in #2393. | none |
| 9 | MC-13840 (#2367: where profiles live) | product ruling | #2369 uses the existing connections vault key; no new credential vault. Session `session_018WJbgn2fR6ugV8mSbqvm7y` was told. | #2369 |
| 10 | MC-13893 (Iris v2 background HTML confirm) | product ruling | The explicit tick is enough for every markup class in Iris background HTML (script, event handlers, `javascript:` and `data:` URLs, iframes, forms, external stylesheets); nothing is refused outright. | #2415 (for the later engine stages) |
| 11 | MC-13230 (a) (Charter D1 adjustable limits) | product ruling | The Iris loop takes the adjustable-limits setting too, configurable, with risky values locked behind opt-in toggles. | #2415 |
| 12 | MC-13280 (Tab S9 probe run approved) | fact (no Kind) | The maintainer confirmed `dev.risu.n1probe` has been removed from the Tab S9. | none |
| 13 | MC-13882 (User-defined speech connection may need a new provider or slot kind) | scope cut (conditional) | No re-ask is needed: a later ticket may include speech connections in `.bin` if the change is backward compatible. | none |

**Not changed.** `Agents/stages/2377/SIZING.md` and the other sizing files are left alone; the Iris limits and markup rulings (rows 10 and 11) are carried by #2415 into the later engine stages. MC-14070's list of 13 untagged entries is now answered; its counts are not edited.