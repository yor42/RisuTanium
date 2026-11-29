# ChroMemory candidate generators: union and multi-message queries (#1002)

Written 2026-11-29 by the #1002 ticket session. Harness and docs only: no `src` change, setting, persisted format, network or paid request. Synthetic data only. Refs #986, #996 (milestone M0 of `Agents/Findings-2026-11-29-accurate-ltm-engine.md`). Harness: `Agents/Tools/chromem-bench/` (`candidates.harness.ts`, `candidates.ts`, `context.mjs`; see its README).

## Read this first: what these numbers are and are not

- **The dense side is a synthetic concept embedder, not a model.** Synonyms share a vector and noise is seeded; it has no real-model confusion. Every dense, fused and union number is an idealised stand-in. The corpus is small-vocabulary and hand-built. The numbers compare generators on this corpus; they are not absolute quality and not evidence about real models, real chats or phones.
- **Hardware for every latency below:** Intel i9-13900KF (32 logical cores), 63.8 GB RAM, Node v24.19.0, Windows 11 (10.0.26300), no GPU used. Latency is a **best-case lower bound**: in-memory, no phone, and it **excludes the query embed call** (the synthetic embedder is in-process, so the app's up-to-1500 ms embed wait is in no figure). Do not quote a latency without this line.
- **The multi-message "lead" conditions are assumptions.** `neutral` means the earlier user messages are scene filler; `lead1` / `lead2` mean the user message one / two back names the fact's actor, item name and object. How often real turns spread their subject over earlier messages is not known here; lead1/lead2 bound what a multi-message query can gain, they do not predict it. A multi-message dense query is the messages concatenated and embedded as one string (the app embeds one string).
- Gold is the benchmark's labelled 2-3 units per query. About a quarter of gold is out of reach of every generator tried (see "Recommendation" item 3); that part needs a better embedder or other signal, not a different candidate list.

## Setup and evidence

- Source traced on `origin/main` 7befdb910 (after #1001). Send path: `shadow.ts` takes the newest user record's text as `queryText`; `ChatUnitIndex.rank` builds keywords from `rareTerms` (document frequency 1..max(1, floor(0.005 * units)); if none, every token at the lowest frequency, the noisy fallback) and BM25-scores units; a hybrid send embeds `queryInput(queryText)` (last 1200 code points), takes the cosine top 200 (`denseOrder`) and fuses with `fuseOrders` (RRF, k 60, over the lexical scored prefix and the dense list); `packForRoom` then walks the fused order under the 2400-token budget (count cap 64). The whole fused order reaches the packer; no step caps candidates at 30 today. "Top 30" is the width the Tier A proposal gives a judge.
- Harness: every generator calls the app's own `ChatUnitIndex.rank`, `denseOrder`, `fuseOrders` and `packForRoom`. A union is `fuseOrders` over the lexical top L (scored units only) and the dense top D, so each member keeps its rank-based score within each list; a unit that falls past the other list's cap loses that list's term, so its place differs from today's order (the candidate set is unaffected). Sanity tests (run with the harness) pin that the "today" generator reproduces the baseline hybrid order unit for unit, that a union is exactly the two capped lists deduplicated, that an uncapped union is the head of the fused order, and that the context messages name the fact only in lead conditions.
- Run: 3 chats per language, 600 records, 24 facts (432 queries; 144 per kind, 216 per language), deterministic from the baseline seed; plus 2 chats per language at 3000 records and a second 600-record run, for latency. Raw reports (`candidates.json`, `candidates.md`: every generator, context, language and kind with standard errors) stay in `%TEMP%`; tables below are copied from them. The 600-record "today" row matches the #985 baseline (0.80 direct, 0.93 partial, 0.31 paraphrase at 30). Standard error of the all-kinds candidate recall is about 0.014-0.016 (n = 432); differences under about 0.03 are not distinguishable.
- Terms: **cands** is the list handed on (today: the first 30 of the fused order; a union: all members). **R@30 / R@60** are over the generator's order (a union shorter than 60 has R@60 equal to its candidate recall). **Candidate recall** is the share of gold inside **cands**: the ceiling a perfect reorderer or filter could reach from that list. **packRecall / injected tok** are the app's pack over the generator's order (today: the full fused order). **gold tok** is the approximate token count (the harness's approximate counter, not a tokenizer) of the gold units inside **cands**.

## (a) and (b): today's fused top 30 versus a union, single newest-message query (n = 432)

Candidate recall by kind, then all-kinds R@30 / R@60 and the pack.

| generator | cands | direct | partial | paraphrase | all | R@30 all | R@60 all | packRecall | injected tok | gold tok in cands |
|---|---|---|---|---|---|---|---|---|---|---|
| today (fused top 30; pack walks the full order) | 30.0 | 0.80 | 0.93 | 0.31 | 0.68 | 0.68 | 0.76 | 0.71 | 2341 | 96 |
| union L10 D10 | 15.9 | 0.69 | 0.69 | 0.35 | 0.58 | 0.58 | 0.58 | 0.58 | 694 | 72 |
| union L15 D15 | 23.1 | 0.73 | 0.83 | 0.39 | 0.65 | 0.65 | 0.65 | 0.65 | 1068 | 88 |
| union L20 D20 | 29.9 | 0.76 | 0.90 | 0.43 | 0.70 | 0.66 | 0.70 | 0.69 | 1406 | 93 |
| union L30 D30 | 42.2 | 0.80 | 0.98 | 0.46 | 0.75 | 0.68 | 0.75 | 0.74 | 1928 | 100 |
| union L45 D45 | 59.9 | 0.82 | 0.99 | 0.50 | 0.77 | 0.68 | 0.76 | 0.75 | 2277 | 104 |
| union L10 D30 | 35.0 | 0.80 | 0.78 | 0.45 | 0.68 | 0.66 | 0.68 | 0.68 | 1727 | 89 |
| union L30 D10 | 23.9 | 0.69 | 0.96 | 0.37 | 0.67 | 0.65 | 0.67 | 0.67 | 1136 | 89 |
| lexical only, top 30 scored (ref.) | 15.9 | 0.61 | 0.93 | 0.04 | 0.53 | 0.53 | 0.53 | 0.53 | 831 | 72 |
| dense only, top 30 (ref.) | 30.0 | 0.78 | 0.55 | 0.44 | 0.59 | 0.59 | 0.59 | 0.59 | 1552 | 80 |

A union is smaller than L + D because the lists overlap and because only positively scored lexical units count (a query with no keyword hit adds none), which also removes the fallback noise that fills about 63 lexical slots on paraphrase queries.

**By language** (R@30 / R@60 / candidate recall):

| lang | generator | direct | partial | paraphrase | all | cands |
|---|---|---|---|---|---|---|
| en | today | 0.65 / 0.66 / 0.65 | 0.93 / 1.00 / 0.93 | 0.20 / 0.39 / 0.20 | 0.59 / 0.68 / 0.59 | 30.0 |
| en | union L20 D20 | 0.65 / 0.65 / 0.65 | 0.76 / 0.86 / 0.86 | 0.31 / 0.37 / 0.37 | 0.57 / 0.63 / 0.63 | 30.9 |
| en | union L30 D30 | 0.65 / 0.65 / 0.65 | 0.78 / 1.00 / 1.00 | 0.31 / 0.41 / 0.41 | 0.58 / 0.69 / 0.69 | 44.3 |
| en | union L45 D45 | 0.65 / 0.66 / 0.66 | 0.79 / 1.00 / 1.00 | 0.31 / 0.42 / 0.46 | 0.58 / 0.69 / 0.71 | 62.9 |
| ko | today | 0.95 / 1.00 / 0.95 | 0.93 / 0.97 / 0.93 | 0.42 / 0.54 / 0.42 | 0.77 / 0.83 / 0.77 | 30.0 |
| ko | union L20 D20 | 0.87 / 0.87 / 0.87 | 0.92 / 0.94 / 0.94 | 0.46 / 0.48 / 0.48 | 0.75 / 0.77 / 0.77 | 28.8 |
| ko | union L30 D30 | 0.95 / 0.95 / 0.95 | 0.93 / 0.96 / 0.96 | 0.46 / 0.52 / 0.52 | 0.78 / 0.81 / 0.81 | 40.2 |
| ko | union L45 D45 | 0.95 / 0.97 / 0.97 | 0.93 / 0.97 / 0.97 | 0.46 / 0.53 / 0.55 | 0.78 / 0.83 / 0.83 | 56.8 |

English direct queries are capped near 0.65 by every generator and Korean near 0.95; the cause is not isolated here (it is a property of this corpus's gold labelling and tokenisation, not of a generator), so compare generators within a language, not across.

## (c) and (d): multi-message queries (candidate recall, all kinds, paraphrase in brackets; n = 432)

`N` is the number of last user messages on the lexical side, `M` on the dense side (1 = the newest alone, as today).

| generator | neutral | lead1 | lead2 | cands |
|---|---|---|---|---|
| today, N1 M1 | 0.68 (0.31) | 0.68 (0.31) | 0.68 (0.31) | 30 |
| today, N2 M1 | 0.68 (0.34) | 0.75 (0.61) | 0.68 (0.34) | 30 |
| today, N3 M1 | 0.68 (0.35) | 0.75 (0.61) | 0.75 (0.61) | 30 |
| today, N1 M2 | 0.60 (0.22) | 0.78 (0.55) | 0.60 (0.22) | 30 |
| today, N1 M3 | 0.55 (0.16) | 0.71 (0.42) | 0.70 (0.41) | 30 |
| today, N2 M2 | 0.59 (0.23) | 0.79 (0.68) | 0.59 (0.23) | 30 |
| today, N3 M3 | 0.55 (0.19) | 0.74 (0.65) | 0.74 (0.66) | 30 |
| union L30 D30, N1 M1 | 0.75 (0.46) | 0.75 (0.46) | 0.75 (0.46) | 42 |
| union L30 D30, N3 M1 | 0.74 (0.46) | 0.75 (0.61) | 0.75 (0.61) | 42 |
| union L30 D30, N1 M2 | 0.66 (0.29) | 0.83 (0.67) | 0.66 (0.29) | 43 |
| union L30 D30, N3 M3 | 0.62 (0.25) | 0.74 (0.65) | 0.74 (0.66) | 43 |
| lexical only, N1 | 0.53 (0.04) | 0.53 (0.04) | 0.53 (0.04) | 16 |
| lexical only, N3 | 0.49 (0.03) | 0.61 (0.61) | 0.61 (0.61) | 15 (about 2 under lead: the item name becomes the only rare term, so this cell is an artifact of the constructed lead) |
| dense only, M2 | 0.39 (0.26) | 0.75 (0.66) | 0.39 (0.26) | 30 |

The full N x M grid (all nine pairs, for today's fusion and for union L20 D20 and L30 D30, per kind and language) is in `candidates.json`.

- **Lexical-side widening is nearly free when the earlier messages are plain scene filler and large when they carry the subject.** `neutral` is a floor on the cost: filler words are common, never rare, so they cannot add keywords by construction; an off-topic earlier message with its own names or items would add noise keywords, and that case is not modelled. Neutral: overall 0.68 to 0.68, partial 0.93 to 0.90 (N3), paraphrase 0.31 to 0.35. With the subject one or two messages back (N3), overall 0.75 and paraphrase 0.61. The cost is a longer keyword query (latency below shows none).
- **Dense-side widening hurts when the earlier messages are irrelevant** (0.68 to 0.60 at M2, 0.55 at M3, neutral) and helps when they carry the subject (0.78 at M2 under lead1). This is dilution of one concatenated vector by filler in this embedder; a real model may dilute less or more, so treat the sign under `neutral` as unproven and the size as the synthetic embedder's.
- **Under lead conditions the lexical partial recall drops (0.93 to 0.83 at N2 under lead1, N3 under lead2)** because the item name now steers the keyword list to units that hold it and away from the follow-up record that names only the actor. That is a corpus effect of how the lead is built, shown for honesty; a topical earlier message would plausibly do the same to a keyword list.

## Latency (best-case lower bound; hardware line at the top; excludes the query embed call)

Ranking time per query (BM25 + cosine scan + fusion or union), p50 / p95 ms over all 432 queries (3000-unit column: 288 queries), two 600-record runs and one 3000-record run:

| generator | 600 units, run 1 | 600 units, run 2 | 3000 units |
|---|---|---|---|
| today (fused) | 0.44 / 0.81 | 0.38 / 0.70 | 2.15 / 3.46 |
| today, lexical N3 | 0.42 / 0.73 | 0.35 / 0.62 | 2.06 / 3.32 |
| union L30 D30 | 0.35 / 0.67 | 0.31 / 0.57 | 1.66 / 2.96 |
| union L45 D45 | 0.36 / 0.68 | 0.31 / 0.58 | 1.67 / 2.97 |
| lexical only | 0.06 / 0.10 | 0.05 / 0.09 | 0.12 / 0.30 |
| dense only | 0.26 / 0.54 | 0.22 / 0.44 | 1.41 / 2.60 |

Repeat runs differ by a factor of about 1.2; read these as "a few milliseconds or less". A union is not slower than today's fusion (it fuses shorter lists) and a 3-message lexical query is not measurably slower, so latency is no reason to choose or reject a generator. The phone figure and the real embed call (the dominant cost) are not measured.

## What reaches the packer, and injected tokens

Today the whole fused order reaches the packer and the pack fills the budget: 41.5 lines, 2341 tokens (approximate counter). A union hands the packer only its members: L20 D20 about 29 lines and 1406 tokens, L30 D30 about 39 lines and 1928 tokens, L45 D45 about 45 lines and 2277 tokens; pack recall follows (0.69, 0.74, 0.75 against today's 0.71). A capped list therefore saves tokens only by injecting fewer lines, at a recall cost below L30 D30. The gold units inside the candidates weigh about 100 tokens on average, the token floor a perfect filter could reach.

## Recommendation

1. **A union is not a better generator; it is a wider one.** At about 30 candidates (L20 D20, 29.9 members) candidate recall is 0.70 against today's 0.68, inside the noise, and it trades paraphrase (+0.12) against direct (-0.04) and partial (-0.03). At about 60, the union (L45 D45, 0.77) equals simply taking today's fused top 60 (R@60 0.76). Nothing here supports building a union generator as a ChroMemory change; if a judge needs a wider list, take the fused top 60 (measured equal to the union at 60; widths between 30 and 60 are interpolated, not measured) and save the code. At 3000 records the same pattern held (today 0.68, union L30 D30 0.76, union L45 D45 0.77).
2. **One generator is worth proposing, tentatively, as a plain ChroMemory change: the keyword query built from the last 3 user messages (N3), with the vector query left on the newest message (M1).** On this corpus it costs 0.00 overall in the neutral case (partial -0.03, paraphrase +0.04), gains 0.07 overall and 0.30 on paraphrase when the earlier messages name the subject, adds no measurable latency and changes only the text handed to `rank`. What keeps this at "worth a ticket, not yet a decision": the lead conditions are assumed, the partial-query drop under lead is real, and it should be checked on a real chat sample (an opt-in trace of the keywords the 3-message query adds) before it becomes default. Do not widen the dense query: it is the negative under neutral in this embedder.
3. **Judge headroom (Tier A).** A judge over today's 30 has a recall ceiling of 0.68 (paraphrase 0.31), below what the packer injects today (0.71) because the packer walks about 41 lines; a width-30 judge that replaces the packer's input can lose recall. The widths where the ceiling passes today's pack are about 42 (ceiling 0.75, pack 0.74) to 60 (0.77, pack 0.75): at most +0.04 to +0.06 recall for a perfect reorderer, before any judge error. The paraphrase ceiling stays near 0.46-0.50, and 0.23 of all gold is outside every list tried, which no judge can recover. The large headroom is tokens: gold in the candidates is about 100 of about 2300 injected tokens, so a filter judge could cut injected tokens by more than 95% at a perfect ceiling; #986 measured what a real filter judge gives up (4-13 recall points for 55-98% fewer tokens). On this evidence the case for a judge is token and placement quality, not recall.

## Not measured, so no claim

Real embedding models and real tokenizers; real roleplay text and how often users spread a subject over messages; phone CPU; the embed call's network time and the 1500 ms fallback; make-room; lore recall; a recency floor of newest units (the corpus places facts at random positions, so it cannot show one); per-message embeddings averaged instead of one concatenated string; a lexical list that skips the rare-term fallback (the fallback noise is why paraphrase lexical lists are long; a gated lexical list is a separate follow-up, unmeasured).
