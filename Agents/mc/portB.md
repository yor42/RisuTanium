# Port batch B rulings and records (2026-12-21)

Source: ticket session for port batch B (#2477, #2478, #2479, #2482, #2493). MC block 14330..14339 (14332..14339 unused).

### MC-14330 — Gemini token counting keeps the fork sentencepiece model; the unreferenced Gemma 4 `tokenizer.json` is deleted, 2026-12-21

Kind: product ruling

- Tag: upstream, tokenizer. Question: adopt upstream's Gemma 4 vocab for Gemini token counting, or keep the fork's sentencepiece model and remove `public/token/gemma/tokenizer.json`.
- Ruling (maintainer, recorded in #2493): keep `public/token/gemma/tokenizer.model` (the only Gemma asset any code loads, `src/ts/tokenizerEngines.ts` `gemma` case); delete the 18 MB `public/token/gemma/tokenizer.json`. Upstream's `97b9c8816` is ported for its llama3 routing half only.
- Evidence the file was unreferenced: `git grep` for `gemma/tokenizer.json`, `token/gemma` and `gemma/` outside `Agents/` and the folder itself finds only `tokenizer.model` loads; no precache, glob, tauri resource list or `util/checkReleaseDist.mjs` entry names it; `pnpm build` and `check:dist` pass with it removed (T-B build run recorded in the stage handoff).
- Applies at: #2493; a later Gemma vocab would be a new decision.

### MC-14331 — GPT-5.6 explicit cache breakpoints are ported without a doc check of `prompt_cache_breakpoint`, 2026-12-21

Kind: scope cut

- Tag: upstream, openai, cache. Question: port upstream's explicit prompt cache breakpoints for GPT-5.6 although the network rule forbids reading the OpenAI API reference in this ticket.
- Decision (scope, no maintainer question needed): the port copies upstream's shape (`prompt_cache_breakpoint: { mode: 'explicit' }` on the last cacheable block of a flagged message, request model `gpt-5.6` or `gpt-5.6-*` only). The field semantics were not verified against the OpenAI reference. Every other request model still never sees `cachePoint` (stripped at the single chat body assembly) or a breakpoint.
- Deferred part: a documentation check of the field and the model list; follow-up is to verify it against the OpenAI API reference when a docs read is allowed. No separate issue filed; lane A to decide.
- Applies at: #2482.
