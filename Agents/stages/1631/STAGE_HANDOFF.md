# #1631 (T7 of #1619) stage handoff

Date 2026-12-09. Branch `claude/1631-t7`. Closes #1631.

## Done
- `src/ts/tokenizerEngines.ts`: the three libraries (tiktoken, web-tokenizers, transformers Gemma) moved verbatim out of `tokenizer.ts` behind one request shape; no app imports.
- `src/ts/tokenizer.worker.ts`, `src/ts/tokenizerWorkerClient.ts`: worker, client, 5 min idle termination, page fallback. `tokenizer.ts` routes `tikJS`, `gemmaTokenize` and `tokenizeWebTokenizers` through the client; `encode`, cache keys and counts are untouched.
- `vite.config.ts`: `worker.plugins` gets `wasm()` (build verified: tokenizer.worker chunk + tiktoken wasm emitted).
- Tests: `src/ts/tokenizerWorker.test.ts` (15): A9 (real tiktoken cl100k and o200k and Gemma; web-tokenizers is a stub because its wasm build does not load under node), fallbacks, A9b.
- Prewarm (`tokenizerPrewarm.ts`) unchanged: it calls `warmTokenCount`, which encodes through the worker; it is finite (at most 600 texts, cache hits never touch the worker), so the timer terminates the worker afterwards (test included).

## Evidence
- vitest: tokenizerWorker, tokenizer.countCache, tokenizerPrewarm, localeParity, themePack areaParts, StudioPresetAdvancedForm.provider, fieldRegistry (all) pass; svelte-check 0 errors.
- Mutants: M10 (never terminate) 5 tests fail; M11 timer not reset on completion 5 fail; removing both the call-time clear and the in-flight guard fails the in-flight test. Removing either alone survives: they are redundant layers by design.

## Owed
- Device rows (heap after send/idle, send row on a phone): not run, listed as owed; no phone leased this session.
- The idle period (5 min) is not measured on a device.
