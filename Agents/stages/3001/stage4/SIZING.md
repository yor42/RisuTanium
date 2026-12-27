# #3001 stage 4 and #3072: sizing, 2026-12-27

Base bfbe592d6. Labels: SOURCE read in the code; DOCS public documentation as returned by web search, not read page by page; REPORT a forum post. No provider was asked.

## Tier
Tier 2, as stage 3. The change edits the stream reader that the normal chat and the recovery of recorded replies share, and what goes back to a provider inside a tool loop. No stored format changes.

## The old sizing against today's code
- The OpenAI-style loop already has Stop, the server error, the round mark, the live layout and one answer per call (SOURCE, `openAI/requests.ts`, `wrapToolStream`).
- **The route rule needs more than three rows** (SOURCE, `turnScope.ts`). It refuses a pin and an own endpoint. Every DeepSeek catalog entry has an `endpoint` (`api.deepseek.com/beta`), a Custom preset may carry a pin, and OpenRouter and Custom are both provider `AsIs`. The format of `reverse_proxy` comes from `effectiveProxyFormat(pin, db)`, not from the model entry.
- **Lost in a stream** (SOURCE, `chatStreamTransform.ts`): `reasoning_details`, and every field of a call except id, name and arguments, `extra_content` among them. The unstreamed path returns the message unchanged.
- **Thoughts go back in the wrong place** (SOURCE). Only models with a thinking flag get `reasoning_content` back; for all others the `<Thoughts>` block goes back inside `content`.
- **Calls without `index`** (SOURCE for the reader, REPORT for the server). Google's OpenAI-style API is reported to stream calls without `index`. The reader then puts every call in place 0, so two calls become one.
- **A reply without any text** ends as finished on these routes with streaming on or off (SOURCE, `settleTurn`, `parseOpenAIChatBody`). Streaming loses nothing here; no change.
- **Usage.** DOCS: DeepSeek reports it in the last chunk unasked; OpenRouter always reports it (`providerOptions.ts`). Only Custom servers may report none.
- **#3072** (SOURCE): `requestHTTPOpenAI` joins `roundText + '\n\n' + callCode + '\n\n' + next`; `google.ts` does the same in its unstreamed path.

## Documented shapes
- DeepSeek, DOCS: `delta.reasoning_content`; in a request with tools it must go back, else 400.
- OpenRouter, DOCS: `delta.reasoning_details[]` with `type`, `text`, `signature`, `id`, `index`; the sequence goes back unchanged and in order. How streamed pieces are put together again is not documented.
- Google's OpenAI-style API, DOCS: `tool_calls[].extra_content.google.thought_signature`. REPORT: no `index` in a stream.

## Decisions
MC-17150 (DeepSeek early speech), MC-17151 (estimate every request), MC-17152 (refused follow-up), MC-17153 (Google blank lines).

## Not held back
No route needs a captured real reply before it ships. What only a real provider can prove goes to the release check.
