# #1159 keyword query: synthetic trace and the off-topic risk

Date: 2026-12-04. Ticket #1159 (Refs #996, #1002). Harness: `Agents/Tools/chromem-bench/keyword-trace.harness.ts`. Synthetic data only (invented names); no real chat read. Decision: MC-7230 (maintainer chose to mitigate and keep default-on).

## What was run
3 chats per language, 600 records, 24 facts (72 queries per cell), languages en and ko, the #1002 corpus and its `neutral` / `lead1` / `lead2` earlier-message conditions, plus a new `offtopic` condition: the two earlier user messages are the lead sentences of two OTHER facts in the same chat (their own actor and rare item name). Lexical-only R@30 (share of gold units in the first 30 of the keyword order); the vector query is the newest message alone in every arm, so the hybrid dense side is unchanged by construction and is not shown. No latency claim. The lead and off-topic message shapes are assumptions of this study; `offtopic` is a worst case (the other subject carries a unique rare token).

## Result: lexical R@30

Arms: **N1** newest message only; **joined** the text of the last 3 user messages as one query (PR #1164); **merged** `rankWithContext`: the N1 and joined rankings fused by reciprocal rank (this PR).

| lang | condition | kind | N1 | joined | merged |
|---|---|---|---|---|---|
| en | lead1 | direct | 0.637 | 0.637 | 0.637 |
| en | lead1 | paraphrase | 0.030 | 0.637 | 0.637 |
| en | lead1 | partial | 1.000 | 0.637 | 1.000 |
| en | lead2 | direct | 0.637 | 0.637 | 0.637 |
| en | lead2 | paraphrase | 0.030 | 0.637 | 0.637 |
| en | lead2 | partial | 1.000 | 0.637 | 1.000 |
| en | neutral | direct | 0.637 | 0.637 | 0.637 |
| en | neutral | paraphrase | 0.030 | 0.035 | 0.035 |
| en | neutral | partial | 1.000 | 1.000 | 1.000 |
| en | offtopic | direct | 0.637 | 0.637 | 0.637 |
| en | offtopic | paraphrase | 0.030 | 0.051 | 0.030 |
| en | offtopic | partial | 1.000 | 0.051 | 0.981 |
| ko | lead1 | direct | 0.623 | 0.623 | 0.623 |
| ko | lead1 | paraphrase | 0.056 | 0.623 | 0.630 |
| ko | lead1 | partial | 0.866 | 0.623 | 0.942 |
| ko | lead2 | direct | 0.623 | 0.623 | 0.623 |
| ko | lead2 | paraphrase | 0.056 | 0.623 | 0.630 |
| ko | lead2 | partial | 0.866 | 0.623 | 0.942 |
| ko | neutral | direct | 0.623 | 0.623 | 0.623 |
| ko | neutral | paraphrase | 0.056 | 0.046 | 0.051 |
| ko | neutral | partial | 0.866 | 0.657 | 0.769 |
| ko | offtopic | direct | 0.623 | 0.588 | 0.616 |
| ko | offtopic | paraphrase | 0.056 | 0.058 | 0.065 |
| ko | offtopic | partial | 0.866 | 0.058 | 0.875 |

## Reading
- Joined (PR #1164) wins big when the earlier message names the subject (paraphrase 0.03 to 0.64 en) but loses on `partial` even then (1.000 to 0.637 en) and collapses when the earlier messages name another subject (partial en 1.000 to 0.051, ko 0.866 to 0.058): the builder keeps only the rare terms, so another subject's rare names displace the newest message's own non-rare actor term.
- Merged keeps the lead gain (paraphrase en 0.637, ko 0.630) and keeps partial (en 1.000 lead, 0.981 off-topic; ko 0.942 lead, 0.875 off-topic).
- Remaining losses (known limitation, MC-7231): ko neutral `partial` 0.866 to 0.769 (Korean particle-bigram tokens of filler messages) and ko off-topic `direct` 0.623 to 0.616.

## Not shown
Real chats (how often earlier messages name another subject is unknown); real embeddings; the hybrid fuse (dense side unchanged); a paired interval (point estimates, 72 queries per cell, 24 facts per language). Do not cite a single cell.

## Trace columns
`keyword-trace.md` (written to `CHROMEM_OUT`, not committed) also lists, per cell, the share of queries whose term set changed, the mean added and dropped terms, added terms found in gold text versus not, and two sample term diffs.
