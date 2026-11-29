# Decision models: the first measurements (#993 follow-up)

Written 2026-11-29 by the #993 research session. Follows `Agents/Findings-2026-11-29-decision-models-usage.md` (ranked candidates). No application code, setting or persisted format changed. Synthetic data only. Hardware for every number: Intel i9-13900KF (32 logical cores), 63.8 GB RAM, Node v24.19.0, Windows 11 (10.0.26300). **Every latency is a best case for this PC and its network, not a phone.** Harnesses: `Agents/Tools/group-eval/` (new) and `Agents/Tools/chromem-bench/judge-full-run.mjs` (new); raw reports stay in `%TEMP%` and the tables below are copied from them.

## 1. Result in short

1. **Group-chat speaker order has a real gap, and part of it is a bug.** The app's `groupOrder` puts the member the message is for first only 0.31 of the time when the name is written the usual way ("Mira, ..."), no better than a uniform pick (0.31). Cause: the name match compares space-separated words, so a name with a comma, question mark or full stop touching it never matches. A bare name word matches every time. Role-addressed and reply-chain turns sit at chance (0.29, 0.30). This is a free, offline measurement of the shipped function (section 2). Lane A is filing the match defect as its own ticket; this PR does not fix it.
2. **Jev 1.14 as a ChroMemory judge helps ranking at the top of the list, modestly, and does not help where the keyword path was already right** (section 3). On the hybrid base, P@1 +0.17 and P@5 +0.07 over the baseline order, each with a 95% interval clear of zero; on the lexical base P@1 +0.09 and P@5 +0.06. Packing is the problem: `filter` mode cuts injected tokens by 84-98% but loses 14-50 points of packed recall at thresholds 1.0 to 2.0, so on this corpus the rerank mode is the usable one. The suggested starting acceptance of P@5 +0.15 is **not** met (+0.06 to +0.07).
3. **Latency and cost fit a send path only as an opt-in.** Jev's 787 completed calls: p50 389 ms, p95 528 ms, max 755 ms, all under 800 ms on this PC; $0.00020 per call as reported by the provider (mean 4,686 input tokens per call), about $0.20 per 1000 sends.
4. **Decision-1.1 was not measured.** The OpenRouter balance ran out during the Jev leg (HTTP 402 on its last 77 calls), so the second leg was held. The earlier n = 9 look (`Agents/Findings-2026-11-29-chromem-judge-live.md`) is the only Decision-1.1 evidence and it timed out on 5 of 18 calls at 800 ms.

## 2. Group speaker order: the shipped `groupOrder` (free, offline)

**Method.** `Agents/Tools/group-eval/group.harness.ts` imports the shipped `groupOrder` (`src/ts/process/group.ts`) under vitest, with the app's default member state (`characterTalks` 4/6, everyone active), 300 synthetic scenes (30 per kind, English and Korean, 3-4 members, seed 993) and 400 seeded trials per scene (`Math.random` is replaced by a seeded generator before the module loads, so a rerun reproduces the numbers). Gold is the member the last message is for. "Gold first" is how often that member is the first to reply; the second column is the same rule with the dice removed (name match only), and the last is a uniform pick among the members. The scenes are templates, so absolute rates describe these templates; the kinds show which cases the rule can see.

