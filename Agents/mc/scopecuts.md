### MC-14060 — Ticket scopecuts (records governance, refs #2150), 2026-12-20: product rulings versus scope cuts

- Tag: decisions (maintainer answers via the ask tool). Kind: product ruling. Date: 2026-12-20. Sweep ref: none.
- Source: the maintainer's four approved measures (AskUserQuestion answers of 2026-12-20), relayed in lane A's brief for this session; this session paraphrased them, so the wording below is a paraphrase, not a quotation. Tracker #2150.
- Alternatives rejected: leaving scope bounds recorded as plain decisions (a ruling made to bound one ticket, such as "no scheduled runs on Node" or "other platforms have no engine yet", was later read as final spec and blocked follow-up work).
- Related: `MC-12896`, `MC-12900`, `MC-12905`, `MC-2745`.

**What was decided (maintainer, paraphrased).**
1. Every MC entry carries a required `Kind`: `product ruling` (final spec) or `scope cut` (decided only to bound this ticket; names what is deferred and the follow-up issue filed at decision time). An entry recorded from 2026-12-20 on with no Kind counts as a scope cut. Entries recorded before 2026-12-20 stay as written, keeping their current binding force, until a separate audit session tags them by corrective entry.
2. Scope cuts never bind later: designers, reviewers and arbitrators may not cite one as a spec or rejection criterion; a later ticket may build the deferred part without asking for a reversal, citing the entry; a reviewer reports the old behavior as `accepted-limitation` only for the ticket that made it. This is consistent with the accepted-risk records (Review trigger, reopen triggers) and with MC-12900 (no proposal cited as a hard constraint).
3. Any question about whether something belongs in this ticket offers "Not in this ticket, build later" as an answer distinct from "Never / not wanted"; sessions record the first as a scope cut and file or name the follow-up issue. Sizing and design briefs, the campaign-workflow skill and the designer and reviewer role profiles carry the rule.
4. The audit of old entries is a separate session; this ticket adds only a pointer.

**Design choice (this session).** The prepare-gate, review-change and campaign-records skills carry the rule too. A dispute over a scope cut is ruled in favor of building. A scope cut's follow-up issue counts toward the 2-issues-per-PR cap of the follow-up policy, and doubles as the Review trigger where the same entry accepts a temporary risk. Rules live in `docs/workflow/records.md` (Decision kind), `docs/workflow/gates.md` (finding classifications, scope questions, follow-up policy) and AGENTS.md.
