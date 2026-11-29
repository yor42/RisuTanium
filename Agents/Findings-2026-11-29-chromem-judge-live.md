# ChroMemory judge spike (#986): live leg, two decision models

Written 2026-11-29 by the #986 ticket session; the maintainer approved both legs through lane A (cap 100 requests each). Harness as merged in #989 (head 772c90b0d), `Agents/Tools/chromem-bench/judge-run.mjs --live --spend-ok --max-requests 100 --model <id>`. Synthetic data only, no src change. Hardware as in the baseline findings (i9-13900KF, 63.8 GB, Node 24, Windows 11), and the network path is this PC's: **every latency is a best case for this PC and connection, not a phone.**

## What ran

- Endpoint `POST https://openrouter.ai/api/alpha/decisions`: the newest message and 30 numbered candidate passages (up to 500 characters each) as `state`, and 30 `score` questions (p1..p30, a 4-level scale), one call per query and engine.
- Corpus: the first chat only, first 9 queries (3 per kind: direct, partial, paraphrase), two engines (lexical, hybrid) = 18 requests per model, 36 in total (cap 100 each, never reached). Hard timeout 800 ms; any failure falls back to the baseline order (asserted identical).
- Models: `microsoft/microsoft-decision-1.1` and `typesafe/jev-1.14`. Both accepted the request shape with 30 questions; no non-2xx response occurred in either leg. Every failure was an 800 ms timeout.

## Results (n = 9 queries per engine; delta against the same baseline order; `all` row only, so the query-kind mix is the benchmark's own)

| Model | Engine | Calls ok | dP@1 | dP@5 | dR@10 | dPackRecall (filter) | Injected tokens (filter) | Wait p50 / p95 ms | Cost over ok calls (USD) |
|---|---|---|---|---|---|---|---|---|---|
| Decision-1.1 | lexical | 5/9 | 0 | +0.044 | 0 | -0.037 | -55% | 761 / 814 | 0.00072 |
| Decision-1.1 | hybrid | 8/9 | +0.222 | +0.067 | +0.093 | -0.130 | -86% | 731 / 808 | 0.00118 |
| Jev 1.14 | lexical | 9/9 | +0.111 | +0.111 | +0.148 | -0.093 | -98% | 397 / 567 | 0.00158 |
| Jev 1.14 | hybrid | 9/9 | +0.444 | +0.111 | +0.130 | -0.130 | -97% | 395 / 514 | 0.00163 |

Per-kind rows are in each run's `judge.json` (`rerank` and `filter` give the same ranking deltas; only packing differs). R@30 cannot move by construction.

## Observations

- **Latency.** Decision-1.1 answers 30 questions in about 730-810 ms on this connection, right at the 800 ms limit: 5 of its 18 calls timed out and fell back (4 lexical, 1 hybrid), so its numbers rest on the calls that finished and are biased toward fast ones. Jev answered all 18 in about 400 ms p50 and 510-570 ms p95 (a lower bound for a phone). A product p95 criterion of 800 ms would be missed by Decision-1.1 and met by Jev on this PC only.
- **Cost.** Tiny per call: about $0.00014-0.00015 for Decision-1.1 and $0.00018 for Jev (reported `usage.cost` divided by finished calls; timed-out calls report none, so the Decision-1.1 totals are understated). Total spend for all 36 requests was under $0.01. Input tokens per call were not recorded in the report; the criteria list is sent once per question, which inflates them. This does not include the extra recent chat a real send would add.
- **Question limit.** 30 questions per request worked on both models; no limit was found, and none above 30 was tried.
- **Relevance.** Both models improved the top of the ranking on this synthetic set (P@1 up on the hybrid base for both, by +0.22 and +0.44), and Jev's P@5 gain (+0.11) is about the 0.15 in the suggested starting acceptance but below it. With n = 9 per engine these deltas have no confidence interval worth quoting; they are a first look, not an estimate of quality. `filter` mode cuts injected tokens by 55-98% and lowers packed recall by 4-13 points, because a threshold of 1.5 on the continuous scale drops units the baseline packed; the threshold is the harness's choice and was not tuned.
- **Refusals.** None seen in 36 calls.

## Unverified, not measured

Korean text (the first chat only), more than 9 queries (no confidence intervals), a threshold other than 1.5, a timeout above 800 ms for Decision-1.1 (its true latency distribution is censored at the limit), failure pausing, rate limits, retention and privacy terms of either vendor, behaviour on real roleplay text (the corpus is synthetic), and input tokens per call. A judge in the app still needs a ChroMemory spec amendment (LLM reranking is a non-goal; no LLM on the default send path).
