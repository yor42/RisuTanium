# Decision models: the first measurements (#993 follow-up)

Written 2026-11-29 (updated with the complete Jev and Decision-1.1 runs) by the #993 research session. Follows `Agents/Findings-2026-11-29-decision-models-usage.md` (ranked candidates). No application code, setting or persisted format changed. Synthetic data only. Hardware for every number: Intel i9-13900KF (32 logical cores), 63.8 GB RAM, Node v24.19.0, Windows 11 (10.0.26300). **Every latency is a best case for this PC and its network, not a phone.** Harnesses: `Agents/Tools/group-eval/` (new) and `Agents/Tools/chromem-bench/judge-full-run.mjs` (new); raw reports stay in `%TEMP%` and the tables below are copied from them.

## 1. Result in short

1. **Group-chat speaker order has a real gap, and part of it is a bug.** The app's `groupOrder` puts the member the message is for first only 0.31 of the time when the name is written the usual way ("Mira, ..."), no better than a uniform pick (0.31). Cause: the name match compares space-separated words, so a name with a comma, question mark or full stop touching it never matches. A bare name word matches every time. Role-addressed and reply-chain turns sit at chance (0.29, 0.30). This is a free, offline measurement of the shipped function (section 2). Lane A is filing the match defect as its own ticket; this PR does not fix it. No decision model was run on group order.
2. **Both models help ChroMemory ranking at the top of the list, modestly, and neither helps where the keyword path was already right** (section 3; both models over all 432 queries, 864 calls each, none refused). Rerank over the hybrid base: P@1 +0.16 (Jev) and +0.19 (Decision-1.1), P@5 +0.07 and +0.09, each interval clear of zero. Over the lexical base: P@1 +0.08 and +0.10, P@5 +0.06 and +0.07. The suggested starting acceptance of P@5 +0.15 is **not** met overall by either model (it is met only on partial queries under the lexical base: +0.17 and +0.20).
3. **`filter` mode is not viable at the thresholds tried.** It cuts injected tokens 84-98% but loses 11-52 points of packed recall at thresholds 1.0 to 2.0 (Jev), 12-39 points (Decision-1.1). Rerank-only is the usable mode on this corpus.
4. **Latency and cost fit a send path only as an opt-in, and the two models differ.** Jev: p50 390 ms, p95 508 ms, max 675 ms, $0.00020 per call. Decision-1.1 (timeout raised to 2000 ms, so uncensored): p50 718 ms, p95 779 ms, max 1,616 ms, 96.9% of calls under 800 ms, $0.00016 per call. Both are best cases for this PC and network, not a phone; at an 800 ms limit Decision-1.1 would fall back on 3% of sends here and more on a slower link.

## 2. Group speaker order: the shipped `groupOrder` (free, offline)

**Method.** `Agents/Tools/group-eval/group.harness.ts` imports the shipped `groupOrder` (`src/ts/process/group.ts`) under vitest, with the app's default member state (`characterTalks` 4/6, everyone active), 300 synthetic scenes (30 per kind per language, English and Korean, 3-4 members, seed 993) and 400 seeded trials per scene (`Math.random` is replaced by a seeded generator before the module loads, so a rerun reproduces the numbers). Gold is the member the last message is for. "Gold first" is how often that member is the first to reply; the second column is the same rule with the dice removed (name match only), and the last is a uniform pick among the members. The scenes are templates, so absolute rates describe these templates; the kinds show which cases the rule can see.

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

## 3. ChroMemory judge, full run: Jev 1.14 and Decision-1.1

**Method.** `judge-full-run.mjs` (new): every query of the corpus (3 chats per language, 72 queries each, 432 queries) goes to the model through `POST https://openrouter.ai/api/alpha/decisions` once per engine (lexical and hybrid), with the top 30 candidates and the request shape of #984/#989, a 2000 ms timeout so latency is not censored, request cap 864 and a $0.40 cap per model (both hard). The raw scores of each call were saved (no passage text); the 800 ms limit and the filter thresholds are applied afterwards from them with no further requests. A call over a simulated limit counts as a fallback to the baseline order. Deltas are per query against the same baseline order, with 95% intervals over queries (queries of one chat share a corpus, so the intervals are somewhat optimistic). Models: `typesafe/jev-1.14` and `microsoft/microsoft-decision-1.1`.

