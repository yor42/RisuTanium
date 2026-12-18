### MC-12930 — Hybrid v2 D2: a per-turn authorized request boundary in the same conversation; locks, approval guards and provider streaming kept; LTM allowed in tool-capable requests for eligible sources; project-local recall for workspace chats (#2150)
- Tag: maintainer ruling, 2026-12-18 (AskUserQuestion, given to lane A and passed in the d2boundary staging prompt; paraphrase of the answer as relayed, not verbatim). Related: CAND-02 (option b), CAND-04, CAND-05 of the 2026-12-18 constraints audit; MC-9281, MC-3374, MC-3412, MC-12540, MC-12840, MC-12842; `Agents/stages/hybrid-v2/D2-BOUNDARY-SIZING.md`.

D2 designs a per-turn authorized request boundary: the same conversation moves from ordinary chat to a tool-assisted task and back. Tools and gate keys are rebuilt together at an authorized request boundary (advertised set and gate set in one synchronous block, MC-9281). Workspace locks, existing approval guards and provider-specific streaming behaviour are preserved; the return to ordinary chat (and to its streaming value) is tested. Personal LTM may ride tool-capable requests for eligible sources (CAND-04; widens MC-12842, which kept the exclusion for tools that read or send data). Workspace-bound chats get project-local recall (CAND-05; owner M1/B1, whose classifier today excludes every workspace-bound conversation). The workspace lock now has a maintainer source for being kept; the lock's original introduction remains of unknown provenance (audit AUD-012).

### MC-12931 — D2: an attached folder stays attached until the user detaches it or the grant ends (#2150)
- Tag: maintainer ruling, 2026-12-18, AskUserQuestion in the d2boundary session; answer "Until detached (Recommended)" over "One turn only" and "Reply + re-attach".

In a workspace-free Hybrid chat the attached folder's tools ride every following turn until the user detaches it or its grant ends (Once, Session, revoke, page reset). The attachment is per conversation, in memory only, and never saved in the record (design choice of the sizing, MC-350 untouched).

### MC-12932 — D2: the model may ask for folder access, one card per reply (#2150)
- Tag: maintainer ruling, 2026-12-18, AskUserQuestion in the d2boundary session; answer "Yes, 1 per reply (Recommended)" over "Only if attached" and "No tool". The question named the risk that injected text could make the model ask.

A request-access tool is offered in any tool-enabled workspace-free turn. It never takes a path; it opens the trusted picker card; at most one card per reply; a denial ends requests for that reply and revokes nothing. Accepted-risk record AR-D2-2 in `D2-BOUNDARY-SIZING.md` section 9 (reopen when #2167 web fetch ships or any unattended caller appears).

### MC-12933 — D2: after an approval inside a reply, the same reply continues (#2150)
- Tag: maintainer ruling, 2026-12-18, AskUserQuestion in the d2boundary session; answer "Same reply continues (Recommended)" over "Reply ends, resend".

An approved request ends the in-flight provider request after that tool round and a continuation request with the rebuilt tool set completes the same reply: one transcript turn, the same run, Stop, caps and allowance. Design choice that follows (sizing section 3): Design X (same logical and native run), because a Once grant is bound to the native run it was created for (D1-DESIGN section 2).

### MC-12934 — D2: a Session grant approved on the in-reply card joins the chat's attached-folder chip; Once ends with the run (#2150)
- Tag: maintainer ruling, 2026-12-18, AskUserQuestion in the d2boundary session; answer "Join chip if Session (Recommended)" over "This reply only".

### MC-12935 — D2: the model-initiated folder card offers Once (default) and Session; Remember only in the access manager (#2150)
- Tag: maintainer ruling, 2026-12-18, AskUserQuestion in the d2boundary session; answer "Once + Session (Recommended)" over "All three".

### MC-12936 — D2: the model's request card pre-ticks every right the model asked for; Attach pre-ticks Discover and Read (#2150)
- Tag: maintainer ruling, 2026-12-18, AskUserQuestion in the d2boundary session; answer "Tick what was asked", NOT the recommendation ("Discover and Read ticked, asked write rights listed but ticked by the user"). The user can still untick (narrow) before approving; every change still shows its own approval card (MC-3375), so a pre-ticked write right authorizes no write by itself.
