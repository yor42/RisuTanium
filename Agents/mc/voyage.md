# MC entries from voyage (#2483, Voyage Context 4 port)

Block MC-14915..MC-14919 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14915 — Voyage tokenizer load failure counts the wave by UTF-8 bytes, warns once and proceeds, 2026-12-22

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion, #2483 session). Source: `Agents/stages/2483/PLAN.md` Q1.
- What the maintainer chose: when the vendored Voyage tokenizer cannot load while counting tokens to split an embedding request, that wave of texts is counted by UTF-8 bytes (an upper bound on token count, so batches stay within the request budget), one console warning is logged per wave, the embed proceeds, and the next wave retries the load. The embed is not rejected.
- Not chosen: rejecting the embed with the load error (upstream's behaviour).

### MC-14916 — Voyage Context 4 ships with no LORE_DENSE_FLOORS row until its floor is measured; the 4.7 MB tokenizer is accepted, 2026-12-22

Kind: scope cut

- Tag: ruling carried from #2448 Q6 (maintainer, 2026-12-22), applied in #2483. Deferred part: the dense-recall floor measurement for `voyageContext4` by the MC-8128 rule. Follow-up issue: recorded in the PR body (filed when the PR number exists).
- Effect: with no floor row, `loreDenseFloor` returns null, lore for `voyageContext4` is keyword-only and shows the generic "Keywords only." status; no new en.ts key was added. The 4.7 MB vendored tokenizer is accepted as shipped; its measured cost is in the PR body.
- Binds only this ticket. A later ticket may add the floor row once measured.

### MC-14917 — Voyage counting applies to document embeds only; queries never load the tokenizer, 2026-12-22

Kind: scope cut

- Tag: Gate 1 round 2 disposition (reviewer finding F1, designer revision). Differs from upstream, which also counts query waves.
- Decided only to keep the 4.7 MB tokenizer from loading on a search (including a `custom` model named `voyage-*`): query waves keep item-count chunking for every model. Deferred part: token-budget splitting of query waves, which are short; revisit only if a long-query provider limit is hit. No follow-up issue filed (no known failure).