**Coverage.** Each model: 864 requests, 864 completed, no refusal, no non-2xx response, so n = 432 queries per engine and kind rows of 144 (72 per language). Reported spend: $0.172 (Jev) and $0.138 (Decision-1.1), $0.31 together. An earlier Jev attempt stopped after the account balance ran out (787 of 864 calls, $0.155); it was repeated in full after a top-up and its partial numbers are not used here (they agreed with the full run to within 0.02).

**Latency and cost (864 completed calls each).**

| model | wait p50 | wait p95 | max | under 800 ms | cost per call | mean input tokens |
|---|---|---|---|---|---|---|
| Jev 1.14 | 390 ms | 508 ms | 675 ms | 100% | $0.00020 | 4,752 |
| Decision-1.1 | 718 ms | 779 ms | 1,616 ms | 96.9% | $0.00016 | 3,792 |

So about $0.16-0.20 per 1000 sends before any extra recent-chat text. Phone latency is not measured. The earlier n = 9 look had Decision-1.1 timing out on 5 of 18 calls at 800 ms; with 2000 ms its distribution is a tight 700-780 ms with a thin tail.

**Ranking change** (all kinds, rerank mode; the packed block barely changes because the budget still fills):

| model | base | dP@1 [95% CI] | dP@5 [95% CI] | dR@10 [95% CI] |
|---|---|---|---|---|
| Jev 1.14 | lexical | +0.079 [0.041, 0.117] | +0.064 [0.053, 0.075] | +0.106 [0.084, 0.128] |
| Jev 1.14 | hybrid | +0.164 [0.122, 0.207] | +0.074 [0.060, 0.087] | +0.103 [0.078, 0.128] |
| Decision-1.1 | lexical | +0.104 [0.067, 0.141] | +0.072 [0.060, 0.084] | +0.118 [0.095, 0.141] |
| Decision-1.1 | hybrid | +0.192 [0.151, 0.233] | +0.095 [0.082, 0.108] | +0.137 [0.114, 0.160] |

R@30 cannot move (the judge reorders the same 30 candidates). Baseline all-kinds P@5 is 0.155 (lexical) and 0.196 (hybrid) in the baseline findings, so the gains are about a third to a half of the baseline value and below the +0.15 suggested starting acceptance. The two models' intervals overlap on every row, so the data do not show one ranks better; Decision-1.1's point estimates are higher by 0.01-0.03. Decision-1.1 rows above use the 2000 ms (no limit) data; with an 800 ms limit the 3% of calls that time out fall back and its numbers move by about 0.01 or less, in either direction (hybrid P@1 +0.181, P@5 +0.092; lexical P@1 +0.106, P@5 +0.071).

**By query kind and language** (rerank, no limit; dP@1 / dP@5, with R@10 in the text):

| model | base | direct (n 144) | partial (144) | paraphrase (144) | English (216) | Korean (216) |
|---|---|---|---|---|---|---|
| Jev | lexical | -0.007 / +0.010 | +0.215 / +0.172 | +0.028 / +0.010 | +0.093 / +0.071 | +0.065 / +0.056 |
| Jev | hybrid | -0.014 / +0.036 | +0.174 / +0.069 | +0.333 / +0.115 | +0.157 / +0.064 | +0.171 / +0.083 |
| Decision-1.1 | lexical | +0.007 / +0.010 | +0.278 / +0.200 | +0.028 / +0.007 | +0.144 / +0.081 | +0.065 / +0.064 |
| Decision-1.1 | hybrid | -0.014 / +0.054 | +0.347 / +0.119 | +0.243 / +0.111 | +0.190 / +0.083 | +0.194 / +0.106 |

