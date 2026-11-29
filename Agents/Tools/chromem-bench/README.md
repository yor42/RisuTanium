# chromem-bench

Offline PC benchmark for ChroMemory (the LTM engine) recall quality (#985, stage A of the decision-model study). It builds a synthetic English and Korean chat, labels which records answer each query, runs the app's own ranking and packing code from `src` (read-only imports; no `src` change, setting or persisted format) and scores recall, precision, injected tokens and ranking latency. Stage B (#986, the judge spike) reuses `engine.ts` and `score.ts`. Synthetic data only; nothing here touches the network, a key or a real chat.

## What runs, and what does not

| Piece | Source |
|---|---|
| Index, BM25, rare-term keyword builder | `ChatUnitIndex` (`chatIndex.ts`), `Bm25Index` and `rareTerms` (`lexical.ts`), the same code a send runs |
| Vector side | `DenseStore`, `denseOrder` (top 200 by cosine), `fuseOrders` (RRF, k 60) from `dense.ts` |
| Pack | `packForRoom` (`shadow.ts`), budget 2400, room = budget, shadow count cap 64 |
| Embeddings | **Synthetic** (`embed.mjs`): synonyms of one concept share a vector, scene filler and function words are down-weighted, seeded noise is added. It is not a real model and not the app's default; treat every `dense` and `hybrid` number as an idealised stand-in |
| Token counter | **Approximate** (`approxTokens` in `engine.ts`): Hangul syllables 1 each, other characters / 4, plus 4 per message. The app counts with the active model's tokenizer; ratios between engines on the same text hold, absolute counts do not |
| Not run | the send's make-room trim, the embed call and its 1500 ms timeout (the synthetic embedder is in-process, so `fuseMs` has no network or model time), vector persistence, lore recall |

Engines scored: `lexical` (what a default send ranks by), `hybrid` (lexical fused with vectors, what `retrieval: 'hybrid'` ranks by) and `dense` (vectors only, a reference row; no send uses it).

## Corpus (`dataset.mjs`)

Per language and chat: `--records` records (default 600; about 8% are long enough to split into several units) holding `--facts` facts (default 24). A fact is an episode of 2-3 relevant records about one actor, one verb, one object, one place and one invented item name (a rare token). Two distractor records per fact share the actor only or the object only, and filler fills the rest. Each fact gets three queries (the newest message, with one filler lead-in sentence):

- `direct`: actor, verb, object and the item name. The lexical-friendly ask.
- `partial`: the actor and a synonym verb, nothing else. The actor is not a rare term.
- `paraphrase`: synonyms only, no actor, no item name. Only a semantic ranker can match it.

Gold is a record index plus the exact marker sentence, so for a record split into several units only the unit holding the marker counts as relevant. The follow-up record of an episode shares only the actor and place with a query, so `direct` recall tops out below 1 by design. The query-kind mix is the benchmark's own choice: cite per-kind rows, not the `all` row, as a quality figure.

## Metrics

Over the full ranked order of units: `P@1/3/5/10`, `R@5/10/30`, MRR. Over the packed block under the 2400 budget: `packRecall` and `packPrec` (relevant units among the packed lines), `tokens` (the block's counted tokens, what the send pays), `lines`, `relTokenShare`. `scored` is the mean count of units with a positive BM25 score. `p50/p95 ms` is ranking only (BM25 plus vectors plus fusion, no embed call, no pack). Each row carries `n` and, in the JSON, a standard error per metric. The `pack` step always spends nearly the whole budget, because the pack walk fills it, so "tokens" is mostly a function of the budget, not of the ranking.

## Running it

From the repository root (a worktree needs a `node_modules` junction to the main checkout first):

```powershell
$env:CHROMEM_OUT = "$env:TEMP\chromem-bench-out"   # must be outside the repository
$env:CHROMEM_CHATS = 3; $env:CHROMEM_RECORDS = 600; $env:CHROMEM_FACTS = 24; $env:CHROMEM_BUDGET = 2400; $env:CHROMEM_LANGS = 'en,ko'
node node_modules/vitest/vitest.mjs run --config Agents/Tools/chromem-bench/vitest.chromem.config.ts Agents/Tools/chromem-bench/bench.harness.ts
```

Writes `baseline.json` (hardware, settings, every row) and `baseline.md` (the table) to `CHROMEM_OUT`. Two sanity tests run first (the corpus is deterministic; every query's gold resolves to units in the index). Run it by hand, one file at a time; `pnpm test` never collects `*.harness.ts` and CI skips this folder's runs.

## Hardware and how to read latency

The report records CPU, RAM, Node and platform. The numbers in the findings come from an i9-13900KF with 64 GB RAM running Node 24 on Windows 11: **a best-case lower bound**, not a phone. A single ranking takes well under a millisecond here because the corpus is small and in memory; the app's real embed call and a phone CPU are not represented.

## Limitations

- The corpus is hand-built from small vocabularies, so absolute scores say nothing about real roleplay prose. Compare engines against each other on the same corpus.
- The synthetic embedder has no real-model failure modes; real models blur synonyms, language mixes and names differently. Its noise knob (`NOISE`, `FILLER_WEIGHT` in `embed.mjs`) was set once so that the dense reference row is useful but not perfect; no other tuning was done, and no engine's code was changed.
- Korean is built from fixed particle and verb tables, with no spacing variation or colloquial text.
- One tokenizer approximation covers both scripts.
- The bench always has a full vector set; the app may have partial or no vectors (keyword fallback). The dense row's ranking time includes a BM25 call it does not need. The duplicate-record-key path of `recordKeysOf` is not exercised by this corpus.
- Gold marks the unit holding the answer sentence; other units that also answer reasonably count as non-relevant.
