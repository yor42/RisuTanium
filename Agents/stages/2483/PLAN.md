STATUS: PLAN READY

# #2483 Voyage Context 4 + token-budget embedding batches (hand-port of upstream 5d076d986, 49217f05b), revision 2

## Summary
- Hand-port Voyage Context 4 (config table, output_dimension 2048) and 110,000-per-request token-budget batching with a vendored Voyage tokenizer.
- Kept fork differences: currentServiceKey/resolveSecretForProxy keys, worker tokenizer client, `embeddingBatchSize` item limits, MC-2410 V2 role tag, classified model lists.
- Voyage counts use a new `{kind:'voyage'}` engine slot (never evicts the chat tokenizer), one wave per document embed call; a failed load counts that wave by UTF-8 bytes, warns once, retries next wave (Q1 option A, maintainer). Other remote models count bytes (upstream).
- Only document embeds count. Queries are never counted for any model (V1 search goes through `getEmbeds`; V2 query waves keep `chunkArray`), so no search loads the tokenizer.
- Critical contracts: cache keys (new v4 family, v3 unchanged) and the `hypaModel` classification/.bin list. Gate 2: opus-reviewer. No en.ts keys.

## Requirements and scope
In scope (2026-12-22 ruling on #2483 / #2448 Q6; INHERITED FROM BRIEF, no sizing packet): (1) `voyageContext4`: API id `voyage-context-4`, dimension 2048, dtype float, voyageApiKey slot, context path in V1, V2, HypaV3. (2) UPSTREAM_HYPA_MODELS entry, REMOTE row, .bin export. (3) v4 suffix `|voyageContext4|dim:2048`; v3 key bytes unchanged. (4) No LORE_DENSE_FLOORS row for v4. (5) Token-budget batching on V1 remote documents, V2 API documents, provider document groups. (6) Vendored tokenizer (4,757,022 bytes), SOURCE.md, `.gitattributes` line (Q2 yes).
Out of scope: v4 lore floor measurement and an unmeasured-model lore line (scope cuts, follow-up issue by the Orchestrator); unrelated upstream drift in the same files (upstream triage, MC-2341).

## Approach and stages
One PR, three stages, one writer.

Stage A: counting seam and batching
- A1 `tokenizerEngines.ts`: `{kind:'voyage'}` with its own slot `voyageLoad`, assigned synchronously before the first await, reset to null on rejection; fetch `/token/voyage/tokenizer.json`, throw on `!res.ok` before `fromJSON`. `web` slot untouched.
- A2 NEW `tokenizerInstance.ts`: leaf owning the single `tokenizerClient` (moved from tokenizer.ts) and `countVoyageTokens(text)`; imports only tokenizerEngines and tokenizerWorkerClient (keeps tokenizer.ts's graph out of memory modules).
- A3 `tokenizer.ts`: client from the leaf; re-export `countVoyageTokens`.
- A4 `embeddingBatch.ts`: add `MAX_EMBEDDING_TOKENS_PER_REQUEST = 110_000`, `countUtf8Bytes`, `getEmbeddingTokenCounter(model, customName?)` (Voyage for v3, v4 and `custom` named `voyage-*` after trim/lower-case; else bytes), upstream `batchByTokenBudget` verbatim, and the wave helper `countEmbeddingTokens(model, customName, texts): Promise<number[]>`, the only call path:
  - One wave = one call over all texts of one document embed call. Empty wave: `[]`, no tokenizer call.
  - Voyage: count `texts[0]` first. Rejects: one `console.warn` with the error, bytes for every text, no further tokenizer call this wave. Resolves: `Promise.all` over the rest; a later per-text rejection counts that text by bytes, at most one warning per wave.
  - No memo outlives the wave; the next wave retries (A1 slot reset). Never reloads per text. No import of contextualEmbedding (cycle).
- A5 `contextualEmbedding.ts`: upstream shape (`VOYAGE_CONTEXT_MODELS` table, one `VoyageContextProvider`, `isContextModel` by hasOwnProperty, `getOutputOptions()` in document and query bodies, `${displayName} requires a Voyage API Key`), fork's async `getApiKey` kept. `embedDocumentGroups`: `getApiKey` first, then one wave over the flattened group texts, per-group sums, a token-budget break in `batchGroups`. `embedQueries` never counts. Table comment: a suffix identifies the vectors (dimension/dtype change needs a new suffix) and is unique per model, since the HypaV3 chunk key has no model name.
- A6 `hypamemory.ts` V1 `embedDocuments` (document role; V1 search uses `getEmbeds(query)`, untouched): if `runtime === 'remote' && !isContextModel(this.model)`, `batchByTokenBudget(texts, await countEmbeddingTokens(this.model, db.hypaCustomSettings?.model, texts), embeddingBatchSize('remote', isMobile))` inside the existing `withInFlight`; else `chunkArray` unchanged.
- A7 `hypamemoryv2.ts` `getEmbedsUntracked`: `role` is a function-scope const (`saveToMemory ? "document" : "query"`) defined before the chunking step and already read in the API branch's cache write (verified). Chunking: `role === "document" && !this.isLocalModel()` uses `batchByTokenBudget(toEmbed, await countEmbeddingTokens(this.options.model, db.hypaCustomSettings?.model, contents), chunkSize)`; every other case (local, and every query for every model, custom `voyage-*` and context-model queries included) keeps `chunkArray(toEmbed, chunkSize)`. `chunkSize = getOptimalChunkSize()` (fork item limit). Context-model documents take the provider branch. Stated divergence: upstream counts query waves too; the fork does not, since that would load the tokenizer on a search (before the key error) for no gain on short queries.

Stage B: registration
- B1 `embeddingModels.ts`: `'voyageContext4'` after v3 in UPSTREAM_HYPA_MODELS; `voyageContext4: REMOTE`; comment "Voyage context models".
- B2 `OtherBotSettings.svelte`: option "Voyage Context 4" after v3; key block for v3 or v4.
- B3 `loreSettingsGate.ts`: v4 maps to `'voyageApiKey'`. B4 `loreStatus.ts`: `voyageContext4: 'Voyage AI'` (inert without a floor). B5 `loreDense.ts`: no row, optional one-line comment.

Stage C: asset and measurement
- C1: add `public/token/voyage/tokenizer.json -text` to `.gitattributes`; write tokenizer.json and SOURCE.md from `git -C <wt> cat-file blob 49217f05b:<path>` via cmd/Bash `>` (never PowerShell `>`); verify SHA-256 `6d10070482a5f50d2f01cc31629e578a58a103e57f74766c6688c728e790a8c8`, blobs `5ddb6718fb7e1d78f6ea5310d4628df54dccb64f` and `01e5a4b1d4787c17e95a7ae764d238463f4e724c`. SOURCE.md only, glm precedent (Q5). The `-text` line is belt-and-braces: the JSON is one line ending in one LF, so autocrlf would change only that final byte, which alone breaks the SOURCE.md hash.
- C2: measurement (Risks).

## Expected files
Modified: `.gitattributes`; `src/ts/{tokenizerEngines,tokenizer}.ts`; `src/ts/process/memory/{embeddingBatch,contextualEmbedding,hypamemory,hypamemoryv2,embeddingModels}.ts`; `src/lib/Setting/Pages/OtherBotSettings.svelte`; `src/ts/process/memory/chroMemory/{loreSettingsGate,loreStatus,loreDense}.ts`.
New: `src/ts/tokenizerInstance.ts`; `public/token/voyage/{tokenizer.json,SOURCE.md}`; `src/ts/process/memory/{embeddingBatch,contextualEmbedding}.test.ts`. Tests edited: see table. Not touched: locales, database.svelte.ts, backuplocal.ts, rtb, connections.

## Invariants and compatibility
- I1 (MC-2410): v3 keys byte-identical in V1, V2 (`|r1:q`/`|r1:d` when ungrouped) and HypaV3 (`text|voyageContext3[|ctx:h]|chunk-cache-v2|index:N`).
- I2: every v4 key differs from every v3 key: V2 `...|voyageContext4|voyageContext4|dim:2048...`, HypaV3 `text|voyageContext4|dim:2048[|ctx:h]|chunk-cache-v2|index:N`, V1 `text|voyageContext4`, dense `voyageContext4|||`.
- I3: lore keys need no tag (model-prefixed key, vectorPersist dim rewrite, width skip). I4: 2048 < MAX_DIM 8192.
- I5: upstream to fork, a .bin with v4 loads (base: "Unsupported model" at embed time); fork to upstream, v4 is an upstream key, same API id and suffix. Vector caches are fork side-store data (INHERITED). MC-175/MC-223 hold; no MC-774 warning.
- I6: no `/token/voyage/*` fetch at startup or on any search; only a Voyage document wave fetches. I7: the chat `web` slot is never replaced.
- I8: key check before counting on the provider document path; no query path counts, for any model. I9: a failing wave makes at most one load attempt per engines instance and never blocks the embed. I10 (MC-350): no format change.

## Acceptance scenarios
- S1 choosing v4 shows the Voyage key field and stores `hypaModel: 'voyageContext4'`.
- S2 v4 in V2, V1, HypaV3 sends `voyage-context-4`, 2048, float, with I2 keys. S3 v3 bodies lack output options; v3 keys unchanged.
- S4 provider groups split at 110,000 Voyage tokens, order kept, oversized group alone. S5 V1/V2 openai and custom documents split at 110,000 bytes; short batches unchanged.
- S6 openai, custom non-voyage and local never call the Voyage counter; no search calls it for any model (custom `voyage-*` included).
- S7 concurrent engine counts load once, failed load retried, worker equals page, chat slot kept.
- S8 v4 lore: "Keywords only.", no notice, `no-floor` before a processor is built. S9 .bin export carries v4.
- S10 missing or unresolvable key fails v4 documents and searches with the key error, no request, no tokenizer load. S11 asset hash matches SOURCE.md in every checkout.
- S12 (Q1 A) failed load: wave counted by bytes, one warning, one load attempt per engines instance, embed proceeds, next wave retries.

## Required tests
Base: origin/main 691c97519. Red-before-green: base scratch copy plus only the new or edited test, `node vitest.mjs`; the named assertion must fail (not import/setup). Regression rows are DESIGNED, NOT DEMONSTRATED. New-rule rows have no base counterpart; mutants back them.
Fixtures: Voyage fakes in the real endpoint shape (MC-329). Count-sensitive tests mock `src/ts/tokenizerInstance`. Unmocked Voyage document tests under vitest fail the relative-URL fetch and degrade to bytes plus one warning per wave: expected, not a regression. The implementer runs every touched suite once after Stage A and confirms those tests finish (no hang, no timeout) before writing new rows.

| id | scen. | class | pre-fix base and expected failure | fixture / file |
|---|---|---|---|---|
| T1 | S2 | regression | base throws `Unsupported model: voyageContext4`; body expectation fails | embeddingRecipe.units.test.ts v4 block: V2 query and grouped document bodies; keys `X\|voyageContext4\|voyageContext4\|dim:2048\|r1:q`, grouped `...\|dim:2048\|ctx:h` |
| T2 | S2 | regression | base provider null; suffix undefined | embeddingRecipe.units beside G4: suffix() and suffix(['X','Y']) |
| T3 | I2 | regression | base provider null, key build throws TypeError instead of a key distinct from v3 | embeddingRecipe.units: `createContextualChunkCacheKey('X', getContextProvider('voyageContext4').getCacheKeySuffix(['X','Y']), 0)` (real producer, contextualEmbeddingCache.ts:25, as hypav3.ts:1983-1986) differs from the v3 key and equals `X\|voyageContext4\|dim:2048\|ctx:<contextHash>\|chunk-cache-v2\|index:0` |
| T4 | S3 | guard, both | n/a | existing G1-G4, R1-R3, contextualEmbeddingCache.test; add: v3 bodies lack `output_dimension` |
| T5 | S4 | regression | base sends `[[g0,g1,g2]]`, expected `[[g0],[g1,g2]]` | NEW contextualEmbedding.test.ts, upstream port with fork mocks, both test.each rows |
| T6 | S5 | regression | custom (non-voyage name), `addTexts` of 3 x 60,000 ASCII: base 1 fetch, expected 3 | embeddingBatch.units.test.ts |
| T7 | S5 | regression | same via HypaProcesser('openai3small') addText: base 1, expected 3 | embeddingBatch.units.test.ts |
| T8 | S5 | guard, both | n/a | existing remote cases (50/50/20) |
| T9 | units | new-rule | n/a | NEW embeddingBatch.test.ts: upstream rows; v4 in the Voyage group; sum exactly 110,000 is one batch; assert which counter runs |
| T10 | S6 | new-rule | n/a | embeddingBatch.units: countVoyageTokens mock 0 calls for V1/V2 openai3small, custom `text-embedding-3-small`, local MiniLM documents |
| T22 | S6, I6 | new-rule (passes on base, which never counts) | n/a | embeddingBatch.units: `hypaCustomSettings.model = 'voyage-3'`, `new HypaProcessorV2({model:'custom', ...}).similaritySearchScored('hello')` sends one request, countVoyageTokens mock 0 calls; the same processor's `addTexts` calls it (positive control) |
| T11 | S7 | new-rule | n/a | tokenizerWorker.test.ts: (a) client loopback voyage equals page; engine level with URL-logging fetch shim: (b) 5 concurrent encodes, 1 voyage fetch; (c) first fetch rejects, next encode refetches and succeeds, exactly 2; (d) 404 rejects; (e) claude, voyage, claude: exactly 1 claude and 1 voyage fetch |
| T12 | I6 | new-rule | n/a | tokenizerWorker.test.ts: engines creation and tokenizerInstance import: 0 fetches, 0 spawns |
| T13 | S10 | regression (message), guard (order) | base v4 provider null; `toThrow('Voyage Context 4 requires')` fails | src/ts/process/request/secretRefMemory.test.ts Voyage block over v3/v4; empty and failed-resolution rows assert countVoyageTokens 0 calls |
| T21 | S10 | regression (v4), guard (v3, both) | base v4 search rejects `Unsupported model`; message assertion fails | secretRefMemory.test.ts: `new HypaProcessorV2({model}).similaritySearchScored('hello')` with empty key rejects with the key error, `h.calls` empty, countVoyageTokens 0 calls |
| T14 | S1 | regression | base dropdown lacks v4; key field absent | OtherBotSettings.embeddingModel.svelte.test.ts, OtherBotSettings.names.svelte.test.ts (v4 key-label row) |
| T15 | B1 | regression | base list 17 values, 18 expected | embeddingModels.test.ts UPSTREAM_LITERALS, REMOTE_MODELS; recipeCacheTag('voyageContext4') '' |
| T16 | S9 | guard, both | n/a | exportHypaModel.svelte.test.ts: v4 in UPSTREAM_VALUES |
| T17 | S8 | guard, both | n/a | loreStatus.test.ts refusal `loreStatusKeywordsOnly`, notice null; loreDense.test.ts `loreDenseFloor('voyageContext4\|\|\|')` null; denseEmbedder.test.ts `no-floor`, `make` not called |
| T17f | S8 | existing test flips; guard after edit (base never iterates v4) | n/a | loreDense.test.ts G14 "every model but custom has a row": null for custom and v4, non-null otherwise; retitled |
| T18 | B3, B4 | regression | base loreKeySlot(v4) null; no table row | loreSettingsGate.test.ts: explicit v4 row (the loop alone passes on base) and the loop's `expected` line maps v3 and v4 to `voyageApiKey` (flips unedited); loreStatus.test.ts `LORE_REMOTE_PROVIDERS.voyageContext4` |
| T19 | S11 | guard | n/a | tokenizerWorker.test.ts: node:crypto SHA-256 of the working asset equals SOURCE.md's hash |
| T20a | S12 | new-rule | n/a | embeddingBatch.test.ts, mock rejecting, warn spied: `countEmbeddingTokens('voyageContext4', undefined, ['a', 'bb', <one Hangul syllable>])` is `[1,2,3]`, mock 1 call, warn 1; mock then resolving: next wave gives token counts |
| T20b | S12, I9 | new-rule | n/a | tokenizerWorker.test.ts: tokenizerInstance mocked onto a client over loopback(real engines) with page fallback(real engines), fetch rejecting voyage: a 5-text wave returns bytes, 2 voyage fetches total (one per engines instance), warn 1 |
| T20c | S12 | new-rule | n/a | contextualEmbedding.test.ts: counter rejecting, embedDocumentGroups resolves, batches follow bytes |

Other ALL_MODELS loops (loreStatus consistency, OtherBotSettings T10b, embeddingDefault) pass unchanged: gate and static refusal both check the floor before the key.

## Mutants to kill
- M1 v4 suffix `voyageContext3`: T2, T3. M2 suffix without `|dim:2048`: T1, T2. M3 v3 gains output options or a new suffix: T4. M4 `getOutputOptions()` dropped: T1.
- M5 v4 in FORK_ONLY: T15, T16. M6 Voyage counter for all: T10. M7 counter omits v4: T9. M8 `>` to `>=`: T9. M9 `batch.length > 0` removed: T9, T5.
- M10 V2 document branch back to chunkArray: T6. M11 V1 ignores counts: T7. M12 provider ignores counts: T5.
- M13 slot memo after await: T11b. M14 no reset on rejection: T11c. M19 voyage via `web` slot: T11e.
- M15 counting before getApiKey: T13. M21 V2 counts query waves (`role === "document"` dropped): T22 (custom `voyage-3` search), T21 (v4 search).
- M16 v4 floor row: T17f, T17. M17 v4 loreKeySlot case removed: T18. M18 key block v3 only: T14.
- M20 load failure rethrown: T20a, T20c. M22 no first-text gate: T20a (3 calls), T20b (10 fetches). M23 warning per text: T20a.

## Risks and trade-offs
- R1 bytes proxy (upstream parity): bytes bound BPE tokens from above; only document batches over 110,000 bytes change (more requests, same vectors, order, keys). PR body note: lore documents are cut to 2,000 code points, so 50 Hangul lore documents (about 300,000 bytes) take about 3 requests on openai models instead of 1.
- R2 one 4.7 MB worker parse on the first Voyage document wave; a worker failure retries once on the page. No search loads it; query waves stay item-chunked (queries are short). Inherited edge: if the worker load fails but the page succeeds, later worker requests may each retry the worker load (as for chat tokenizers today); unchanged.
- R3 2048-dim vectors double v3's 1024; judged at library ceilings by measurement. R4 v4 API limits unverified, TODO(evidence); upstream's 110k margin inherited. R5 covered by `-text` (C1).
- Measurement (in the PR, with hardware): (a) `pnpm build` dist delta and the asset (Tauri embeds `../dist`; about 1.85 MB compressed). (b) Scratch server (:6011) network log: no `/token/voyage` before the first document embed. (c) Memory around `Tokenizer.fromJSON` and a 10k EN/KO encode (Node in %TEMP%, else headless Chrome over CDP).

## Rewrite alternative
Not required: no substantiated structural cause; the brief does not ask.

## Finding dispositions
Round 2:
- F1 (custom `voyage-*` V2 search counts with the Voyage counter): ADDRESSED with reviewer option (a). A7 counts only when `role === "document"`; queries keep `chunkArray` for every model. `role` verified in scope at the API branch (function-scope const in `getEmbedsUntracked`, already read there for the cache write). V1 search uses `getEmbeds(query)`, so V1 needs no change. Summary, I6, I8, S6, R2 reworded; T22 and widened M21 added; T21 kept as the v4 search case.
- F2 (`-text` necessity): ADDRESSED, note in C1. F3 (unmocked Voyage tests): ADDRESSED, implementer step under Fixtures.
Round 1 (F1-F3, E1-E3, Q2-Q5): ADDRESSED in revision 1, unchanged except E1, now enforced by role in A7.

## Premises
- P1 REOPENED: upstream diffs (round 0); round 1 source in hypamemoryv2, contextualEmbedding(Cache), hypav3, tokenizerWorkerClient, the named tests and lore gates; round 2 hypamemoryv2.ts 300-349 (`role` read in the API branch) and hypamemory.ts 170-233 (V1 search uses `getEmbeds`; `testText` has no callers in src).
- P2 INHERITED FROM ROUND 0: tokenizer slots, MAX_DIM, asset hashes, blobs, single trailing LF, vite/tauri config, test harnesses.
- P3 INHERITED FROM BRIEF: the 2026-12-22 ruling, MC-2410 opus Gate 2, Q1 A, Q2 yes, Q5 precedent. P4 UNVERIFIED: web-tokenizers wasm under Node.

## Open items
- Delivery: designer writes to the worktree are refused; the Orchestrator places this file (PLAN-r2.md, scratch) at Agents/stages/2483/PLAN.md.
- To record: Q1 option A (proposed Kind: product ruling); v4 lore floor and an unmeasured-model lore line (Kind: scope cut, naming the follow-up issue). Q6 v4 API limits, TODO(evidence).
- Artifacts: scratch folder voyage-plan-2483 (PLAN.md, PLAN-r1.md, PLAN-r2.md, tokenizer.json; earlier files safe to delete). No repository writes.
