# MC entries from the recfold3 records session (block 12890-12899, Refs #2150)

Records session for lane A, 2026-12-18. The maintainer answers below were relayed to this session by lane A in its task brief ("the 2026-12-18 maintainer answers"); the verbatim AskUserQuestion texts are not in the repository. Where a question is quoted it is the wording of the research or sizing document that proposed it, and the asked wording may have differed (TODO(evidence): the verbatim text sits in lane A's session, not in the repo). Exact times: UNKNOWN. Tags separate **ruling** (the maintainer's answer), **design choice** (made by an agent or session to implement a ruling) and **unconfirmed** (not asked). Inputs: `Agents/Audits/RisuTanium-Constraints-Audit.md` and `Agents/Audits/RisuTanium-Lane-A-Revision-Proposal.md` (maintainer-supplied inputs, not MC decisions). Audit candidate IDs (CAND-nn) and constraint IDs (AUD-nnn) refer to that audit.

### MC-12890 — #2167 amendments given without an ID, numbered here for citation, 2026-12-18

- Tag: consolidation record, no new decision. Related: #2167, MC-12740, MC-12741, MC-12742, MC-12747, MC-12748, MC-12749.

The #2167 entries MC-12740 to MC-12749 each hold one or more "Amendment, 2026-12-18 (AskUserQuestion; no new ID)" paragraphs because that session's block was spent. The binding text stays in the parent entry; this entry gives each amendment a citable number and states its answer in one line. The parent entry's paragraph wins where the two differ.

1. **MC-12890(1)**, amends MC-12740: "Defer Node web tools" over "Keep Node search via proxy". Version 1 offers no web tools on a Node-hosted page; both switches there are disabled with a line saying the feature is not yet available on this server.
2. **MC-12890(2)**, amends MC-12741: "Accept" over "Older builds refuse". An older build that does not know the web mark opens such a chat normally and its tools run without the strict gate. The `req` field is not used.
3. **MC-12890(3)**, amends MC-12742: "Page links ask" over "Everything asks" and "Keep, cap links". An address taken from a fetched page always asks with the full address shown (Allow once or Deny) and no site grant covers it.
4. **MC-12890(4)**, amends MC-12747: "Store the host" over "Store nothing". A reply that used the web stores the host names it read, no page text, kept in the conversation and in `.rtb` backups.
5. **MC-12890(5)**, amends MC-12748: "Hybrid/Utility only" over "Role-play too". The third-party-result rule applies in Hybrid and Utility chats only.
6. **MC-12890(6)**, amends MC-12749: "Yes, for search" over "No". Web search may use a SearXNG address on the same PC (`localhost`); the loopback refusal applies to page reading.

### MC-12891 — Q-T0: grant-free, workspace-free Hybrid turns offer read-only built-ins and a reminder; those turns are not streamed, 2026-12-18

- Tag: **ruling** (the answer) plus **design consequence** (non-streamed). Date: relayed 2026-12-18; PURETOOLS-SIZING.md, MC-12840 and issue #2192 date the same answer 2026-12-17 (source of the discrepancy UNKNOWN). Amends MC-12540 for non-file tools. Related: #2150, #2192, MC-7193, MC-12840 to MC-12842, MC-12744.

**Question as proposed** (`SUBAGENTS-RESEARCH.md`, Q-T0): "Does MC-12540's 'tool-free' cover only file tools (the MC-7193 context) or every tool? Options: offer read-only built-ins and a reminder there, which makes those turns non-streamed (D2-1/D2-3) (recommended if #2177 adds built-ins); only in conversations with a workspace or a grant; no."

**Answer.** "YES" (relayed as: "grant-free workspace-free Hybrid turns offer read-only built-ins and a reminder, non-streamed"). Whether the asked option carried a "(Recommended)" label is UNKNOWN.

**Effect.** MC-12540's "no grant = tool-free and streamed" now covers file and folder tools only. Without a folder grant the assistant may be offered read-only built-in tools and a reminder, and such a reply appears all at once (MC-12744 did the same for web tools alone; MC-12840 to MC-12842 extend it to the pure tools). Nothing is built by this entry. Consequence stated in the sizing documents: every ordinary grant-free Hybrid chat stops streaming while tools are advertised.

