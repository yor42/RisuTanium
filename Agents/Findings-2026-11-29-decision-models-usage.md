# Where else could decision models help? (#993, research only)

Written 2026-11-29 by the #993 research session. No application code, setting or persisted format changed; no network call was made by this session and no paid leg was run. Source traced on `origin/main` at `871a577e9` (worktree `RisuAI-993`, clean). Existing evidence read: `Agents/Findings-2026-11-29-chromem-baseline.md`, `-chromem-judge-spike.md`, `-chromem-judge-live.md` (#986/#989/#994), `-emotion-classifier-eval.md`, and the emotion decision-leg findings of PR #990 (open when this was written, read from its branch `claude/976-decision-findings`), plus `docs/design/chromemory-spec.md`. The community plugin `jevarchive-2.0.0.js` was read and is described in my own words only (MC-027).

Labels: **TRACED** = read in source on origin/main; **MEASURED** = a number from one of the findings above (synthetic data, best-case PC, not a phone); **UNVERIFIED** = anything else. Prices are OpenRouter's listed $0.042 per 1M input tokens for both models, as recorded in the #990 findings; they were not re-checked.

## 1. Answer in short

- The app has **very few** places that ask a model for a label, score or choice today. Only one is a classification with a full model: the emotion-image call. Most other model calls are generative (summaries, translation, image prompts, suggestions, trigger/Lua/plugin passthroughs) and a decision model does not replace them.
- Several of the strongest candidates are places where the app makes **no model call at all** today and uses rules or randomness (group speaker order, ChroMemory ranking, lore recall, preset choice in Utility mode). A decision call there adds a feature rather than replacing a full-model call, so its benefit is quality, not cost.
- There is **no utility-mode auto classifier** on origin/main (TRACED: the preset is picked by hand, `UtilityScreen.svelte` `SelectInput` bound to `utilitySelection.presetId`, and `sendUtility(presetId, text)` in `utilityConversation.svelte.ts` runs that preset). I read the request as "classify the Utility message and pick the preset automatically" (candidate 4). If the maintainer meant something else, say so.
- **Top three** (ranked below): (1) a ChroMemory chat-recall judge, (2) a group-chat next-speaker choice, (3) a lore-recall judge. The emotion label is the already-ticketed reference case, row 0.
- The best evidence is for (1): n = 9 queries per engine per model, so a first look. Everything else is design only.

## 2. Facts that apply to every candidate

1. **Transport.** A decision call is `POST /api/alpha/decisions` (state plus questions), not chat completions. The app has one global OpenRouter model id (`db.openrouterRequestModel`, `openAI/requests.ts`), so no per-slot decision model exists (TRACED, also stated in the emotion findings). Any adoption needs a new decisions client with its own endpoint, key slot and model setting, plus the usage ledger tag (`usagePurpose`, `request.ts`). The Decisions API is marked `alpha`; availability, price and quotas are UNVERIFIED.
2. **Privacy.** Every candidate sends chat text to a third party (OpenRouter, then the model vendor). Retention terms of OpenRouter, Microsoft and TypeSafe were not checked (UNVERIFIED). The app already sends chat to whatever model the user chose, so the new exposure is a second vendor and a second key, plus text that today stays local (rows 1, 2, 3, 5, 6 have no model call today).
3. **Failure behaviour that all candidates need** (the judge spike measured it, offline, for the ChroMemory shape): hard timeout, fail open to today's behaviour, and a pause after a failure so a dead endpoint does not cost the full timeout on every send. MEASURED: a reply after the timeout cost 808 / 812 ms (p50 / p95) against an 800 ms limit and then fell back with zero change in order; a blocked host (`*.invalid`) fell back in about 1 ms. Not measured: failure pausing, rate limits, a phone's network.
4. **Settings and compatibility.** A new setting is a fork-only persisted field. By MC-350 a later Android build must read earlier saves in place; by MC-774 fork-only data with no upstream equivalent stays in store2 and `.rtb` and is named in the `.bin` export warning. An unknown value of an existing upstream enum is a different case: for `emotionProcesser` upstream treats any value other than `'embedding'` as `'submodel'` (stated in the emotion findings, read from `upstream/main`). For a new field on `groupChat`, `character` or `ltmSettings` the upstream-import behaviour was not traced (UNVERIFIED); `readLtmSettings` (`chroMemory/settings.ts`) rebuilds the object from known keys, so a new `ltmSettings` key needs its reader and writer both extended, and what a downgrade does to an unknown key was not traced.
5. **Latency budget.** MEASURED on a best-case PC: Jev about 400 ms p50 / 510-570 ms p95 for 30 questions, Decision-1.1 730-810 ms (5 of 18 calls hit the 800 ms limit); emotion single-question calls 360 ms (Jev) and 610-626 ms (Decision-1.1). A phone adds an unmeasured network cost. Anything on the send path pays this before the first token.

