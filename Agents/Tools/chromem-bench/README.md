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

## Judge spike (#986): `judge-run.mjs`

Stage B puts a 0-3 relevance judge over the top 30 candidates of the lexical and the hybrid order (`judge.mjs`: request builder, hard timeout, answer check, `applyScores`) through the OpenRouter Decisions API (`POST https://openrouter.ai/api/alpha/decisions`, the shape #984's emotion harness verified): one call carries the newest message and the numbered passages as `state` and one `score` question per passage (keys `p1`..`p30`, a 4-level scale), and each answer is a continuous 0..3 value. Two modes: `rerank` (candidates reordered by score, injection unchanged) and `filter` (only candidates scored 1.5 or more, `JUDGE_MIN_SCORE`, are injected). Any failure (guard refusal, network error, timeout, HTTP error, a refused, missing, out-of-range or non-`score` answer) returns the baseline order unchanged; the harness asserts the packed block is identical in every fallback.

```powershell
node Agents/Tools/chromem-bench/judge-run.mjs   # dry run: offline legs only; the live leg is described and refused
node Agents/Tools/chromem-bench/judge-run.mjs --live --spend-ok --max-requests 40 --model microsoft/microsoft-decision-1.1 [--url https://openrouter.ai/api/alpha/decisions] [--live-queries 9]
```

Offline legs, always run: `mock` (a loopback server that answers with scores right with probability `--accuracy`, default 0.9, using gold flags the harness passes in a header; **an assumption, not a measured judge**), `slow` (answers after the timeout), `garbage`, `short` (one question answered with a refusal), `http500`, and `blocked` (`https://judge.invalid/api/alpha/decisions`, which never resolves). Output is `judge.json` and `judge.md` in `--out` (outside the repository).

Key and spend rules, enforced in `judge.mjs`: the key is read only from `process.env.OPENROUTER_API_KEY`, only at request time and only into the Authorization header of a request to `openrouter.ai`; it is never printed, logged or written, and error text is scrubbed of it. A request to any host other than loopback or `*.invalid` is refused unless the host is `openrouter.ai` over https with the path `/api/alpha/decisions`, `--spend-ok` was given, `--max-requests N` is positive and not used up, and the key is set; `SpendGuard` counts every request before it is sent. The launcher refuses `--live` without all of these. The live leg uses the first `--live-queries` queries of the first chat (default 9), one call per query and engine.

Verified, from the provider's Decisions guide and #984's `emotion-eval/lib.mjs` (2026-11-29): the endpoint, the `state` plus keyed `questions` request, the `score` question with an ordered `criteria` list, the answer shape and `usage.cost`, and the model IDs `microsoft/microsoft-decision-1.1` and `typesafe/jev-1.14` (passed with `--model`). Still unverified until a live run: that these models score passage relevance well with 30 questions sharing one state, the latency and cost of such a call (the criteria list is repeated per question), the per-request question limit, and how a refusal or rate limit looks in practice. The harness sends only the query and the candidate texts; a real send would also include recent chat, which this spike does not measure.

## Full judge run (#993): `judge-full-run.mjs`

`judge-full.harness.ts` sends every query (all chats, both languages) to the judge once per engine, 864 requests per model at the default corpus, with a long timeout so latency is not censored. The raw scores of each call go to `calls.jsonl` (no passage text), and the report is computed from them: a wait over a simulated limit (default 800 ms) counts as a fallback, `filter` is swept over thresholds (default 1, 1.5, 2), rows are split by query kind and language, and every delta carries a 95% interval over queries. `--replay DIR` recomputes a report from a saved `calls.jsonl` with no request. The default mode runs against the loopback mock (plumbing only). A paid run needs `--live --spend-ok --max-requests N --max-usd X --model ID` and the key in `OPENROUTER_API_KEY`; both caps are hard (the dollar cap uses the provider's reported `usage.cost`; a 2xx call that reports none is charged a flat 0.001, a failed call that reports none counts 0, so the request cap is what bounds those). The key is read only by `judge.mjs` at request time.

## Judge follow-up (#986): thresholds, top-k, width, context, probe, burst

The full run takes more settings, all off by default so a default run is the #993 run:

| Flag | Meaning |
|---|---|
| `--thresholds 0.25,0.5,1` | filter thresholds (any value from 0) |
| `--topk 5,8,12` | new `top` variant: inject only the k best-scored candidates (integers 1..90) |
| `--width N` | candidates sent per request, 1..90 (default 30); a replay must use the width the run used |
| `--context neutral\|lead1` | adds a `Recent chat (oldest first)` block before the newest message: assistant, user, assistant turns from `context.mjs` (`contextTurns`; the assistant reply length is an assumption) |
| `--mode probe` | one query at each `--probe-widths` (default 30,45,60,90), `--probe-per-width` times (default 2), to find the per-request question limit; writes `probe.jsonl` |
| `--mode burst` | waves of concurrent requests of one query, `--burst-steps CxW,...` (default `1x4,2x3,4x3,8x2,16x1`, 54 requests); stops at the first 401, 402, 403 or 429 wave; after a 429 whose `Retry-After` is a plain 0..30 second count it waits and sends one follow-up through the same guard; writes `burst.jsonl` |
| `--mock-mode MODE` | dry run only: `http429`, `refuse-all`, `limit:N`, `ok-then-429:N`, `leaky` (a 429 echoing the key, used to prove nothing is stored) |
| `--compare DIR2` | with `--replay`: also report this run minus the run in DIR2, paired per query |

Bounds, enforced by `validateLeg` in the launcher and again in the harness (a direct harness run cannot skip them): a live leg needs `--max-requests` and `--max-usd` above 0, `--max-usd` is at most 1, `--max-requests` is at most 1000 (full), 16 (probe) or 60 (burst), widths are integers 1..90, burst concurrency is 1..16 and the steps' total is within the cap, a paid `--url` needs https and no credentials, and `--mock-mode` is refused on a live leg. The launcher drops every inherited `JUDGE_*` variable and, unless the leg is live, the key; a flag is never accepted as another flag's value.

Stored provider text (an error body, `Retry-After`, JSON key names) goes only through `scrub` in `judge.mjs`: it replaces the key, every `sk-or-...` token and the key's first 12 and last 16 characters on the full text, then caps the length, so a key straddling the cap is never left as a fragment. A replay fails by design when the saved calls are of another width than `--width` (each call's width is its stored `width`, else the length of its scores). A plain replay of a run that stopped early on a 429 still works and reports the missing keys in `meta.replayMissingKeys`; a `--compare` replay fails by design when either run is missing any key, because the pairing needs every query.


## Candidate generators (#1002)

`candidates.harness.ts` (with `candidates.ts` and `context.mjs`) compares ways to pick the candidates a judge would reorder, on the same corpus and the same app code: today's RRF-fused order (top 30 handed on), a union of the lexical top L and the dense top D (fused by the app's own `fuseOrders`), lexical-only and dense-only lists, and queries built from the last 1, 2 or 3 user messages on each side. Run it by hand, one file at a time, like `bench.harness.ts`:

