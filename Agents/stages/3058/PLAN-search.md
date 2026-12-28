# L45: the provider's own web search in background runs on Android

Date 2026-12-28. Session schedsearch, branch `claude/schedsearch`, base ebbd17e7f. Tier 1: opt-in feature, no change of a stored shape. Gate 2 by opus-reviewer, because the import of replies changes. MC block 17450 to 17459.

S = `src/ts/process/utility/schedules`.

## Findings (from the source)

- Scheduled requests are sent with `plainReply`, so the preset switch "Search" (`modelTools`) never reaches them. The provider's search is switched on only by an extra request line of the model (Additional Parameters, or a custom model's own lines), normally `tools=json::[...]`. `web_search_options`, OpenRouter `plugins` and search models are not in `tools` and were never refused.
- The Kotlin side never parses a reply. It stores the body byte for byte (limit 32 MiB); the page reads it at import with the same stream readers a run with the app open uses. So no Kotlin code changes.
- The shape of a search request and reply, per format:

| Format | Request entry | Extra in the reply | Reader |
|---|---|---|---|
| Claude | `type: web_search_YYYYMMDD` | `server_tool_use`, `web_search_tool_result`, `citations_delta`, many text blocks; may end with `pause_turn` | joins the text blocks, skips the rest |
| OpenAI Responses | `type: web_search`, `web_search_preview`, both also with a date | `web_search_call` items, `url_citation` annotations | takes the message text |
| Gemini | `{googleSearch: {}}`, `{googleSearchRetrieval: {}}`, also in snake case, as an array or one object | `groundingMetadata` | takes the text parts |
| OpenAI chat | `type: openrouter:web_search`, `web_search`, `browser_search` | `annotations`, top-level result lists | takes `delta.content` |

- Sources and results are dropped by the readers in the same way when the app is open, so both runs show the same.
- Gap: a reply that ends unfinished (Claude `pause_turn`, a call left open, Gemini `TOO_MANY_TOOL_CALLS`) would be stored as complete.

## Change

1. `S/schedulePrepare.ts`: a body is refused as `needs-tools` unless every entry of `tools` is the format's own web search. `functions`, a mixed list, an unknown entry (for example Kimi's `$web_search`, which the app has to answer) and a tool choice without tools stay refused.
2. `S/scheduleIntake.ts`: a replay whose stop reason says the reply is unfinished is stored as `stopped` with its text. With no text the run is recorded as failed, as after a server error.
3. `S/runCopy.ts`: `needs-tools` gets its own words, which name Additional Parameters.

The prepared entry and the stored turn keep their shapes; `stopped` is a turn state every released version reads.

## Tests

Made-up replies as shared files in the Kotlin test resources (`sched/search-replies`): the Kotlin test proves the bytes are stored unchanged, the page test reads the same files through the real replay. Allowed and refused bodies per format. Then a check on a Note 9 with a local fake provider.
