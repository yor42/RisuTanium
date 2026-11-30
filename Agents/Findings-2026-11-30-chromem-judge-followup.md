# ChroMemory judge follow-up (#986): thresholds, top-k, 60 candidates, recent chat, rate limits

Written 2026-11-30 by the #986 follow-up session; the maintainer approved the paid legs through lane A. Follows `Agents/Findings-2026-11-29-decision-models-measured.md` (width 30, 432 queries, Korean, thresholds 1/1.5/2: **not re-measured here**). Harness: `Agents/Tools/chromem-bench/judge-full-run.mjs` as extended in this PR (modes `full`, `probe`, `burst`; flags `--width`, `--context`, `--topk`, `--thresholds`). Synthetic data only; no `src`, setting or persisted-format change. Hardware: i9-13900KF (32 logical cores), 63.8 GB, Node 24, Windows 11. **Every latency is a best case for this PC and network, not a phone.** Raw run directories stay in `%TEMP%\r986` (not committed).

## 1. Result in short

1. **A keep-top-k or a low threshold does not make `filter` viable.** Over the saved width-30 Jev and Decision-1.1 runs, every setting that cuts injected tokens by more than about 40% loses packed recall (top-5: -11 to -20 points for 79-87% fewer tokens; threshold 0.5: -1 to -9 points for 51-81% fewer; threshold 0.25: 0 to -4 points for 37-67% fewer). The only near-free setting is threshold 0.25-0.5 on the lexical base with Jev, where packed recall moves -0.3 to -1.1 points for 43-60% fewer tokens. Whether that is worth a model call is a product decision; the pack still fills its budget, so the saving is real only if the injected budget shrinks.
2. **60 candidates help Jev a little and hurt Decision-1.1.** Jev over the hybrid base: P@1 +0.197 (width 30: +0.164), P@5 +0.088 (+0.074), packed recall +0.025 [0.009, 0.040] (30: about 0), and hybrid paraphrase P@1 +0.431 (+0.333). Decision-1.1 got *worse* at 60 questions: hybrid P@1 +0.042 (30: +0.192), and its latency rose to p50 812 ms, so only 29% of calls finish within 800 ms.
3. **Recent chat in the request costs about 6% more input tokens and no measurable latency**, and its ranking effect depends entirely on what the earlier message says (section 5): a neutral prior message changes little; a prior message that names the actor and item (an assumption about how users talk) adds P@1 +0.12 to +0.22. Treat the lead-in result as an upper bound until real chats are measured.
4. **No rate limit and no refusal appeared.** 54 requests at concurrency up to 16 and 8 requests at widths 30 to 90 all returned 200 with full answers, for both models. The failure paths (429, refusal, non-JSON body) are exercised only against the loopback mock; the real 429 shape is still unseen.
5. **Both models accept 90 questions per request** (the largest tried); cost and latency grow about linearly with the question count.

## 2. Setup and spend