| kind | scenes | gold first (se) | gold replies at all | replies per send | name rule alone | uniform pick |
|---|---|---|---|---|---|---|
| explicit-bare (name as its own word) | 60 | 1.000 (0.000) | 1.000 | 2.64 | 1.000 | 0.296 |
| explicit-punct (comma, `?` or `.` touching the name) | 60 | 0.307 (0.006) | 0.675 | 2.26 | 0.000 | 0.306 |
| role ("doctor", no name) | 60 | 0.287 (0.006) | 0.670 | 2.37 | 0.000 | 0.289 |
| reply-chain (the user answers that member's question) | 60 | 0.299 (0.006) | 0.672 | 2.30 | 0.000 | 0.299 |
| mention-trap (another member's name in the message) | 60 | 0.144 (0.019) | 0.669 | 2.52 | 0.000 | 0.290 |
| all kinds | 300 | 0.408 (0.018) | 0.737 | 2.42 | 0.200 | 0.296 |

English and Korean rows are in `group.md`; they agree to within a few points, except the trap kind: in English a mentioned name matches and the wrong member goes first (0.000 gold first), in Korean the particle attached to the name (for example a subject marker) prevents the match, so the result is chance (0.288). The mean number of replies per send is 2.4 for groups of 3-4, as the dice-per-member rule implies.

**Cause (TRACED, `src/ts/process/group.ts`).** `getWords` splits both the message and each member name on a space or newline only and lower-cases the pieces; `groupOrder` adds a member first only when one of the message's words equals one of the name's words. "Mira," and "Mira?" therefore never equal "mira". Korean attaches particles to names the same way. After the name pass each remaining member joins with probability `talkness` (default 4/6), and if nobody joined a random member is chosen. This also means "who speaks next" has no signal beyond a bare name; roles, pronouns and reply chains are invisible to it.

**What this does and does not show.** It shows the shipped rule behaves like chance on every case except a bare name, and that a punctuation-tolerant name match is a cheap fix that would lift `explicit-punct` to 1.0 (not measured; lane A is tracking it). It shows **nothing** about a decision model: no paid group leg ran. The gap that would remain after a punctuation fix is the role, reply-chain and mention-trap rows (0.14-0.29), which is where a decision call could add value. "Who should speak" has a single right answer only for some turns; open turns were not scored.

## 3. ChroMemory judge, full run: Jev 1.14

**Method.** `judge-full-run.mjs` (new): every query of the corpus (3 chats per language, 72 queries each, 432 queries) goes to `typesafe/jev-1.14` through `POST https://openrouter.ai/api/alpha/decisions` once per engine (lexical and hybrid), with the top 30 candidates and the shape of #984/#989, a 2000 ms timeout so latency is not censored, request cap 864 and a $0.40 cap (both hard). The raw scores of each call were saved (no passage text); the 800 ms limit and the filter thresholds are applied afterwards from them, with no further requests. A call over the simulated limit would count as a fallback; here no completed call waited longer than 755 ms, so the 800 ms rows equal the unlimited rows. Deltas are per query against the same baseline order, with 95% intervals over queries (queries of one chat share a corpus, so the intervals are somewhat optimistic).

**Coverage.** 864 calls sent; 787 completed; calls 788-864 returned HTTP 402 "Insufficient credits" and are excluded (they are the last chat's later queries, Korean). Hence n = 394 (lexical) and 393 (hybrid) rather than 432. Reported spend was $0.155. No refusal and no non-402 error occurred in the 787.

**Latency and cost (787 completed calls).** Wait p50 389 ms, p95 528 ms, max 755 ms; 100% under 800 ms. Reported cost $0.00020 per call (mean 4,686 input tokens, the 30 passages plus the criteria text sent once per question), so $0.20 per 1000 sends before any extra recent chat. Phone latency is not measured.

**Ranking change** (all kinds; rerank mode; the packed block is unchanged because the budget still fills, `filter` shown in the next table):

| base | n | dP@1 [95% CI] | dP@5 [95% CI] | dR@10 [95% CI] |
|---|---|---|---|---|
| lexical | 394 | +0.094 [0.052, 0.135] | +0.064 [0.052, 0.076] | +0.110 [0.086, 0.133] |
| hybrid | 393 | +0.170 [0.125, 0.216] | +0.074 [0.061, 0.088] | +0.108 [0.082, 0.133] |

R@30 cannot move (the judge reorders the same 30 candidates). The baseline all-kinds P@5 is 0.155 (lexical) and 0.196 (hybrid) in the baseline findings, so +0.06 to +0.07 is about a third of the baseline value and below the +0.15 suggested starting acceptance.

**By query kind and language (rerank):**

| base | group | n | dP@1 | dP@5 | dR@10 |
|---|---|---|---|---|---|
| lexical | direct | 133 | -0.008 [-0.041, 0.026] | +0.011 [0.003, 0.018] | +0.014 [0.000, 0.027] |
| lexical | partial | 134 | +0.254 [0.144, 0.363] | +0.169 [0.143, 0.194] | +0.290 [0.235, 0.345] |
| lexical | paraphrase | 127 | +0.031 [0.001, 0.062] | +0.009 [0.002, 0.017] | +0.020 [0.002, 0.038] |
| lexical | en / ko | 216 / 178 | +0.106 / +0.079 | +0.069 / +0.058 | +0.125 / +0.091 |
| hybrid | direct | 131 | -0.015 [-0.036, 0.006] | +0.038 [0.022, 0.054] | +0.074 [0.043, 0.105] |
| hybrid | partial | 130 | +0.185 [0.089, 0.280] | +0.068 [0.037, 0.098] | +0.027 [-0.027, 0.081] |
| hybrid | paraphrase | 132 | +0.341 [0.257, 0.425] | +0.117 [0.096, 0.137] | +0.221 [0.182, 0.260] |
| hybrid | en / ko | 216 / 177 | +0.167 / +0.175 | +0.064 / +0.087 | +0.073 / +0.151 |

Reading it: the judge adds nothing where the baseline already put the answer first (direct, P@1 about 0 change). It helps most on partial queries under the lexical base (P@5 +0.17, R@10 +0.29) and on paraphrase under the hybrid base (P@1 +0.34): there the dense side brings the answer into the top 30 and the judge pulls it up. Under the lexical base paraphrase gold is rarely in the top 30 at all (baseline R@30 0.04), so the judge has nothing to promote (+0.03). Korean is as good as English here, not worse; the sample is the synthetic Korean corpus, so this says nothing about real Korean prose.

**Filter mode** (drop candidates below a threshold from injection). Changes in packed recall and injected tokens, all kinds:

| base | threshold | dPackRecall [95% CI] | injected tokens |
|---|---|---|---|
| lexical | 1.0 | -0.107 [-0.129, -0.085] | -89% |
| lexical | 1.5 | -0.248 [-0.283, -0.213] | -97% |
| lexical | 2.0 | -0.354 [-0.394, -0.314] | -98% |
| hybrid | 1.0 | -0.140 [-0.162, -0.118] | -84% |
| hybrid | 1.5 | -0.342 [-0.376, -0.308] | -96% |
| hybrid | 2.0 | -0.503 [-0.540, -0.467] | -98% |

Raising the threshold monotonically trades recall for tokens, and even the lowest threshold tried (1.0) loses 11-14 points of packed recall. Partial queries lose most (hybrid threshold 1.5: -0.68). The earlier n = 9 look at 1.5 (-4 to -13 points) understated the loss. A lower threshold (for example 0.5) and a rule that keeps the top-k regardless were not tried; the saved scores allow that sweep for free with `--replay`. Whether fewer injected tokens is worth lost recall is a product decision, not a measurement.

**Not measured.** Decision-1.1 over the full set; Jev on the last 77 calls; real chat text or real embeddings; a phone; a threshold below 1.0; failure pausing; rate limits; vendor retention.

## 4. What this changes in the ranking

- **Rank 1 (chat-recall judge)** now has numbers behind it: a modest, real top-of-list gain for roughly $0.0002 and 0.4-0.5 s per send, concentrated in partial and (hybrid) paraphrase queries. It falls short of the suggested P@5 +0.15, and `filter` mode is not viable at the thresholds tried. If it proceeds, the first version is rerank-only, opt-in, with a failure pause.
- **Rank 2 (group speaker)** now has a measured gap, but the cheapest part of it (a punctuation-tolerant name match) needs no model. Decide the match fix first; measure a decision leg only against the cases that remain.
- Ranks 3-8: unchanged.

## 5. What to run next (cheapest first)

1. Free: `judge-full-run.mjs --replay <dir>` with thresholds 0.25, 0.5, 0.75 and a top-k rule, to see whether `filter` has any viable setting.
2. Paid, small: finish Jev's missing 77 calls and run Decision-1.1 over all 864 (about $0.16 plus $0.02 by the per-call figure above); needs the OpenRouter balance topped up.
3. Free, after the match fix lands: rerun `group-eval` to show the new baseline, then decide whether a decision leg is worth building for the role, reply-chain and trap rows.
4. A real-chat recall corpus for rank 1 (maintainer-supplied); synthetic numbers cannot settle quality on real roleplay.
