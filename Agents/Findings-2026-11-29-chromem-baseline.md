# ChroMemory baseline benchmark (#985)

Written 2026-11-29 by the #985 ticket session. Harness and docs only: no `src` change, setting or persisted format. Synthetic data only. Harness: `Agents/Tools/chromem-bench/` (see its README for what is real and what is simulated).

## Setup and evidence

- Source traced on `origin/main` da8c69659 (the study report ran against a stale checkout and its file:line cites were not used). Send path as traced: `ChatUnitIndex.rank` (`chatIndex.ts`) builds the query from `rareTerms` (tokens with document frequency between 1 and max(1, floor(0.005 * units))); BM25 scores units; a hybrid send embeds the newest message (last 1200 code points, 1500 ms limit, keyword fallback), takes the top 200 by cosine and fuses with `fuseOrders` (RRF k 60 over the lexical `scored` list and the dense list); `packForRoom` greedily packs the ranked lines under the 2400-token budget with at most 64 count slots; any failure leaves the keyword order or no injection.
- Hardware: Intel i9-13900KF (32 logical cores), 63.8 GB RAM, Node v24.19.0, Windows 11 (10.0.26300), no GPU used. **Every latency below is a best-case lower bound**: in-memory, tiny corpus, no embed call, not a phone.
- Run: 3 chats per language, 600 records and 24 facts per chat (72 queries per chat, 216 per language, 432 in all); then 2 chats per language at 3000 records (24 facts per chat). The harness is deterministic from seed 5230. Raw reports (`baseline.json`, `baseline.md`) stay in `%TEMP%`; the table below is copied from them.
- Not measured here, so no claim: the real embedding models (the vector side is a synthetic concept embedder), real tokenizers (an approximate counter), real roleplay text, phone CPU, the embed call's network time, make-room, lore recall.

## Results (600 records per chat, n = 144 queries per kind, 432 in all)

`P@k`/`R@k` over the full ranked units; gold is 2-3 relevant records per query. `packRecall` is the share of gold units that land in the injected block under the 2400 budget.

| Kind | Engine | P@1 | P@5 | R@10 | R@30 | MRR | packRecall |
|---|---|---|---|---|---|---|---|
| direct | lexical | 0.986 | 0.332 | 0.617 | 0.630 | 0.993 | 0.634 |
| direct | hybrid | 1.000 | 0.350 | 0.693 | 0.801 | 1.000 | 0.815 |
| direct | dense (ref.) | 0.889 | 0.324 | 0.660 | 0.777 | 0.917 | 0.795 |
| partial | lexical | 0.326 | 0.131 | 0.420 | 0.933 | 0.482 | 0.936 |
| partial | hybrid | 0.264 | 0.225 | 0.696 | 0.931 | 0.473 | 0.969 |
| partial | dense (ref.) | 0.278 | 0.161 | 0.410 | 0.552 | 0.441 | 0.617 |
| paraphrase | lexical | 0.000 | 0.001 | 0.009 | 0.043 | 0.015 | 0.041 |
| paraphrase | hybrid | 0.014 | 0.014 | 0.054 | 0.313 | 0.082 | 0.350 |
| paraphrase | dense (ref.) | 0.299 | 0.144 | 0.345 | 0.443 | 0.461 | 0.495 |

All kinds averaged (the mix is the benchmark's own, so this row is not a quality figure): lexical P@5 0.155, R@10 0.349, R@30 0.535; hybrid P@5 0.196, R@10 0.481, R@30 0.681; dense P@5 0.210, R@10 0.471, R@30 0.591. By language (all kinds), lexical P@5 / R@10 is 0.160 / 0.363 in English and 0.149 / 0.335 in Korean; hybrid 0.194 / 0.458 and 0.199 / 0.504. Standard errors per metric are in `baseline.json`.

**Injected tokens.** The block is 2338-2350 approximate tokens for every engine and kind, about 34-47 lines, whatever the ranking: the pack walk fills the budget. Precision inside the block is therefore low (`packPrec` 0.01-0.05); most injected lines are not gold.

**Ranking latency (rank only, 600 units, best case).** Lexical p50 / p95 0.03 / 0.07 ms; hybrid 0.41 / 0.71 ms; dense 0.30 / 0.51 ms. At 3000 units: lexical 0.10 / 0.27 ms, hybrid 1.77 / 3.30 ms. Index build 6.8 ms (600 units) and 34 ms (3000) per chat; synthetic vector build 10 ms and 62 ms. Latency prose is from one run; a second run gave hybrid 0.32 / 0.60 ms and 3.0k-unit hybrid 2.74 / 4.06 ms. Repeat runs moved sub-millisecond values by a factor of about 2 (timer and JIT noise); read them as "a few milliseconds or less", not as a precise figure. They exclude the embed call (up to 1500 ms in the app).

## What the baseline shows

1. **Lexical is strong when the query names a rare token, and blind to paraphrase.** Direct queries put a gold unit first 98.6% of the time; paraphrase queries recall 4% of gold in the top 30. This follows from the keyword builder: it keeps only rare tokens, and a paraphrase has none that match.
2. **Where the fallback fires, lexical scores many unrelated units.** When no query token is rare, `rareTerms` keeps every token at the lowest document frequency; paraphrase queries then give 63 scored units on average (direct queries 2). That is noise ranked ahead of every unscored unit.
3. **Fusion helps direct and partial recall near the top and hurts the paraphrase case versus vectors alone.** Hybrid beats lexical at R@30 on direct (0.80 vs 0.63) and paraphrase (0.31 vs 0.04) and ties it on partial (0.93); on partial it raises R@10 (0.42 to 0.70) and P@5 (0.13 to 0.23) while lowering P@1 (0.33 to 0.26) and MRR (0.48 to 0.47). On paraphrase it reaches R@30 0.31 where dense alone reaches 0.44 and P@1 0.01 where dense reaches 0.30. The mechanism is consistent with the trace above: RRF gives each of the 63 noise units a lexical rank score comparable to the dense winner's, so the gold unit is pushed down the fused order. This was observed on a synthetic embedder and a synthetic corpus; it is consistent with a mechanism and gives no size; no run here isolated it.
4. **Recall is mostly there by rank 30 for partial queries (0.93) and poorly ordered before it** (P@1 0.33, R@10 0.42). A judge over the top 30 candidates has headroom on partial queries and direct queries' non-first relevant units, and has none to recover on paraphrase under the lexical engine (R@30 0.04), only under hybrid (0.31).
5. **Token cost is not a ranking property today.** Because the pack fills the budget, a stage that wants fewer injected tokens has to cut the candidate list or the budget, not reorder it.

## Caveats on citing this

The corpus is small-vocabulary and hand-built; scores are comparative, not absolute. The dense and hybrid rows depend on the synthetic embedder (its noise and filler weights were set once, `embed.mjs`, so the dense reference is useful but not perfect). The harness keeps its approximate token counter. Nothing here is evidence about real models, real chats or phones, and no number should be quoted without the hardware line above.
