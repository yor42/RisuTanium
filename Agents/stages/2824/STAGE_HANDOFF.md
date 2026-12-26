# #2824 stage handoff: scheduled runs use MCP sign-ins on a Node server

Branch `claude/runneroauth`, PR #3014, Tier 2, one PR (built as 1 server, 2 open pages, 3 runs and card). Rulings: MC-16800 to MC-16802 (`Agents/mc/runneroauth.md`). MC-16803 to MC-16809 are unused.

## What it does
- A schedule can tick an MCP server the person signed in to with OAuth, and its runs list and call that server's tools. Ticks made before this change start working (MC-16802); a new sign-in keeps the tick (MC-16801).
- The Node server keeps the newest refresh token of each sign-in in `save/__mcp-tokens.json` and renews one at a time per MCP server (MC-16800). It writes the new token to the file before it answers.
- A run never starts a sign-in and never writes the save. Without a usable sign-in it goes on and reports "needs a sign-in"; when the renewal fails for the moment it reports "couldn't be reached" or "took too long to answer".

## Decisions in the code
- `server/node/mcpTokens.cjs`: the file, the queue per id and the refresh request, under the destination rules of `/proxy-library`. An entry belongs to a sign-in by all five of id, url, clientId, tokenUrl and at. The client secret is never stored there. `known` holds hashes of up to 1024 refresh tokens a saved copy may hold; a page's token that is not among them may be newer (a restored `.rtb`, a rollback), so the page keeps it and it is tried first.
- Routes: `/api/mcp-oauth/token` (pages and the paired runner; the runner gets no refresh token), `sync` and `forget` (pages only). Capability `mcpTokens: 1`.
- `src/ts/process/mcp/library/mcpOAuthNode.ts` sends the requests; `mcpOAuthStore.ts` stays the one owner of the slots. A page copies the newest token when it uses the sign-in, once on load (with a sweep) and before a full `.rtb`. It writes only while the slot still holds the value it sent.
- `runServices.ts` notes why the sign-in source gave no token. The per-schedule pick stays the only permission.
- Without the route (an older server) attended pages renew as before; the runner page never renews by itself.

## Evidence (this folder)
`SIZING.md`, `GRILL.md`, `PLAN.md`, `g1-r1.md`, `G1-DISPOSITIONS.md`, `impl-1.md` to `impl-3.md`, `mutants-2.md`, `l10n.md`, `g2-r1.md` ([EDITORIAL]), `G2-DISPOSITIONS.md`, `rem-1.md` `g2-r2.md` ([REJECT]: the list was too short), `rem-2.md` and `g2-r3.md` (the re-check of that fix).

## Limits
- Not tried with a real provider or a real runner page.
- A new sign-in is needed when the server process dies between the provider's answer and the file write.
- An old tab left open across the update can clear the saved sign-in; the next page load brings it back while the server's token is live. After a rollback to 0.1.5 a new sign-in is needed when a run renewed since the last page copy.
- A `.rtb` or a rollback from before the server knew the sign-in, or more than 1024 renewals old, brings back a used token, which is tried first. A provider that ends the whole sign-in on reuse, or that answers something other than `invalid_grant`, then needs a new sign-in, as before this change.
- When `save/__mcp-tokens.json` cannot be read, runs report "couldn't be reached" until the person signs in again.
- A server removed or unticked in the moment a run waits for its token may still get that run's first request.
- A `.rtb` moved to another device shares one rotating sign-in with this server; whichever renews first can end the other.
- A provider that gives no refresh token: runs report "needs a sign-in" once no access token is held.
- Two pages that copy two different new tokens within seconds show the existing "changed on both pages" question; either answer is fine.

## Next
Local program servers for scheduled runs are #2623. They plug into `recordReason` in `runServices.ts` (`program`).