## 3. Ranked candidates

Ranking weighs, in order: evidence in hand, size of the quality gap today, how little new product surface it needs, and privacy exposure. Rank is advice; the maintainer chooses.

### Row 0 (reference, not re-ranked): emotion image label, already studied under #976

- **Today (TRACED).** `sendChatRecursion` in `src/ts/process/index.svelte.ts`, the `viewScreen === 'emotion'` block (about lines 3707-3880): `emotionProcesser === 'embedding'` embeds `emotion:<label>` and the reply with `HypaProcesser`, minus a recency penalty; otherwise one `requestChatData(..., 'emotion')` call with a label list, a one-shot example, `maxTokens: 30`, `tools: []` and an enum schema (`emotionClassifierSchema`), then `parseEmotionAnswer`.
- **Measured (#990 findings, 190 synthetic items).** Both decision models 0.918 on a 7-label set (clean 1.0, shift 0.837), 1.0 on 6 custom labels, 0.964 on 28 labels; p50 363 ms (Jev) and 610-626 ms (Decision-1.1); $0.0000078-0.000044 per turn, so under $0.05 per 1000 turns. No number for the current paths exists, so no comparison. The choice (#976 Stage 2, a new `emotionProcesser` value) is the maintainer's.

### Rank 1: ChroMemory chat-recall judge (rerank or filter over the top 30)

- **Today (TRACED).** No model call. The send path is `runChroMemorySafely` / `runChroMemoryCore` in `chroMemory/shadow.ts`: lexical BM25 over rare terms (`chatIndex.ts`, `lexical.ts`); when `ltmSettings.retrieval === 'hybrid'`, `fuseWithDense` embeds the newest message (`QUERY_TIMEOUT_MS = 1500`, `dense.ts`) and fuses by RRF; `packForRoom` fills the 2400-token budget. Spec section 1 goal 8 forbids an LLM on the default send path and a non-goal lists LLM reranking, so a judge needs a spec amendment and an opt-in setting.
- **Would replace / add.** Reorder (rerank) or drop (filter) the top 30 candidates by a 0..3 `score` per candidate. It adds a call; it replaces no model call.
- **Benefit (MEASURED, n = 9 per engine, so no confidence interval).** Hybrid base: P@1 +0.22 (Decision-1.1) and +0.44 (Jev), P@5 +0.07 and +0.11. Lexical base, Jev: P@1 +0.11, P@5 +0.11. R@30 cannot move by construction. The baseline shows the headroom: partial queries P@1 0.33, R@30 0.93; paraphrase gold is rarely in the top 30 under the lexical order (R@30 0.04), so a judge does not fix paraphrase on the keyword path. `filter` cut injected tokens 55-98% but lowered packed recall 4-13 points at an untuned threshold of 1.5.
- **Cost.** About $0.00014-0.00018 per call (reported `usage.cost`), so roughly $0.14-0.18 per 1000 sends (computed; excludes timed-out calls and any extra chat). Latency is the real price: Jev about 400 ms p50, Decision-1.1 too slow at the 800 ms limit.
- **Privacy.** Sends the newest message and 30 candidate passages of up to 500 characters each, every send, for chat text that stays on the device today. A real send would likely add recent chat (not measured).
- **Fallback.** Exact: any failure keeps the baseline order (asserted identical in the offline legs). Needs a failure pause.
- **Format / settings / upstream.** A new fork-only `ltmSettings` key (mode, model, threshold, timeout, key slot); no stored memory changes. ChroMemory data is not readable by upstream anyway (MC-774); the new key follows the `.bin`/`.rtb` handling of `ltmSettings` (not traced).
- **Harness (reuse).** `Agents/Tools/chromem-bench/judge-run.mjs --live --spend-ok --max-requests N --model <id>`.
- **Measure first.** Run all 432 queries (3 chats x 2 languages x 72) on the hybrid and lexical bases with Jev, then Decision-1.1 with a raised timeout so the latency is not censored: about 864 requests per model, roughly $0.14 each by the per-call figure above (estimate; the maintainer approves any paid leg through lane A). Then read: P@1 and P@5 deltas with intervals, the Korean rows separately, a threshold sweep for `filter` (1.0, 1.5, 2.0), and p95 latency against a stated limit. Synthetic embeddings and a synthetic corpus remain the caveat; a real-chat check needs a corpus the maintainer supplies.

### Rank 2: group-chat next-speaker choice

- **Today (TRACED).** No model call. `groupOrder` in `src/ts/process/group.ts` orders speakers: members whose name words appear in the last message first, then each remaining active member joins when `talkness >= Math.random()`, and an empty order picks one at random; the caller (`index.svelte.ts`, the group branch around lines 1306-1320, `orderByOrder` skips it) filters out the previous speaker and walks the order, one reply per member. `characterTalks` and `characterActive` are the per-member sliders.
- **Would replace / add.** A `score` (0..3, "speaks next") or `choice` over the active members, from the last few messages, replacing the name-match plus dice roll. It could also decide how many members reply, which changes behaviour, so the first version is order only with the existing slider as a floor.
- **Benefit (UNVERIFIED).** Replies from the member the scene addresses by role, pronoun or reply chain rather than by name or luck. Whether users want less randomness is a product question (the slider is a deliberate "chattiness" control), so it must be an opt-in mode.
- **Cost (estimate, UNVERIFIED).** Four members and about 600 characters of context is a few hundred input tokens, which at $0.042 per 1M is about $0.00001-0.00003 per send, plus about 400-600 ms before the first member's reply starts.
- **Privacy.** Last messages and member names (character names, which may be personal) leave the device; no model call carries them today.
- **Fallback.** Today's `groupOrder`, unchanged. A timeout costs the limit once, then pause.
- **Format / settings / upstream.** A new fork-only field on `groupChat` (or a global setting). Group data crosses `.bin` as upstream groups; an unknown field's handling by upstream import and by this fork's export translation was not traced (UNVERIFIED).
- **Harness (new, modelled on emotion-eval).** `Agents/Tools/emotion-eval/lib.mjs` already has the decision `choice` call, spend guard and report format; a new dataset of synthetic scenes (2-5 members, names in several scripts) with a gold speaker where the scene fixes one. Baselines: the real `groupOrder` imported under a vitest harness config as chromem-bench imports `src` (shuffle and `Math.random` seeded for the run), and a name-mention rule. Metrics: top-1 against gold on scenes with explicit address (where the baseline should already work, a sanity floor) and on implicit-address scenes (the case that matters), latency, cost per send.
- **Measure first.** The implicit-address accuracy of `groupOrder` itself, free and offline, to show whether a gap exists, before any paid call. The gold is the main risk: "who should speak" is partly a taste judgement, so only score scenes with a defensible gold.

### Rank 3: ChroMemory lore-recall judge

- **Today (TRACED).** No model call. `createLoreRecallStep` / `scoreLoreCandidates` (`chroMemory/loreRecall.ts`) rank lore entries the keyword scan missed with BM25 only (`rank: { lexical, dense: null, fused: null }`), inside the unused lore budget (`loreRecallCap`), and exclude entries with author-intent decorators (`EXCLUDED_DECORATORS`). The scan owns the budget and the miss rule.
- **Would replace / add.** A 0..3 `score` of each missed candidate against the recent scene, to place a candidate or not. Only the order of candidates changes; the exclusion rules and the budget stay.
- **Benefit (UNVERIFIED for a judge).** Lexical recall cannot match a lore entry whose keys miss but whose subject is in the scene. The existing S4 harness measures lexical usefulness; no judge number exists. Lore entries are longer and more varied than 500-character chat units, so the judge-spike numbers do not transfer.
- **Cost / privacy.** Per-send call like rank 1; sends entry text (author-written lore, which can be a card author's private or paid content) and the scene. This is the sharpest privacy difference from rank 1: lore text belongs to a card, not only to the user (UNVERIFIED how the maintainer weighs it).
- **Fallback, format, upstream.** As rank 1 (shares the `ltmSettings` key); lore entries and cards untouched (spec non-goal: no new fields on lore entries).
- **Harness (reuse).** `Agents/Tools/ltm-eval/s4/lore.harness.ts` calls the shipped `loreIndex.ts` and `loreRecall.ts`; chromem-bench's `judge.mjs` supplies the request builder, timeout and `applyScores`. Combine: feed the S4 candidates through `judge.mjs`.
- **Measure first.** Whether the S4 corpus has misses a judge could win: the share of gold entries inside the lexical top 30 (the same headroom test as the baseline's R@30).

### Rank 4: Utility mode, automatic preset choice

- **Today (TRACED).** No classifier. The user picks a task preset in `UtilityScreen.svelte`; `sendUtility` copies the preset (`instructions`, pinned `model`, `temperature`, `maxTokens`) and sends one `requestChatDataMain(..., 'model')` call. `TaskPreset` is documented as an open object whose unknown keys survive load, save and import (`taskPreset.ts`).
- **Would add.** An "Auto" entry: one `choice` question over the saved presets (name plus the first line of the instructions) for the user's message, then the existing `sendUtility` path with the chosen preset. Workspace skills (`instructionSources.ts` lists each skill's name and description into the prompt) could be filtered the same way by a `score`, which would shrink the prompt when a workspace has many skills (UNVERIFIED benefit; the skill index is small today).
- **Benefit (UNVERIFIED).** Saves one manual selection per message. A wrong route runs the wrong preset's model and instructions, so the failure is visible and costly for a pinned expensive model; a confidence threshold with fallback to "ask the user" is needed (the Decisions API returns `probabilities` and `confidence` per the #990 harness notes, shape read from the harness README, not re-verified).
- **Privacy.** The user's Utility text, which may be workspace-related, goes to a second vendor even when the chosen preset is a local model. Presets that pin a local model would defeat their own privacy choice (UNVERIFIED how users use this).
- **Fallback.** No auto-route: the preset stays on the last manual selection. Settings: an "Auto" sentinel in `utilitySelection.presetId` is UI state; whether that selection persists was not traced.
- **Harness.** emotion-eval's `choice` call with presets as labels; a synthetic task set (rewrite, summarise, translate, explain code...) with gold preset; metric: top-1 and confident-wrong rate. Measure first: how many presets users actually have (unknown; the maintainer's own count is the cheapest datum).

### Rank 5: ChroMemory notes (stage S5, not on origin/main), as a validator

- **Today.** The spec describes a notes pass over dropped chats through the existing `memory` sub-model route and rule-based validation (section 6.3: sources inside the window, length, script match, subjects in sources, normalised-text dedup). No notes code or call site exists in `src` (TRACED by grep: no `requestChatData` call under `chromem`/`chroMemory`).
- **Would add.** A decision call as a second validator: `choice` yes/no per drafted note against its cited sources ("is this fact stated by the source?"), and duplicate/contradiction scoring against the existing notes. The spec records that supersession marking failed in M3 and moved to S6, so a decision model is a candidate for that gap, not a settled fix.
- **Benefit / cost / privacy.** UNVERIFIED; notes are written after a reply and are not latency-critical, which makes this the best fit for a slow, cheap model. The same chat text already goes to the memory sub-model, so the added exposure is the second vendor.
- **Harness.** The M3/M4 corpora of the spec stage are the natural source; no harness exists here yet. **Not before S5 exists.**

### Rank 6: HypaV3 similar-memory rerank

- **Today (TRACED).** `hypav3.ts` selects summaries by recency, similarity and random buckets (`recentMemoryRatio`, `similarMemoryRatio`) using `HypaProcesserEx.similaritySearchScoredBatch` (embeddings). Its summaries come from `summarizeForSubject`, a generative call (not a decision candidate).
- **Would add.** A judge over the similar-bucket candidates, like rank 1. Low rank because HypaV3 is an upstream engine whose preset settings travel with upstream data: a new setting there is an upstream-compatibility question, and ChroMemory is the fork's own memory engine where the same idea is cheaper to adopt. UNVERIFIED benefit; no HypaV3 retrieval benchmark exists.

### Rank 7: card and script surfaces (a decision primitive for authors)

- **Today (TRACED).** Card authors who need a classification already call a full model: trigger effects `runLLM`/`runAxLLM` and `v2RunLLM` (`triggers.ts`), Lua `LLMMain`, `simpleLLM` and `axLLMMain` (`scriptings.ts`), the plugin API `runLLMModel` (`apiV3/v3.svelte.ts`), and the MCP tool `runLLM` (`mcp/aiaccess.ts`). Similarity-based pickers use embeddings (`checkSimilarity`, `v2CheckSimilarity`).
- **Would add.** A decision effect or Lua function (`choice` over author-given options, returns the choice and confidence). This needs a trigger-effect schema, which is card data: upstream does not know a new effect type, so it is an upstream-compatibility decision, not a settings one. A community plugin already does this kind of thing client-side (see section 5), so the platform case is weak unless the v3 plugin API cannot reach an external endpoint (UNVERIFIED).

### Rank 8: dynamic-asset fuzzy match, not recommended

- **Today (TRACED).** `scripts.ts`: with `dynamicAssets` on, an asset tag whose name is not exact is matched with `HypaProcesser.similaritySearch` and cached per name. It runs inside the display/parse pass. A hosted call on a render path would add network latency to rendering, and the match is a cached lookup over a short name list, which the embedding handles. No decision call is proposed.

## 4. Call sites examined and excluded (not classification)

All TRACED by listing every non-test `requestChatData`/`requestChatDataMain` caller in `src` plus the Lua, trigger, plugin and MCP entry points:

| Call site | What it asks | Why a decision model does not fit |
|---|---|---|
| main reply, `index.svelte.ts` (`mainSend`) | the character's reply | generative |
| image-generation prompt `igpPrompt`, `index.svelte.ts` | text appended to the reply | generative |
| summaries: `supaMemory.ts`, `hypav2.ts`, `hypav3.ts` `summarizeForSubject` | a summary of chat | generative; also sent to the `memory` slot |
| `translator.ts` `translateLLM` | translated text | generative; no language-detection call exists (grep for detect/franc found none) |
| `stableDiff.ts` | an image prompt from the chat | generative |
| `suggestionRequest.ts`, `subtitleRequest.ts` | suggestion lines, subtitle audio/translation | generative |
| `IrisModal.svelte`, `PlaygroundImageTrans.svelte`, `PlaygroundEmbedding.svelte` | chat, image translation, embedding playground | interactive or generative |
| `utilityConversation.svelte.ts` `sendUtility` | the preset's answer | generative (rank 4 would add a call before it) |
| prompt-injection or safety checks | none exists; `workspace/textGuard.ts` only refuses binary, NUL and malformed text | nothing to replace; a decision model as an injection guard is unproven and would send workspace text out (not proposed) |
| tag extraction, lore activation by model | none; lore activation is keyword scan plus ChroMemory lexical recall | covered by rank 3 |
| group-chat speaker choice by model | none; rule plus dice | covered by rank 2 |

## 5. What the community plugin does (own words, MC-027)

`jevarchive-2.0.0.js` is a long-term-memory plugin for RisuAI that calls the Jev model (TypeSafe, directly or through OpenRouter) as a question-answering classifier, never as a writer. The plugin's own header says the original chat text is kept as is and labelled afterwards. In my reading it uses the model in four ways: (a) tagging each stored fragment after a reply with who was involved, with whom, to whom, about what, how, why and who must not know, answered by picking from options; (b) naming which characters are present this turn; (c) scoring recall candidates 0 to 3 and keeping those at or above a threshold of 1.5, with candidates found by embeddings and keywords first, then adding neighbouring fragments in date order; (d) optional "director hints" from the same call as recall (tempo, a promise to bring back, who moves first, mood). It also tracks relationships, promises and secrets from the same kind of calls. Operationally it splits a call when the option or token count is over a configured cap, runs tagging in the background after the send, defaults to a 20-second timeout and configures parallelism. Two points follow for this fork: the 1.5 threshold on a 0..3 scale is the same one the #986 harness chose on its own (so the harness number is not independent evidence for it), and a 20-second timeout would be unacceptable on a send path, while the plugin's background tagging is the pattern that makes slow calls tolerable (relevant to rank 5, not to ranks 1-3). What the plugin's output quality is was not measured by this session.

## 6. What to measure first (in order)

1. **Free and offline:** the `groupOrder` implicit-address accuracy on a synthetic scene set (rank 2), and the share of S4 lore gold inside the lexical top 30 (rank 3). Both answer whether a gap exists before any spend.
2. **One paid leg, maintainer-approved through lane A:** rank 1 over all 432 bench queries with Jev (and Decision-1.1 with a raised timeout), about $0.14 per model at the measured per-call cost (estimate; use the harness's own `--max-requests` cap). This turns the n = 9 look into numbers with intervals, with Korean and the `filter` threshold sweep.
3. **Only if (1) shows a gap:** the new group scene harness against the decision leg (about 100 scenes, well under $0.01 by the same arithmetic).
4. **A decision for the maintainer, not a measurement:** whether any ranking or lore text may leave the device on every send (ranks 1-3), given the spec's no-LLM-on-the-send-path goal. If the answer is no, ranks 4 and 5 (user-initiated or background) are the candidates that survive.

## 7. Not verified or not done

- No decision model was run by this session. All model numbers are the earlier sessions' (synthetic, one PC, small n).
- Real chat text, Korean in depth for the judge (first chat only), phone latency, vendor retention and privacy terms, the alpha API's stability, rate limits, failure pausing, per-request question limits above 30.
- Whether upstream import tolerates a new `groupChat` or `ltmSettings` field, and what a downgrade does to one.
- Whether `utilitySelection` persists and how many presets users hold.
- PR #990's findings were read from its branch, not from main; check that PR is merged before citing the emotion numbers as settled.

Measured follow-up (group-order accuracy, full Jev judge run, filter sweep): `Agents/Findings-2026-11-29-decision-models-measured.md`.