Intervals for every cell are in `judge-full.json` (not committed; the raw run directories are in `%TEMP%` and re-creating them costs about $0.31). Examples: Jev hybrid paraphrase dP@1 +0.333 [0.254, 0.413]; Decision-1.1 lexical partial dP@5 +0.200 [0.177, 0.223]; Jev hybrid partial dR@10 +0.012 [-0.040, 0.064] (the one dR@10 cell among partial queries whose interval spans zero; the direct-kind dP@1 cells and Decision-1.1 lexical paraphrase dR@10 also span zero; Decision-1.1's is +0.095 [0.048, 0.142]).

Reading it: neither model adds anything where the baseline already put the answer first (direct, P@1 about 0). Both help most on partial queries under the lexical base (P@5 +0.17 and +0.20, R@10 +0.29 and +0.33) and on paraphrase under the hybrid base (P@1 +0.33 and +0.24): there the dense side brings the answer into the top 30 and the judge pulls it up. Under the lexical base paraphrase gold is rarely in the top 30 at all (baseline R@30 0.04), so the judge has nothing to promote (+0.03). Korean is as good as English under the hybrid base and somewhat lower under the lexical base (P@1 +0.065 against +0.09 to +0.14); the corpus is synthetic Korean, so this says nothing about real Korean prose.

**Filter mode** (drop candidates below a threshold from injection). Change in packed recall [95% CI] and injected tokens, all kinds, no limit:

| model | base | threshold 1.0 | threshold 1.5 | threshold 2.0 |
|---|---|---|---|---|
| Jev | lexical | -0.107 [-0.128, -0.086], tokens -89% | -0.244 [-0.278, -0.211], -97% | -0.353 [-0.392, -0.315], -98% |
| Jev | hybrid | -0.149 [-0.171, -0.127], -84% | -0.357 [-0.390, -0.324], -96% | -0.516 [-0.551, -0.482], -98% |
| Decision-1.1 | lexical | -0.121 [-0.142, -0.100], -94% | -0.176 [-0.202, -0.150], -96% | -0.257 [-0.288, -0.226], -97% |
| Decision-1.1 | hybrid | -0.187 [-0.210, -0.164], -92% | -0.272 [-0.298, -0.246], -95% | -0.391 [-0.419, -0.364], -96% |

Raising the threshold monotonically trades recall for tokens, and even the lowest threshold tried (1.0) loses 11-19 points of packed recall. Decision-1.1 loses more at 1.0 and less at 2.0 than Jev, so its curve is flatter; the cause (score scale) is not traced. The earlier n = 9 look at 1.5 (-4 to -13 points) understated the loss. A lower threshold (for example 0.5) and a keep-top-k rule were not tried; the saved scores allow that sweep for free with `--replay`. Whether fewer injected tokens is worth lost recall is a product decision, not a measurement.

**Not measured.** Real chat text or real embeddings (corpus and embedder are synthetic); a phone; a threshold below 1.0; failure pausing; rate limits; vendor retention and terms; any decision model on group order or lore recall; stability of the alpha API over time.

## 4. What this changes in the ranking

- **Rank 1 (chat-recall judge)** now has numbers behind it for both models: a modest, real top-of-list gain (P@1 +0.08 to +0.19, P@5 +0.06 to +0.10) for about $0.0002 per send and 0.4-0.7 s, concentrated in partial and (hybrid) paraphrase queries. It falls short of the suggested P@5 +0.15 overall, and `filter` mode is not viable at the thresholds tried. If it proceeds, the first version is rerank-only, opt-in, with a failure pause. Jev is the safer choice for a latency limit (p95 508 ms against 779 ms); Decision-1.1 is slightly stronger on the point estimates but sits near an 800 ms limit.
- **Rank 2 (group speaker)** now has a measured gap, but the cheapest part of it (a punctuation-tolerant name match) needs no model. Decide the match fix first; measure a decision leg only against the cases that remain.
- **Rank 4 (utility auto preset):** the maintainer ruled that utility mode does not ship yet, so the classifier is a future feature, to be designed together with the external workspace and skills/tools when utility mode ships. Ranks 1-3 are not blocked on text leaving the device (opt-in mode; maintainer ruling relayed by lane A).
- Ranks 3, 5-8: unchanged.

## 5. What to run next (cheapest first)

1. Free: `judge-full-run.mjs --replay <dir>` with thresholds 0.25, 0.5, 0.75 and a top-k rule, to see whether `filter` has any viable setting.
2. Free, after the match fix lands: rerun `group-eval` to show the new baseline, then decide whether a decision leg is worth building for the role, reply-chain and trap rows.
3. A real-chat recall corpus for rank 1 (maintainer-supplied); synthetic numbers cannot settle quality on real roleplay.
4. Paid, small: a group-order decision leg (a `choice` question over the members) on the same scenes, after step 2.
