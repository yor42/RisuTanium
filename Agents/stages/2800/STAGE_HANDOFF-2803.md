# Stage handoff: #2803 (upstream port T3 from triage #2800)

- Branch `claude/port2803`, PR closes #2803. Tier 1, request body only; no `.bin`/`.rtb`, locale or storage change.
- Decisions: MC-15760 (key hashed past 64 chars, maintainer-chosen), MC-15761 (single breakpoint on the last split message), in `Agents/mc/port2803.md`.
- Changed files: `src/ts/process/request/openAI/requests.ts` (processToolCalls), `.../requests.responses.test.ts` (3 tests), `src/ts/process/request/providerOptions.ts` (`openAIPromptCacheKey`), `.../providerOptions.request.test.ts` (1 test).
- Tests: both new groups failed before the fix (3 tool-call failures; key length 78 > 64) and pass after. `requests.responses`, `providerOptions.request` and the `openAI` folder: 150 passed.
- Docs finding: OpenAI documents no length limit for `prompt_cache_key` (docs only, no service request).
- Unresolved: none. Next stage: none.
