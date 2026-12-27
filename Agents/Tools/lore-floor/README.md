# Lore dense floor measurement

Measures the cosine floor of a hosted embedding model for `LORE_DENSE_FLOORS` (`loreDense.ts`) by the MC-8128 rule: the p99 of the unrelated query/entry pairs, rounded up to 0.01, the higher of English and Korean.

- `texts.mjs`: the synthetic set, 40 lore entries and 40 matching chat lines per language (1,560 unrelated pairs each). Frozen: numbers are comparable only over the same texts.
- `measure.mjs`: the command. `run.mjs`, `terminal.mjs` and `score.mjs` hold its parts.
- `selftest.mjs`: offline checks against a local mock server, `node Agents/Tools/lore-floor/selftest.mjs`.

Run `node Agents/Tools/lore-floor/measure.mjs` in a normal terminal. It says what it will send, waits for a yes, then asks for the Voyage key without showing it. The key stays in the process: never put it on the command line or in a file. The result, numbers only, is written to `%TEMP%\risu-b715\voyagefloor\voyage-floor-result.json`.

The set used for the first floors (MC-8128, MC-8771) was never committed. This one replaces it, so `measure.mjs` also measures Voyage Context 3, whose recorded floor is 0.39, as the link to the older numbers. Local models on this set, measured with @huggingface/transformers 3.8.1 (Node CPU, q8) on 2026-12-27: multiMiniLM 0.44 (recorded 0.47), multiE5Small 0.84 (0.83), MiniLM, English only, 0.31 (0.34).

## Result, 2026-12-27

Run by the maintainer, 8,248 tokens. The numbers with every cosine are in `Agents/stages/2682/voyage-floor-result.json` (`matrices[language][query][entry]`, rows as in `texts.mjs`).

| Model | Floor by the rule | EN found | KO found | Right entry ranked first, EN / KO |
|---|---|---|---|---|
| voyageContext3 | 0.32 (recorded 0.39) | 39 of 40 | 37 of 40 | 40 / 39 |
| voyageContext4 | 0.25 | 40 of 40 | 40 of 40 | 40 / 40 |

Voyage Context 3 lands 0.07 below its recorded floor, so for the Voyage models this set is easier than the lost one and the rule gives looser floors. The shipped floor of voyageContext4 is therefore 0.30 (MC-17041): it finds 39 of 40 in both languages and lets 1 (EN) and 3 (KO) of 1,560 unrelated pairs through. voyageContext3 at its shipped 0.39 finds 37 and 29 and lets 1 and 1 through.
