# Stage handoff #2076: provider catalog and parameter fixes

Branch `claude/catalog`, PR "Closes #2076". Request shaping only; no persisted format, prompt assembly or dirty tracking changed (flag number 28 is new and additive).

## Docs read 2026-12-14 (curl, text extracted)
- Anthropic: platform.claude.com/docs/en/models/{fable-5-2,opus-5-5,sonnet-5-5,haiku-5-5}/migration-guide, about-claude/models/overview. Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5: omit temperature/top_p/top_k, no prefill; adaptive thinking is always on (`disabled` and budget thinking return 400); effort low..max (Fable/Opus/Sonnet documented as five levels; Haiku 5.5 levels UNVERIFIED so xhigh is not offered).
- OpenAI: developers.openai.com/api/docs/guides/reasoning, latest-model. GPT-6 Astra rejects effort `none`; 6.1 Sol rejects `none` and `minimal`; 6.2 Astra/Sol reject `none`; 6.3 Astra supports low..max. Chat Completions cannot call functions on GPT-6 Astra and 6.1 Sol (use the Response API twin). Effort sets for Terra/Luna and xhigh/max on 6.0-6.2 UNVERIFIED, so those stop at High.
- Gemini: ai.google.dev/gemini-api/docs/{thinking,whats-new-gemini-4-neon,deprecations}. Gemini 4 uses thinking levels (carbon: low/medium/high; neon, hydrogen add xhigh); Neon page says remove temperature/top_p/top_k. `gemini-2.5-pro` shut down 2026-12-01 and routes to `gemini-3.8-flash`; `gemini-4-argon` routes to carbon from 2026-12-15.
- DeepSeek: api-docs.deepseek.com/guides/thinking_mode: `thinking.type` toggles, `reasoning_effort` is top-level.

## Changes
- `types.ts`: flag `claudeThinkingAlwaysOn`; `GPT6Parameters` (min Medium), `GPT6MaxParameters`.
- `providers/anthropic.ts`, `openai.ts`, `google.ts`: new built-ins. `addedModelsData.ts`: id patterns for Claude 5.x, GPT-6.x, gemini-4-* map to the same sets.
- `process/request/anthropic.ts`: off + always-on omits `thinking` instead of sending `disabled`.
- `process/request/shared.ts`: stored effort -1 on a min-Medium set sends `medium` (was `minimal`, a 400 on GPT-6 and Pro).
- `openAI/requests.ts`: DeepSeek `reasoning_effort` top-level.
- `modelStatusTable.ts`: gemini-2.5-pro redirected (2026-12-01), gemini-4-argon redirected (2026-12-15).
- Test: `process/request/catalogModels.request.test.ts` (producer-shaped previews; red on base).

## Known limits, not done
- GPT-6.x shows no Low option (min-Medium set reused); needs a new capability parameter and UI row to offer Low.
- Sonnet 5.5 `between_tools` (thinking off) not implemented; off omits thinking so the model thinks adaptively.
- Added Google ids other than gemini-4-* still lack `hasFirstSystemPrompt` (survey row 3e), left out of scope.
- GPT-6 on Chat Completions with tools fails per the doc; use the Response API variant.
