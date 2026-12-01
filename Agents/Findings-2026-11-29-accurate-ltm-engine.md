# Research: an opt-in "accurate" LTM engine beside ChroMemory (#996)

Written 2026-11-29 by the #996 research session. Research and design sketch only: no application code, setting, persisted format or network call was changed or made by this session, and no paid leg was run. Synthetic data only; no probe of RisuAI or Realm services. Source traced on `origin/main` at `0ed7b4f32` in worktree `RisuAI-996`. MC block 5280-5289 (`Agents/mc/996.md`). The 2026-12-01 revision re-based only the `index.svelte.ts` cites of 2.1 to `84305ee89` (and spot-checked `hypav2.ts:653`, `hypav3.ts:1688-1715`); other file:line cites are as of `0ed7b4f32`.

Read: the issue, `AGENTS.md`, `docs/design/chromemory-spec.md` (r4), `Agents/Findings-2026-11-29-{chromem-baseline,chromem-judge-spike,chromem-judge-live,decision-models-usage,emotion-decision-leg}.md`, `Agents/Tools/chromem-bench/README.md`, and the memory source under `src/ts/process/`. The community plugin `jevarchive-2.0.0.js` was read by a subagent and is described in my own words only (MC-027): nothing from it is quoted, copied, run or shipped.

