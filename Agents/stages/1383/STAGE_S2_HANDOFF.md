# #1383 Lore Plus, stage S2 handoff (#1389)

- Stage: S2 of Option B (RESEARCH.md section 6). Ticket #1389, branch `claude/1389-lore-s2`, base `origin/main` `a197f7f64` (rebased before push), 2026-12-05.
- Rulings: MC-8120..MC-8129 (`Agents/mc/1389-lore-s2.md`, including same-day amendments to MC-8126 and MC-8129), on top of MC-8070..MC-8075 and MC-8100..MC-8105.
- Next stage: S3 #1390 (UI, per-character pick cap, status line, privacy notice, turning remote dense on, device rows).

## What S2 did

- Dense ranking runs inside the recall step (`recallInto`, `loreRecall.ts`), after BM25. The candidates are fused by RRF (`RRF_K` from `dense.ts`). An entry with no lexical score may enter when its cosine clears the model's floor and it is in the top `DENSE_TOP_K` cosine order (MC-8121). Picks still fill only unused budget, up to 3 picks and `loreRecallCap` (MC-8075). The scan (`lorebook.svelte.ts`) is unchanged.
- Floors (`loreDense.ts`): a fixed per-model table, no user setting (MC-8124, MC-8128). The values are MiniLM 0.34, bgeSmallEn 0.56, nomic 0.64, multiMiniLM 0.47, multiE5Small 0.83, bgem3 0.48 and bgeM3Ko 0.42, and each `*GPU` twin has the same value. A model without a row gets no fill and no dense (`off`/`no-floor`).
- English-only models (MiniLM, bgeSmallEn, nomic and their twins) skip dense for a query containing Hangul, kana or CJK characters (`hasCjkScript` in `lexical.ts`; `off`/`script`). The fill is unaffected (MC-8129).
- Embedder gate (`denseEmbedder.ts`, `loreEmbedder`): S2 dense runs only with a local model on a non-phone page. A remote model gets no embedder while `LORE_REMOTE_DENSE === false`, so S2 makes no provider call (MC-8120). S3 flips that constant together with its privacy notice. A phone with a local model is refused (`local-model-on-phone`, MC-8072).
- Query: bounded by `raceTimeout(..., QUERY_TIMEOUT_MS)`. A timeout makes that send lexical-only and never sets the shared pause. A real error calls `pauseDenseAfter` (shared with ChroMemory chat dense). Lore respects `currentDensePause` (MC-8126 as amended). There is no warm-up.
- Cache (`loreVectors.ts`): fork-local, byte-store prefix `derived/lore-vectors/v1/` (the format version is in the key grammar). There is one folder per model, named by `rawHash(modelKey)`; the URL is never persisted. Rows are content-addressed by `rawHash(body)`. The cap is 64 MiB across all models. The oldest written chunk is evicted first, and the current targets are protected. Other models' folders are kept, so returning to a model needs no re-embed. The cache is never deleted at boot and stays when Lore Plus is off (MC-8125). A model switch happens only between chain tasks; GC re-validates after every await. It is not in `loreCache`, `.bin`, `.rtb` or cards (MC-8074, MC-8123); `loreVectorsNotExported.test.ts` guards this.
- Fill (`loreVectorFill.ts`): background only, never on the send path (MC-8122). It runs after quiet plus `DENSE_IDLE_MS`, and it loads the stored folder before computing missing rows. Targets are every statically eligible entry of the character, chat and enabled modules. It stops after 3 consecutive failed runs until the modelKey changes or the page restarts (MC-8126). After the first failed write the page is memory-only for the session. A read-only page does not fill, and no byte store means no dense (MC-8127).
- Send wiring (`index.svelte.ts`): the lore recall block passes the embedder, the cache and the fill into `createLoreRecallStep`. The singleton reset `resetLoreVectorsForTests` lives there.
- No UI, no `en.ts` keys, no persisted-format change to existing data, no migration.

## Architectural notes for S3

- The trace gains `dense: { state, reason }` and the `rank.dense`/`rank.fused` numbers. Nothing renders them yet. The ChroMemory last-send tab reads `rank.lexical`, so a dense-only pick shows as "rank 0" until S3 renders `fused ?? lexical`.
- Trace reasons in use include `no-floor`, `script`, `local-model-on-phone`, `no-store`, `persist-failed`, `no-vectors`, `no-candidates`, `fill-busy` and `unavailable`. S3's status line maps them to copy.
- To enable remote dense in S3, flip `LORE_REMOTE_DENSE` and add the privacy notice. The remote path's tests already exist and reach it through the function parameter.
- A lower mobile cap is S3's choice after device measurement (MC-8125).

## Tests

- New: `loreVectors.test.ts`, `loreVectorFill.test.ts`, `loreDense.test.ts` (chroMemory tests) and `src/ts/drive/tests/loreVectorsNotExported.test.ts`. Changed (new cases only): `loreRecall.test.ts`, `denseEmbedder.test.ts`, `lexical.test.ts`, `sendChatLoreRecall.svelte.test.ts` and `androidBoundary.producers.test.ts`.
- Regression reproducers R1, R2, RG1b and R3 fail on `a197f7f64` and pass after.
- Mutants: stage A ran 47 plus the re-check rows, and stage B ran its plan set plus M20 and M76. The Gate 2 mutants F8, F29 and the read-only re-arm are killed. All were run in scratch only; see the session reports.
- Pre-push (before the Gate 2 test remediation): 287 files, 7688 passed and 3 skipped; svelte-check 0 errors.

## Known limitations (accepted)

- The first send or two after launch or a model switch may be lexical-only: a cold local model times out once, and that sets no pause.
- On first use a local model downloads silently from huggingface.co, as ChroMemory does.
- Dense appears from about the second or third send and covers only entries already embedded. The fill order (character, chat, modules) is the order of loss under the cap.
- S2 has no UI for the fill state.
- Dense-only candidates with identical body text are not deduplicated by the step.
- A transient over-cap can occur after superseded runs.
- multiE5Small (the default) keeps only about half of meaning-only matches at its 0.83 floor (MC-8128). The floors rest on a small synthetic set.
- The vectorPersist size constants are duplicated in `loreVectors.ts` and kept equal by hand.

## Unresolved and leftovers

- L-S1-1 is still open: `docs/design/chromemory-spec.md` still describes the old `searchLore` gate.
- Phones run lexical-only until S3 enables remote dense.

## Device rows owed (for S3 #1390)

- PC (Tauri, synthetic profile), local `bgem3` or `multiE5Small`: after idle, `derived/lore-vectors/v1/<m>/` appears. A paraphrase-only entry is recalled. Switching model A to B and back to A shows no re-embed. After a restart, vectors reload from disk with no full re-embed.
- PC, English-only model (MiniLM) with a Korean chat: no dense picks.
- Note 9 (S2 build), local model: lexical-only, and no `derived/lore-vectors` folder is created.
- Note 9 (S2 build), remote model: no embedding request leaves the device (capture).
- After S3 flips `LORE_REMOTE_DENSE`: remote dense works with the privacy notice. With a slow provider, send latency stays bounded by about 1.5 s. A `.rtb` round trip carries no lore vectors, and they rebuild after restore.
