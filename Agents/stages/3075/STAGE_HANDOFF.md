# #3075 — old tool calls of an undeclared tool go out as text

One stage; no next stage. Branch claude/toolblocks.

## Decision
One rule in `requestChatDataByFormat` (request.ts): a stored tool call whose tool the request does not declare is sent as the plain text form of #3073; a declared one is sent unchanged. A format that sends no tools declares none. The saved chat is not changed. The separate background-request conversion of #3073 is replaced by this rule.

No provider's public documentation (Claude, OpenAI and Gemini tool-use guides, read 2026-12-27) showed that an undeclared stored call is accepted, so no format is exempt. No provider was called.

## Changed files
`src/ts/process/request/request.ts`; new `src/ts/process/request/undeclaredToolCalls.test.ts`.

## Checks
Targeted request tests locally (170 passed; 18 new rows fail on the base). Type check and full tests in PR CI.

## Unresolved
- Tools added or removed through the user's additional request parameters are not seen by the rule.