**Revision 2026-12-01** (#996 revision session, worktree `996-ltm-research` on `origin/main` `84305ee89`, MC block 6370-6379, `Agents/mc/996.md`). The maintainer chose to revise this document in place rather than write a second one. This revision: (1) folds in the measurements made after 2026-11-29 (the full M1 judge run of `Agents/Findings-2026-11-29-decision-models-measured.md`, the M0 candidate study of `Agents/Findings-2026-11-29-chromem-candidates.md` (#1002), and the widths, context, top-k and rate-limit legs of `Agents/Findings-2026-11-30-chromem-judge-followup.md`); (2) checks the legacy-engine survey of section 2 against upstream source (`upstream/main` `edcd687e2`, kwaroran/RisuAI, fetched 2026-12-01; section 2.0); (3) dates and labels every price; (4) adds section 10, the decisions in a form ready to put to the maintainer; (5) ran an independent `doc-verifier` pass on the consequential claims and fixed what it found. No model, paid leg or network request to a model service was made in this revision. Public web pages could not be read this session (the workflow hook does not admit the `web-fetch` role), so no price was re-read on 2026-12-01; section 3.6 states each price's source and date.

**Price labels (added 2026-12-01).** **BILLED** = the per-call cost the provider reported in a measured run (the date of the run is given); **VENDOR-LISTED** = OpenRouter's listed price as recorded in an earlier findings document on the date given, not re-read since; **ILLUSTRATIVE** = a price band chosen to show the shape of a formula, from no source, never to be quoted as a price.

Labels: **TRACED** = read in source on origin/main (file:line from the four trace reports, four of whose claims I re-read myself: query = newest message `shadow.ts:503-510`, `raceAbort` around HypaV3 `index.svelte.ts:2330`, `writeLtmSettings` keeping unknown keys but accepting only five known patch fields `settings.ts:75-94`, `QUERY_TIMEOUT_MS`/`DENSE_TOP_K`/`RRF_K` in `dense.ts:7-11`; the rest are the subagents' cites, not re-read); **MEASURED** = a number from the earlier findings (synthetic data, one best-case PC, not a phone); **PROPOSED** = a design choice of this document; **UNVERIFIED** = anything else (prices use the 2026-12-01 labels above: BILLED, VENDOR-LISTED, ILLUSTRATIVE). Hardware for every measured latency: i9-13900KF, 63.8 GB, Node 24, Windows 11; a lower bound, not a phone.

## 1. Answer in short

Revised 2026-12-01 with the M0 and M1 results; the 2026-11-29 text of this section is replaced, not kept beside it.

1. **A judge ranks better but, at today's budget, changes almost nothing the main model sees.** MEASURED (432 synthetic queries, width 30, rerank): P@1 +0.16 (Jev 1.14) and +0.19 (Decision-1.1) over the hybrid base, P@5 +0.07 and +0.09, every interval clear of zero, but below the suggested P@5 +0.15 starting gate. Packed recall moves about 0, because the pack fills its budget whatever the order (the harness used 2400 tokens, the cap, about 41 of the corpus's short lines), and the assembled block is re-sorted into chat order before injection (TRACED, `pack.ts:113`). Rank order decides only which lines are admitted. The one setting that moved packed recall is Jev at width 60 on the hybrid base, +0.025 [0.009, 0.040] (+0.078 on paraphrase). Two things make real use differ from the harness: the shipped default budget is min(2400, 0.15 × maxContext) (TRACED, `settings.ts` `defaultBudgetTokens`), so an 8k-context chat already runs at 1200 tokens; and real units are up to 1200 characters, so a real block holds far fewer lines. Both make admission, and so order, matter more than this corpus shows.
2. **`filter` (inject fewer lines) does not pay.** Apart from the one near-free setting below, every threshold or top-k setting that cuts injected tokens by more than about 40% loses packed recall (thresholds 1.0-2.0: -11 to -52 points; top-5: -11 to -20). The only near-free setting is Jev on the lexical base at threshold 0.25-0.5 (-0.3 to -1.1 points for 43-60% fewer tokens). V1 of a judge would be rerank-only.
3. **Candidate generation, not ordering, bounds recall, and a judge cannot fix it.** M0 (#1002, offline): a union of lexical and dense lists is not better than today's fused order at equal width (fused top 60 ≈ union at 60); about 0.23 of gold is outside every list tried; a perfect reorderer could add at most +0.04 to +0.06 packed recall at widths 42-60. The one free candidate worth a ticket is a keyword query from the last 3 user messages (+0.07 overall and paraphrase +0.30 when an earlier message names the subject; 0.00 overall, paraphrase +0.04 and partial -0.03 when it is filler), which would help default mode too and needs no model. Spec 5.2 already allows one to three queries and S0 chose one; a ticket would revisit that choice.
4. **So the "accurate" engine's value lies where this corpus cannot show it:** smaller budgets (where order decides admission), real roleplay text, mixed-length and multi-language chats, and end-to-end answer quality. Section 6.4 makes those the next measurements, free ones first.
5. **Money is not the constraint; latency, privacy and format are.** BILLED (runs of 2026-11-29 and 2026-11-30): $0.00016-0.00020 per width-30 call, $0.00033-0.00040 per width-60 call, so $0.16-0.40 per 1000 sends. Write-path notes are a formula over the user's chosen model price (section 3.6). Latency (best-case PC): Jev p50 390 ms, p95 508 ms; Decision-1.1 p50 718 ms, p95 779 ms at width 30, and mostly over 800 ms at width 60. Phone: not measured. Every candidate passage leaves the device on every send.
6. **A mode, not a new engine.** A new `MemoryEngine` member touches at least six coupling points (section 5.4); a setting inside ChroMemory (`ltmSettings.deep`) touches none. Recommendation, not a decision (section 10, D2).
7. **Upstream check (section 2.0).** The 2026-11-29 survey described the fork's copy of the legacy engines; section 2.0 now records where upstream's own source agrees and where the fork differs.

Top three findings for lane A are in section 9; the maintainer decisions are in section 10.

## 2. Survey: how the existing engines build memory

All TRACED from the fork's `origin/main` unless marked; the upstream comparison is in section 2.0 (added 2026-12-01), which lists where the fork changed the behaviour (raceAbort, supaResume pointer rules, hypaResume, embedding recipes, secretRef keys and others).

### 2.0 Upstream check (added 2026-12-01)

A read-only comparison of sections 2.1-2.4 against upstream source (`upstream/main` `edcd687e2`, kwaroran/RisuAI; report by a registered `investigator` dispatch, two of its claims re-read by this session: `abortRace.ts` is absent upstream, and upstream HypaV2 walks `mainChunks` in stored order). Result: **almost every behaviour in 2.2-2.4 is upstream behaviour**; same defaults (Supa chunk 1200; HypaV2 3000/3000; HypaV3 preset 0.2 / 6 / 0.4 / 0.4 / query 3, similarity correction off), same re-summarisation every 3-4 entries, same oldest-retained Hypa query, same summary split, same `isImportant` rule, same persisted fields. The fork differs in these places, which matters when the survey is read as "what upstream users get":

| Behaviour | Fork | Upstream |
|---|---|---|
| Stop during memory work | `raceAbort` abandons the await; the send returns at once, the work continues and is billed (`index.svelte.ts:2290,2309,2333,2361`) | no race (`abortRace.ts` absent): the send keeps waiting for the memory work (`index.svelte.ts:1073-1126`) |
| HypaV2 summary half of the block | newest summaries first (`hypav2.ts:653`) | **oldest** summaries first, stopping at half the allocation (`hypav2.ts:565-573`); section 2.3's "newest summaries" is fork-only |
| Context trigger | fork removed `currentTokens -= db.maxResponse` | upstream subtracts `maxResponse` in V2 and V3 (`hypav2.ts:355-358`, `hypav3.ts:201,980`) |
| Resume after edits | `hypaResume` (`findResumeIndex` over all summaries), Supa `supaMemoryCoveredId` and position-based `supaResume` | last summary's last memo by `findIndex`; Supa walks memo ids and errors if the id is gone (`supaMemory.ts:111-118`) |
| Orphan/invalid summary cleanup | valid set also includes every `room.message` id, so hiding or an allBefore reset does not drop a summary | valid set is only the current `chats` memos (stricter: hiding can drop a summary) |
| HypaV3 random bucket | unbiased Fisher-Yates shuffle; optional recency weighting (off by default) | `sort(() => Math.random() - 0.5)` (biased) |
| HypaV2 failure policy | non-retryable failures (key, model) return at once (the "re-walk" of a failed batch reported by the comparison was not traced) | `continue` up to 3 consecutive failures |
| Keys | `secretRef` / `resolveSecret` | raw `db.supaMemoryKey` |
| Other fork-only | `createdAt` on V3 summaries; run subject threaded into summariser requests; embedding recipe prefixes inside the processor; Hanurai block cap and whole-prompt dedupe | none |

Hanurai (upstream, one line, in my own words): a retrieval memory with no summariser: it trims oldest messages until the prompt plus a `hanuraiTokens` reserve (default 1000) fits, scores the trimmed text against the last 3 messages by embedding, and re-inserts the best verbatim passages (older messages still inside the prompt are skipped). It is the upstream engine closest to ChroMemory's design.

Not checked in either tree: the call-count estimates, whether the summarised text is the post-processed prompt text, which tree really skips a hole after an orphan drop, and the experimental HypaV3 implementation's rate limiter. The fork's `index.svelte.ts` cites in 2.1 were stale by about 3 lines on `84305ee89` and are corrected below.

### 2.1 Common shape of the legacy engines

- **No engine summarises per turn.** Each fires only when the prompt would exceed `maxContext`. Below the limit the write side makes zero model calls (HypaV3 `hypav3.ts:252,1052`; SupaMemory `supaMemory.ts:28-30`). HypaV2 has no entry gate and runs its read path (embeddings) on every send while it is on (`hypav2.ts:439-757`).
- **All memory work is awaited inside the send**, before the main model call (`index.svelte.ts:2282-2384` on `84305ee89`; upstream the same, as a plain await). Errors abort the send, not just the memory: V2 and Supa return before saving (`:2314-2319,2368-2371`); HypaV3 saves partial summaries first (`:2338-2348`). Same in upstream.
- **Stop does not stop the work.** `raceAbort` abandons the await but the engine functions take no abort signal and no `onLateValue` is passed (`index.svelte.ts:2290,2309,2333,2361`; `abortRace.ts:88-123`; fork-only, see 2.0). In-flight summaries are billed, then dropped, and redone on the next send. A new engine must pass a real `AbortSignal` to its requests.
- **Dispatch precedence** is hanurai, hypav2, hypaV3, else supa (`index.svelte.ts:2289-2361`; same order upstream); ChroMemory sits outside it (`memoryTakesChatsOf` is false for it, `memoryEngine.ts:55-59`).

### 2.2 SupaMemory (and "HypaMemory" = Supa plus retrieval)

- **Write.** When over limit: chunk oldest messages into `min(maxContext/3, maxSupaChunkSize 1200)` tokens, one summary call per chunk through a distilbart local model, an OpenAI instruct-completions endpoint, or the `memory` sub-model (`supaMemory.ts:219-332,337-407`). Default prompt is one English sentence with no language instruction (`:236-238`). **The rolling summary is itself re-summarised every 3-4 entries** (`:416-426`), so the oldest content passes through O(T/3) summaries: lossy compounding by construction (size UNVERIFIED).
- **Read.** Plain mode prepends one stored summary; no scoring. Hypa mode also embeds stored chunk summaries and injects the top 3 for a query built from `slice(0,4)` of the retained window, which is the *oldest* retained chats, not the newest (`:191-201`).
- **Persists** `Chat.supaMemoryData` (`<resume id>\n<text>` or a `hypa:` JSON list that grows by a full copy per resume id), `lastMemory`, fork-only `supaMemoryCoveredId` (stripped from `.bin` with a named warning, `exportAlternatives.ts:60-68`).
- **Fails** with no retry; a missing pointer aborts the send; toggling plain/hypa can discard the stored summary.
- **Calls (UNVERIFIED estimate, 400 tokens/turn, 1000 turns):** about 330 chunk calls plus about 110 re-summary calls, about 0.63 M input tokens, output up to 600 tokens each on instruct models.

### 2.3 HypaV2

- **Write.** Chunks of `hypaChunkSize` 3000 tokens (never the last 4 chats) go to one summary call each; no re-summarisation of summaries. Each summary is split on blank lines into paragraph "chunks" (`hypav2.ts:498-636`). Up to 3 consecutive failures then abort; no retry for a missing model or key.
- **Read (every send).** Block = newest summaries (fork; upstream takes the oldest, see 2.0) up to half of a 3000-token virtual allocation, plus the best paragraphs by cosine against the last 3 chats (weighted 1/(i+1)). No dedupe between the two parts, so a paragraph can appear twice (`:649-729`).
- **Persists** `Chat.hypaV2Data` (main chunks plus paragraph chunks). **A deleted or regenerated source message drops the whole summary** that cites it (`cleanInvalidChunks`, `:349-384`).
- **Calls (UNVERIFIED):** about 130 summary calls per 1000 turns (about 0.4 M input tokens) plus about 3000 query embeddings and a localforage read per stored paragraph per send.

### 2.4 HypaV3

- **Write.** One call per batch of up to `maxChatsPerSummary` (6) messages, sequential (default) or queued through a rate limiter (experimental impl); the newest `queryChatCount` (3) messages are never summarised; no retries; `<Thoughts>` stripped (`hypav3.ts:292-295,1165-1198,1745-1839`). The summarised text is the post-processed prompt text, not the raw message (`index.svelte.ts:2205-2209`; UNVERIFIED what exactly is applied).
- **Read (every send).** Reserve `memoryTokensRatio` 0.2 of context, fill by buckets in this order: user-flagged important, recent 0.4, similar 0.4 (embedding score over summary paragraphs, RRF k 60 child to parent), random 0.2 by `Math.random` (`hypav3.ts:513-953`). **The block changes between consecutive sends with no new chat**, so provider prompt caching is unlikely to hit it (derived, UNVERIFIED against a provider).
- **`isImportant` is only ever set by the user** in the modal; the engine writes `false` (`:461,1180`).
- **Persists** `Chat.hypaV3Data` (summaries with `chatMemos` UUID sets, `createdAt` fork field, categories, metrics) in the chat core record, plus a `hypaVector` embedding cache (in `.rtb` as `side.hypa-vector`, not in `.bin`).
- **Fails.** Editing a message without changing its id is not detected (the summary keeps the old text: no content hash); deleting, rerolling or Continue-ing a covered message orphans the whole summary and `cleanOrphanedSummary` drops it, after which `findResumeIndex` skips past the hole, so that stretch is neither in the prompt nor re-summarised (`hypav3.ts:1688-1715`, derived, not exercised). Read-time embedding errors abort the send.
- **Calls (UNVERIFIED):** about 333 summary calls per 1000 turns (2/6 per turn), about 0.8 M input tokens, plus 3 uncached query embeddings per send in the default impl. An optional read-time LLM call exists (`enableSimilarityCorrection`, off by default).

### 2.5 The community plugin, in my own words (MC-027)

It treats a decision-style model strictly as a classifier: every call sends a background text plus a keyed list of questions (pick one of, probability, or a 0-3 score) and gets picks back. It never writes prose and never changes the stored words; the original chat stays in RisuAI and only metadata is kept.

- **Write (after the send, background, parallel).** Messages that left the window are cut into pieces (about 120-360 characters for long ones). A classifier call per six pieces picks, from candidate names and words produced by cheap rules, who is involved, with whom, to whom, who must not know, what and how, and why; low-probability picks are dropped. A separate pass per eight messages keeps a small ledger (people, pair relations, promises, secrets, a story clock). For each new piece it also asks the classifier whether the newer piece replaces up to three older similar pieces. Embeddings are stored as one bit per dimension.
- **Read (blocking, before the main call).** About 4-5 classifier calls and 1 embedding call per send: which people will matter next; then relevance scores 0-3 for up to 60 fused candidates in groups of 20, with one "missing keyword" refinement round; then pack by score, neighbours and budget. On failure it falls back to the top 8 retrieved pieces.
- **Persists** vectors and tag records device-locally per chat, the ledger in plugin storage that rides in the save file, and the keys alongside.
- **Cost (plugin's own source constants, UNVERIFIED):** roughly 9-18 M classifier input tokens per 1000 blocking turns plus 3-6k background calls.
- **Losses:** tags are choose-from-candidates, so a name or word the rules never proposed cannot be tagged; the rules are tuned for Korean particles and are probably weaker elsewhere (UNVERIFIED); promises and secrets need regex cues; the vectors do not follow a save to a new device; keys ride in the save.
- **Privacy:** every piece goes to the classifier endpoint and the embedding provider, including extracted secrets and optionally explicit-content flags.
- **Worth taking, abstractly:** keep wording and store only metadata about it; closed-choice tagging with a probability floor; fusion of several candidate sources before a model scores; a "newer fact replaces older" link surfaced at read time; background writes with a raw-tail fallback. **Pitfalls:** a blocking fan-out of 4-5 calls per turn, rules tuned to one language, consent, keys in saves, and a large threshold surface with no evaluation set. Note its 1.5 cut-off on the 0-3 scale is the same one the #986 harness chose independently by default, so the harness number is not independent support for it.

### 2.6 What ChroMemory is today (the base to build on)

- **Units** are pieces (at most 1200 characters, `units.ts`) of messages already dropped by the engine-off trim (D0). Unit key = `chatId \0 rawHash` (+ duplicate counter), where `rawHash` is length plus two 32-bit hashes of the raw text (`records.ts:53-67`, `chatIndex.ts:36-45`). **Edit, delete, reroll need no event handling:** a changed message has a new hash, hence a new key, and index plus vectors follow (`chatIndex.ts:100-130`; reroll's effect on `chatId` UNVERIFIED).
- **Query is the newest message only** (`shadow.ts:503-510`); embedding query is its last 1200 characters, 1500 ms limit (`dense.ts:11,319-322`). Short RP replies ("yes", "go on") are poor queries (UNVERIFIED, no measurement).
- **Rank:** BM25 over rare terms (`rareTerms`, share 0.005), optional RRF (k 60) with the top 200 dense units; the whole D0 is ordered. **Pack:** greedy under 2400 tokens, at most 64 count slots, so the block is always about full (MEASURED 2338-2350 tokens for every engine and kind).
- **Persists** nothing per chat except vectors (`derived/chromemory-vectors/<seg>/head|cN`, a rebuildable cache, `.rtb` side section `side.chromemory-vectors`, never in `.bin`) and the global `ltmEngine` and `ltmSettings`. `.bin` export deletes both settings and names them in a leave-out warning (`backuplocal.ts:317-320`).
- **No hook for notes, ledger or decision calls exists** under `chroMemory/` (grep: one comment). Seams that exist as structure, not as hooks: (1) between the order at `shadow.ts:510-519` and `lineAt` at `:526` an order-replacing step could attach, and `fuseOrders` (`dense.ts:297`) already takes several ranked lists; (2) the lore recall tap (`loreRecall.ts:92-97`, `index.svelte.ts:1546-1562`) is the one precedent for an extra candidate source with its own scoring and trace; (3) `ShadowDeps.embedder` shows how an external call is injected and tested; (4) `PackLine` requires a unit (`key, ordinal, off, text`) and a position, so a non-turn source (notes) has no type slot, and the block has one heading and one line format.

### 2.7 Summary matrix

| | Supa | HypaV2 | HypaV3 | Plugin | ChroMemory |
|---|---|---|---|---|---|
| Model on write | summariser (rolling) | summariser | summariser | classifier tags/ledger | none |
| Model on read | none | none | none (opt. 1 call) | 4-5 classifier calls, blocking | none |
| Stored text | summary | summary + paragraphs | summaries | none (metadata) | none (vectors only) |
| Original wording kept | no | partly | partly | yes | yes |
| Re-summarisation loss | yes, compounding | no | no | n/a | n/a |
| Survives edit/reroll | pointer rules | whole summary dropped | whole summary dropped | derived records hidden | automatic by hash |
| Stop/abort | work continues, billed | same | same | n/a | n/a |
| Language handling | English prompt | English prompt | English prompt | Korean-tuned rules | script-neutral tokenizer, embedding model |
| Privacy | text to summariser | same | same | text to classifier and embedder | text to embedder (hybrid only) |

## 3. Proposed architecture

Working name: **ChroMemory Deep** (a mode, not an engine). PROPOSED; every persisted-format and product choice is a decision in section 10 (section 8 keeps the 2026-11-29 questions for the record: Q1=D3, Q2=D2, Q3 and Q5=D10, Q4=D4, Q6=D6, Q7=D7, Q8=D8, Q9=D9).

### 3.1 Principles

1. **The chat log stays the only source of truth** (spec goal 2). Deep mode never replaces a message by a summary and never injects model-written text that has no cited source; the closed-choice style (a model picks among given options or scores given passages) is preferred over generation wherever it can do the job.
2. **Default behaviour unchanged.** Deep off means byte-identical to today (invariant I1 extends to it); deep on with any failure means ChroMemory's own order and block (a stricter form of I2).
3. **Tiers are separable.** Each tier ships alone and is gated by its own measured gain.
4. **Derived data is keyed by `rawHash`**, so edits, rerolls and deletes invalidate it with no event handling (the HypaV3 failure of silently keeping stale or dropping whole summaries is avoided by construction).
5. **A real abort signal on every request**, so Stop never pays for work that is then discarded.

### 3.2 Tier A: read-path judge (no stored data)

Read path, after the engine-off trim and `D0` (spec section 4 steps 1-2 unchanged):

1. **Candidates.** *Revised 2026-12-01:* the fused top W of today's order (W = 30, or 60 with Jev), not a union. The 2026-11-29 draft proposed a union of lexical and dense lists; M0 measured it no better than the fused order at equal width (#1002 recommendation 1), so the code is saved. A recency floor (newest units of D0) is still unmeasured (the corpus places facts at random positions).
2. **Judge call.** Decisions API, one `score` question per candidate (0..3), with `state` = newest message plus the three previous messages, each cut to its last 1,200 characters (MEASURED cost +6-7% input tokens, no latency change; P@1 about 0 to +0.05 with filler context (Jev hybrid +0.053, interval clear of 0) and +0.10 to +0.22 when the earlier message names the subject, an assumption about how users talk). One call per send: both models answered 90 questions per request (largest tried), so splitting at 30 is not needed. Same candidate text (up to 500 characters) as the harness.
3. **Order.** Judge score primary, base rank as tie-break; candidates with no score (partial timeout) keep base order after scored ones. If every call fails: ChroMemory's order, unchanged.
4. **Pack.** *Revised 2026-12-01:* rerank only. `filter` was measured at thresholds 0.25-2.0 and top-k 3-12 and loses recall at every setting that saves more than about 40% of tokens (section 1 item 2). Because the block is re-sorted into chat order (`pack.ts:113`), a rerank judge changes the block only through admission at the budget edge; that is why its measured packed-recall effect is about 0 at width 30 and +0.025 at Jev width 60. A judge is therefore worth more with a smaller `budgetTokens` (an unmeasured interaction, section 6.4 N1).
4a. **Model.** Jev 1.14 fits a 1000 ms limit at width 30 and 60 (p95 508 / 557 ms); Decision-1.1 is slightly stronger on point estimates at width 30 but is mostly over 800 ms at width 60 and ranks worse there. If one model is chosen, Jev (section 10, D5).
5. **Cache.** Judge scores cached per (query hash, candidate key) for the session, so a reroll or regenerate of the same turn costs no call and no latency.
6. **Pause.** After 2 consecutive failures the judge is paused for a cool-down (PROPOSED 10 minutes, shown in the trace); a blocked or dead endpoint then costs one timeout, not one per send. #986 measured that without a pause a late reply costs the full limit on every send (808/812 ms p50/p95 against 800).

Settings (revised 2026-12-01: `judgeMode` and `minScore` dropped with `filter`): `ltmSettings.deep = { judge: boolean, model, timeoutMs, maxCandidates, contextMessages, dailyCapUsd, … }` with the decision key in a new `secretRef` slot (Q4). Readers keep unknown keys (spec 3.1); note `writeLtmSettings` today accepts only five named patch fields (`settings.ts:75-94`), so the writer needs the new keys added, and `readLtmSettings` rebuilds from known keys. Engine selection does not change.

### 3.3 Tier B: notes (spec S5) written by a cheap LLM, validated by a decision model

Write path, background, after the reply settles, exactly the spec's window rules (section 6.1: only dropped chats, at most 20 messages or 3000 tokens per window, at most one window per settled reply, a send aborts a pass, backfill only by a button that first shows the number of calls):

1. Draft: the `memory` sub-model route (or a notes-specific slot, Q5) writes up to 8 facts with cited sources and subjects (spec 6.2).
2. Rule validation as in spec 6.3.
3. **New: decision-model validation.** One `choice` yes/no per note: "is this stated by its cited sources?", and optionally a duplicate check against the 10 nearest existing notes. Notes that fail are dropped. This is rank 5 of the #993 findings, and it is the first place a decision model is used for a gap the spec records (M3: attribution to the wrong speaker, duplicates).
4. Commit, `ltmData` v1, as spec 6.4 and 3.2.

Read path: notes ranked among themselves and injected as a separate block with source turns (spec 6.5). In deep mode the judge may also score the active notes against the query (same call shape), which replaces the lexical note ranking. **Notes are never search keys for messages** (spec 6.5, M3: using notes as search keys lowered retrieval): deep mode keeps that rule, and any "tag as candidate source" idea (tier C) must be tested as an ablation against it.

### 3.4 Tier C (research only): unit tags and supersession

- **Tags.** Closed-choice calls in the plugin's style, but only over candidates the app can produce reliably: speaker names (the message's own `name` field and persona/char names), note subjects, and optionally rule-extracted capitalised or quoted tokens. Used as an extra candidate source (the cast of the current scene) and as judge context, never as a search key replacing text matching. Language limit: rule-built candidate lists are the plugin's weak point for non-Korean text; this fork has no non-Korean rule set, so tier C should use the speaker/persona/note-subject candidates only (script-neutral) unless measurement shows more is needed.
- **Supersession ("newer replaces older").** Pairwise yes/no by a decision model for each new unit against its nearest 3 older units (the plugin's shape), stored as a link. The spec non-goals say "M3 measured supersession marking as failing; this belongs to stage S6"; a decision-model validator is a new attempt at that gap, gated "must beat S5 on the eval" (spec S6 row). **Not a v1 item.**
- **Ledger** (relations, promises, secrets): out of scope; it overlaps spec S7 (who-knows-what, MC-2591 deferred) and the plugin's extraction of secrets and explicit-content flags is the sharpest privacy exposure in the survey.

### 3.5 Persisted data, `.bin`/`.rtb` compatibility, migration

| Tier | New persisted data | Where (PROPOSED) | `.bin` | `.rtb` | Migration |
|---|---|---|---|---|---|
| A | `ltmSettings.deep`, one key slot | global db, inside existing `ltmSettings` | removed with `ltmSettings` (already stripped and named, `backuplocal.ts:317-320`); the leave-out text names the judge so users know the endpoint setting is not exported | carried (`ltmSettings` is in `settingsFields.ts`) | absent reads as off; first write is a guard, not a migration (spec 3.4) |
| B | `ltmData` v1 `{v, notes, covered}` per spec 3.2 | chat core record (store2 passes unknown keys) | `FORK_ONLY_CHAT_KEYS` row, `ltmMemory` kind, always removed, named when non-empty (spec 3.4) | carried with the chat | absent = empty; opaque unknown-`v` rule and "delete unreadable memory" action as in spec 3.4 |
| C | per-unit tags and supersession links | byte-store derived cache like vectors (`derived/chromemory-tags/…`), keyed by unit key; **not** in the chat core | never | side section like `side.chromemory-vectors` | rebuildable by definition; the `.rtb` side section avoids paying to re-tag after a restore (Q3) |

- **Upstream to fork** always works (MC-223): upstream data has none of this and reads as empty. **Fork to upstream** loses deep settings, notes and tags, named in the existing warning before export (MC-774); keys the Keystore cannot decrypt are written empty after the confirm (MC-3074, MC-3076) and the new key slot needs its row in that path (not traced, UNVERIFIED which code owns it).
- **MC-350.** From the first release-signed Android install, a later build reads earlier saves in place: the `v` field and the "reader accepts old and new" rule apply to `ltmData`; frozen-fixture tests pin them (spec 3.4).
- **Downgrade.** What an older build does to an unknown `ltmSettings` key is not traced (the existing writer keeps it); what upstream import does to unknown `ltmData` is moot (the `.bin` strips it).
- **Reviewer.** Tiers B and C add persisted fields: `opus-reviewer` at both gates (spec S5 rule).

### 3.6 Cost per turn and per 1000 turns

All formulas; model prices other than the Decisions models' listed $0.042 per 1M input tokens are ILLUSTRATIVE. A "turn" is one user plus one assistant message.

**Prices and their sources (revised 2026-12-01).** Decision models: VENDOR-LISTED $0.042 per 1M input tokens and $0 output for both `typesafe/jev-1.14` and `microsoft/microsoft-decision-1.1` (OpenRouter listing, recorded 2026-11-29 in `Agents/Findings-2026-11-29-emotion-decision-leg.md`; not re-read since). BILLED figures below agree with it: 4,752 mean input tokens × $0.042/M = $0.00020, the reported Jev cost per call. The Decisions endpoint is an alpha API (`/api/alpha/decisions`); its price and terms may change without notice. Every other price in this section is ILLUSTRATIVE.

**Read path (tier A, per send).** BILLED (432 queries × 2 bases per model; runs of 2026-11-29 and 2026-11-30):

| width | context | Jev per call | Decision-1.1 per call | per 1000 sends |
|---|---|---|---|---|
| 30 | none | $0.00020 (4,752 tok) | $0.00016 (3,792 tok) | $0.16-0.20 |
| 30 | 3 prior messages | $0.00021 (5,046 tok) | $0.00017 (4,042 tok) | $0.17-0.21 |
| 60 | none | $0.00040 (9,480 tok) | $0.00033 (7,762 tok) | $0.33-0.40 |
| 90 | none (probe, 2 calls) | $0.00054 | $0.00045 | $0.45-0.54 |

Excludes timed-out calls (billed but discarded: the per-call cost is still owed) and real-length assistant messages in the context (the harness used 8 filler sentences; real input will be higher). The cost is in input tokens only, so it scales with the candidate text length and the criteria repeated per question.
**Possible offset (withdrawn 2026-12-01):** the 2026-11-29 text argued `filter` could pay for itself in main-model tokens. M1 and the follow-up measured `filter` losing recall at every setting that saves more than about 40% of tokens, so no offset is claimed.

**Write path (per 1000 turns = 2000 messages; assume 150-400 tokens per message, so 0.3-0.8 M tokens).**
- Notes pass (the user's own `memory` sub-model, so its price is the user's choice, not ours): windows are capped at 20 messages or 3000 tokens, so about 100-270 calls; input about 0.3-0.8 M tokens of chat plus about 500 tokens of prompt and existing notes per call, so about 0.35-0.94 M; output at most 8 facts of about 40 tokens, so about 0.03-0.09 M. **Formula: cost ≈ (0.35-0.94) × p_in + (0.03-0.09) × p_out**, with p_in and p_out the model's USD per 1M tokens. At an ILLUSTRATIVE $0.10-0.50 input and $0.40-1.50 output: about $0.05-0.6. Not measured: no notes pass has run.
- Decision validation (tier B step 3): about one call per window, about 1-2 k tokens each, so 0.1-0.54 M tokens at the VENDOR-LISTED $0.042/M, extrapolated to a yes/no `choice` call shape that has never been run or billed: **about $0.004-0.02**.
- Tags (tier C): 2000 pieces at 6 per call is about 333 calls of about 1.5 k tokens, 0.5 M tokens at the VENDOR-LISTED $0.042/M, extrapolated (never billed): **about $0.02**.

**Totals per 1000 turns (computed; one send per turn):** A $0.16-0.40 (BILLED per-call costs); A+B about $0.2-1.0 (the notes part is ILLUSTRATIVE); A+B+C the same plus about $0.02. For comparison (UNVERIFIED call counts, ILLUSTRATIVE prices): HypaV3 about 333 summary calls and 0.8 M input tokens at the user's chosen model's price (about $0.08-0.4 at an ILLUSTRATIVE $0.10-0.50/M); Supa about 440 calls and 0.63 M tokens; the plugin 4.5 k blocking and 3-6 k background classifier calls, 9-18 M input tokens, which at $0.042/M would be $0.4-0.8 if priced like these models (its own price field is unverified).
**Spend guard.** The app has a usage ledger tag (`usagePurpose`, `request.ts`); deep mode should count against a user cap (daily USD, PROPOSED) and stop calling when it is reached, as `SpendGuard` does in the harness.

### 3.7 Latency budget

- **Send path today:** lexical ranking is sub-millisecond to a few ms (MEASURED, best case); hybrid adds the query embedding (spec 9: MiniLM about 90 ms, bge-m3 about 1.2 s; 1500 ms limit).
- **Judge (MEASURED, PC, revised 2026-12-01 with the full runs):** width 30, 864 calls each: Jev p50 390 ms, p95 508 ms, max 675 ms, 100% under 800 ms; Decision-1.1 p50 718 ms, p95 779 ms, max 1,616 ms, 96.9% under 800 ms. Width 60: Jev p50 431 ms, p95 557 ms; Decision-1.1 p50 812 ms, p95 907 ms, 29% under 800 ms. Burst up to 16 concurrent calls: no 429, no refusal; Decision-1.1 showed a recurring 1.56-1.64 s tail on 9 of 54 burst calls. Phone network: not measured.
- **PROPOSED budget:** deep hard timeout 1000 ms (user adjustable, warning above 2000), `AbortSignal` on expiry; target added p95 at most 700 ms for Jev on a PC. The worst serial case is embed up to 1500 ms **plus** judge up to 1000 ms, 2.5 s, which is why the embed step should be skipped when the dense path is paused, and why a "parallel start" is worth testing: start the judge on the lexical top N1 at the same time as the embedding, and add dense candidates in a second small call only if time allows; that needs a seam check in `shadow.ts`, UNVERIFIED).
- **Alternative if the maintainer will not block the send** (Q7): judge the *previous* turn's candidates in the background and apply them to this send. This is weaker (the query changes every turn) and is not recommended as a first step; it is recorded so the choice is visible.
- **Write path:** 0 ms on the send path, as spec section 9.

### 3.8 Failure behaviour

| Failure | Behaviour |
|---|---|
| No key, endpoint blocked, DNS fail | ChroMemory order, trace says why, pause starts |
| Timeout, HTTP 5xx, 429 | same; 429 backs off longer; never retried inside the send |
| Garbage or short answer (fewer scores than candidates) | scored ones used, the rest in base order; if none valid, fallback |
| Model refuses a question | that candidate unscored |
| Stop pressed | `AbortSignal` cancels in-flight judge and write-pass requests; a cancelled write pass commits nothing (spec 6.1) |
| Spend cap reached | deep paused until next day, panel says so |
| Edited/rerolled/deleted source | notes and tags go off-path/edited-source by hash (spec 3.2); no data is rewritten |
| Chat in a language the model handles badly | measured per language; the setting can be limited per chat (Q9, optional) |

All of these assert, per query, "same array, same picked units" against the ChroMemory baseline, as the #986 offline legs do.

### 3.9 Privacy

- **What leaves the device on every send (tier A):** the newest message and K recent messages, plus up to 60 candidate passages (up to 500 characters each) of chat that today stays local when retrieval is lexical. Tier B sends whole message windows (up to 3000 tokens) to the notes model, which is what HypaV3 and Supa already do with the `memory` route. Tier C sends individual pieces.
- **To whom:** OpenRouter, then the model vendor (Microsoft or TypeSafe): a second vendor and second key beyond the user's chat model. Retention terms of all three were not checked (UNVERIFIED).
- **Not sent (PROPOSED):** lore entry text (card-author content, not only the user's; #993 flagged it as the sharpest difference), keys, persona secrets beyond what is already in the messages.
- **Controls (PROPOSED):** off by default; an enable screen that names the destination and what is sent; a per-character off switch; a trace line per send listing how many passages were sent and the cost; the key in a `secretRef` slot, never in `ltmSettings`, never exported (`.bin` already strips the settings object); no chat text in logs or the trace (only counts and keys).
- **Maintainer ruling (2026-11-29):** sending chat text to a model is acceptable. This section records what the design sends so the screen can be honest.

## 4. Relation to the ChroMemory spec and the amendments it needs

| Spec place | Today | Deep mode | Amendment |
|---|---|---|---|
| Goal 8 (section 1) | "Default mode has no LLM call on the send path" | consistent: deep is an opt-in non-default mode | reword to say "default mode" plus "opt-in deep mode may call a decision model on the send path under a timeout and fallback" |
| Non-goals: "LLM query rewriting, LLM routing or LLM reranking" | forbidden | tier A is reranking | amend: "except in opt-in deep mode (section 6a)". Optional query rewriting (the plugin's "missing keyword" round) stays out of v1 |
| Non-goals: supersession links | cut, "belongs to S6" | tier C | no change; S6 gate "must beat S5 on the eval" already fits |
| Goal 2 (log is the only source) | holds | notes carry cited sources; no model text replaces a message | add: tags and scores are derived, never injected without a source turn |
| 3.1 settings | five keys | `deep` sub-object | add under the unknown-keys rule; `writeLtmSettings` patch type extended |
| 3.2/3.4 `ltmData` | S5 | deep reuses it | no change for notes; tier C tags would add a derived-cache kind (3.4 export rules apply) |
| 4 send order | steps 1-8 | judge between step 3 retrieve and pack | add "3b. Judge (opt-in)" with the same fallback rule as step 6; I1 and I2 unchanged because a failed judge returns the base order |
| 5.2 query | newest message | judge `state` = newest plus 3 previous messages | *Revised 2026-12-01:* M0 measured a keyword query from the last 3 user messages (vector query unchanged) at 0.00 overall with filler context and +0.07 overall, +0.30 paraphrase when an earlier message names the subject. Spec 5.2 already lets S0 choose one to three queries (queries 2-3 = the last 500 characters of the two newest earlier messages, fused by RRF) and S0 chose one, so this revisits an S0 output rather than amending the spec. It is a default-mode change in its own right (its own ticket, after a real-chat keyword trace), not part of deep mode. Do not widen the vector query (negative under filler in the synthetic embedder) |
| 5.6 packing | greedy fill to budget, block re-sorted into chat order | rerank only: the judge's order is the walk order; the block stays chronological | *Revised 2026-12-01:* no amendment for rerank-only (the walk already takes any order). The 2026-11-29 `filter` amendment is withdrawn with `filter` |
| 5.8 trace | no network field | judge outcome, passages sent, scores, ms, cost, pause state | add; no text in the trace |
| 6 notes (S5) | rule validation only, `memory` route | add decision validator, optional notes slot | amend 6.2/6.3 as optional steps; S5 stays valid without them |
| 8 provider requirements | embeddings and `memory` route | a Decisions client (endpoint, key slot, model id) | add; the app has one global OpenRouter model id and no per-slot decision model (#993 fact 1) |
| 9 budgets | note pass 0 ms | add rows: judge p50/p95, timeout rate, $/1000 sends | add; M1 gives PC values (Jev p95 508 ms, $0.16-0.21 per 1000 sends at width 30); phone values are an [E] from M4 |
| 10 stages | S0-S7 | new stage "S8 deep" with sub-stages A, B, C | add; depends on S1, S3 (hybrid base) and, for B, S5 |
| 12 open questions | | the decisions D1-D10 of section 10 | add |

## 5. Design notes the traces forced

### 5.1 Candidate generation is the bottleneck a judge cannot fix
Paraphrase recall under the default lexical engine is R@30 0.043 (MEASURED), so a judge on the lexical base cannot help paraphrase; the hybrid base gives 0.313 and dense alone 0.443, and the judge is bounded by candidate recall. Deep mode therefore needs the hybrid retrieval (an embedding provider) for paraphrase, or a union generator that does not suffer RRF's noise. This must be measured before more is built (M0). *Measured (#1002, 2026-11-29): a union is no better than the fused order at equal width; if a judge needs more candidates, take the fused top 60.*

### 5.2 Query quality
The newest message alone is the query for lexical and dense (`shadow.ts:503-510`). HypaV2 and V3 query with the last 3 messages; the plugin with the user text, the previous reply and newly activated lore. A longer query may help both default and deep modes (UNVERIFIED), and it is free to test offline. *Measured (#1002): a 3-message keyword query is neutral with filler context and helps paraphrase by +0.30 when an earlier message names the subject; widening the vector query hurt under filler (synthetic embedder).*

### 5.3 Judge scale and threshold
Decision models answer a continuous 0..3; the 1.5 threshold was the harness's own choice. *Revised 2026-12-01:* thresholds 0.25-2.0 and top-k 3-12 were swept (#986 follow-up) and none saves real tokens without losing recall, so the 2026-11-29 token-savings argument is withdrawn. The judge's measured value is P@1/P@5; whether it reaches the injected block depends on the budget (6.4 N1).

### 5.4 Why a mode and not a new `MemoryEngine`
Per the HypaV3 trace, a new `MemoryEngine` member needs: the union type (`memoryEngine.ts:4`), a branch in `memoryEngineOf`, a `setMemoryEngine` case clearing the five legacy flags, a decision on `memoryTakesChatsOf`, a new `Database` field plus `rtb/settingsFields.ts`, and the three UI label sites (`DefaultChatScreen.svelte:1193`, `PlusSheet.svelte:312`, `ThisChatSheet.svelte:345`) which would show the V3 modal for an unknown engine. A setting inside ChroMemory touches none of these, inherits ChroMemory's running condition (flag plus per-chat memory switch), and keeps `.bin` stripping in one place.

### 5.5 Pitfalls found in the existing engines to avoid
No abort signal (Stop pays and discards); whole-summary drop on any edit (HypaV3) or silent keep on edit (V3 same id); re-summarisation compounding (Supa); random bucket destroying prompt-cache stability (V3); a 20-second timeout (plugin) on a send path; secrets and explicit-content extraction by default; keys in the save file; rules tuned to one language.

## 6. Acceptance plan and what to measure first

### 6.1 Reuse
`Agents/Tools/chromem-bench` (`engine.ts`, `score.ts`, `metrics.mjs`, `judge.mjs` request builder, timeout, `applyScores`, `SpendGuard`, `judge-run.mjs --live --spend-ok --max-requests N --model <id>`) and the S0/M4 corpora and cluster-bootstrap statistics of `Agents/Tools/ltm-eval/s0/` for notes. New work needed (revised 2026-12-01: no union generator, M0 found it no better than the fused order): a budget flag on `--replay`, a candidate-count flag, a context-messages flag, new corpus kinds, and per-language and per-length rows.

### 6.2 Corpus plan (synthetic only; no real chat text)
The #985 corpus is small-vocabulary, hand-built and easy: use it as a regression floor, not as the evidence. Extend or add:
- **Languages:** English and Korean (existing), plus Japanese, Spanish and Chinese (the emotion study showed the decision models at 0.857-0.929 across seven languages, so a recall judge is not obviously weaker in them), and **code-mixed** Korean/English chat. Report per language, never pooled.
- **Mixed length:** the spec's two profiles (short-reply: median 220 characters, p90 900; long-reply: median 1000, p90 3000, max 8000) in the same chat, so units split (`UNIT_CHARS` 1200), and chat sizes 600, 2000, 5000 messages.
- **Roleplay realism the current set lacks:** recurring cast names in nearly every message (so the actor is *not* a rare term and lexical gets weak), pronoun and ellipsis queries ("what did she say about it?"), short replies as queries, updates and contradictions (state changes; the M4 update cases), time references, OOC lines, long descriptive narration with one fact buried inside, and facts stated by one character about another (the M3 attribution error).
- **Negative controls:** turns that need no memory. The judge should return low scores; measure false-inject rate and token saving. `filter` (withdrawn from v1; this applies only if it is ever reopened) is only acceptable if this does not cost recall on positives beyond the agreed loss.
- **Robustness:** candidate text that contains instruction-like strings (the judge's `state` is untrusted text); a candidate set with near-duplicates; very long candidates.
- **Generation:** build planted-fact chats with a cheap LLM from templates (gold is known by construction because the fact and the query are planted by the generator, not discovered afterwards), about 6 chats per language at 1500-2000 messages; paid, bounded, approved through lane A. Real-chat evidence is limited to aggregate analyzer output the maintainer chooses to share (the P0 analyzer pattern); no real text enters the repo.
- **End-to-end leg (later):** feed the injected block to a main model and grade answer correctness on the planted fact. Expensive, so only for the finalists.

### 6.3 Metrics and proposed gates (the maintainer sets the final ones)
Per language and kind, with cluster-bootstrap intervals (chat as the cluster; `ltm-eval/s0/stats.mjs` has it): P@1, P@5, R@10, nDCG@10 (add), `packRecall`, injected tokens, false-inject rate on negatives, judge latency p50/p95, timeout rate, $ per 1000 sends. Suggested starting gates, consistent with #986's: hybrid base P@5 up at least 0.15 with a lower interval bound above 0, in every language row; no language row below baseline; `rerank` packed-recall change within 3 points; timeout rate at most 5% at the chosen limit; p95 added latency at most the budget in 3.7; fallback identity 100% (asserted per query); total cost at most $1 per 1000 turns for A+B. Tier B uses spec 6.6 (current-value accuracy and stale-assertion rate against snippets-only) on one API-class model and the two M3 models.

### 6.4 What to measure first, in order (revised 2026-12-01)

**Status of the 2026-11-29 plan.** M0 done (#1002, offline). M1 done (#993 full run, 432 queries, both models, $0.31) and extended (#986 follow-up, 2026-11-30: widths 30-90, thresholds 0.25-2.0, top-k, recent-chat context, bursts; about $1.37). M2-M4 not done. **Stop rules:** rule 2 (P@5 interval includes 0) did not fire for the width-30 rerank runs it was written for: every such P@5 interval is clear of 0. Rule 1 (oracle ceiling within 0.05 of baseline) is **met at width 30** (the candidate ceiling 0.68 is below today's pack, 0.71) and **borderline at widths 42-60** (+0.04 to +0.06; #1002 recommendation 3). Read literally, rule 1 stops tier A at width 30 on this corpus; it was written for the 2400-token harness budget and short synthetic lines, so this revision does not apply it before N1 measures smaller budgets. That is a judgement for the maintainer (D1), not a result. The remaining question is whether real chats or smaller budgets change that, and the next steps are ordered to answer it cheaply.

- **N1 (free, offline, first).** Budget sweep over the **saved** score files (`%TEMP%\jfull-jev2`, `jfull-d11` and the width-60 runs under `%TEMP%\r986`, present on 2026-12-01): packed recall and injected tokens, judge order against base order, at `budgetTokens` 600, 1200 and 2400 (the shipped default is min(2400, 0.15 × maxContext): 1200 for an 8k context, 600 for 4k, so these are real defaults, not only stress values). Rank order decides admission only at the budget edge (`pack.ts:113` re-sorts the block), so this is the measurement that says whether a judge changes what the main model sees. It needs one small harness change (a budget flag on `--replay`; the bench reads `CHROMEM_BUDGET` but the replay path is not checked for it) and no request. If the saved files are gone, recreating them costs about $0.31.
- **N2 (paid generation, bounded, through lane A).** The mixed-length, multi-language planted-fact corpus of 6.2 (English, Korean, Japanese, Spanish, Chinese, code-mixed; short-reply and long-reply profiles in one chat; recurring cast names; pronoun and short-reply queries; negatives; instruction-like candidate text). Then run the baseline, the 3-message keyword query (#1002), and Jev at width 30 and 60 on it. Rows per language, never pooled.
- **N3 (paid, small).** End-to-end leg on N2's finalists: give the injected block to a main model and grade answers on the planted fact. This measures what the user sees, which P@k cannot.
- **N4 (paid, small; old M3).** Tier B notes pass with the decision validator on the M4 update cases, against rule-only validation (spec 6.6).
- **N5 (device; old M4).** Phone round-trip latency of the judge from a Note 9 over Wi-Fi and mobile data (Note 9 rows only; device rulings go to the maintainer).
- **Stop rule for N1-N3.** If N1 shows no packed-recall gain above 0.03 at any budget down to 600, and N3 shows no answer-accuracy gain with an interval clear of 0, stop tier A; tier B then stands or falls on its own spec 6.6 gate.

## 7. Not verified or not done

- No model was run by either #996 session. All model numbers come from #986, #990, #993 and the #986 follow-up: synthetic corpus, one PC. The 2026-11-29 draft had only the n = 9 live leg; the 2026-12-01 revision uses the full 432-query runs.
- Real chat text; Korean in depth for the judge (first chat only); phone latency; vendor retention terms; the alpha Decisions API's stability over time; a real 429 or refusal (none seen at up to 16 concurrent calls); question counts above 90.
- Upstream source was compared on 2026-12-01 (section 2.0); call counts and the post-processed-text claim were not checked in either tree. Whether upstream import tolerates fork additions (`createdAt` on HypaV3 summaries, a new `ltmSettings` key) was not traced.
- `.bin` and `.rtb` writers for chat fields were not read end to end (the HypaV3 trace found no export-side stripping of `hypaV3Data` in `src/ts`; it is therefore believed to travel unchanged in `.bin`).
- `requestChatData` cancel and `max_tokens` behaviour, reroll's effect on `chatId` and on alternates, `effectiveMemory`, `chroPreWrap`, the actual size of repeated-summary loss (could be measured with a stub summariser on a synthetic chat), the plugin's non-Korean behaviour and its full network-destination list.
- Price of any cheap LLM used for notes: every note-pass dollar figure is a formula with ILLUSTRATIVE prices. No price was re-read on 2026-12-01: this session could not read web pages (the workflow hook does not admit the `web-fetch` role).
- Whether the judge can start in parallel with the embedding (a seam check in `shadow.ts` not done).
- Plugin report was a source read of the protected file by a subagent; I did not independently re-read it (MC-027 allows reading, bans quoting and shipping).

## 8. Questions for the maintainer (2026-11-29 list, superseded by section 10)

Kept for the record because MC-5281 cites Q1-Q9. Section 10 restates them as decisions D1-D10 with the 2026-12-01 evidence; where a recommendation changed, section 10 wins.

| # | Question | Recommendation |
|---|---|---|
| Q1 | May ranked chat passages (up to 60 per send) go to a decision vendor on every send in deep mode, given the 2026-11-29 ruling covers sending text to a model? | Yes as opt-in, off by default, with the enable screen and per-character off switch of 3.9; lore text never sent |
| Q2 | Deep mode as `ltmSettings.deep` inside ChroMemory (no new `MemoryEngine`), or a separate engine? | Setting inside ChroMemory (5.4) |
| Q3 | Persisted-format: where do tier C tags live (rebuildable byte-store cache with an `.rtb` side section, or inside the chat core `ltmData`)? | Byte-store cache plus `.rtb` side section; notes stay in `ltmData` per spec. Only decided if tier C proceeds |
| Q4 | A new decision-endpoint key slot: how is it stored and exported (MC-3074/3076 empty-on-undecryptable rule)? | `secretRef` slot, excluded from `.bin`, handled like other connection keys in `.rtb` |
| Q5 | Notes model: the existing `memory` route, or a separate "notes model" setting? | Existing route for v1 (spec 6.2); separate slot only if users need a cheaper note model |
| Q6 | Default judge mode: `rerank` (same tokens, better order) or `filter` (far fewer tokens, some recall loss)? | `rerank` default, `filter` a separate opt-in until M1's threshold sweep and the main-model cost offset are measured |
| Q7 | Latency policy: block the send up to about 1 s, or accept a weaker previous-turn background judge? | Block up to a user-set timeout (default 1000 ms), pause after 2 failures |
| Q8 | A daily spend cap default? | Yes, a small default (for example $0.25 per day) with a visible counter |
| Q9 | Per-character or per-chat deep switch? | Yes, same switch pattern as the memory switch |

No question here is decided by this document.

## 9. Top three findings (for lane A), revised 2026-12-01

1. **A decision-model judge ranks better (P@1 +0.16 to +0.19, P@5 +0.07 to +0.09, width 30, 432 synthetic queries) but barely changes the injected block at the 2400-token budget the harness used (the cap; smaller contexts default to less, `settings.ts`)**, because the block is re-sorted into chat order and the pack fills the budget either way (packed recall about 0; +0.025 for Jev at width 60). `filter` loses recall at every setting that saves real tokens. The free next measurement is a budget sweep over the saved score files (N1); after that, a mixed-length, multi-language corpus and an end-to-end answer leg (N2, N3).
2. **Build it, if at all, as a rerank-only setting inside ChroMemory, Jev first,** at $0.16-0.21 per 1000 sends (BILLED) and 390/508 ms p50/p95 on a PC, with a hard timeout, failure pause and exact fallback. Notes (tier B) reuse spec S5 with a decision-model validator and are priced by the user's own model; tags, supersession and a ledger stay research.
3. **Upstream check:** the legacy-engine survey holds for upstream except where the fork changed it (section 2.0): upstream has no Stop race (the send waits for memory work), its HypaV2 block takes the oldest summaries, not the newest, and its resume and orphan rules are stricter. A free default-mode win found on the way: a keyword query from the last 3 user messages (#1002), which needs its own ticket and a real-chat check, not deep mode.

## 10. Decisions for the maintainer (AskUserQuestion-ready, none decided here)

Each row is one question with its options; the first option is this document's recommendation. Product, scope, persisted-format and security choices are the maintainer's (AGENTS.md); this document decides none. Suggested order: D1 first, because if the answer is "measure first", D3-D10 can wait.

| # | Kind | Question | Options (recommended first) |
|---|---|---|---|
| D1 | scope | Given that a judge barely changes the injected block at the 2400-token harness budget (smaller contexts default to less, which may change that), what next for deep mode? | (a) Run the free N1 budget sweep first, then decide; (b) also fund N2 corpus generation and N3 end-to-end now; (c) park deep mode; (d) design tier A now anyway |
| D2 | product/scope | Deep mode as a setting inside ChroMemory, or a separate memory engine? (old Q2) | (a) `ltmSettings.deep` inside ChroMemory; (b) a new `MemoryEngine` (six coupling points, section 5.4) |
| D3 | security/privacy | May up to 30-60 candidate passages and the last 3 messages go to a decision-model vendor on every send in deep mode? (old Q1) | (a) Yes, opt-in, off by default, enable screen naming the destination, per-character off switch, lore never sent; (b) yes, without a per-character switch; (c) no |
| D4 | security/format | The decision-endpoint key: where is it stored and exported? (old Q4) | (a) a `secretRef` slot, never in `ltmSettings`, left out of `.bin`, handled like other connection keys in `.rtb` (empty when the Keystore cannot decrypt it, MC-3074/3076); (b) reuse the existing OpenRouter key |
| D5 | product | Which model for v1? (new) | (a) Jev 1.14 (fits 1000 ms at widths 30 and 60, stronger at 60); (b) Decision-1.1 (slightly higher at width 30, mostly over 800 ms at 60); (c) a user choice of either |
| D6 | product | Judge mode? (old Q6, recommendation changed) | (a) rerank only; drop `filter` from v1 (measured to lose recall); (b) also offer `filter` at threshold 0.25 for Jev on the lexical base only |
| D7 | product | Latency policy (old Q7) | (a) block the send up to a user-set timeout (default 1000 ms) with a pause after 2 failures; (b) background judge of the previous turn (weaker) |
| D8 | product | Spend cap (old Q8) | (a) a small daily cap (for example $0.25) with a visible counter; (b) no cap, usage shown only |
| D9 | product | Switch granularity (old Q9) | (a) per-character and per-chat, same pattern as the memory switch; (b) global only |
| D10 | persisted format | If tier B (notes) proceeds: notes model and where tier C tags would live (old Q3, Q5) | (a) notes through the existing `memory` sub-model route and `ltmData` v1 per spec S5; tags (only if tier C proceeds) in a rebuildable byte-store cache with an `.rtb` side section, never in `.bin`; (b) a separate notes-model setting; (c) tags in the chat core `ltmData` |

Separate from deep mode, a candidate for lane A to ticket: the 3-message keyword query for default ChroMemory (#1002 recommendation 2), after an opt-in real-chat keyword trace.
