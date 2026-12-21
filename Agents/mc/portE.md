### MC-14450 — Truncated reply shows a note row on the UI-S shell, 2026-12-21

Kind: product ruling

- Tag: upstream port T18, chat UI. Question: upstream shows the truncated-generation badge only in the classic `Chat.svelte` footer, which the default UI-S shell does not use. How does the shell show a reply cut off at the token limit?
- Ruling (maintainer, AskUserQuestion): a note row under the reply like the "Interrupted" note, with the full sentence visible (no hover needed on touch), as a themeable part `chat-message-truncated`; the classic footer badge is also ported as upstream.
- Applies at: `ShellMessage.svelte`, the chat parts list in `areaParts.ts`.

### MC-14451 — Token breakdown labels the memory row "Memory", 2026-12-21

Kind: product ruling

- Tag: upstream port T19, copy. Question: the existing `formating.memory` key reads "Supa/HypaMemory", which mislabels ChroMemory blocks. Which label does the breakdown's memory row use?
- Ruling (maintainer, AskUserQuestion): a new key `tokenBreakdownMemory: "Memory"`, translated into all 7 locales. Upstream's source union is unchanged (`'memory'`), so ChroMemory counts as memory without a fork-only source key.
- Applies at: the generation-info modal in `AlertComp.svelte`.

### MC-14452 — Truncation is recorded for OpenAI-compatible replies only, 2026-12-21

Kind: scope cut

- Tag: upstream port T18, scope. Deferred part: Anthropic `stop_reason: max_tokens`, Gemini `finishReason: MAX_TOKENS` and Responses `status: incomplete` do not set `generationInfo.truncated` (upstream parity: only the OpenAI-compatible chat paths capture `finish_reason`). Follow-up: a separate issue if wanted.
- Also deferred: a reply recovered by the native writer carries no `stopReason`, because the recovery grant captures `generationInfo` before the request.
- Applies at: `chatStreamTransform.ts`, `requests.ts`, `index.svelte.ts` reply handling.

### MC-14453 — Trigger start/end history text counts as chat in the token breakdown, 2026-12-21

Kind: scope cut

- Tag: upstream port T19, attribution. Decided only to bound this ticket (no product ruling asked): trigger `start`/`historyend` text in template sends counts as `chat`, the same as upstream's non-template path where it sits in `lastChat`. Deferred part: a separate `other` attribution for it, only if the maintainer wants it; no follow-up filed.
- Applies at: the `pushPrompts` call sites for `historyStart`/`historyEnd`.
