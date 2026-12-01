# Findings 2026-12-01: N1 budget sweep (ticket #996, row N1)

Status: measurement report, offline, synthetic data only. Written by the #996 N1 ticket session. Nothing here is a product decision; the stop-rule check in section 3 is reported, not applied (D1 follow-up is the maintainer's). Source of the question: `Agents/Findings-2026-11-29-accurate-ltm-engine.md` section 6.4, row N1 and its stop rule.

## 1. Question and method

Does a decision-model judge change what the main model sees when `budgetTokens` is smaller than the 2400 the earlier harness used (1200 for an 8k context, 600 for 4k)? `pack.ts` re-sorts the packed block into chat order, so rank decides admission only at the budget edge; a smaller budget moves that edge into the ranked list.

- **No request of any kind.** The sweep reads the SAVED `calls.jsonl` score files of four earlier live runs (inputs in section 5) and replays them. No network, no key, no new judge call, no spend.
- **Packer.** The app's own `packForRoom` through the existing harness adapter (`packOrder` in `Agents/Tools/chromem-bench/engine.ts`), room = budget, shadow count cap, no make-room trim. Base order = the engine's own ranked order; judge order = `applyScores(..., 'rerank')` over the first `width` candidates (width 30 or 60 as saved), the rest keep their place.
- **New file only.** `Agents/Tools/chromem-bench/budget-sweep.harness.ts` (no working harness file was edited; the README gained one row). The README says the replay path does not read a budget; this file therefore takes the budget as its own parameter instead of changing `judge-full.harness.ts`.
- **Budgets** 600, 1200, 2400. **Engines** `lexical` and `hybrid`, never pooled (the judge was run on each). **Languages** `en` and `ko` as separate rows (3 chats each, 72 queries per chat = n 216 per cell); the pooled `all` group is in the JSON only. **Models** Jev 1.14 (`typesafe/jev-1.14`) and Decision-1.1 (`microsoft/microsoft-decision-1.1`); **widths** 30 (runs `jfull-jev2`, `jfull-d11`) and 60 (`r986/r5-jev`, `r986/r5-d11`).
- **Interval.** Paired percentile bootstrap over queries: the per-query difference (judge pack minus base pack) is resampled with replacement 5000 times, seeded (`mulberry32`), 95% interval from the 2.5 and 97.5 percentiles of the resampled mean. Queries are the resampling unit; the three chats per language are not resampled separately.
- **Fallbacks.** Main tables use every saved score (no latency limit). A second set simulates the app's 800 ms limit: a call that waited longer counts as a fallback (base order, no change), exactly as `judge-full.harness.ts` does (appendix B).
- **Base is the engine's own order**, so "d recall" is what a judge adds to that engine at that budget. Absolute recall at the 600 budget is lower for everything because fewer lines fit (hybrid width 30, English: 14.1 lines at 600, 25.6 at 1200, 46.7 at 2400).

## 2. Results (no latency limit)

