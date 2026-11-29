# ChroMemory judge spike (#986), harness only

Written 2026-11-29 by the #986 ticket session. No application code changed. Synthetic data only. Harness: `Agents/Tools/chromem-bench/` (`judge.mjs`, `judge-mock.mjs`, `judge.harness.ts`, `judge-run.mjs`); baseline numbers and caveats: `Agents/Findings-2026-11-29-chromem-baseline.md`. Hardware as there (i9-13900KF, 63.8 GB, Node 24, Windows 11): every latency is a best-case lower bound.

## Status: no live judge number exists yet

The paid leg has not run. It needs the maintainer's key in their own shell and lane A's go-ahead; the harness refuses it otherwise (dry run is the default). So **nothing below measures a real decision model**. What this run establishes is the plumbing, the fallback behaviour and what the pipeline does if a judge of an assumed accuracy existed.

## Verified offline (3 chats per language, 600 records, 24 facts; timeout 800 ms)

- **Fallback is exact.** In the `slow` (reply after the timeout), `garbage`, `short` (one question refused), `http500` and `blocked` legs the judge returned no scores for 100% of calls, and in every one the order and the packed block were identical to the baseline for both engines and both modes (asserted per query: same array, same picked units). Change in P@5, R@10, R@30 and injected tokens: 0. These legs use 6 queries per chat (36 per engine), not the full set.
- **Blocked endpoint.** A `https://judge.invalid/api/alpha/decisions` URL fails at name resolution: 100% fallback, zero change, added wait about 1 ms p50 and 2-3 ms p95 on this machine (two runs: 0.8-0.9 / 1.8-3.3 ms and 1.2 / 2.3-2.4 ms).
- **The timeout is hard.** The `slow` leg waited 808 ms p50 and 812 ms p95 against the 800 ms limit, then fell back. A judge slower than the limit costs the full limit on every send; nothing in this spike pauses a failing endpoint (the dense path pauses its provider after a failure; a product judge would need the same).
- **Guard.** Helper tests assert: a paid host is refused without `--spend-ok`, without a cap and when it is not `openrouter.ai`; `*.invalid` and loopback are free; RisuAI/Realm hosts are refused.

## What the pipeline does with an assumed judge (mock, accuracy 0.9, not a model)

The mock answers 3 for a gold unit and 0 otherwise with probability 0.9, else a random score, after a fixed 150 ms delay (so +170 ms is the mock's delay plus HTTP, not a model latency). Over all 432 queries:

| Base | Mode | dP@1 | dP@5 | dR@10 | dR@30 | dPackRecall | Injected tokens |
|---|---|---|---|---|---|---|---|
| lexical | rerank | +0.19 | +0.13 | +0.18 | 0 | +0.002 | 2339 -> 2339 |
| lexical | filter | +0.19 | +0.13 | +0.18 | 0 | -0.028 | 2339 -> 167 (-93%) |
| hybrid | rerank | +0.36 | +0.16 | +0.19 | 0 | +0.006 | 2341 -> 2340 |
| hybrid | filter | +0.36 | +0.16 | +0.19 | 0 | -0.061 | 2341 -> 189 (-92%) |

Read against the suggested starting acceptance (the maintainer sets the final one): P@5 up 15 points is reached by the hybrid base (+0.156) and not by the lexical base (+0.127), at the assumed accuracy; R@30 cannot move, because a judge over the top 30 only reorders them, and packed recall falls in `filter` mode (-2.8 and -6.1 points) because units scored below 2 are dropped; the token cut appears only in `filter` mode, since `rerank` still fills the budget. The 800 ms p95 criterion cannot be assessed from a 150 ms mock. **These are consequences of an assumed 0.9 accuracy and a mock that has the gold flags and only ever answers 0 or 3 (never the middle scores), so the table illustrates the pipeline and has no bearing on how a real judge would score; the -92% token cut and the packed-recall loss in `filter` mode are partly artefacts of that scoring shape.** Paraphrase queries stay limited by candidates: under the lexical order the paraphrase gold is rarely in the top 30 (baseline R@30 0.04).

## Spec and privacy notes for the maintainer

- The ChroMemory spec lists LLM reranking as a non-goal and forbids an LLM on the default send path (`docs/design/chromemory-spec.md`, section 1, goal 8). A judge needs a spec amendment and an opt-in setting; this spike changes neither.
- Privacy: a live judge call sends the candidate texts (up to 500 characters each, 30 of them) and the newest message to a third party through OpenRouter; a real send would add recent chat. Retention is undocumented for both vendors per the ticket; this session did not verify it.
- Request shape: the judge uses the OpenRouter Decisions API as verified by #984 and the provider's guide (`POST /api/alpha/decisions`, one `score` question per candidate, continuous 0..3 answers; models `microsoft/microsoft-decision-1.1`, `typesafe/jev-1.14`). Unverified until a paid run: whether these models judge passage relevance well when 30 questions share one state, the call's latency and cost (the 4-level criteria list is sent once per question), any per-request question limit, and refusal or rate-limit behaviour. The `filter` threshold (1.5 on the continuous scale) is the harness's choice.

## Not measured

A real judge's accuracy, p50/p95 latency, token cost, behaviour on Korean text or under rate limits; the extra tokens of recent chat; failure pausing.
