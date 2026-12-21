# Port batch G small follow-ups: rulings and records (2026-12-21)

Source: ticket session for #2495, #2497, #2499 (follow-ups of port batches A, B and C). MC-14470 was answered by the maintainer; MC-14471..14473 were settled inside the session and the maintainer may overrule them. MC block 14470..14479 is shared with `Agents/mc/portG.md` (the shared model picker, #2489); this file holds 14470..14473 and portG.md holds 14474 onward.

### MC-14470 — Trailing newlines after a removed Thoughts block are stripped in the sendChat prompt, as upstream does, 2026-12-21

Kind: product ruling

- Tag: parser, prompt. Question (#2495, scope cut MC-14321): should the fork's sendChat prompt drop the newlines after a removed `<Thoughts>` block, as upstream 67e870d69 does.
- Ruling (maintainer, answered in the ticket session): yes, match upstream. `sendChat` passes `stripTrailingNewlines: true`, and so does the ChroMemory record text, which mirrors what the message loop sends.
- Evidence: a stored `A <Thoughts>ONE</Thoughts>\n\nB` was sent as `A \n\nB` and is now sent as `A B`; only newlines directly after the closing tag are consumed, other whitespace stays (test `sendChatThoughtsBlocks`, red without the option).
- Applies at: `sendChatBody` in `src/ts/process/index.svelte.ts`, `recordTextOf` in `src/ts/process/memory/chroMemory/records.ts`. Supersedes the deferred part of MC-14321.

### MC-14471 — ChroMemory record text removes nested Thoughts blocks with the shared scan, 2026-12-21

Kind: product ruling

- Tag: parser, chroMemory. Question (#2495): does the fork-only lazy `<Thoughts>(.+?)</Thoughts>` pattern in `records.ts` break on nested blocks like the prompt-side sites did (T12, #2481).
- Finding: yes. `a <Thoughts>x <Thoughts>y</Thoughts> z</Thoughts>b` left ` z</Thoughts>b` in the record, which is indexed and recalled.
- Ruling: `recordTextOf` uses `replaceThoughtsBlocks`, the same nesting-aware scan as the message loop, so an unclosed outer block stays text and a closed block inside it is removed.
- Applies at: `src/ts/process/memory/chroMemory/records.ts`.

### MC-14472 — `prompt_cache_breakpoint` checked against public OpenAI docs; `refusal` parts get no breakpoint; `gemmaTokenize` is live, 2026-12-21

Kind: product ruling

- Tag: openai, cache, tokenizer. Question (#2497, scope cut MC-14331): verify the ported GPT-5.6 breakpoint against public docs (developers.openai.com prompt-caching guide and the Create chat completion reference, read 2026-12-21; no service with a key was called), and decide whether the worker `gemmaTokenize` is dead.
- Findings, cache: the field is `prompt_cache_breakpoint: { mode: 'explicit', ttl? }`, documented on chat text, image_url, input_audio and file content parts and on Responses `input_text`, `input_image`, `input_file`. With `prompt_cache_options.mode` unset the implicit breakpoint stays on and explicit ones are added (up to four cache writes per request, one used by the implicit one); the ported shape (mode only, default 30 minute lifetime, last cacheable block of a flagged message) matches. The chat reference lists no such field on the assistant `refusal` part (`{ refusal, type }` only), so the port's allow-list entry `refusal` was wrong; it is removed, and a refusal-only message gets no breakpoint. Unsupported values return 400 `invalid_request_error` per the guide; the port sends only `mode: 'explicit'` and only for request models `gpt-5.6` and `gpt-5.6-*`, so other models never see the field. A custom reverse proxy that serves a `gpt-5.6` request model but rejects unknown content-part fields would get a 400; that is accepted (unchanged from upstream) and recorded here.
- Findings, tokenizer: `gemmaTokenize` in `src/ts/tokenizerEngines.ts` is reached through `tokenizerClient.encode({ kind: 'gemma' })` from `tokenizer.ts` for the `gemma` selection and for models with `LLMTokenizer.Gemma` or `LLMTokenizer.GoogleCloud` (token counting, long-text counter). It is not dead code. It loads `/token/llama/llama3.json` through `GemmaTokenizer`, exactly as upstream's page-side function does; whether a llama3 vocabulary is the right Gemma vocabulary is upstream's behavior and was not changed or judged here.
- Applies at: `src/ts/process/request/openAI/promptCache.ts`.

### MC-14473 — Firefox translation models are refused unless their registry sha256 matches, 2026-12-21

Kind: product ruling

- Tag: translator, security. Question (#2499): the fork's `FirefoxBacking.fetch` override replaced the base class integrity check with a plain fetch.
- Ruling (settled inside the ticket session, not asked of the maintainer, who may overrule it; it only closes an integrity gap and keeps the platform working): the downloaded bytes are hashed and compared to the registry hash (`attachment.hash`, hex) before they are returned or cached; a mismatch or a missing or malformed hash throws and caches nothing (the hash is the cache key). The digest uses the repository's `sha256Hex` (`src/ts/assetHash.ts`), which has a no-SubtleCrypto fallback, so translation keeps working on a plain-HTTP LAN page (Gate 2 found that a SubtleCrypto-only check would refuse every model there). A cached entry is verified the same way and a mismatch is treated as a miss, so an entry stored before this fix cannot bypass the check. A post-download digest was chosen over the fetch `integrity` option so that the check runs the same on every platform and is testable without a network.
- Applies at: `src/ts/translator/modelHash.ts`, `FirefoxBacking.fetch` in `src/ts/translator/bergamotTranslator.ts`.