Columns: base / judge = mean packed recall (relevant units admitted / all relevant units); tok = mean injected block tokens (the harness's approximate counter, see caveats); "block changed" = share of queries whose admitted unit SET differs from the base block; "base pack full" = share of queries whose base block already holds every relevant unit (no headroom). d P@1 and d P@5 do not depend on the budget.

Observations, all from the table below:

1. **At 2400 the judge changes little**, as measured before: hybrid d recall is -0.003 to +0.031 (Jev width 60 English +0.031, interval [+0.015, +0.047]); lexical is about 0 (English block unchanged for width 30).
2. **The effect grows as the budget falls, for hybrid.** Hybrid width 30, Jev: English +0.069 at 600, +0.029 at 1200, -0.003 at 2400; Korean +0.083, +0.046, +0.007. Decision-1.1 is larger (width 30 Korean +0.109 at 600). Width 60 is larger in English (Decision-1.1 English hybrid +0.136 at 600, +0.105 at 1200) and about equal in Korean (Decision-1.1 +0.100 vs +0.109 at 600; Jev +0.044 vs +0.046 at 1200).
3. **Lexical gains little and can lose.** Lexical at 600 is +0.008 to +0.031; at 1200 the judge is neutral or negative, with Jev width 60 Korean -0.032 [-0.060, -0.005] and Decision-1.1 width 60 Korean -0.026 [-0.054, -0.000].
4. **Injected tokens barely move** (change in mean block tokens between -0.7 and +12.8, at most 0.9%; an artefact of which lines fill the edge); a rerank judge does not save tokens, only changes which lines.

| run | engine | budget | group | n | base recall | judge recall | d recall [95% CI] | base tok | judge tok | d tok [95% CI] | block changed | base pack full | d P@1 | d P@5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| jev-w30 | lexical | 2400 | lang:ko | 216 | 0.512 | 0.517 | +0.005 [+0.000, +0.011] | 2352 | 2355 | +2.7 [+1.8, +3.7] | 0.343 | 0.301 | +0.065 | +0.056 |
| jev-w30 | lexical | 2400 | lang:en | 216 | 0.562 | 0.562 | +0.000 [+0.000, +0.000] | 2325 | 2325 | +0.0 [+0.0, +0.0] | 0.000 | 0.361 | +0.093 | +0.071 |
| jev-w30 | lexical | 1200 | lang:ko | 216 | 0.498 | 0.485 | -0.014 [-0.033, +0.005] | 1169 | 1172 | +2.6 [+0.9, +4.3] | 0.986 | 0.273 | +0.065 | +0.056 |
| jev-w30 | lexical | 1200 | lang:en | 216 | 0.555 | 0.557 | +0.002 [+0.000, +0.007] | 1155 | 1157 | +2.2 [+1.3, +3.3] | 0.551 | 0.347 | +0.093 | +0.071 |
| jev-w30 | lexical | 600 | lang:ko | 216 | 0.414 | 0.424 | +0.010 [-0.014, +0.034] | 576 | 581 | +4.8 [+3.4, +6.3] | 0.991 | 0.120 | +0.065 | +0.056 |
| jev-w30 | lexical | 600 | lang:en | 216 | 0.492 | 0.521 | +0.029 [+0.006, +0.052] | 572 | 575 | +3.0 [+1.6, +4.5] | 0.995 | 0.236 | +0.093 | +0.071 |
| jev-w30 | hybrid | 2400 | lang:ko | 216 | 0.772 | 0.779 | +0.007 [-0.001, +0.015] | 2348 | 2349 | +1.1 [+0.2, +2.0] | 0.301 | 0.606 | +0.171 | +0.083 |
| jev-w30 | hybrid | 2400 | lang:en | 216 | 0.650 | 0.647 | -0.003 [-0.008, +0.000] | 2333 | 2333 | +0.1 [-0.1, +0.3] | 0.037 | 0.375 | +0.157 | +0.064 |
| jev-w30 | hybrid | 1200 | lang:ko | 216 | 0.676 | 0.721 | +0.046 [+0.017, +0.075] | 1167 | 1168 | +0.4 [-1.4, +2.2] | 0.995 | 0.537 | +0.171 | +0.083 |
| jev-w30 | hybrid | 1200 | lang:en | 216 | 0.569 | 0.598 | +0.029 [+0.012, +0.046] | 1162 | 1162 | +0.7 [-0.5, +2.0] | 0.796 | 0.310 | +0.157 | +0.064 |
| jev-w30 | hybrid | 600 | lang:ko | 216 | 0.557 | 0.640 | +0.083 [+0.043, +0.120] | 577 | 579 | +1.4 [-0.2, +3.0] | 1.000 | 0.338 | +0.171 | +0.083 |
| jev-w30 | hybrid | 600 | lang:en | 216 | 0.500 | 0.569 | +0.069 [+0.043, +0.096] | 573 | 575 | +1.2 [-0.3, +2.7] | 1.000 | 0.218 | +0.157 | +0.064 |
| d11-w30 | lexical | 2400 | lang:ko | 216 | 0.512 | 0.517 | +0.005 [+0.000, +0.011] | 2352 | 2354 | +2.0 [+1.1, +3.0] | 0.338 | 0.301 | +0.065 | +0.064 |
| d11-w30 | lexical | 2400 | lang:en | 216 | 0.562 | 0.562 | +0.000 [+0.000, +0.000] | 2325 | 2325 | +0.0 [+0.0, +0.0] | 0.000 | 0.361 | +0.144 | +0.081 |
| d11-w30 | lexical | 1200 | lang:ko | 216 | 0.498 | 0.487 | -0.012 [-0.029, +0.005] | 1169 | 1174 | +4.4 [+2.8, +6.0] | 0.991 | 0.273 | +0.065 | +0.064 |
| d11-w30 | lexical | 1200 | lang:en | 216 | 0.555 | 0.557 | +0.002 [+0.000, +0.007] | 1155 | 1157 | +2.1 [+1.1, +3.0] | 0.551 | 0.347 | +0.144 | +0.081 |
| d11-w30 | lexical | 600 | lang:ko | 216 | 0.414 | 0.443 | +0.029 [+0.008, +0.052] | 576 | 580 | +3.3 [+1.7, +4.9] | 1.000 | 0.120 | +0.065 | +0.064 |
| d11-w30 | lexical | 600 | lang:en | 216 | 0.492 | 0.523 | +0.031 [+0.013, +0.050] | 572 | 575 | +2.3 [+0.8, +3.9] | 0.995 | 0.236 | +0.144 | +0.081 |
| d11-w30 | hybrid | 2400 | lang:ko | 216 | 0.772 | 0.779 | +0.006 [-0.006, +0.019] | 2348 | 2348 | +0.4 [-0.6, +1.4] | 0.301 | 0.606 | +0.194 | +0.106 |
| d11-w30 | hybrid | 2400 | lang:en | 216 | 0.650 | 0.648 | -0.002 [-0.005, +0.000] | 2333 | 2333 | +0.2 [-0.2, +0.6] | 0.037 | 0.375 | +0.190 | +0.083 |
| d11-w30 | hybrid | 1200 | lang:ko | 216 | 0.676 | 0.753 | +0.077 [+0.052, +0.103] | 1167 | 1167 | -0.5 [-2.3, +1.3] | 0.986 | 0.537 | +0.194 | +0.106 |
| d11-w30 | hybrid | 1200 | lang:en | 216 | 0.569 | 0.596 | +0.027 [+0.011, +0.045] | 1162 | 1162 | +0.8 [-0.6, +2.1] | 0.792 | 0.310 | +0.190 | +0.083 |
| d11-w30 | hybrid | 600 | lang:ko | 216 | 0.557 | 0.666 | +0.109 [+0.070, +0.147] | 577 | 578 | +0.3 [-1.3, +1.9] | 1.000 | 0.338 | +0.194 | +0.106 |
| d11-w30 | hybrid | 600 | lang:en | 216 | 0.500 | 0.585 | +0.085 [+0.059, +0.110] | 573 | 575 | +2.0 [+0.5, +3.5] | 1.000 | 0.218 | +0.190 | +0.083 |
| jev-w60 | lexical | 2400 | lang:ko | 216 | 0.512 | 0.508 | -0.005 [-0.024, +0.013] | 2352 | 2362 | +9.5 [+7.6, +11.4] | 1.000 | 0.301 | +0.060 | +0.053 |
| jev-w60 | lexical | 2400 | lang:en | 216 | 0.562 | 0.563 | +0.002 [-0.003, +0.008] | 2325 | 2338 | +12.8 [+10.4, +15.2] | 1.000 | 0.361 | +0.111 | +0.069 |
| jev-w60 | lexical | 1200 | lang:ko | 216 | 0.498 | 0.467 | -0.032 [-0.060, -0.005] | 1169 | 1173 | +3.7 [+1.8, +5.7] | 1.000 | 0.273 | +0.060 | +0.053 |
| jev-w60 | lexical | 1200 | lang:en | 216 | 0.555 | 0.549 | -0.005 [-0.019, +0.008] | 1155 | 1164 | +8.7 [+6.7, +10.6] | 1.000 | 0.347 | +0.111 | +0.069 |
| jev-w60 | lexical | 600 | lang:ko | 216 | 0.414 | 0.422 | +0.008 [-0.020, +0.036] | 576 | 581 | +4.9 [+3.3, +6.5] | 0.995 | 0.120 | +0.060 | +0.053 |
| jev-w60 | lexical | 600 | lang:en | 216 | 0.492 | 0.515 | +0.023 [-0.003, +0.051] | 572 | 576 | +3.3 [+1.7, +4.8] | 0.986 | 0.236 | +0.111 | +0.069 |
| jev-w60 | hybrid | 2400 | lang:ko | 216 | 0.772 | 0.791 | +0.019 [-0.009, +0.046] | 2348 | 2353 | +5.0 [+2.9, +7.1] | 1.000 | 0.606 | +0.167 | +0.092 |
| jev-w60 | hybrid | 2400 | lang:en | 216 | 0.650 | 0.681 | +0.031 [+0.015, +0.047] | 2333 | 2339 | +6.0 [+3.9, +8.4] | 0.968 | 0.375 | +0.227 | +0.084 |
| jev-w60 | hybrid | 1200 | lang:ko | 216 | 0.676 | 0.720 | +0.044 [-0.000, +0.088] | 1167 | 1169 | +1.4 [-0.4, +3.2] | 1.000 | 0.537 | +0.167 | +0.092 |
| jev-w60 | hybrid | 1200 | lang:en | 216 | 0.569 | 0.666 | +0.096 [+0.066, +0.127] | 1162 | 1162 | +0.4 [-1.3, +2.1] | 1.000 | 0.310 | +0.227 | +0.084 |
| jev-w60 | hybrid | 600 | lang:ko | 216 | 0.557 | 0.651 | +0.094 [+0.051, +0.137] | 577 | 578 | +1.1 [-0.7, +2.8] | 0.995 | 0.338 | +0.167 | +0.092 |
| jev-w60 | hybrid | 600 | lang:en | 216 | 0.500 | 0.619 | +0.119 [+0.085, +0.154] | 573 | 574 | +0.1 [-1.3, +1.5] | 1.000 | 0.218 | +0.227 | +0.084 |
| d11-w60 | lexical | 2400 | lang:ko | 216 | 0.512 | 0.509 | -0.003 [-0.021, +0.014] | 2352 | 2360 | +8.0 [+6.1, +9.8] | 0.995 | 0.301 | +0.060 | +0.060 |
| d11-w60 | lexical | 2400 | lang:en | 216 | 0.562 | 0.563 | +0.002 [-0.003, +0.008] | 2325 | 2338 | +12.4 [+10.1, +14.8] | 0.995 | 0.361 | +0.125 | +0.077 |
| d11-w60 | lexical | 1200 | lang:ko | 216 | 0.498 | 0.472 | -0.026 [-0.054, -0.000] | 1169 | 1174 | +4.8 [+3.1, +6.6] | 0.995 | 0.273 | +0.060 | +0.060 |
| d11-w60 | lexical | 1200 | lang:en | 216 | 0.555 | 0.549 | -0.006 [-0.021, +0.008] | 1155 | 1163 | +8.4 [+6.4, +10.4] | 0.995 | 0.347 | +0.125 | +0.077 |
| d11-w60 | lexical | 600 | lang:ko | 216 | 0.414 | 0.432 | +0.019 [-0.007, +0.044] | 576 | 579 | +2.8 [+1.2, +4.4] | 0.991 | 0.120 | +0.060 | +0.060 |
| d11-w60 | lexical | 600 | lang:en | 216 | 0.492 | 0.503 | +0.011 [-0.012, +0.035] | 572 | 576 | +3.4 [+1.7, +5.1] | 0.991 | 0.236 | +0.125 | +0.077 |
| d11-w60 | hybrid | 2400 | lang:ko | 216 | 0.772 | 0.798 | +0.025 [-0.002, +0.052] | 2348 | 2350 | +1.6 [-0.3, +3.5] | 1.000 | 0.606 | +0.153 | +0.096 |
| d11-w60 | hybrid | 2400 | lang:en | 216 | 0.650 | 0.678 | +0.029 [+0.014, +0.045] | 2333 | 2340 | +6.7 [+4.5, +9.2] | 0.963 | 0.375 | +0.218 | +0.096 |
| d11-w60 | hybrid | 1200 | lang:ko | 216 | 0.676 | 0.734 | +0.058 [+0.019, +0.097] | 1167 | 1167 | -0.7 [-2.6, +1.2] | 1.000 | 0.537 | +0.153 | +0.096 |
| d11-w60 | hybrid | 1200 | lang:en | 216 | 0.569 | 0.674 | +0.105 [+0.078, +0.132] | 1162 | 1163 | +0.9 [-0.5, +2.3] | 0.995 | 0.310 | +0.218 | +0.096 |
| d11-w60 | hybrid | 600 | lang:ko | 216 | 0.557 | 0.657 | +0.100 [+0.058, +0.142] | 577 | 577 | -0.2 [-1.9, +1.6] | 1.000 | 0.338 | +0.153 | +0.096 |
| d11-w60 | hybrid | 600 | lang:en | 216 | 0.500 | 0.636 | +0.136 [+0.103, +0.168] | 573 | 573 | -0.4 [-2.0, +1.2] | 0.995 | 0.218 | +0.218 | +0.096 |

## 2b. Per query kind at budget 600 (language/kind rows)

Same columns. `direct` is the lexical-friendly ask, `partial` and `paraphrase` need semantic matching (see the bench README); the query-kind mix is the corpus's own choice, so read rows, not a pooled figure.

| run | engine | budget | group | n | base recall | judge recall | d recall [95% CI] | base tok | judge tok | d tok [95% CI] | block changed | base pack full | d P@1 | d P@5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| jev-w30 | lexical | 600 | ko/paraphrase | 72 | 0.016 | 0.030 | +0.014 [-0.012, +0.039] | 575 | 583 | +8.3 [+5.9, +10.7] | 1.000 | 0.000 | +0.028 | +0.014 |
| jev-w30 | lexical | 600 | ko/partial | 72 | 0.613 | 0.618 | +0.005 [-0.063, +0.067] | 574 | 579 | +5.8 [+3.6, +8.1] | 0.972 | 0.347 | +0.153 | +0.144 |
| jev-w30 | lexical | 600 | ko/direct | 72 | 0.611 | 0.623 | +0.012 [+0.000, +0.030] | 581 | 581 | +0.4 [-2.4, +3.2] | 1.000 | 0.014 | +0.014 | +0.011 |
| jev-w30 | lexical | 600 | en/paraphrase | 72 | 0.012 | 0.030 | +0.019 [+0.005, +0.037] | 566 | 572 | +6.6 [+3.7, +9.3] | 1.000 | 0.000 | +0.028 | +0.006 |
| jev-w30 | lexical | 600 | en/partial | 72 | 0.843 | 0.896 | +0.053 [-0.009, +0.113] | 571 | 574 | +3.4 [+1.2, +5.6] | 0.986 | 0.681 | +0.278 | +0.200 |
| jev-w30 | lexical | 600 | en/direct | 72 | 0.623 | 0.637 | +0.014 [+0.000, +0.035] | 580 | 579 | -0.9 [-3.0, +1.2] | 1.000 | 0.028 | -0.028 | +0.008 |
| jev-w30 | hybrid | 600 | ko/paraphrase | 72 | 0.118 | 0.361 | +0.243 [+0.183, +0.301] | 581 | 582 | +0.6 [-2.5, +3.7] | 1.000 | 0.000 | +0.333 | +0.136 |
| jev-w30 | hybrid | 600 | ko/partial | 72 | 0.769 | 0.664 | -0.104 [-0.169, -0.037] | 575 | 578 | +2.6 [-0.1, +5.3] | 1.000 | 0.583 | +0.194 | +0.050 |
| jev-w30 | hybrid | 600 | ko/direct | 72 | 0.785 | 0.896 | +0.111 [+0.065, +0.160] | 576 | 577 | +1.0 [-1.6, +3.6] | 1.000 | 0.431 | -0.014 | +0.064 |
| jev-w30 | hybrid | 600 | en/paraphrase | 72 | 0.046 | 0.192 | +0.146 [+0.095, +0.199] | 577 | 576 | -1.4 [-3.9, +1.1] | 1.000 | 0.000 | +0.333 | +0.094 |
| jev-w30 | hybrid | 600 | en/partial | 72 | 0.815 | 0.866 | +0.051 [-0.007, +0.106] | 570 | 574 | +3.4 [+0.8, +5.9] | 1.000 | 0.583 | +0.153 | +0.089 |
| jev-w30 | hybrid | 600 | en/direct | 72 | 0.639 | 0.650 | +0.012 [+0.000, +0.030] | 573 | 574 | +1.7 [-1.1, +4.6] | 1.000 | 0.069 | -0.014 | +0.008 |
| d11-w30 | lexical | 600 | ko/paraphrase | 72 | 0.016 | 0.032 | +0.016 [-0.014, +0.049] | 575 | 580 | +5.5 [+2.8, +8.2] | 1.000 | 0.000 | +0.042 | +0.011 |
| d11-w30 | lexical | 600 | ko/partial | 72 | 0.613 | 0.674 | +0.060 [+0.007, +0.116] | 574 | 578 | +4.5 [+1.7, +7.3] | 1.000 | 0.347 | +0.125 | +0.169 |
| d11-w30 | lexical | 600 | ko/direct | 72 | 0.611 | 0.623 | +0.012 [+0.000, +0.030] | 581 | 581 | -0.1 [-3.1, +2.7] | 1.000 | 0.014 | +0.028 | +0.011 |
| d11-w30 | lexical | 600 | en/paraphrase | 72 | 0.012 | 0.021 | +0.009 [-0.009, +0.028] | 566 | 571 | +5.4 [+2.5, +8.4] | 1.000 | 0.000 | +0.014 | +0.003 |
| d11-w30 | lexical | 600 | en/partial | 72 | 0.843 | 0.912 | +0.069 [+0.023, +0.118] | 571 | 573 | +1.8 [-0.7, +4.2] | 0.986 | 0.681 | +0.431 | +0.231 |
| d11-w30 | lexical | 600 | en/direct | 72 | 0.623 | 0.637 | +0.014 [+0.000, +0.035] | 580 | 580 | -0.2 [-2.6, +2.1] | 1.000 | 0.028 | -0.014 | +0.008 |
| d11-w30 | hybrid | 600 | ko/paraphrase | 72 | 0.118 | 0.347 | +0.229 [+0.167, +0.289] | 581 | 580 | -0.9 [-3.9, +1.9] | 1.000 | 0.000 | +0.264 | +0.131 |
| d11-w30 | hybrid | 600 | ko/partial | 72 | 0.769 | 0.738 | -0.030 [-0.095, +0.035] | 575 | 577 | +1.6 [-0.8, +4.0] | 1.000 | 0.583 | +0.319 | +0.094 |
| d11-w30 | hybrid | 600 | ko/direct | 72 | 0.785 | 0.912 | +0.127 [+0.076, +0.181] | 576 | 576 | +0.2 [-2.7, +3.0] | 1.000 | 0.431 | +0.000 | +0.094 |
| d11-w30 | hybrid | 600 | en/paraphrase | 72 | 0.046 | 0.201 | +0.155 [+0.102, +0.208] | 577 | 579 | +1.7 [-0.6, +4.0] | 1.000 | 0.000 | +0.222 | +0.092 |
| d11-w30 | hybrid | 600 | en/partial | 72 | 0.815 | 0.903 | +0.088 [+0.044, +0.137] | 570 | 572 | +2.0 [-0.4, +4.4] | 1.000 | 0.583 | +0.375 | +0.144 |
| d11-w30 | hybrid | 600 | en/direct | 72 | 0.639 | 0.650 | +0.012 [+0.000, +0.030] | 573 | 575 | +2.2 [-0.9, +5.1] | 1.000 | 0.069 | -0.028 | +0.014 |
| jev-w60 | lexical | 600 | ko/paraphrase | 72 | 0.016 | 0.063 | +0.046 [+0.014, +0.083] | 575 | 583 | +8.3 [+5.4, +11.2] | 1.000 | 0.000 | +0.097 | +0.028 |
| jev-w60 | lexical | 600 | ko/partial | 72 | 0.613 | 0.581 | -0.032 [-0.104, +0.037] | 574 | 580 | +6.3 [+3.8, +8.8] | 0.986 | 0.347 | +0.069 | +0.119 |
| jev-w60 | lexical | 600 | ko/direct | 72 | 0.611 | 0.623 | +0.012 [+0.000, +0.030] | 581 | 581 | +0.2 [-2.7, +2.9] | 1.000 | 0.014 | +0.014 | +0.011 |
| jev-w60 | lexical | 600 | en/paraphrase | 72 | 0.012 | 0.025 | +0.014 [+0.000, +0.032] | 566 | 575 | +9.5 [+6.5, +12.4] | 1.000 | 0.000 | +0.028 | +0.011 |
| jev-w60 | lexical | 600 | en/partial | 72 | 0.843 | 0.866 | +0.023 [-0.053, +0.100] | 571 | 573 | +2.4 [+0.0, +4.9] | 0.958 | 0.681 | +0.319 | +0.181 |
| jev-w60 | lexical | 600 | en/direct | 72 | 0.623 | 0.655 | +0.032 [+0.009, +0.058] | 580 | 578 | -2.1 [-4.1, -0.2] | 1.000 | 0.028 | -0.014 | +0.017 |
| jev-w60 | hybrid | 600 | ko/paraphrase | 72 | 0.118 | 0.380 | +0.262 [+0.188, +0.333] | 581 | 579 | -2.3 [-5.2, +0.6] | 1.000 | 0.000 | +0.361 | +0.139 |
| jev-w60 | hybrid | 600 | ko/partial | 72 | 0.769 | 0.662 | -0.106 [-0.178, -0.030] | 575 | 579 | +4.2 [+1.1, +7.3] | 0.986 | 0.583 | +0.139 | +0.058 |
| jev-w60 | hybrid | 600 | ko/direct | 72 | 0.785 | 0.912 | +0.127 [+0.079, +0.176] | 576 | 577 | +1.4 [-1.4, +4.3] | 1.000 | 0.431 | +0.000 | +0.078 |
| jev-w60 | hybrid | 600 | en/paraphrase | 72 | 0.046 | 0.356 | +0.310 [+0.252, +0.370] | 577 | 575 | -2.3 [-4.5, -0.1] | 1.000 | 0.000 | +0.500 | +0.161 |
| jev-w60 | hybrid | 600 | en/partial | 72 | 0.815 | 0.840 | +0.025 [-0.039, +0.090] | 570 | 573 | +2.6 [-0.1, +5.3] | 1.000 | 0.583 | +0.194 | +0.081 |
| jev-w60 | hybrid | 600 | en/direct | 72 | 0.639 | 0.660 | +0.021 [+0.005, +0.044] | 573 | 573 | +0.1 [-2.2, +2.3] | 1.000 | 0.069 | -0.014 | +0.011 |
| d11-w60 | lexical | 600 | ko/paraphrase | 72 | 0.016 | 0.060 | +0.044 [+0.014, +0.074] | 575 | 581 | +6.0 [+3.2, +8.8] | 0.972 | 0.000 | +0.069 | +0.019 |
| d11-w60 | lexical | 600 | ko/partial | 72 | 0.613 | 0.613 | +0.000 [-0.067, +0.065] | 574 | 577 | +3.7 [+1.1, +6.4] | 1.000 | 0.347 | +0.083 | +0.150 |
| d11-w60 | lexical | 600 | ko/direct | 72 | 0.611 | 0.623 | +0.012 [+0.000, +0.030] | 581 | 580 | -1.4 [-4.0, +1.4] | 1.000 | 0.014 | +0.028 | +0.011 |
| d11-w60 | lexical | 600 | en/paraphrase | 72 | 0.012 | 0.021 | +0.009 [-0.009, +0.028] | 566 | 575 | +9.4 [+6.1, +12.8] | 1.000 | 0.000 | +0.014 | +0.006 |
| d11-w60 | lexical | 600 | en/partial | 72 | 0.843 | 0.838 | -0.005 [-0.067, +0.058] | 571 | 575 | +3.6 [+1.3, +5.8] | 0.972 | 0.681 | +0.389 | +0.208 |
| d11-w60 | lexical | 600 | en/direct | 72 | 0.623 | 0.650 | +0.028 [+0.002, +0.056] | 580 | 577 | -3.0 [-5.4, -0.7] | 1.000 | 0.028 | -0.028 | +0.017 |
| d11-w60 | hybrid | 600 | ko/paraphrase | 72 | 0.118 | 0.347 | +0.229 [+0.155, +0.301] | 581 | 579 | -2.3 [-5.3, +0.8] | 1.000 | 0.000 | +0.250 | +0.128 |
| d11-w60 | hybrid | 600 | ko/partial | 72 | 0.769 | 0.674 | -0.095 [-0.167, -0.025] | 575 | 576 | +0.7 [-2.3, +3.8] | 1.000 | 0.583 | +0.222 | +0.067 |
| d11-w60 | hybrid | 600 | ko/direct | 72 | 0.785 | 0.951 | +0.167 [+0.118, +0.213] | 576 | 577 | +0.9 [-1.9, +3.8] | 1.000 | 0.431 | -0.014 | +0.094 |
| d11-w60 | hybrid | 600 | en/paraphrase | 72 | 0.046 | 0.356 | +0.310 [+0.252, +0.370] | 577 | 574 | -3.3 [-5.8, -0.7] | 1.000 | 0.000 | +0.319 | +0.153 |
| d11-w60 | hybrid | 600 | en/partial | 72 | 0.815 | 0.891 | +0.076 [+0.016, +0.137] | 570 | 572 | +1.4 [-1.6, +4.3] | 1.000 | 0.583 | +0.361 | +0.117 |
| d11-w60 | hybrid | 600 | en/direct | 72 | 0.639 | 0.660 | +0.021 [+0.005, +0.044] | 573 | 573 | +0.7 [-1.8, +3.1] | 0.986 | 0.069 | -0.028 | +0.019 |

Per-kind reading at 600 (hybrid): the gain is carried by `paraphrase` in both languages (+0.146 to +0.310 in every run), and by Korean `direct` (+0.111 to +0.167); English `direct` is +0.012 to +0.021 and English `partial` +0.025 to +0.088 (two intervals include 0). **Korean `partial` under hybrid is negative in all four runs** (Jev width 30 -0.104, width 60 -0.106; Decision-1.1 width 30 -0.030, width 60 -0.095; the interval excludes 0 in three, the Decision-1.1 width 30 one includes 0). The aggregate language rows hide this; it is a per-kind finding, with the corpus caveat that the kind mix is synthetic.

## 3. The findings doc's stop rule (reported, not applied)

Rule (section 6.4): "If N1 shows no packed-recall gain above 0.03 at any budget down to 600 ... stop tier A" (the N3 half of the rule is not measured here).

- **Hybrid, budget 600, no latency limit: the condition "no gain above 0.03" is NOT met.** In all eight (model x width x language) cells the mean gain is +0.069 to +0.136 and the lower 95% bound is at least +0.043, above 0.03 in every cell. At 1200 hybrid also clears 0.03 by mean in most cells (by interval not everywhere: Jev width 60 Korean has a lower bound of -0.000) (exceptions: Jev width 30 English +0.029, Decision-1.1 width 30 English +0.027 [+0.011, +0.045]).
- **Lexical, budget 600: gains do not clear 0.03 with an interval.** Mean +0.008 to +0.031; the cells near 0.03 are Jev width 30 English +0.029 and Decision-1.1 width 30 English +0.031 / Korean +0.029, and their intervals straddle 0.03. For the lexical engine alone the rule is borderline (means about 0.03, intervals straddle it, other cells below); across engines it does not fire, because hybrid clears it.
- **Which engine the app's deep mode would sit on is not settled by this file.** The hybrid numbers use the benchmark's SYNTHETIC embedder (idealised, shared synonym vectors; see the bench README), so the hybrid base is itself an upper-bound stand-in and the judge's headroom over a real embedding model is unmeasured.
- **Under the simulated 800 ms limit** (appendix B) Jev is unchanged (fallback share 0 to 0.005), but Decision-1.1 at width 60 falls back for 47% to 89% of calls, so its width-60 gain nearly vanishes (hybrid 600: English +0.045 [+0.022, +0.069], Korean +0.012 [-0.002, +0.026]). Width 30 Decision-1.1 keeps its gain (fallback share at most 0.046).
- Whether this means "continue tier A" is the maintainer's call (D1 follow-up). This report only establishes that the literal rule as worded in 6.4 does not fire on the saved hybrid data and is borderline on the saved lexical data.

## 4. Limits and caveats

- **Synthetic corpus, synthetic embedder, approximate token counter.** Absolute numbers (and the hybrid base in particular) say nothing about real roleplay prose; see `Agents/Tools/chromem-bench/README.md` limitations. Ratios between base and judge on the same text are the usable quantity.
- **Block lines are short.** At budget 600 about 14 lines fit; real chat lines are longer, so 600 tokens would hold fewer, which probably increases the edge effect, but that is untested here.
- **No make-room trim and no timeout/embedding step** (room = budget), as in the bench.
- **Packed recall counts units**, a record split in several units counts only for the unit holding the answer sentence.
- **Context variants not used.** The `r8-*` (recent-chat context) and width-30 `r6-*` runs under `r986` were not swept; they are not in the asked set. `jfull-jev` (787 of 864 ok) is superseded by `jfull-jev2` and not used.
- **Decision-1.1 width 60** has 3 failed calls of 864 (counted as fallbacks; 3/864 overall, at most 0.005 per language cell), as saved.
- **Confidence.** Measured by replay on the saved scores; numbers are reproducible with the commands below (same seed). The bootstrap resamples queries as independent, so intervals ignore that three chats share one corpus per language; treat them as somewhat narrow.

## Appendix B. Simulated 800 ms limit (language rows)

A call whose recorded wait exceeded 800 ms counts as a fallback (base order). Same columns as the sweep except the fallback share.

| run | engine | budget | group | fallback share | base recall | judge recall | d recall [95% CI] |
|---|---|---|---|---|---|---|---|
| jev-w30 | lexical | 2400 | lang:ko | 0.000 | 0.512 | 0.517 | +0.005 [+0.000, +0.011] |
| jev-w30 | lexical | 2400 | lang:en | 0.000 | 0.562 | 0.562 | +0.000 [+0.000, +0.000] |
| jev-w30 | lexical | 1200 | lang:ko | 0.000 | 0.498 | 0.485 | -0.014 [-0.033, +0.005] |
| jev-w30 | lexical | 1200 | lang:en | 0.000 | 0.555 | 0.557 | +0.002 [+0.000, +0.007] |
| jev-w30 | lexical | 600 | lang:ko | 0.000 | 0.414 | 0.424 | +0.010 [-0.014, +0.034] |
| jev-w30 | lexical | 600 | lang:en | 0.000 | 0.492 | 0.521 | +0.029 [+0.006, +0.052] |
| jev-w30 | hybrid | 2400 | lang:ko | 0.000 | 0.772 | 0.779 | +0.007 [-0.001, +0.015] |
| jev-w30 | hybrid | 2400 | lang:en | 0.000 | 0.650 | 0.647 | -0.003 [-0.008, +0.000] |
| jev-w30 | hybrid | 1200 | lang:ko | 0.000 | 0.676 | 0.721 | +0.046 [+0.017, +0.075] |
| jev-w30 | hybrid | 1200 | lang:en | 0.000 | 0.569 | 0.598 | +0.029 [+0.012, +0.046] |
| jev-w30 | hybrid | 600 | lang:ko | 0.000 | 0.557 | 0.640 | +0.083 [+0.043, +0.120] |
| jev-w30 | hybrid | 600 | lang:en | 0.000 | 0.500 | 0.569 | +0.069 [+0.043, +0.096] |
| d11-w30 | lexical | 2400 | lang:ko | 0.042 | 0.512 | 0.517 | +0.005 [+0.000, +0.011] |
| d11-w30 | lexical | 2400 | lang:en | 0.014 | 0.562 | 0.562 | +0.000 [+0.000, +0.000] |
| d11-w30 | lexical | 1200 | lang:ko | 0.042 | 0.498 | 0.485 | -0.013 [-0.030, +0.003] |
| d11-w30 | lexical | 1200 | lang:en | 0.014 | 0.555 | 0.557 | +0.002 [+0.000, +0.007] |
| d11-w30 | lexical | 600 | lang:ko | 0.042 | 0.414 | 0.443 | +0.029 [+0.008, +0.052] |
| d11-w30 | lexical | 600 | lang:en | 0.014 | 0.492 | 0.523 | +0.031 [+0.013, +0.050] |
| d11-w30 | hybrid | 2400 | lang:ko | 0.023 | 0.772 | 0.781 | +0.008 [-0.003, +0.020] |
| d11-w30 | hybrid | 2400 | lang:en | 0.046 | 0.650 | 0.648 | -0.002 [-0.005, +0.000] |
| d11-w30 | hybrid | 1200 | lang:ko | 0.023 | 0.676 | 0.753 | +0.077 [+0.052, +0.103] |
| d11-w30 | hybrid | 1200 | lang:en | 0.046 | 0.569 | 0.592 | +0.022 [+0.007, +0.039] |
| d11-w30 | hybrid | 600 | lang:ko | 0.023 | 0.557 | 0.662 | +0.105 [+0.067, +0.143] |
| d11-w30 | hybrid | 600 | lang:en | 0.046 | 0.500 | 0.579 | +0.079 [+0.055, +0.104] |
| jev-w60 | lexical | 2400 | lang:ko | 0.005 | 0.512 | 0.508 | -0.005 [-0.024, +0.013] |
| jev-w60 | lexical | 2400 | lang:en | 0.000 | 0.562 | 0.563 | +0.002 [-0.003, +0.008] |
| jev-w60 | lexical | 1200 | lang:ko | 0.005 | 0.498 | 0.467 | -0.032 [-0.060, -0.005] |
| jev-w60 | lexical | 1200 | lang:en | 0.000 | 0.555 | 0.549 | -0.005 [-0.019, +0.008] |
| jev-w60 | lexical | 600 | lang:ko | 0.005 | 0.414 | 0.422 | +0.008 [-0.020, +0.036] |
| jev-w60 | lexical | 600 | lang:en | 0.000 | 0.492 | 0.515 | +0.023 [-0.003, +0.051] |
| jev-w60 | hybrid | 2400 | lang:ko | 0.000 | 0.772 | 0.791 | +0.019 [-0.009, +0.046] |
| jev-w60 | hybrid | 2400 | lang:en | 0.000 | 0.650 | 0.681 | +0.031 [+0.015, +0.047] |
| jev-w60 | hybrid | 1200 | lang:ko | 0.000 | 0.676 | 0.720 | +0.044 [-0.000, +0.088] |
| jev-w60 | hybrid | 1200 | lang:en | 0.000 | 0.569 | 0.666 | +0.096 [+0.066, +0.127] |
| jev-w60 | hybrid | 600 | lang:ko | 0.000 | 0.557 | 0.651 | +0.094 [+0.051, +0.137] |
| jev-w60 | hybrid | 600 | lang:en | 0.000 | 0.500 | 0.619 | +0.119 [+0.085, +0.154] |
| d11-w60 | lexical | 2400 | lang:ko | 0.889 | 0.512 | 0.508 | -0.004 [-0.012, +0.002] |
| d11-w60 | lexical | 2400 | lang:en | 0.468 | 0.562 | 0.562 | +0.000 [+0.000, +0.000] |
| d11-w60 | lexical | 1200 | lang:ko | 0.889 | 0.498 | 0.488 | -0.010 [-0.025, +0.002] |
| d11-w60 | lexical | 1200 | lang:en | 0.468 | 0.555 | 0.553 | -0.002 [-0.012, +0.008] |
| d11-w60 | lexical | 600 | lang:ko | 0.889 | 0.414 | 0.415 | +0.002 [-0.009, +0.011] |
| d11-w60 | lexical | 600 | lang:en | 0.468 | 0.492 | 0.502 | +0.009 [-0.007, +0.026] |
| d11-w60 | hybrid | 2400 | lang:ko | 0.852 | 0.772 | 0.772 | -0.001 [-0.007, +0.005] |
| d11-w60 | hybrid | 2400 | lang:en | 0.644 | 0.650 | 0.660 | +0.010 [+0.003, +0.019] |
| d11-w60 | hybrid | 1200 | lang:ko | 0.852 | 0.676 | 0.674 | -0.002 [-0.014, +0.009] |
| d11-w60 | hybrid | 1200 | lang:en | 0.644 | 0.569 | 0.607 | +0.038 [+0.021, +0.056] |
| d11-w60 | hybrid | 600 | lang:ko | 0.852 | 0.557 | 0.569 | +0.012 [-0.002, +0.026] |
| d11-w60 | hybrid | 600 | lang:en | 0.644 | 0.500 | 0.545 | +0.045 [+0.022, +0.069] |

## 5. Evidence

Revision and checkout: `origin/main` = `4d09a980e7dba354f89096924f54e472faa6ed39` (PR #1146 merged); branch `claude/996-n1`, worktree `.claude/worktrees/996-n1`; the only code in the PR is the new harness file `Agents/Tools/chromem-bench/budget-sweep.harness.ts` (plus one README row). `node_modules` is a junction to the main checkout. Node v24.19.0, Windows 11, vitest 4.1.12.

Inputs (read only, never modified; sha256 of each `calls.jsonl`; all runs are the corpus `--chats 3 --records 600 --facts 24`, per each run's `judge-full.json` `settings`; log files `jfull-jev2.log`, `jfull-d11.log`, `r986\r5-*.log` confirm the live runs were launched with the caps and models named, and `pr986.md`/`pr986b.md` describe the runs):

| run | model | width | file (under `%TEMP%`) | bytes | calls (scored) | sha256 |
|---|---|---|---|---|---|---|
| jev-w30 | typesafe/jev-1.14 | 30 | `jfull-jev2\calls.jsonl` | 281805 | 864 (864) | `6708a25476f126c028b13ec18fc067d9b05a243cb5d7a8ded7b1b7b045f7baa7` |
| d11-w30 | microsoft/microsoft-decision-1.1 | 30 | `jfull-d11\calls.jsonl` | 661056 | 864 (864) | `d37424260641ec5d35cfea40e591f1997e4880f787d7e269ec479a073ce0d14e` |
| jev-w60 | typesafe/jev-1.14 | 60 | `r986\r5-jev\calls.jsonl` | 429763 | 864 (864) | `fb614b92dacbbbd1fcf43f434fbd3a3e89c29543ce122ceabb15641fdf8e8f0e` |
| d11-w60 | microsoft/microsoft-decision-1.1 | 60 | `r986\r5-d11\calls.jsonl` | 1193202 | 864 (861) | `146d55ca768133ff787673832630e22ae7677749e991b7a2d0a0a1724081844d` |

The harness asserts the scored width of each file equals the declared width. No score file was missing for any requested cell.

Command (PowerShell, from the worktree; `SWEEP_OUT` outside the repository):

```powershell
$t = $env:TEMP; $env:SWEEP_OUT = "$t\risu-996-n1\out"
$env:SWEEP_RUNS = '[{"name":"jev-w30","dir":"<t>\jfull-jev2","model":"typesafe/jev-1.14","width":30}, ...]'   # four runs, dirs as in the table
node node_modules/vitest/vitest.mjs run --config Agents/Tools/chromem-bench/vitest.chromem.config.ts Agents/Tools/chromem-bench/budget-sweep.harness.ts
```

Defaults: budgets 600,1200,2400; limits 0,800; 5000 bootstrap resamples. Output: `n1-sweep.json` (all groups including pooled `all`, every metric, inputs and hashes) and `n1-sweep.md`; the tables above are a formatting of the JSON. Run time about 20 s.

Verification: a fresh doc-verifier (dispatch 996-n1-docverify3) re-ran the harness into a fresh directory and compared all 144 table rows; recall, block and fallback columns matched, 4 cells were recomputed independently with its own code and matched, the input hashes matched. It required wording corrections (width-60 Korean, lexical stop-rule reading, failed-call share) and a rounding fix of the d tok column; all applied. Not checked: that the packer re-sorts into chat order, and the synthetic-embedder statements. A defect inside the shared engine/packer modules would be common to the harness and the check.