- Endpoint `POST https://openrouter.ai/api/alpha/decisions`, models `typesafe/jev-1.14` and `microsoft/microsoft-decision-1.1`, request shape as in #984/#989. Every paid leg ran with `--spend-ok`, `--max-requests` and `--max-usd` (all hard); the key was read only from `OPENROUTER_API_KEY` at request time.
- Gates: independent plan review (Gate 1 round 1 rejected on key-scrub order, uncovered output paths, usd cap in the probe and burst loops and parameter validation; round 2 passed), Gate 2 security-minded review passed; 25 helper tests, 38 of 38 mutants killed (coder's report; the Gate 2 reviewer ran 12 mutants of its own).

| leg | what | requests (cap) | reported spend, Jev / Decision-1.1 (USD) |
|---|---|---|---|
| R1 | A: replay of saved width-30 runs, thresholds 0.25-2, top-k 3/5/8/12 | 0 | 0 / 0 |
| R2 | probe: widths 30/45/60/90, 2 each | 8 (10) | 0.0027 / 0.0023 |
| R3 | burst: steps 1x4, 2x3, 4x3, 8x2, 16x1 | 54 (60) | 0.010 / 0.008 |
| R4 | pilot, width 60, 2 queries per chat | 24 (24) | 0.0091 / 0.0075 |
| R5 | width 60, all 432 queries x 2 engines | 864 (864) | 0.344 / 0.282 |
| R6 | no-context repeat of width 30, 12 queries per chat (drift) | 144 (144) | 0.029 / 0.023 |
| R7 | context pilot (neutral), 2 per chat | 24 (24) | 0.005 / 0.004 |
| R8 | context `neutral` and `lead1`, all queries | 864 each (864) | 0.183 each / 0.147 each |

Total reported spend about 1.37 USD for both models (estimate in the plan: 1.43). Per-call cost at width 60 is 0.00040 (Jev) and 0.00033 (Decision-1.1), about 2x width 30, and about 3x at width 90 (0.00054 / 0.00045).

## 3. A: thresholds and keep-top-k (free, replay of the saved runs)

Saved runs: Jev `jfull-jev2` (864 calls, none refused) and Decision-1.1 `jfull-d11`; width 30; rerank leaves the pack as it was (dPackRecall about 0). `top@k` injects only the judge's k highest-scored candidates; `filter@t` injects candidates scoring t or more. Change in packed recall [95% CI] and injected tokens, all kinds, 800 ms limit:

| model | base | filter 0.25 | filter 0.5 | filter 0.75 | top@12 | top@8 | top@5 | top@3 |
|---|---|---|---|---|---|---|---|---|
| Jev | lexical | -0.003, -43% | -0.011, -60% | -0.046, -76% | -0.065, -66% | -0.096, -77% | -0.131, -86% | -0.167, -92% |
| Jev | hybrid | -0.032, -37% | -0.037, -51% | -0.068, -68% | -0.105, -68% | -0.146, -79% | -0.203, -87% | -0.272, -92% |
| Decision-1.1 | lexical | -0.017, -67% | -0.049, -81% | -0.088, -88% | -0.054, -64% | -0.080, -76% | -0.112, -84% | -0.154, -90% |
| Decision-1.1 | hybrid | -0.044, -58% | -0.090, -75% | -0.145, -84% | -0.075, -67% | -0.115, -78% | -0.160, -85% | -0.237, -90% |

(Each cell: change in packed recall, change in injected tokens; intervals are in each run's `judge-full.json`, for example Jev lexical 0.25 is -0.003 [-0.007, 0.002].) The two filters trade the same way; a top-k rule is not better than a score threshold at equal token savings. With the suggested starting acceptance (tokens down at least 30% with recall unchanged), only Jev lexical at 0.25-0.5 comes close; Jev hybrid at 0.25 loses 3 points of packed recall, and Decision-1.1 loses more at every setting.

## 4. B: 60 candidates

**Question limit.** Widths 30, 45, 60 and 90 (two requests each, both models) all returned 200 with every question answered (valid 30/45/60/90, no refusal, none missing). No limit was found at or below 90; none above 90 was tried (the harness refuses it).

**Cost and latency by width (probe, 2 calls each).** Jev: 4.1-4.4k input tokens at 30, 8.3-8.5k at 60, 12.3-12.9k at 90; wait 400-650 ms at every width (no clear growth). Decision-1.1: wait 690-770 ms at 30, 750-760 ms at 45, 810-820 ms at 60, 900-975 ms at 90.

**Full leg at width 60** (864 calls each, rerank, 800 ms limit, 432 queries per engine; the candidate list is the fused top 60; packing walks the judge's order as before):

| model | engine | dP@1 [95% CI] | dP@5 | dR@10 | dR@30 | dPackRecall [CI] |
|---|---|---|---|---|---|---|
| Jev | lexical | +0.086 [0.047, 0.124] | +0.061 | +0.103 | -0.004 | -0.002 [-0.011, 0.008] |
| Jev | hybrid | +0.197 [0.154, 0.240] | +0.088 | +0.135 | +0.052 | +0.025 [0.009, 0.040] |
| Decision-1.1 | lexical | +0.051 | +0.026 | +0.041 | -0.002 | -0.002 [-0.005, 0.002] |
| Decision-1.1 | hybrid | +0.042 | +0.025 | +0.037 | +0.015 | +0.005 [0.000, 0.010] |

Jev's gain over width 30 comes from hybrid paraphrase queries (P@1 +0.431, R@30 +0.123, packed recall +0.078 [0.041, 0.115]): the extra 30 candidates include gold the fused order ranked 31-60, and the packer now sees them. On partial queries the wider list costs a little (lexical dPackRecall -0.023 [-0.043, -0.003]). Decision-1.1's rows are about half or less of its width-30 values (hybrid P@1 +0.192 then, +0.042 now), so it does not handle 60 questions as well as 30. Latency at width 60: Jev p50 431 ms, p95 557 ms, 99.9% under 800 ms; Decision-1.1 p50 812 ms, p95 907 ms (max 2,016 ms), 29% under 800 ms, 3 timeouts at 4,000 ms, so at an 800 ms limit it would mostly fall back. Mean input per call: 9,480 tokens (Jev), 7,762 (Decision-1.1).

Paired comparison against the width-30 run is not computed (the harness refuses it by design: a paired replay needs the same width). The width-30 values quoted above come from the published findings and the saved replays.

## 5. C: recent chat in the judge's request

The request's `state` carries three prior messages (assistant, user, assistant, oldest first, each cut to its last 1,200 characters) before the newest message; candidates stay the newest-message ranking, so any change is the judge's. Conditions (`context.mjs`): `neutral` (the prior user message is scene filler) and `lead1` (the prior user message names the fact's actor, item and object: **an assumption about how users talk, not a measurement**). Paired deltas against the saved no-context run, all 432 queries, rerank:

| model | condition | engine | dP@1 [95% CI] | dP@5 [95% CI] |
|---|---|---|---|---|
| Jev | neutral | lexical / hybrid | +0.019 [-0.009, 0.046] / +0.053 [0.020, 0.087] | +0.003 / +0.003 |
| Jev | lead1 | lexical / hybrid | +0.123 [0.089, 0.156] / +0.220 [0.178, 0.262] | +0.033 / +0.035 |
| Decision-1.1 | neutral | lexical / hybrid | -0.009 [-0.036, 0.017] / +0.021 [-0.015, 0.056] | -0.007 / -0.009 |
| Decision-1.1 | lead1 | lexical / hybrid | +0.095 [0.064, 0.125] / +0.222 [0.179, 0.265] | +0.012 / +0.017 |

- **Cost.** Mean input rose from 4,752 to 5,046 tokens (Jev, +6%) and from 3,792 to 4,042 (Decision-1.1, +7%); per call 0.00021 and 0.00017 USD (before: 0.00020 and 0.00016). Latency did not move (Jev p50 395 ms, Decision-1.1 726 ms). The 800 ms fallback rate stays at 3.6% for Decision-1.1 (neutral).
- **Drift check.** A no-context repeat of 72 queries (R6) against the saved run: dP@1 +0.014 [-0.068, 0.096] (Jev hybrid), dP@5 -0.003; the repeat does not differ from the saved run beyond noise, so the deltas above are context effects, not model drift (n = 72 is small).
- **Reading.** With a neutral prior message the judge gains nothing measurable (Decision-1.1 loses a little P@5, -0.009 [-0.018, 0.000] hybrid). The lead1 gain is the judge using a name that the newest message lacks; real roleplay mixes both cases, and the corpus cannot say how often. The assistant turns are 8 filler sentences each (a stated assumption; real replies are longer, so real input tokens will be higher).

## 6. D: rate limits and refusals

- **Live.** One burst per model over successive hybrid queries at width 30: concurrency steps 1x4, 2x3, 4x3, 8x2, 16x1 = 54 requests, no pause. All 108 calls (both models) returned 200 with 30 valid answers, no `Retry-After`, no refusal. Jev wait 387-590 ms; Decision-1.1 699-849 ms with a recurring 1.56-1.64 s tail (9 of 54 calls). Cost per call is identical across calls (0.000184 Jev, 0.000152 Decision-1.1): the provider's reported cost is deterministic for equal question counts.
- **Offline (loopback mock, fully tested).** 429 with `Retry-After`, refusal-for-every-question, a non-JSON and an empty error body, a limit of N questions, a 429 after N successes and a "leaky" body that echoes the key: each returns the baseline order unchanged with the packed block identical; status, `Retry-After`, scrubbed capped error text and key names are recorded; no output file holds the key or any fragment (a test scans all five output files). A follow-up request after a `Retry-After` of 0 to 30 s is counted by the same spend guard.
- **Not seen live.** The real 429 body, its `Retry-After`, a refusal in practice, per-key or per-model limits beyond 16 concurrent calls, and failure pausing.

## 7. What this changes for rank 1 (the chat-recall judge)

- Rerank-only stays the usable mode; width 60 with Jev is a small step up (P@1 +0.20 hybrid, packed recall +0.025), and 60 candidates cost twice the call. Decision-1.1 is not a good choice at 60 questions and sits near an 800 ms limit even at 30.
- Putting recent chat in the request is cheap (+6% tokens) and could matter a lot or not at all, depending on how often the newest message lacks the names; that needs a real-chat corpus.
- No rate-limit hazard appeared at the load tried, but the failure path has not been seen live; the first version still needs a failure pause and a baseline fallback.
- A judge in the app still needs a ChroMemory spec amendment (LLM reranking is a non-goal; no LLM on the default send path), and candidate text plus recent chat go to a third party whose retention terms are undocumented for both vendors.

## 8. Not measured

Real chat text or real embeddings; a phone; question counts above 90; thresholds between the values tried; failure pausing; a real 429 or refusal; retention and privacy terms; behaviour over time (the API is alpha); lore recall; group order; a context longer than three messages or real-length assistant replies; the `lead2` condition. The paired width-60 versus width-30 deltas are not computed.
