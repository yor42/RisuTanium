### MC-14850 — A continued reply without stored generation info gets it, 2026-12-22

Kind: product ruling

- Tag: #2544 (follow-up of MC-14452). Question: a streamed Continue of a reply whose stored message has no `generationInfo` (imported from an upstream backup, or written before the badge existed) kept no stop reason, because `writeReplyGenerationInfo` only overwrote existing info. Should such a continue get a badge?
- Ruling (maintainer, AskUserQuestion): yes. The continue attaches a full `generationInfo` (model, tokens, stop reason, truncated) like a fresh reply. `MessageGenerationInfo` is an existing upstream-readable field, so this adds no field upstream cannot read.
- Applies at: `writeReplyGenerationInfo` in `index.svelte.ts` and the streamed continue path.

### MC-14851 — A non-streamed Responses reply cut at the output limit is stored with the badge, 2026-12-22

Kind: product ruling

- Tag: #2544. Question: a non-streamed OpenAI Responses reply with `status: incomplete` is an error with no stored reply (upstream behaviour), while the streamed path keeps the partial reply. Should the non-streamed one keep the partial text?
- Ruling (maintainer, AskUserQuestion): yes. When the incomplete reason is `max_output_tokens` and the reply has text, it is stored as a success with the truncated badge. Other incomplete reasons stay errors.
- Applies at: the `status === 'incomplete'` branch of `requestHTTPResponsesAPI`.

### MC-14852 — An Anthropic reply that exhausts the context window shows the badge, 2026-12-22

Kind: product ruling

- Tag: #2544. Question: should Anthropic `stop_reason: model_context_window_exceeded` show the truncated badge?
- Ruling (maintainer, AskUserQuestion): yes; it is a limit cut, the same note applies.
- Applies at: `isTruncatedFinishReason` in `finishReason.ts`.

### MC-14853 — A stopped continue of a reply without generation info stays without it, 2026-12-22

Kind: scope cut

- Tag: #2544, reading of MC-14850 (decided by the session, not asked: nothing to show). A streamed Continue the person stops returns before `writeReplyGenerationInfo`, so an info-less message stays info-less. Deferred part: none wanted; no follow-up filed.
- Applies at: `writeReplyGenerationInfo` in `index.svelte.ts`.
