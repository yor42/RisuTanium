# #3071 — background requests are not offered the chat's tools

PR #3073. One stage; no next stage.

## Decisions
- `requestChatData` lists the chat's tools only for `mainSend` or `chatTools: true` (MC-17160, MC-17161). A new caller gets none by default.
- A request that declares no tools and is neither of those sends stored tool calls as plain text; a provider refuses or drops a tool block of an undeclared tool.
- Translation keeps each stored call behind a `style-data` placeholder, and caches under the text it looks up.

## Changed files
`request.ts`, `translator.ts`, `triggers.ts`, `scriptings.ts`, `mcp/aiaccess.ts`, `index.svelte.ts`; new `request/chatTools.test.ts`; tests that relied on an unmarked request getting tools now mark it.

## Checks
Gate 2: rejected once (stored calls), approved on 0aa8a6dcb after one round of fixes. Full tests and type check run in PR CI. No provider was called.

## Unresolved
- #3075: the chat's own reply after a used tool is switched off (predates this change, not reproduced).
- A paragraph holding only a tool marker may lose its "tool called" chip in the translated view if the translator model drops the placeholder.
- The built-in web search model setting still applies to background requests.