### MC-12892 — Q-B3/Q-B4: a reminder tool plus tool-free scheduled model runs, not the recommendation; issue-text rulings of #2192 and #2194 recorded, 2026-12-18

- Tag: **ruling**, NOT the recommendation. Date: relayed 2026-12-18; issues #2192 and #2194 date it 2026-12-17. Related: #2192, #2194, #2195, #2177, #2178, MC-12891.

**Question as proposed** (`SUBAGENTS-RESEARCH.md`): Q-B3 "Timer/alarm tool scope for #2177. Options: reminder only: a notification that opens the conversation, no model run (recommended); a scheduled model turn (needs Q-B4 and an Android architecture change); no timer tool." Q-B4 "Unattended (scheduled) model runs. Options: not in this campaign (recommended until S2 and S3 are in use); tool-free scheduled runs only; with read access through a new 'allowed unattended' level, extending the inert approval slot (MC-7980). Any option but the first needs a service-hosted headless WebView or a native run loop on Android."

**Answer.** "Reminder plus tool-free scheduled runs", which is not the Q-B4 recommendation ("not in this campaign").

**Recorded from the issue texts** (their bodies, which state these rulings and said they were to be recorded as MC entries):

- **#2192** (reminder tool): a built-in reminder tool; persisted list plus native scheduling; the notification opens the conversation; no model run. Tier 2 critical (persisted format and native scheduling). Needs the pure-tools slice sized first.
- **#2194** (scheduled runs): reminder plus tool-free scheduled model runs. On Android this needs a service-hosted headless WebView or a native run loop, an architecture change (Tier 2 critical design, not a measurement). Depends on the S0 keep-alive slice and the reminder tool.

**Not decided here.** Unattended runs with read access (the "allowed unattended" level), assistant-initiated first messages, desktop tray or autostart, Android exact-alarm and boot-receiver permissions. Spec lines that forbid background services and automatic execution on resume (`Agents/RisuTanium-Hybrid-Assistant-v2.md` lines 50 and 111) are third-party proposals; this ruling amends them only for tool-free scheduled runs and the reminder, and the design ticket must say how it meets them.

### MC-12893 — Q-S1 to Q-S4: a read-only sub-run first, no grants, shared cap, preset and model only; issue-text ruling of #2193 recorded, 2026-12-18

