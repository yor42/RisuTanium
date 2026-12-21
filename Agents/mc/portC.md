# Upstream port batch C rulings (2026-12-21)

Source: batch C ticket session (#2473, #2476, #2480, #2490, #2491). MC block 14340..14349 (14341..14349 unused).

### MC-14340 — Google search MCP custom address is https-only; the key is never sent over http, 2026-12-21

Kind: product ruling

- Tag: mcp, security, upstream. Question: may the Google search MCP call another Custom Search address (upstream 4bed0d384, #1740), and over which schemes?
- Ruling (maintainer ruling MC-14274 in the #2448 session, restated for this ticket): ported as `baseUrl` in the `google-search-creds` value of the rtb `side.google-search` store. Only https addresses without a login, query or fragment are accepted. The address is validated when typed, when a saved credential is loaded and again when the request URL is built, so a saved http address (restored backup, hand edit) is refused and the key is never sent over http. A blank address and credentials saved before this field existed keep calling Google. No `.bin` translation is added: the fork keeps no upstream-shaped copy of this store beyond the rtb side store, and the field travels inside the store's value unchanged.
- Applies at: `src/ts/process/mcp/googlesearchclient.ts`.

### MC-14341 — Google search custom address: server-issued redirects are not handled, 2026-12-21

Kind: product ruling

- Tag: mcp, security. Question (opus-reviewer Q1): does "the key is never sent over http" also cover a redirect the user's chosen https server issues to an http address, which the Tauri reqwest client and the browser fetch follow (and which carries the key only if that server writes it into Location)?
- Ruling (maintainer, "Never / not wanted"): redirects are not handled for this client. The rule covers the addresses the app itself sends to; the chosen server already holds the key.
- Applies at: `src/ts/process/mcp/googlesearchclient.ts`; no `libraryNativeFetch` routing.
