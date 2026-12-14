# Stage handoff #2078 (provopts)

Branch `claude/provopts` from origin/main e6bf1f33f. Docs read 2026-12-14 (curl, text extracted): docs.ollama.com/api/chat + Ollama api.md; openrouter.ai/docs/guides/best-practices/{reasoning-tokens,prompt-caching}, .../administration/usage-accounting, api-reference/parameters; developers.openai.com/api/docs/guides/prompt-caching and the Chat Completions and Responses reference pages.

## Done
- Row 7 Ollama: native `/api/chat` body gets `options` from existing sliders (temperature, top_p, top_k unless 0, min_p, frequency/presence penalty, repeat_penalty, seed, num_predict from max response). Images and tools left out (the native path has no tool loop; kept conservative).
- Row 8 OpenRouter: `reasoning:{effort}` for known families only (MC-12070); `reasoning_effort` added to the OpenRouter parameter list so the existing slider shows, and the flat key is converted. Cache points become `cache_control: {type:'ephemeral'}` content parts for `anthropic/` ids (not tool messages). `stream_options.include_usage` NOT sent: the OpenRouter usage-accounting page says it is deprecated and has no effect, usage is always returned.
- Row 9 OpenAI: `prompt_cache_key` = `risu-<chaId>-<chatId>` on api.openai.com only, Chat Completions and Responses. `prompt_cache_retention` and `prompt_cache_options.ttl` left out: values depend on the model generation (in_memory/24h before GPT-5.6, 30m/12h after; unsupported values return 400) and there is no setting.

## Not done / limits
- No new UI strings, no locale change. `reasoning.max_tokens` and `exclude` not sent (no setting).
- `requestOllama` is now exported for the test.

## Evidence
providerOptions.request.test.ts: 6 of 12 fail on origin/main source, all 12 pass with the change; `src/ts/process/request`, `model`, `setting` suites 2311 pass; pnpm check log in %TEMP%\risu-b715\provopts\check.log.