- Tag: **ruling** (all four answers match the research document's recommended options). Date: relayed 2026-12-18; issue #2193 dates it 2026-12-17. Related: #2193, #2178, MC-3375.

**Answers** (options as proposed in `SUBAGENTS-RESEARCH.md`):

- Q-S1: a read-only delegated sub-run first (over fan-out first and not now).
- Q-S2: the child gets no grants: read-only built-ins and workspace read tools only (over a read-only folder handle and inheriting the parent's grants).
- Q-S3: the child's tokens count toward the parent conversation's cap and its 25 rounds (over a separate child cap and the `runLLM` behaviour).
- Q-S4: specialist assistants used as children carry preset and model only, no grants or memory reads (over also their memory reads and not offered).

**Open (not in the relayed answers).** The research document's Q-S3 side question, whether MC-3375's "the nested AI call runs without a prompt" stays for children, is UNKNOWN; a design must ask it. Needs sizing (issue #2193). Fan-out and specialists with memory remain unruled.

### MC-12894 — Q-B1, Q-B2, Q-Q1: keep-alive for the whole run, "needs you" notice and never auto-approve, Quick Chat inline reply only into a live process; issue-text ruling of #2195 recorded, 2026-12-18

- Tag: **ruling** (answers match the recommended options). Date: relayed 2026-12-18; issue #2195 dates them 2026-12-17/18. Related: #2195, S0 entries MC-12830 to MC-12837, MC-3309, MC-3790.

**Answers** (options as proposed in `SUBAGENTS-RESEARCH.md`):

- Q-B1: a Utility or Hybrid run keeps the app alive on Android for the whole run, including the settle save, like a chat reply (over today's partial behaviour). The notification's Stop also stops these runs (recorded as MC-12830).
- Q-B2: when approval is needed while the app is hidden, release the run's keep-alive after a short bound and post a "needs you" notification; never auto-approve (over waiting with the service up, ending the run `stopped`, and auto-deny on timeout).
- Q-Q1: Android Quick Chat inline reply only into a live process (over opening the app only and a background reply without opening the app). With the process dead the notification only opens the app. This belongs to slice S3, not S0.

**Not decided.** The home-screen widget form of the Quick Chat idea (comment on #2150) and any background reply without a live process.

### MC-12895 — C1 shortcut, B1.0 item cap and context fusion, M1 re-size and D1 stage order, 2026-12-18

- Tag: mixed; each item is labelled. Date: relayed 2026-12-18. Related: #2198, #2162, #2185, #2197, MC-12571, MC-12780, MC-12810, `Agents/stages/hybrid-v2/CAMPAIGN-MAP.md`.

1. **C1 Quick Chat shortcut (ruling).** Rust route with no capability change for the plugin; default chord Ctrl+Shift+Space, off by default and pre-filled (opt-in); pressing it only reveals the window in C1; dropping `minHeight` belongs to C2. Source: relayed answers and the #2198 body (which states the same rulings, dated 2026-12-17/18). The verbatim question is not in the repository. The earlier handoff idea "Ctrl+Alt+Space" is not adopted.
2. **B1.0 (ruling, lane-A-relayed paraphrase of the AskUserQuestion answer, 2026-12-17/18).** Answer as relayed: "keep cap 8 limit visible; fuse context; no up-front dialog". The cap of 8 stays and the context is fused; this closes the two open items of MC-12571 (MC-12571 notes the bench found fusion never helped and lowered recall on 1,000 notes). The "no up-front dialog" part answers the question "whether the keep-screen-on notice should ALSO be an up-front dialog (today it is only on the restore progress card; #2145, PR #2146)": the notice stays on the progress card only. The verbatim question and answer are in lane A's session transcript, not in the repository; the pairing of the cap and fusion with that dialog answer is as relayed by lane A.
3. **M1 re-size ruling (lane-A-relayed paraphrase of the AskUserQuestion answer, 2026-12-17/18).** The maintainer answered "Stage re-size now" to "after your Ask B1 = YES ruling, stage a Tier 2 session to revise the M1 boundary and classifier so that only file text is excluded from cross-chat recall". The re-size itself is PR #2190 (`M1-RESIZE.md`); its own question Q1 "Only on replies" is MC-12780, and the implementation is MC-12810. The verbatim text is in lane A's transcript, not the repository.
4. **D1 stage order (ruling; design choice for the stage names).** D1-1b-pre, then D1-1a, then D1-1b, then W2-pre, then D1-1c, serialized on `roots.rs`. This matches `CAMPAIGN-MAP.md` ("D1-0 -> D1-1b-pre -> D1-1a -> D1-1b -> W2-pre -> D1-1c"), an agent-written plan that the maintainer's answer now confirms; D1 is not complete until D1-1c lands.

### MC-12896 — Governance: the full proposal section 2 package is adopted with the verdict vocabulary unchanged, 2026-12-18

- Tag: **ruling** (adoption); the text adopted is section 2 of the maintainer-supplied proposal. Date: relayed 2026-12-18. Related: `Agents/Audits/RisuTanium-Lane-A-Revision-Proposal.md` section 2, audit sections 21 and 22 (G-1, G-3, G-4, G-5, G-7, G-8, G-10), MC-8040, MC-3638, MC-2469.

**Answer.** Adopt the FULL section 2 package ("Governance amendment") of the Lane A revision proposal, with vocabulary unchanged: 2.1 authority and provenance (separate maintainer ruling, design choice, review finding, orchestrator disposition and unconfirmed proposal; quote the decisive answer with its question and caveats; scope, authority, protected asset, concrete failure, affected workflow and least restrictive alternative for each proposed restriction), 2.2 the six finding classifications for Gate 1 and Gate 2 reports with the existing verdict tokens and escalation counters unchanged, and 2.3 the short accepted-risk record with reopen and review triggers.

**Scope limits.** The edits to `docs/workflow/**`, agent profiles and skills ship in a separate PR from the govrev session, which this entry references (PR number UNKNOWN when written). Until that PR merges the repository's gates are unchanged. This answer adopts section 2 only; sections 3 and 4 of the proposal are taken up by MC-12897 and MC-12898 (each item answered separately), and section 5 candidates left "for separate review" (plugin trust, MCP, web tools, background autonomy, links, secret exclusions, shell, Iris, CSP) stay unchanged. This records the answer; the proposal document itself remains an input and is not an MC entry.

### MC-12897 — Memory: five independent rulings on the Hybrid memory amendment, 2026-12-18

- Tag: **ruling** for each numbered item; each is independent. Date: relayed 2026-12-18. Related: audit CAND-04 to CAND-08, MC-12701, MC-12780, MC-12842, MC-7881, MC-902, M1 classifier `memoryEligibility.ts`.

1. **Personal LTM in tool-capable requests (CAND-04, AUD-051).** Allow eligible personal long-term memory in tool-capable requests. This removes the spec's blanket omission ("do not send personal LTM in a tool-enabled request by default"); advertising a tool alone does not change source eligibility, which stays decided by the M1 classifier (records session's reading of "eligible"). In the records session's reading it supersedes the omission that MC-12842 kept for tools that read or send data (that link is not stated in the answer).
2. **Workspace chats (CAND-05, AUD-050).** Workspace conversations use project-local recall by default, with explicit user control over personal context entering a workspace and over anything leaving it. This replaces the M1 exclusion "W1", which was an unasked designer assumption. Follow-up needed: the shipped classifier predicate admits only `mode === 'hybrid' && workspaceId === null` (`memoryEligibility.ts`), so a small change plus its tests is owed; the controls for personal context entering and leaving a workspace need a design and are not specified by this answer.
3. **Durable-fact approval (CAND-06, AUD-053).** Approval is required only for facts extracted after a file task (MC-12701 Ask B2), not for all durable facts. This is the reading of MC-902 item 3 ("does not mandate review but still allows the user to review").
4. **MC-7881 (CAND-08, AUD-046).** MC-7881 ("the first Hybrid does not use ChroMemory; memory is decided later on measured need") is recorded as superseded, as the answer directs. The relayed answer names no superseding entry; the campaign's memory rulings (MC-12701 and this entry) are what replaced it in practice. The deferral no longer blocks Hybrid memory work.
5. **Legacy unmarked chats (CAND-07, AUD-056): OPEN.** Whether chats saved before the mark existed count as clean, count as ineligible or are asked at first enablement was NOT answered. The planned default (treated as clean, "L1" in `M1-PROVENANCE-EVAL.md`) is an unasked designer assumption (not the #2174 "L1" of MC-12702; see MC-12899).

### MC-12898 — Tool authorization: scoped Create grant, plan-scoped batch approval, Once unchanged; same-chat transition to be designed; MC-7191 condition status, 2026-12-18

- Tag: **ruling** for (j); **design instruction** for (k). Date: relayed 2026-12-18. Related: audit CAND-01, CAND-02, CAND-14, MC-7191, MC-10740, MC-12540, MC-12541, MC-3374, MC-9281, proposal section 4.

**(j) Rulings.**

- An opt-in, scoped Create grant: no overwrite and a finite operation cap.
- A plan-scoped batch approval for an enumerated, previewed selection of operations (bound to the exact operations and both endpoints, per proposal section 4).
- "Once" stays as MC-12541 defines it: it ends at the first approved change; a batch approval is a different, plan-scoped authorization and does not change Once.
- Modification of an existing file keeps diff review. Deletion and external transfer keep their own separate approvals; folder consent does not confer them.

**MC-7191 condition status.** MC-7191 (2026-12-04) said an "Allow for this reply" and a saved "always" for real-folder writes "arrive only after undo ships". The audit records that undo shipped (journal of 50 entries, 5 MiB per copy, 50 MiB total, 30 days) and that no later record asked whether the condition is met; MC-10740 generally confirmed the 2026-12-04 rulings without naming it. Undo shipping is the audit's reading (the maintainer did not state in words that the condition is met); the answer above is the one that addresses the condition. It does not by itself add "allow for this reply" or a saved "always" for modifications or deletes. Current behaviour (every real-folder write asks, once or deny, with a diff) stays until a ticket is approved and built.

**Open, to settle in the D1/D2 designs.** D1's recorded rule that every mutation shows the allow-once card even under a Remember grant (CAND-14; `D1-DESIGN.md`) has to be reconciled with an opt-in Create grant; cross-root move source removal (D3, CAND-15) and binary-safe copy (CAND-16) are separate unanswered items.

**(k) Same-chat transition (CAND-02): design instruction.** Design a per-turn authorized request boundary in D2, sized first (Gate 1 sizing), with no code before approval. The workspace lock after the first turn and the MC-3374 one-or-none rule stay in force until that design is approved; MC-9281 requires the advertised tool set and the gate to change in one step.

### MC-12899 — Corrections to the record: MC-12700 pointer, MC-12704 to MC-12709, the two "L1" labels, DV8, 2026-12-18

- Tag: corrective addendum; nothing here is a new maintainer decision. Date: 2026-12-18. Related: MC-12700, MC-12702, MC-12764, audit section 10.2 and section 14 item 2. Entries are append-only; this entry corrects by addendum.

1. **MC-12700 is a dangling pointer.** It says the maintainer's Q1-Q8 answers (2026-12-17) "are recorded in the preamble of issue #2150 and in the sizing documents". Checked on 2026-12-18 with `gh`: the #2150 body is 1,173 characters with no Q1-Q8 answers, and its only comment (2026-12-17T10:11:45Z, 701 characters) is the Android Quick Chat "Maintainer idea". The pointer is wrong. The verbatim text of Q1-Q8 and of the maintainer's file-context requirements R1-R10 is MISSING from the repository (audit section 14 item 2); it is not reconstructed here. What survives is lane A's paraphrase in `Agents/Handoffs/archive/laneA-2026-12-13.md` (event log lines for 2026-12-17: Q1 to Q4, then Q5, Q7, Q8 and Q6) and the later summaries in `Agents/stages/hybrid-v2/CAMPAIGN-MAP.md`, and, for the separate A1 questions of #2160 (their own Q1 to Q5), MC-12554 to MC-12558. Lane A also records that for Q6 the maintainer rejected both marker options and asked for provenance-aware asymmetric eligibility. Of the answers only Q3 (durations all three from the start, Remember in the first release) and Q8 (Utility temporary access included) are recorded as NOT the recommendation; whether any other answer differed is UNKNOWN. The wording of those paraphrases is lane A's, not the maintainer's. Use MC-12701 and MC-12780, which carry the maintainer's own answers for memory provenance.
2. **MC-12704 to MC-12709 do not exist.** They appear only in the audit brief. No entry on origin/main uses them, and none is created here; a citation of them cites nothing. The IDs stay unused.
3. **"L1" names two different items.** `CAMPAIGN-MAP.md` line 151 lists "L1 (MC-12702)": that L1 is the #2174 shell-hardening item and the citation is correct. The legacy-chat "L1" (old chats without a workspace count as clean) is a different row, in `M1-PROVENANCE-EVAL.md`, and is an unasked designer assumption; it carries no MC. The audit's section 10.2 reading that the map mis-cites it is not supported by the map; do not cite MC-12702 for the legacy-chat rule. See MC-12897 item 5.
4. **The issue-text rulings** of #2192, #2193, #2194 and #2195 (previously only in issue bodies) are recorded in MC-12892, MC-12893 and MC-12894. The #2198 body ruling is in MC-12895.
5. **DV8.** MC-12764 recorded the PC window-message dialog ruling but did not edit `docs/workflow/live-checks.md`, which the draft asked for. The rule is now written there (bullet "Native dialogs on the desktop build", PC browser and desktop rows) in the same PR as this entry.
6. **MC-7191's "until undo exists" condition** is addressed in MC-12898.
