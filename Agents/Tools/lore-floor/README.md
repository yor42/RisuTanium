# Lore dense floor measurement

Measures the cosine floor of a hosted embedding model for `LORE_DENSE_FLOORS` (`loreDense.ts`) by the MC-8128 rule: the p99 of the unrelated query/entry pairs, rounded up to 0.01, the higher of English and Korean.

- `texts.mjs`: the synthetic set, 40 lore entries and 40 matching chat lines per language (1,560 unrelated pairs each). Frozen: numbers are comparable only over the same texts.
- `measure.mjs`: the command. `run.mjs`, `terminal.mjs` and `score.mjs` hold its parts.
- `selftest.mjs`: offline checks against a local mock server, `node Agents/Tools/lore-floor/selftest.mjs`.

Run `node Agents/Tools/lore-floor/measure.mjs` in a normal terminal. It says what it will send, waits for a yes, then asks for the Voyage key without showing it. The key stays in the process: never put it on the command line or in a file. The result, numbers only, is written to `%TEMP%\risu-b715\voyagefloor\voyage-floor-result.json`.

The set used for the first floors (MC-8128, MC-8771) was never committed. This one replaces it, so `measure.mjs` also measures Voyage Context 3, whose recorded floor is 0.39, as the link to the older numbers. Local models on this set, measured with @huggingface/transformers 3.8.1 (Node CPU, q8) on 2026-12-27: multiMiniLM 0.44 (recorded 0.47), multiE5Small 0.84 (0.83), MiniLM, English only, 0.31 (0.34).
