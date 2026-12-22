# #2663 — provider stop-shape check (follow-up of #2544 / PR #2662)

Method: public documentation only (no provider API request, no key). The `web-fetch` agent cannot be registered with the workflow controller (it is not an eligible role), so the docs were read through `WebSearch` over the official doc domains. The results are search-engine summaries of the doc pages, not verbatim page fetches. Confidence: medium-high; the shapes below agree across several doc pages.

| Field | Doc URL | Documented shape | Our parser | Result |
|---|---|---|---|---|
| Stream event `response.incomplete` | https://developers.openai.com/api/reference/resources/responses/streaming-events/ | Event carries the full `response` object; example payload has `"incomplete_details": {"reason": "max_output_tokens"}` and `sequence_number` | `src/ts/process/request/openAI/responsesStreamTransform.ts:249` reads `event.response?.incomplete_details?.reason` | match |
| Non-stream `status: incomplete` + `incomplete_details.reason` | https://developers.openai.com/api/docs/guides/reasoning | Generation hitting the limit ends with `status: incomplete`, `incomplete_details.reason: max_output_tokens` | `src/ts/process/request/openAI/responses.ts:460` | match |
| `incomplete_details.reason` enum | https://developers.openai.com/api/reference/resources/responses/streaming-events/ | `max_output_tokens`, `max_messages`, `content_filter`, `steered` | Only `max_output_tokens` counts as truncated (`finishReason.ts:9`); every other reason is an error (non-stream) or a non-truncated stop reason (stream) | match (other reasons are deliberately not truncation) |
| Anthropic `stop_reason: model_context_window_exceeded` | https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons | Generation stopped at the model context window; treat as truncated, text still valid. Claude 4.5+ (earlier models need beta header) | `src/ts/process/request/finishReason.ts:9` | match |
| Anthropic streaming location | https://docs.anthropic.com/en/api/handling-stop-reasons | Appears only in `message_delta` (`delta.stop_reason`); null in `message_start` | `src/ts/process/request/anthropicStreamRead.ts:69` reads `parsedData?.delta?.stop_reason` | match |
| Anthropic non-stream `stop_reason` | same | Top-level `stop_reason` on the message | `src/ts/process/request/anthropic.ts:607,613,1291,1297` | match |

Outcome: no mismatch, no code or fixture change. Existing fixtures (`requests.responses.test.ts`, `streamReplayProviders.test.ts`, `usageNonStream.test.ts`) already use these shapes.
