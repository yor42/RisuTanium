# #3064: desktop Claude requests without streaming were refused

Branch `claude/claudecors`, one PR, Tier 1 bug fix. Nothing follows in this ticket.

## Cause
`tauri-plugin-http` 2.10.0 (`src/commands.rs`, built without `unsafe-headers`) appends an `Origin` header to every request and drops one the page names. `requestClaudeUnstreamed` went through it on desktop. Anthropic treats a request with `Origin` as one from a browser.

## Decision: another route, not the header
- `GlobalFetchArgs.withoutOrigin` sends a non-streamed request over the native event route (`fetchWithNativeEvents`), which streamed and batched Claude requests on desktop and every Claude request on Android already use. It adds no `Origin`.
- The header `anthropic-dangerous-direct-browser-access` was not chosen: Anthropic's page "API and data retention" says that organisations with zero data retention cannot call the API from a browser, because it rejects their cross-origin requests.
- A new flag, not a wider `deliverWhileFrozen`: that one is set for every provider and would move all of them on desktop.

## What the route changes on desktop
Same: no time limit, at most 10 redirects, system proxy, TLS backend, User-Agent, interceptors (run once, in `globalFetch`), the request log, JSON and error results. Different: no `Origin`, no cookie jar, and a header that the plugin drops as forbidden (a custom `header::` line such as `Cookie`) is now sent, as it already was for a streamed request. A header value with a non-ASCII character is now refused with an error, also as for a streamed request.

## Changed
- `src/ts/globalApi.svelte.ts`: the flag and the route condition.
- `src/ts/process/request/anthropic.ts`: the unstreamed request (Anthropic, Vertex Claude, custom Anthropic-format addresses).
- `src/ts/observer.svelte.ts`: the cache keep-alive had the same fault. It also no longer repeats `stream: true`: that reply is not JSON, reads as failed and would be sent up to four times. It now reaches Anthropic on desktop and Android, so its requests are billed; it runs only with the setting `claudeRetrivalCaching`.
- `src/ts/connections/connectionTest.ts`: the Anthropic connection test.

## Not changed
- Node server and web page: not affected, they do not use the plugin and the Node proxy sends only the headers the request names.
- Bedrock without streaming: the WebView's own fetch, as upstream.
- Other providers without streaming on desktop still send `Origin`, and so does a plugin's `risuFetch`.

## Not tested here
A real Anthropic request. Lane A repeats that step with the maintainer's key.
