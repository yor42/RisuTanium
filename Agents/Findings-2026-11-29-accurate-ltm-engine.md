# Research: an opt-in "accurate" LTM engine beside ChroMemory (#996)

Written 2026-11-29 by the #996 research session. Research and design sketch only: no application code, setting, persisted format or network call was changed or made by this session, and no paid leg was run. Synthetic data only; no probe of RisuAI or Realm services. Source traced on `origin/main` at `0ed7b4f32` in worktree `RisuAI-996`. MC block 5280-5289 (`Agents/mc/996.md`).

Read: the issue, `AGENTS.md`, `docs/design/chromemory-spec.md` (r4), `Agents/Findings-2026-11-29-{chromem-baseline,chromem-judge-spike,chromem-judge-live,decision-models-usage,emotion-decision-leg}.md`, `Agents/Tools/chromem-bench/README.md`, and the memory source under `src/ts/process/`. The community plugin `jevarchive-2.0.0.js` was read by a subagent and is described in my own words only (MC-027): nothing from it is quoted, copied, run or shipped.

Labels: **TRACED** = read in source on origin/main (file:line from the four trace reports, four of whose claims I re-read myself: query = newest message `shadow.ts:503-510`, `raceAbort` around HypaV3 `index.svelte.ts:2330`, `writeLtmSettings` keeping unknown keys but accepting only five known patch fields `settings.ts:75-94`, `QUERY_TIMEOUT_MS`/`DENSE_TOP_K`/`RRF_K` in `dense.ts:7-11`; the rest are the subagents' cites, not re-read); **MEASURED** = a number from the earlier findings (synthetic data, one best-case PC, not a phone); **PROPOSED** = a design choice of this document; **UNVERIFIED** = anything else, including every price not listed in an earlier finding. Hardware for every measured latency: i9-13900KF, 63.8 GB, Node 24, Windows 11; a lower bound, not a phone.

## 1. Answer in short

1. **The gap is real but narrow, and it is mostly ordering, not coverage.** Baseline hybrid recall is already high by rank 30 for partial queries (R@30 0.931) and middling for direct (0.801); it is poor at the top (partial P@1 0.264, R@10 0.696) and very poor for paraphrase (R@30 0.313). A judge only reorders what retrieval found (R@30 cannot move). So an "accurate" engine has two separable jobs: (a) fix candidate generation (the part a judge cannot fix), (b) reorder or filter candidates with a model.
2. **The cheapest accurate step is a read-path judge with no new stored data** (tier A below). It reuses the #986 harness, needs one new key and one `ltmSettings` sub-object, and falls back exactly to ChroMemory. The write-path additions (notes, tags, supersession links) are separable tiers with their own persisted data and should be gated on tier A's numbers.
3. **Money is not the constraint; latency, privacy and format are.** Measured judge cost is about $0.00014-0.00018 per 30-candidate call (about $0.14-0.18 per 1000 sends). Background write work I estimate at $0.05-0.5 per 1000 turns (unverified prices). The send-path price is 400-800 ms on a good PC connection and an unmeasured amount on a phone, plus every ranked passage leaving the device on each send.
4. **A mode, not a new engine.** The HypaV3 and ChroMemory traces show that a new `MemoryEngine` member touches at least six coupling points (section 5.4). Making deep mode a setting inside ChroMemory (`ltmSettings.deep`) avoids all of them. This is a recommendation for the maintainer (Q2).
5. **Top three findings for lane A** are in section 9 (the last section).

## 2. Survey: how the existing engines build memory

All TRACED from the fork's `origin/main` unless marked; upstream's own source was not read, so "upstream" behaviour is the fork's copy of it (UNVERIFIED where the fork changed it: supaResume pointer rules, hypaResume, embedding recipes, secretRef keys, raceAbort are fork changes).

### 2.1 Common shape of the legacy engines

- **No engine summarises per turn.** Each fires only when the prompt would exceed `maxContext`. Below the limit the write side makes zero model calls (HypaV3 `hypav3.ts:252,1052`; SupaMemory `supaMemory.ts:28-30`). HypaV2 has no entry gate and runs its read path (embeddings) on every send while it is on (`hypav2.ts:439-757`).
- **All memory work is awaited inside the send**, before the main model call (`index.svelte.ts:2279-2378`). Errors abort the send, not just the memory: V2 and Supa return before saving (`:2311-2324,2365-2377`); HypaV3 saves partial summaries first (`:2335-2342`).
- **Stop does not stop the work.** `raceAbort` abandons the await but the engine functions take no abort signal and no `onLateValue` is passed (`index.svelte.ts:2306,2330,2358`; `abortRace.ts:88-123`). In-flight summaries are billed, then dropped, and redone on the next send. A new engine must pass a real `AbortSignal` to its requests.
- **Dispatch precedence** is hanurai, hypav2, hypaV3, else supa (`index.svelte.ts:2286-2378`); ChroMemory sits outside it (`memoryTakesChatsOf` is false for it, `memoryEngine.ts:55-59`).

### 2.2 SupaMemory (and "HypaMemory" = Supa plus retrieval)

- **Write.** When over limit: chunk oldest messages into `min(maxContext/3, maxSupaChunkSize 1200)` tokens, one summary call per chunk through a distilbart local model, an OpenAI instruct-completions endpoint, or the `memory` sub-model (`supaMemory.ts:219-332,337-407`). Default prompt is one English sentence with no language instruction (`:236-238`). **The rolling summary is itself re-summarised every 3-4 entries** (`:416-426`), so the oldest content passes through O(T/3) summaries: lossy compounding by construction (size UNVERIFIED).
- **Read.** Plain mode prepends one stored summary; no scoring. Hypa mode also embeds stored chunk summaries and injects the top 3 for a query built from `slice(0,4)` of the retained window, which is the *oldest* retained chats, not the newest (`:191-201`).
- **Persists** `Chat.supaMemoryData` (`<resume id>\n<text>` or a `hypa:` JSON list that grows by a full copy per resume id), `lastMemory`, fork-only `supaMemoryCoveredId` (stripped from `.bin` with a named warning, `exportAlternatives.ts:60-68`).
- **Fails** with no retry; a missing pointer aborts the send; toggling plain/hypa can discard the stored summary.
- **Calls (UNVERIFIED estimate, 400 tokens/turn, 1000 turns):** about 330 chunk calls plus about 110 re-summary calls, about 0.63 M input tokens, output up to 600 tokens each on instruct models.

### 2.3 HypaV2

- **Write.** Chunks of `hypaChunkSize` 3000 tokens (never the last 4 chats) go to one summary call each; no re-summarisation of summaries. Each summary is split on blank lines into paragraph "chunks" (`hypav2.ts:498-636`). Up to 3 consecutive failures then abort; no retry for a missing model or key.
- **Read (every send).** Block = newest summaries up to half of a 3000-token virtual allocation, plus the best paragraphs by cosine against the last 3 chats (weighted 1/(i+1)). No dedupe between the two parts, so a paragraph can appear twice (`:649-729`).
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

Working name: **ChroMemory Deep** (a mode, not an engine). PROPOSED; every persisted-format and product choice is a question in section 8.

### 3.1 Principles

1. **The chat log stays the only source of truth** (spec goal 2). Deep mode never replaces a message by a summary and never injects model-written text that has no cited source; the closed-choice style (a model picks among given options or scores given passages) is preferred over generation wherever it can do the job.
2. **Default behaviour unchanged.** Deep off means byte-identical to today (invariant I1 extends to it); deep on with any failure means ChroMemory's own order and block (a stricter form of I2).
3. **Tiers are separable.** Each tier ships alone and is gated by its own measured gain.
4. **Derived data is keyed by `rawHash`**, so edits, rerolls and deletes invalidate it with no event handling (the HypaV3 failure of silently keeping stale or dropping whole summaries is avoided by construction).
5. **A real abort signal on every request**, so Stop never pays for work that is then discarded.

### 3.2 Tier A: read-path judge (no stored data)

Read path, after the engine-off trim and `D0` (spec section 4 steps 1-2 unchanged):

1. **Candidates (new, widened).** Union, not RRF-fused top 30: lexical top N1 (about 30), dense top N2 (about 30, hybrid only), the newest units of D0 (recency floor, about 4), capped at about 60 and deduplicated. Rationale: MEASURED finding 3 of the baseline says RRF over a noisy lexical list pushes paraphrase gold down (hybrid R@30 0.313 vs dense 0.443). A union keeps each source's best and lets the judge decide. Whether the union lifts candidate recall is the first thing to measure (section 6, M0).
2. **Judge call.** Decisions API, one `score` question per candidate (0..3), with `state` = newest message plus the last K (default 2, PROPOSED) messages for context, so "she said it again" resolves. Candidates are sent in calls of at most 30 questions (the largest size MEASURED to work, 60 not tried), two calls in parallel. The same candidate text (up to 500 characters) the harness used.
3. **Order.** Judge score primary, base rank as tie-break; candidates with no score (partial timeout) keep base order after scored ones. If every call fails: ChroMemory's order, unchanged.
4. **Pack.** Two choices, both MEASURED in #986: `rerank` keeps filling the budget (injected tokens unchanged, packed recall about flat), `filter` drops candidates below a threshold (injected tokens down 55-98%, packed recall down 4-13 points at the untuned 1.5). `filter` frees room that the make-room step gives back to history (spec section 4 step 4). PROPOSED default: `rerank`; `filter` as a second setting, product choice Q6.
5. **Cache.** Judge scores cached per (query hash, candidate key) for the session, so a reroll or regenerate of the same turn costs no call and no latency.
6. **Pause.** After 2 consecutive failures the judge is paused for a cool-down (PROPOSED 10 minutes, shown in the trace); a blocked or dead endpoint then costs one timeout, not one per send. #986 measured that without a pause a late reply costs the full limit on every send (808/812 ms p50/p95 against 800).

Settings: `ltmSettings.deep = { judge: boolean, judgeMode: 'rerank'|'filter', timeoutMs, maxCandidates, contextMessages, minScore, dailyCapUsd, … }` with the decision key in a new `secretRef` slot (Q4). Readers keep unknown keys (spec 3.1); note `writeLtmSettings` today accepts only five named patch fields (`settings.ts:75-94`), so the writer needs the new keys added, and `readLtmSettings` rebuilds from known keys. Engine selection does not change.

### 3.3 Tier B: notes (spec S5) written by a cheap LLM, validated by a decision model

Write path, background, after the reply settles, exactly the spec's window rules (section 6.1: only dropped chats, at most 20 messages or 3000 tokens per window, at most one window per settled reply, a send aborts a pass, backfill only by a button that first shows the number of calls):

1. Draft: the `memory` sub-model route (or a notes-specific slot, Q5) writes up to 8 facts with cited sources and subjects (spec 6.2).
2. Rule validation as in spec 6.3.
3. **New: decision-model validation.** One `choice` yes/no per note: "is this stated by its cited sources?", and optionally a duplicate check against the 10 nearest existing notes. Notes that fail are dropped. This is rank 5 of the #993 findings, and it is the first place a decision model is used for a gap the spec records (M3: attribution to the wrong speaker, duplicates).
4. Commit, `ltmData` v1, as spec 6.4 and 3.2.

Read path: notes ranked among themselves and injected as a separate block with source turns (spec 6.5). In deep mode the judge may also score the active notes against the query (same call shape), which replaces the lexical note ranking. **Notes are never search keys for messages** (spec 6.5, M3: using notes as search keys lowered retrieval): deep mode keeps that rule, and any "tag as candidate source" idea (tier C) must be tested as an ablation against it.

### 3.4 Tier C (research only): unit tags and supersession

- **Tags.** Closed-choice calls in the plugin's style, but only over candidates the app can produce reliably: speaker names (the message's own `name` field and persona/char names), note subjects, and optionally rule-extracted capitalised or quoted tokens. Used as an extra candidate source (the cast of the current scene) and as judge context, never as a search key replacing text matching. Language limit: rule-built candidate lists are the plugin's weak point for non-Korean text; this fork has no non-Korean rule set, so tier C should use the speaker/persona/note-subject candidates only (script-neutral) unless measurement shows more is needed.
- **Supersession ("newer replaces older").** Pairwise yes/no by a decision model for each new unit against its nearest 3 older units (the plugin's shape), stored as a link. Spec non-goals today say supersession "failed in M3 and belongs to stage S6"; a decision-model validator is a new attempt at that gap, gated "must beat S5 on the eval" (spec S6 row). **Not a v1 item.**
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

All formulas; model prices other than the Decisions models' listed $0.042 per 1M input tokens are UNVERIFIED illustrations. A "turn" is one user plus one assistant message.

**Read path (tier A, per send).** MEASURED: reported cost about $0.00014-0.00015 (Decision-1.1) and $0.00018 (Jev) per finished 30-candidate call, which at $0.042/M is about 3.3-4.3 k input tokens (the criteria list is repeated per question). 60 candidates in two calls: about $0.0003-0.00036 (computed). Per 1000 sends: **$0.14-0.18 (30) / $0.28-0.36 (60)**, excluding timed-out calls and the K context messages (a few hundred tokens each call).
**Possible offset (computed, UNVERIFIED prices):** `filter` mode cut injected tokens 55-98% in #986 (synthetic). At an illustrative main-model price of $1-3 per 1M input tokens, 2000 fewer injected tokens save $0.002-0.006 per send, which is larger than the judge's cost. This is an argument to measure `filter`, not a result.

**Write path (per 1000 turns = 2000 messages; assume 150-400 tokens per message, so 0.3-0.8 M tokens).**
- Notes pass: windows are capped at 20 messages or 3000 tokens, so at least 100 and about 100-270 calls; input about 0.3-0.8 M tokens plus about 500 tokens prompt and existing notes per call; output at most 8 facts, about 40 tokens each, so about 0.03-0.09 M. At an illustrative $0.10-0.50 per 1M input and $0.40-1.50 per 1M output: **about $0.04-0.5**.
- Decision validation (tier B step 3): about one call per window, about 1-2 k tokens each, so 0.1-0.5 M tokens at $0.042/M: **about $0.005-0.02**.
- Tags (tier C): 2000 pieces at 6 per call is about 333 calls of about 1.5 k tokens, 0.5 M tokens at $0.042/M: **about $0.02**.

**Totals per 1000 turns (computed from the above):** A about $0.14-0.36; A+B about $0.2-0.9; A+B+C about $0.2-0.9 plus tags. For comparison (UNVERIFIED estimates): HypaV3 about 333 summary calls and 0.8 M input tokens at the user's chosen model's price (about $0.08-0.4 at $0.10-0.50/M); Supa about 440 calls and 0.63 M tokens; the plugin 4.5 k blocking and 3-6 k background classifier calls, 9-18 M input tokens, which at $0.042/M would be $0.4-0.8 if priced like these models (its own price field is unverified).
**Spend guard.** The app has a usage ledger tag (`usagePurpose`, `request.ts`); deep mode should count against a user cap (daily USD, PROPOSED) and stop calling when it is reached, as `SpendGuard` does in the harness.

### 3.7 Latency budget

- **Send path today:** lexical ranking is sub-millisecond to a few ms (MEASURED, best case); hybrid adds the query embedding (spec 9: MiniLM about 90 ms, bge-m3 about 1.2 s; 1500 ms limit).
- **Judge (MEASURED, 30 questions, PC):** Jev p50 about 400 ms, p95 510-570 ms; Decision-1.1 p50 730-760, p95 about 810 ms and 5 of 18 calls hit the 800 ms limit. 60 candidates in two parallel calls: not measured. Phone network: not measured.
- **PROPOSED budget:** deep hard timeout 1000 ms (user adjustable, warning above 2000), `AbortSignal` on expiry; target added p95 at most 700 ms for a Jev-class model on a PC, at most 1500 ms in the worst serial case (embed up to 1500 ms **plus** judge up to 1000 ms is 2.5 s, which is why the embed step should be skipped when the dense path is paused, and why a "parallel start" is worth testing: start the judge on the lexical top N1 at the same time as the embedding, and add dense candidates in a second small call only if time allows; that needs a seam check in `shadow.ts`, UNVERIFIED).
- **Alternative if the maintainer will not block the send** (Q7): judge the *previous* turn's candidates in the background and apply them to this send. This is weaker (the query changes every turn) and is not recommended as a first step; it is recorded so the choice is visible.
- **Write path:** 0 ms on the send path, as spec section 9.

### 3.8 Failure behaviour

| Failure | Behaviour |
|---|---|
| No key, endpoint blocked, DNS fail | ChroMemory order, trace says why, pause starts |
| Timeout, HTTP 5xx, 429 | same; 429 backs off longer; never retried inside the send |
| Garbage or short answer (fewer scores than candidates) | scored ones used, the rest in base order; if none valid, fallback |
| Model refuses a question | that candidate unscored |
| Stop pressed | `AbortSignal` cancels in-flight judge and write-pass requests; a cancelled write pass commits nothing (spec 6.4) |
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
| 5.2 query | newest message | newest plus K messages for the judge's state (and possibly for dense) | amend 5.2 only if M0 shows a multi-message query helps the base too; it would be a free improvement for default mode |
| 5.6 packing | greedy fill to budget | `filter` makes the block smaller than the budget | amend: a pack may end under budget when the judge drops below-threshold lines; freed room returns to history by make-room |
| 5.8 trace | no network field | judge outcome, passages sent, scores, ms, cost, pause state | add; no text in the trace |
| 6 notes (S5) | rule validation only, `memory` route | add decision validator, optional notes slot | amend 6.2/6.3 as optional steps; S5 stays valid without them |
| 8 provider requirements | embeddings and `memory` route | a Decisions client (endpoint, key slot, model id) | add; the app has one global OpenRouter model id and no per-slot decision model (#993 fact 1) |
| 9 budgets | note pass 0 ms | add rows: judge p50/p95, timeout rate, $/1000 sends | add as [E] targets set from M1 |
| 10 stages | S0-S7 | new stage "S8 deep" with sub-stages A, B, C | add; depends on S1, S3 (hybrid base) and, for B, S5 |
| 12 open questions | | the Q1-Q9 below | add |

## 5. Design notes the traces forced

### 5.1 Candidate generation is the bottleneck a judge cannot fix
Paraphrase recall under the default lexical engine is R@30 0.043 (MEASURED), so a judge on the lexical base cannot help paraphrase; the hybrid base gives 0.313 and dense alone 0.443, and the judge is bounded by candidate recall. Deep mode therefore needs the hybrid retrieval (an embedding provider) for paraphrase, or a union generator that does not suffer RRF's noise. This must be measured before more is built (M0).

### 5.2 Query quality
The newest message alone is the query for lexical and dense (`shadow.ts:503-510`). HypaV2 and V3 query with the last 3 messages; the plugin with the user text, the previous reply and newly activated lore. A longer query may help both default and deep modes (UNVERIFIED), and it is free to test offline.

### 5.3 Judge scale and threshold
Decision models answer a continuous 0..3; the 1.5 threshold is the harness's own choice and was never tuned. The judge's value is mostly in P@1/P@5 and in token savings, not coverage.

### 5.4 Why a mode and not a new `MemoryEngine`
Per the HypaV3 trace, a new `MemoryEngine` member needs: the union type (`memoryEngine.ts:4`), a branch in `memoryEngineOf`, a `setMemoryEngine` case clearing the five legacy flags, a decision on `memoryTakesChatsOf`, a new `Database` field plus `rtb/settingsFields.ts`, and the three UI label sites (`DefaultChatScreen.svelte:1193`, `PlusSheet.svelte:312`, `ThisChatSheet.svelte:345`) which would show the V3 modal for an unknown engine. A setting inside ChroMemory touches none of these, inherits ChroMemory's running condition (flag plus per-chat memory switch), and keeps `.bin` stripping in one place.

### 5.5 Pitfalls found in the existing engines to avoid
No abort signal (Stop pays and discards); whole-summary drop on any edit (HypaV3) or silent keep on edit (V3 same id); re-summarisation compounding (Supa); random bucket destroying prompt-cache stability (V3); a 20-second timeout (plugin) on a send path; secrets and explicit-content extraction by default; keys in the save file; rules tuned to one language.

## 6. Acceptance plan and what to measure first

### 6.1 Reuse
`Agents/Tools/chromem-bench` (`engine.ts`, `score.ts`, `metrics.mjs`, `judge.mjs` request builder, timeout, `applyScores`, `SpendGuard`, `judge-run.mjs --live --spend-ok --max-requests N --model <id>`) and the S0/M4 corpora and cluster-bootstrap statistics of `Agents/Tools/ltm-eval/s0/` for notes. New work needed: a union candidate generator, a candidate-count flag, a context-messages flag, new corpus kinds, and per-language and per-length rows.

### 6.2 Corpus plan (synthetic only; no real chat text)
The #985 corpus is small-vocabulary, hand-built and easy: use it as a regression floor, not as the evidence. Extend or add:
- **Languages:** English and Korean (existing), plus Japanese, Spanish and Chinese (the emotion study showed the decision models at 0.857-0.929 across seven languages, so a recall judge is not obviously weaker in them), and **code-mixed** Korean/English chat. Report per language, never pooled.
- **Mixed length:** the spec's two profiles (short-reply: median 220 characters, p90 900; long-reply: median 1000, p90 3000, max 8000) in the same chat, so units split (`UNIT_CHARS` 1200), and chat sizes 600, 2000, 5000 messages.
- **Roleplay realism the current set lacks:** recurring cast names in nearly every message (so the actor is *not* a rare term and lexical gets weak), pronoun and ellipsis queries ("what did she say about it?"), short replies as queries, updates and contradictions (state changes; the M4 update cases), time references, OOC lines, long descriptive narration with one fact buried inside, and facts stated by one character about another (the M3 attribution error).
- **Negative controls:** turns that need no memory. The judge should return low scores; measure false-inject rate and token saving. `filter` is only acceptable if this does not cost recall on positives beyond the agreed loss.
- **Robustness:** candidate text that contains instruction-like strings (the judge's `state` is untrusted text); a candidate set with near-duplicates; very long candidates.
- **Generation:** build planted-fact chats with a cheap LLM from templates (gold is known by construction because the fact and the query are planted by the generator, not discovered afterwards), about 6 chats per language at 1500-2000 messages; paid, bounded, approved through lane A. Real-chat evidence is limited to aggregate analyzer output the maintainer chooses to share (the P0 analyzer pattern); no real text enters the repo.
- **End-to-end leg (later):** feed the injected block to a main model and grade answer correctness on the planted fact. Expensive, so only for the finalists.

### 6.3 Metrics and proposed gates (the maintainer sets the final ones)
Per language and kind, with cluster-bootstrap intervals (chat as the cluster; `ltm-eval/s0/stats.mjs` has it): P@1, P@5, R@10, nDCG@10 (add), `packRecall`, injected tokens, false-inject rate on negatives, judge latency p50/p95, timeout rate, $ per 1000 sends. Suggested starting gates, consistent with #986's: hybrid base P@5 up at least 0.15 with a lower interval bound above 0, in every language row; no language row below baseline; `rerank` packed-recall change within 3 points; timeout rate at most 5% at the chosen limit; p95 added latency at most the budget in 3.7; fallback identity 100% (asserted per query); total cost at most $1 per 1000 turns for A+B. Tier B uses spec 6.6 (current-value accuracy and stale-assertion rate against snippets-only) on one API-class model and the two M3 models.

### 6.4 What to measure first, in order
- **M0 (free, offline, no key):** (a) oracle ceiling: with a perfect judge, R@K and packed recall for K = 30, 60, 100 under lexical, hybrid, **union** and dense candidate sets; (b) the same with the query built from the last 1, 2 and 3 messages; (c) "oracle filter" token savings. Decides whether a judge has headroom, whether the union generator is needed, and whether a longer query is a free win. Uses only `chromem-bench` and the synthetic embedder (its caveats apply).
- **M1 (paid, about $0.3 total at the measured per-call cost, estimate; through lane A):** the #993 plan: all 432 queries, hybrid and lexical bases, Jev then Decision-1.1 with a raised timeout so latency is not censored, 30 candidates; then a 60-candidate variant (does a 60-question request work, and what does it cost and take?); a `filter` threshold sweep (1.0, 1.5, 2.0); Korean rows separately.
- **M2 (paid, small):** the extended corpus (languages, lengths, negatives, injection strings), judge on the finalists.
- **M3 (paid, small):** tier B notes pass plus decision validator on the M4 update cases, against rule-only validation, then the stale-assertion rate.
- **M4 (device):** phone round-trip latency of the judge over mobile data and Wi-Fi from a Note 9 (note: the maintainer owns device rulings, lane A routes them); embed-plus-judge serial and parallel-start variants.
- **Stop rules:** if M0 shows the oracle ceiling is within 0.05 of the baseline on hybrid, stop (there is no headroom). If M1's P@5 gain interval includes 0 on the hybrid base, stop tier A and do not build B or C for accuracy reasons.

## 7. Not verified or not done

- No model was run by this session. All model numbers are #986/#990's: synthetic, one PC, n = 9 queries per engine in the live leg.
- Real chat text; Korean in depth for the judge (first chat only); phone latency; vendor retention terms; the alpha Decisions API's stability, rate limits and question limits above 30; 60-question requests.
- Upstream source was not read: "upstream behaviour" here is the fork's copy. Whether upstream import tolerates fork additions (`createdAt` on HypaV3 summaries, a new `ltmSettings` key) was not traced.
- `.bin` and `.rtb` writers for chat fields were not read end to end (the HypaV3 trace found no export-side stripping of `hypaV3Data` in `src/ts`; it is therefore believed to travel unchanged in `.bin`).
- `requestChatData` cancel and `max_tokens` behaviour, reroll's effect on `chatId` and on alternates, `effectiveMemory`, `chroPreWrap`, the actual size of repeated-summary loss (could be measured with a stub summariser on a synthetic chat), the plugin's non-Korean behaviour and its full network-destination list.
- Price of any cheap LLM used for notes; every note-pass dollar figure is a formula with illustrative prices.
- Whether the judge can start in parallel with the embedding (a seam check in `shadow.ts` not done).
- Plugin report was a source read of the protected file by a subagent; I did not independently re-read it (MC-027 allows reading, bans quoting and shipping).

## 8. Questions for the maintainer (through lane A), each with a recommendation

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

## 9. Top three findings (for lane A)

1. **A judge cannot move recall, only order.** Baseline hybrid R@30 is 0.93 on partial, 0.80 on direct and only 0.31 on paraphrase (lexical 0.04), so deep mode needs a better candidate generator first (union of lexical and dense instead of RRF-fused top 30, plus a multi-message query), measurable offline for free before any paid leg (M0).
2. **Build deep mode as a setting inside ChroMemory, tier by tier, not as a new engine.** Tier A (read-path judge, no stored data, exact fallback) costs about $0.14-0.36 per 1000 sends and 400-800 ms on a good connection; notes (tier B) reuse spec S5 with a decision-model validator; tags, supersession and a ledger are research only. A new `MemoryEngine` touches six coupling points that a setting avoids.
3. **The legacy engines teach three things to avoid:** no abort signal (Stop pays and discards work), edit/reroll handling that either keeps stale text or drops whole summaries, and a blocking multi-call fan-out per send (the plugin: 4-5 calls and a 20 s timeout). Keying derived data by `rawHash`, passing an `AbortSignal`, a hard timeout with a pause after failures and exact fallback avoid all three; amendments to goal 8, the reranking non-goal, section 4, 5.6, 5.8, 8, 9 and 10 are listed in section 4.
