# Stage handoff: #2495, #2497, #2499 (port batch G small follow-ups)

PR: branch `claude/portG-small` (Closes #2495, closes #2497, closes #2499; Refs #2448, #2150). Records: `Agents/mc/portGsmall.md` (MC-14470..14473).

Decisions: see the four MC entries. #2495 newline strip approved by the maintainer; #2497 refusal part removed from the allow-list, `gemmaTokenize` is live; #2499 sha256 verified after download and on cache hits.

Changed files: `src/ts/process/index.svelte.ts`, `src/ts/process/memory/chroMemory/records.ts` (+ `tests/records.test.ts`), `src/ts/process/tests/sendChatThoughtsBlocks.svelte.test.ts`, `src/ts/process/request/openAI/promptCache.ts` (+ test), `src/ts/translator/{modelHash.ts,bergamotTranslator.ts,tests/modelIntegrity.test.ts}`.

Tests: each reproducer was run red on the pre-fix source and green after; neighbour dirs `src/ts/translator`, `src/ts/process/memory`, `src/ts/process/request/openAI`, `src/ts/parser`, `src/ts/process/tests` pass (8 files failed once in a full-directory run on 10 s timeouts and passed alone); `svelte-check` 0 errors.

Unresolved: none for these issues. Lane A: write the portG rows in `Agents/Upstream-Merges.md` after both port PRs merge.

Gate 2: opus-reviewer round 1 [REJECT] (F1: SubtleCrypto-only hash check would refuse every model on plain-HTTP pages); fixed by using `sha256Hex` from `src/ts/assetHash.ts` plus a no-SubtleCrypto test; fresh re-check [EDITORIAL] (wording only, fixed). Reports in the session scratch folder, not the tree.