```powershell
$env:CHROMEM_OUT = "$env:TEMP\chromem-cand-out"   # refused if inside the repo; writes candidates.json and candidates.md
node node_modules/vitest/vitest.mjs run --config Agents/Tools/chromem-bench/vitest.chromem.config.ts Agents/Tools/chromem-bench/candidates.harness.ts
```

Prior user messages come from `context.mjs` in three conditions: `neutral` (scene filler), `lead1` and `lead2` (the message one or two back names the fact's actor, item and object). The lead conditions are assumptions about how users talk, not measurements. The dense side is the synthetic concept embedder, so the dense and fused rows are a stand-in, and a multi-message dense query is a concatenation embedded as one string. Latency excludes the in-process query embed call. Columns: `setRecall` is the share of gold inside the candidate list, `setSize` its length, `packRecall`/`packTok` the app's pack over the generator's order, `candTok` the pack over the candidate list only, `goldTok` the approximate tokens of the gold units inside it (what a perfect judge could inject).

## Budget sweep (#996, N1)

`budget-sweep.harness.ts` replays SAVED `calls.jsonl` score files of judge runs (no request, no key, no spend) and packs the base and judge order with the app packer at several `budgetTokens`, reporting packed recall, injected tokens and a paired bootstrap interval per engine and language. Inputs come from `SWEEP_RUNS` (JSON list of { name, dir, model, width }), `SWEEP_BUDGETS`, `SWEEP_LIMITS`, `SWEEP_BOOT`; `SWEEP_OUT` must be outside the repository. Run it like the other harnesses. Results: `Agents/Findings-2026-12-01-ltm-n1-budget-sweep.md`.

## Paid-step tooling for #996 N2/N3 (no spend yet)
Every paid script takes one `--work <abs dir outside the repo>` (`CHROMEM_WORK` for `n2.harness.ts`); `--out`, `--n2` and `CHROMEM_OUT` are accepted only as aliases equal to it and `CHROMEM_VEC` must lie inside it. `preflight.mjs` (step S0: one tiny chat, embeddings and Decisions request, cap 0.10 USD and 6 requests, refuses without `--spend-ok`, `--dry` lists the calls) creates `<work>/spend.jsonl` with a header line holding the overall cap (8.50 USD for the Reduced size) and exits 4 (stop and ask) when an id is not found, a cost is not reported or an observed per-token price is above 1.5x the plan figure. Every later step refuses a work directory with no ledger or header, an `--overall-cap-usd` that differs from the header, or a step cap above the plan's (S0 .10, SC .10, S1 1.00, S2 .10, S3 2.50, S4 4.50, S4g .80). `n3-answers.mjs` also refuses to start unless every language row of the hybrid jev30 arm has at least 60% of its queries judged in `n2-results.json` (no bypass flag). A 401, 402, 403 or 429 stops the N2 run and is never saved as a call; the key is sent to openrouter.ai only, never to a loopback host.

`spend.mjs` is the spend guard for the planned paid steps: `StepBudget` reserves a worst case before every request (in-flight reserves included, so concurrency cannot overshoot a per-step, request or overall cap), replaces it with the reported `usage.cost`, appends `spend.jsonl` (no text, no key), caches replies by the sha1 of the request body, re-sums the ledger so a second process refuses a step already at its cap, stops at the first 401, 402, 403 or 429, and only talks to https openrouter.ai on the three exact chat, embeddings and Decisions paths (a loopback host only in tests); the output directory must be absolute and outside the repository. `gen-corpus.mjs` (S1, six language rows, chat file format in its header; `--dry` projects calls and cost with no request), `embed-real.mjs` (S2) and `calibrate.mjs` (step SC, needs `--spend-ok`) all go through it. Offline tests: `node --test Agents/Tools/chromem-bench/spend.nodetest.mjs Agents/Tools/chromem-bench/preflight.nodetest.mjs`. Plan: `Agents/stages/996/N2-N3-PLAN.md`.

The measuring side of the same plan: `real-engine.ts` is the real-vector twin of `engine.ts` (same index, BM25, dense, fusion and pack path, vectors read from the `embed-real.mjs` cache; a unit takes its message's vector, so long records share one vector across their units and the dense side cannot separate them; the `kw3` dense query is the mean of three unit-normalised vectors). `n2.harness.ts` runs N2 (hybrid base, kw3, jev30, jev60, jev30@kw3; lexical base, jev30; rows never pooled; marker-position, profile and query-kind splits) through `judge()` and the `StepBudget` fetch wrapper at concurrency 8, saves every call to `n2-calls.jsonl` and writes `n2-results.json/.md` and `n3-blocks.jsonl`; `CHROMEM_DRY=1` writes the call counts and the projected cost bound without a request and `CHROMEM_REPLAY=1` recomputes every table from the saved calls with no request. `n3-answers.mjs` (N3) builds the main-model requests from those blocks, grades by a code check then the grader model, and writes `n3-results.json/.md` (`--dry` projects the cost, `--replay` reads only the spend cache). `stats.mjs` is the fact-level paired bootstrap both use (5000 resamples, seeded). Offline tests: `node --test Agents/Tools/chromem-bench/stats.nodetest.mjs Agents/Tools/chromem-bench/n2n3.nodetest.mjs` (the second starts vitest four times against a loopback mock).

`keyword-trace.harness.ts` (#1159) traces which rare terms the 3-message keyword query adds or drops against the newest message alone (neutral, lead1, lead2 and an off-topic condition whose earlier messages name other facts) and compares lexical R@30 for newest-only, the joined text and the app's merged rank (`ChatUnitIndex.rankWithContext`). Run it by hand like the others; it writes `keyword-trace.md` to `CHROMEM_OUT`.
