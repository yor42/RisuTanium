# MC entries from t1sec (#2470 T1 and rider #2632, 2026-12-22)

Block MC-14895..MC-14899 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14895 — The MCP OAuth helper state is checked only when the helper returns one, 2026-12-22

Kind: product ruling

- Source: maintainer ruling on #2448 Q1 (2026-12-22), recorded on #2470, plus the null case decided in this session.
- A helper response whose `state` differs from the one sent is rejected with `OAuth state mismatch` before any token request. A response with no `state`, or with `state: null`, is accepted as before, so existing helper logins keep working. Plugin-added providers are not touched (MC-14640).

### MC-14896 — MCP SSE streams accept CRLF, CR and LF line ends, space-less `data:` and `event:`, and join data lines, 2026-12-22

Kind: product ruling

- Source: maintainer ruling on #2448 Q1 (2026-12-22). `connectSSE` parses events through a pure splitter: a CR at the end of a chunk waits for the next chunk, one optional space after the colon is dropped, several `data:` lines of one event join with newlines.

### MC-14897 — Chat and Gemini stream lines accept `data:` with an optional space and a trailing CR; LF stays the only line end, 2026-12-22

Kind: product ruling

- Source: #2632 rider, narrowed after Gate 1 (the full event-aware rewrite would change what stored stream records replay to; `streamReplay` is a persisted-read path). `applyLine` (chat) strips one trailing CR and accepts `data:X` like `data: X`; `applyGeminiLine` accepts `data:`, and a line that is exactly `data:` is not a data line. Commit points, `[DONE]`, usage and the replay result of LF `data: ` records are unchanged. `responsesStreamTransform` is unchanged. Three rows of the frozen stream-equivalence corpus were re-baselined because they pinned the old behaviour (space-less data, a CRLF `[DONE]`); the new behaviour has its own tests.

### MC-14898 — Multi-line `data:` join and bare-CR line ends for chat and Gemini streams are deferred, 2026-12-22

Kind: scope cut

- Decided only to bound this ticket (maintainer answer to "Not in this ticket, build later", 2026-12-22). Deferred: joining several `data:` lines of one event in the chat and Gemini parsers (upstream 04fe15a89), bare CR as a line end, and bare-CR event separators in `responsesStreamTransform`. No in-app provider emits multi-line data today. Follow-up issue: #2661. Not a "never".

### MC-14899 — fetchNative logs the response on the userscript, proxy and plain routes through a capped, redacting pull pump, 2026-12-22

Kind: product ruling

- Source: #2632 rider (second half of upstream a035cef81): the maintainer ruled on 2026-12-22 that the rider logs responses with redaction. The row's response is written once, when the body ends, errors or is cancelled; the text is redacted first, then cut to 2 MiB counted in bytes, with the truncation marker appended after redaction. Binary content types store `[Binary Response]`; 204, 205, 304 and empty bodies store an empty string; status and success are set. Requests with `logFetch:false` stay unlogged (MC-8895).
- Design choices of this session, not ruled by the maintainer: the upstream 2 MiB cap and `[Binary Response]` marker, and that the wrapped response keeps the status, statusText and headers it was given (the proxy route builds its response without a statusText, so that stays empty) but loses `url` and `redirected` (no `fetchNative` caller reads them, and the proxy route already lost them), and a body that errors keeps its partial redacted text with no error marker.
