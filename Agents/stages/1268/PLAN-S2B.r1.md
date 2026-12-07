STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1268 S2b plan: OAuth sign-in for library (workspace) MCP HTTP servers (stages S2b-1, S2b-2)

Base: worktree 1268-s2b at origin/main 59e09dcd8 (clean except the untracked Agents/mc/1268-s2b.md). Paths are under src/ts/ unless given in full. Line numbers are at 59e09dcd8. Nothing was executed; every regression reproducer is DESIGNED, NOT DEMONSTRATED. Binding inputs: MC-8890..MC-8897 (Agents/mc/1268-s2b.md), PLAN.md section g, O2/O3, T-1..T-7, I7, I9, "OAuth plan inputs", the S3s amendments, and the S3h/S4 handoffs.

## Summary
1. S2b-1 (token owner): new `process/mcp/library/mcpOAuthStore.ts` holds the access token in memory per entry, refreshes once at a time per entry (single flight) against the stored token URL only, and hands the bearer to the transport. The transport attaches it, retries once after a 401, and adds `Authorization` to `redactHeaders`. A separate OAuth path in libraryTransport.ts (`createOAuthEgress`) sends OAuth requests with fetch logging off, refuses cross-origin redirects and never carries slot headers. The writer gains an `oauth-write` branch that creates the two OAuth slots, a checked slot-value writer, and a sign-out branch that calls `invalidateServerClients`. S2b-1 adds no locale keys.
2. S2b-2 (interactive sign-in): new pure `mcpOAuthFlow.ts`, where S2b-1 already put the token, refresh and error parsing, adds discovery validation, PKCE and state. New `mcpOAuthSignIn.ts` runs probe → metadata → confirmations → registration → browser → pasted address → state compare → code exchange → commit through S2b-1's writer. About 11 en.ts keys plus the 7 locales.
3. `mcplib.ts`, `oauthLogin`, `authRefreshes` and the module path stay byte-identical (T63, MC-175). The 401 retry lives in the transport, so `MCPClient` keeps exactly `{send, oauth:'off'}` (T-7).
4. Restore does not bump the epoch (sizing, REOPENED: runServerClients.ts:250-271 is the only bump; its callers are the model, workspaceConfig and workspaceModel). So every OAuth write rechecks the live record's `oauth` binding (`url`, `clientId`, `tokenUrl`, `at`), `oauth.url === http.url` and the carrier object's identity in the same synchronous step as the write.
5. Open items: O-1 sign-in on a record with a header or bearer slot; O-2 credential-free metadata requests to another origin before the confirmation; O-3 a gap in the client-reuse trigger. Plus four orchestrator-level notes (O-4..O-7).

## Requirements and scope
In: everything MC-8890..8897 and section g require for library HTTP servers on Tauri (desktop and Android). That covers the owner, refresh, sign-out, the transport bearer, the OAuth egress, the writer branches, discovery (authorization-server metadata at the origin, protected-resource metadata named by the 401, `resource`), dynamic client registration, PKCE S256, the pasted loopback address with a state compare, the confirmations, the notices and the locales.
Out: the sign-in and sign-out buttons and the library page (S5, MC-8893); module OAuth and the helper (T63); revocation (MC-8897); manual client entry (MC-8892); any native listener, intent filter or deep link (MC-8890); hosted Node and the plain web page (the transport refuses there, libraryTransport.ts:97-99); OpenID discovery; `mcplib.ts` edits. PLAN Expected files S2b listed mcplib provisionally; this plan drops it.

## Approach and stages

### S2b-1: owner, refresh, sign-out, transport bearer, OAuth egress, writer
**Writer (`process/mcp/library/mcpServerModel.svelte.ts`, critical: persisted write).**
- `oauth-write` change becomes `{ oauth: {url, clientId, tokenUrl, at}, values: { refresh: string, clientSecret: string } }`. The type at :80 and the branch at :399-404 change.
- It refuses with a new `ModelRefusalReason` `'oauth'` unless all of these hold:
  - `stored.kind === 'http'`;
  - `oauth.url === stored.http.url` (I9 at the write);
  - `tokenUrl` parses with no userinfo and no fragment, and is `https:`, or `http:` only when `stored.http.url` is `http:` and the origin is the same (MC-8891, MC-8894);
  - `clientId` is 1..1024 characters;
  - `at` is finite.
- It commits `oauth` plus exactly two app slots built fresh with `key ''`: `{id:'mcp:<id>:oauth-refresh', slot:'oauth-refresh', use:'oauth-refresh'}` and `{id:'mcp:<id>:oauth-client-secret', slot:'oauth-client-secret', use:'oauth-client-secret'}`, labelled through `slotLabel`. User slots are copied unchanged and any earlier OAuth slots are replaced. The record goes in as a new array (:437) and nothing else changes.
- Only after the commit are both values written, `''` included, through `setConnectionKey` on the live carriers re-found by id through `vaultCarriers` (the `applySlotValues` pattern, :145-153). Writing both always supersedes any stale pending wrap for those ids (keyVaultStore.svelte.ts:336, `pending.delete(id)`).
- It never mints `rev` and never invalidates.
- New `writeOAuthSlotValue(id, expect: {binding, carrier}, use, value)` is the only post-sign-in writer of an OAuth slot value (rotation, `invalid_grant` clear). In one synchronous step it runs `guardRefusal()`, finds the live record (readable, not shared), and requires live `oauth` equal to `expect.binding` field by field, `oauth.url === http.url`, and the carrier found by id through `vaultCarriers` to be the same object as `expect.carrier` (`===`; a restore builds new objects). Then it calls `setConnectionKey`. Otherwise it refuses and writes nothing.
- `sign-out` (:405-409) works as follows:
  - It keeps today's commit (removes `oauth` and the OAuth slots).
  - Then it calls `setConnectionKey(oldSlot, '')` on each removed, now detached OAuth slot object. That drops any pending wrap by id and touches only detached objects (keyVaultStore.svelte.ts:336-343).
  - Then it always calls `invalidateServerClients(id)`, which bumps the epoch, closes run clients and marks `run.changed` (MC-8897, MC-8684). Today only a changed `rev` invalidates (:440-442).
- `validateServerDefinition` (mcpServerRecord.ts:563-580) also refuses a user slot whose `slot` is `oauth-refresh` or `oauth-client-secret` (new reason `'slot-name'`). Otherwise a later `oauth-write` or user edit would make the record unreadable through the duplicate-name rule (mcpServerRecord.ts:196-198). Record v1 is provisional until S5 (PLAN :173) and no writer UI exists, so no stored record is affected. The reader does not change.

**Pure wire helpers (`process/mcp/library/mcpOAuthFlow.ts`, new, no IO).** S2b-1 part:
- `refreshForm({refreshToken, clientId, clientSecret, authMethod, resource})`;
- `parseTokenResponse(status, contentType, text)` → `{ok, accessToken, tokenType, refreshToken?, expiresIn?}`, or `{error:'invalid_grant'|'invalid_client'|'other'|'malformed'}`. It requires JSON, an `access_token` string and `token_type` absent or case-insensitively `bearer`, and parses an error body only on 400/401;
- `endpointAllowed(url, serverUrl, approvedOrigins)` implementing MC-8891/8894.

**OAuth egress (`process/mcp/libraryTransport.ts`, new export `createOAuthEgress`, critical: security boundary).**
- It is a separate function in the same file, so `libraryNativeFetch` keeps exactly two callers (T33b, gateBypassInventory.test.ts:89-96).
- `request(url, {method:'GET'|'POST', form?|json?, basic?: [id, secret]}, rule: {allowed: (origin) => boolean, signal})` returns a bounded result `{status, contentType, wwwAuthenticate, text}`. Text is capped at 64 KiB; over the cap the call fails as `'oversize'`.
- It refuses a URL with userinfo, or one whose origin is not allowed by the caller's rule. It never takes slots or a bearer. It builds headers itself (`Accept`, `Content-Type`, and `Authorization: Basic` only from `basic`).
- It always passes `redactHeaders:['Authorization']`, `sameOriginRedirects:true` (through `libraryNativeFetch`) and log off. It refuses outside Tauri and aborts on its signal plus its own 30 s timeout.
- `allowPrivate(url) = global toggle || hasServerLanConsent(entryId, url)` (mcpServerNetworkConsent.ts:112), so only the server's own origin inherits the server's LAN consent.
- `network/untrustedFetch.ts`: `libraryNativeFetch`'s policy parameter gains `log?: false`, mapped to `nativeArg.logFetch = false` (fetchNative honours it at globalApi.svelte.ts:3063-3076; the response log at :3249 is skipped when `logEntry` is undefined). The `vertexToken.ts` precedent applies. Only the egress sets it.

**Transport bearer (`libraryTransport.ts` `createLibraryTransport`).**
- `TransportSpec` gains `bearer?: BearerSource`, with `BearerSource = { current(signal): Promise<BearerOutcome>, renew(stale, signal): Promise<BearerOutcome> }` and `BearerOutcome = {token} | {fail:'auth-required'|'secret-unavailable'}`.
- With `bearer`, `redactHeaders` includes `Authorization` (today it is empty when only OAuth is in use, :64-73, :145-147), and the caller's `Authorization` is still stripped (:111-116).
- Per send: after the origin check, it awaits `current(closedSignal)`, then rechecks `closed`. A failure records the kind and throws without sending (no unauthenticated request).
- On a 401, it calls `renew(token)`. If renew yields a different token, it cancels the 401 body and resends the same string body once. Otherwise it returns the 401 and records `auth-required` (:169-171). There is never a second retry.
- `close()` drops the bearer reference (:182-196), so a closed transport never calls the owner.
- `TransportFailure` gains `'secret-unavailable'`, and `failureNotice` (runServerTools.ts:209-221) maps it to the existing `secretUnavailable` notice. `auth-required` keeps `needsSignIn` (en.ts:5890).

**Owner (`process/mcp/library/mcpOAuthStore.ts`, new, critical: security boundary).**
- State per entry, in memory only: `{binding, carrier, token, expiresAt, fromRefresh, proven, gen}` plus `refreshing: Map<entryId, {promise, gen, epoch, controller}>`.
- `bearerFor(entryId, boundUrl): BearerSource | null`. It returns null unless the live record has `oauth`, `oauth.url === http.url === boundUrl`, and no user slot of use `header` or `bearer` (M27).
- `current`:
  - It serves the cached token when the cached binding and carrier equal the live ones and the token is not within 30 s of `expires_in`.
  - Otherwise it joins or starts the single-flight refresh. The owner does not abort that refresh on a run Stop: the caller races it against its own `closedSignal`, so stop-then-resend shares it (M54).
- `renew(stale)`:
  - When the cache holds a different, valid token, it returns that token.
  - When `stale` came from a refresh and never got a non-401 answer (`proven` false), it drops the cache and returns `auth-required`. This bounds a server that rejects every token to one refresh per token.
  - Otherwise it refreshes.
  - The transport sets `proven` through a small `markProven(token)` callback on the first non-401 response.
- Refresh:
  - It reads the refresh and client-secret carriers through `vaultCarriers` and `connectionKey`. A `VaultKeyUnavailableError` gives `secret-unavailable` and keeps everything. An empty refresh value gives `auth-required`.
  - It POSTs `refreshForm` only to `binding.tokenUrl`, through the egress with `allowed = origin === new URL(tokenUrl).origin` and an exact URL check.
  - Before using a result, it requires an unchanged entry epoch (`readServerStamp(id,'').epoch`, runServerClients.ts:47-52), an unchanged `gen`, and `writeOAuthSlotValue`'s binding and carrier check.
  - On success it caches the token. A rotated `refresh_token` goes through `writeOAuthSlotValue(...,'oauth-refresh', new)`; a refused write discards the token as well.
  - On `invalid_grant` it calls `writeOAuthSlotValue(...,'oauth-refresh','')` and keeps `oauth` and the client secret (MC-8896). Any other error, network failure, redirect refusal or timeout keeps everything.
  - Both outcomes return `auth-required`.
- `onServerInvalidated` listener (runServerClients.ts:281), registered at module load like workspaceStdio.ts: for an unscoped invalidation it bumps `gen`, drops the cache and aborts a pending refresh. A scoped (workspace disable) invalidation changes nothing.
- `completeSignIn(entryId, start: {binding inputs, epoch, gen, httpUrl}, tokens)` is the S2b-2 commit:
  - It rechecks the epoch, `gen`, the live `http.url === start.httpUrl` and readable-not-shared, then calls `writeServerRecord(id, {oauth, values}, 'oauth-write')`.
  - On `ok` it bumps `gen` (stale refreshes discard) and caches the access token with the new binding and carrier.
  - It does not invalidate: a running reply's next request uses the new bearer through `current`.
- `signOutServer(entryId)`: bumps `gen`, drops the cache, aborts the refresh, then calls `writeServerRecord(id, {}, 'sign-out')`. The writer invalidates, and the listener repeats the drop idempotently.

**Run path (`process/utility/runServerTools.ts`).** `prepareHttpRef` (:497-579) leaves slot reading unchanged and, after the defHash recheck (:569-572), sets `bearerFor(ref.id, admission.url)`. The `build` closure (:356-363) passes `bearer` into `createLibraryTransport`. Nothing copies a refresh token into the run. The listing still sets `ref.slots = []` (:376-380).

**T51 (`process/mcp/tests/mcpWriterInventory.test.ts`).** `writeServerRecord` becomes `[MODEL, OWNER]`. `writeOAuthSlotValue` is added and named only in `[MODEL, OWNER]`. The `oauth =` and `delete ….oauth` rows stay `[MODEL, reader]` and `[MODEL]`, so the owner never builds the object itself; the model does. T33b importers gain the owner and, in S2b-2, `mcpOAuthSignIn.ts`.

### S2b-2: interactive sign-in, pasted address, notices
**Pure (`mcpOAuthFlow.ts` additions).**
- `parseWwwAuthenticate(value)` reads a Bearer challenge and returns `resource_metadata`, `scope` and `error`.
- `validateResourceMetadata(json, serverUrl)`: `resource` has the server's origin and is a path prefix of the server URL, and `authorization_servers[0]` is an https issuer.
- `asMetadataUrl(issuer)` applies RFC 8414 path insertion. The origin-level fallback is `<server origin>/.well-known/oauth-authorization-server`, as today in the module (mcplib.ts:764-782).
- `validateAsMetadata(json, expectedIssuer)`:
  - The JSON is an object and `issuer` equals the expected issuer. For the origin fallback, the issuer origin equals the server origin.
  - `authorization_endpoint` and `token_endpoint` are present.
  - A missing `registration_endpoint` gives the named failure `no-registration` (MC-8892).
  - `code_challenge_methods_supported`, when present, must include `S256`.
  - Every endpoint passes `endpointAllowed` for scheme, userinfo and fragment.
- `pkcePair()`: 32 bytes from `crypto.getRandomValues`, base64url verifier, S256 challenge through `crypto.subtle.digest`. The module's two-UUID verifier is not reused.
- `newState()`: 32 bytes, base64url.
- `registrationBody(redirectUri)`: `client_name`, `redirect_uris:[REDIRECT]`, `grant_types:['authorization_code','refresh_token']`, `response_types:['code']`, `token_endpoint_auth_method:'none'`. `parseRegistration` accepts 200 or 201 with `client_id`. An optional `client_secret` comes with its `token_endpoint_auth_method` (`none`, `client_secret_post` or `client_secret_basic`; any other value is the named failure `unsupported-client`).
- `authorizationUrl(...)` appends `response_type=code`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, `state` and `resource=<server URL>` to the endpoint's existing query, plus `scope` only when the 401 challenge named one.
- `parsePastedAddress(text, REDIRECT, expectedState)`:
  - The text must parse as a URL whose origin and path equal `REDIRECT`'s. Otherwise the result is `wrong-address`.
  - It then checks `error` (`denied` for `access_denied`, else `failed`), then compares `state` (`state-mismatch`), then reads `code`.
  - `iss`, when present, must equal the issuer.
- `REDIRECT` is one constant `http://127.0.0.1:<fixed port>/risutanium-oauth`. The port is not a browser-restricted port. D10 runs with this exact constant, and the app never listens on it (MC-8890). `resource` is always sent, since RFC 6749 servers ignore unknown parameters (own knowledge, flagged).

**Flow (`process/mcp/library/mcpOAuthSignIn.ts`, new).** `signInServer(entryId, ui = defaultUi)` returns `{ok:true} | {ok:false, reason}`. `ui` is `{confirm(text), askAddress(text), open(url)}`, defaulting to `alertConfirm`, `alertInput` (alert.ts:443, :464) and `openURL` (globalApi.svelte.ts:2406-2422). S5 calls it, and tests inject `ui`. Only one sign-in per entry at a time; a second call gives `busy`. Steps:
1. Guards:
   - Tauri only (`app-only`).
   - The record is readable, `http` and not shared.
   - No user header or bearer slot (O-1).
   - `admitServerUrl(url, global || hasServerLanConsent)` is ok. For `http:` that is admission under the existing loopback or LAN rule (O-7).
   - It records `{epoch, gen, httpUrl}`.
2. Probe: one unauthenticated JSON-RPC `initialize` POST to the server URL through the egress, pinned to the server origin.
   - 2xx gives `not-needed`. Anything other than 401 gives `failed`.
   - On a 401 it reads `WWW-Authenticate`. Native passes every response header, but a repeated header name keeps one value (streamed_fetch.rs:750-758, REOPENED).
3. Metadata (credential-free GETs, O-2):
   - With `resource_metadata`, it fetches that URL (https, no userinfo), validates it, then fetches the issuer's AS metadata.
   - Without it, it uses the origin-level AS metadata.
   - Any validation failure is named.
4. Confirmations (MC-8891, MC-8894):
   - `hosts` is the set of hosts of the authorization, registration and token endpoints, plus metadata hosts, that differ from the server's origin.
   - https server with an empty set: no question.
   - https server with a non-empty set: one confirmation naming the server host and every host. `URL.host` is ASCII/punycode.
   - http server: every endpoint must be on the server origin (otherwise `endpoint-refused`) and one clear-text confirmation is shown.
   - Cancel at either confirmation gives `declined`, with no further request and no write.
5. Client:
   - It reuses the stored `oauth.clientId` and client-secret slot value only when the live `oauth.url === http.url` and the stored `oauth.tokenUrl` equals the discovered `token_endpoint`. Otherwise it registers through the egress (registration origin approved in step 4).
   - Re-registration on rejection: if the token endpoint answers `invalid_client` for a reused client, it registers once and restarts at step 6 (O-3).
6. Browser and paste: it builds `pkcePair`, `state` and the authorization URL, calls `ui.open(url)`, then `ui.askAddress(prompt)`. Cancel gives `cancelled`. It parses the pasted address against the stored state. The verifier and state stay in this call only and are never stored or logged.
7. Exchange: it rechecks the epoch, `gen` and the live `http.url`, then POSTs `grant_type=authorization_code, code, redirect_uri, client_id, code_verifier, resource` (plus the secret per auth method) to `token_endpoint` through the egress. It then parses the result.
8. Commit: `completeSignIn` (S2b-1) with `oauth = {url: httpUrl, clientId, tokenUrl: token_endpoint, at: now}` and `values = {refresh: refresh_token ?? '', clientSecret: secret ?? ''}`. A missing `refresh_token` leaves sign-in valid for this page session only.
9. Notices: `ui` shows the outcome text.

## Expected files
- S2b-1, new: `process/mcp/library/mcpOAuthStore.ts`, `process/mcp/library/mcpOAuthFlow.ts`, tests under `process/mcp/library/tests/` and `process/mcp/tests/`.
- S2b-1, changed: `process/mcp/libraryTransport.ts`; `network/untrustedFetch.ts`; `process/mcp/library/mcpServerModel.svelte.ts`; `process/mcp/library/mcpServerRecord.ts` (validation only: `'slot-name'`); `process/utility/runServerTools.ts`; `process/mcp/tests/{mcpWriterInventory,gateBypassInventory}.test.ts`; `process/mcp/library/tests/mcpServerModel.svelte.test.ts` (T46 change shape).
- S2b-2, new: `process/mcp/library/mcpOAuthSignIn.ts` and its tests.
- S2b-2, changed: `mcpOAuthFlow.ts`, `src/lang/en.ts`, 7 locales (translator), gateBypassInventory (importer).
- Not touched: `mcplib.ts`, `mcp.ts`, `runServerClients.ts` (its exports suffice), `src-tauri/**`, `AndroidManifest.xml`, `secretFields.ts`, `.rtb`/`.bin` code, the record reader.
- Ownership: one coder per stage in the S2b worktree; the translator owns the 7 locale files in S2b-2.

## Invariants and compatibility
- I9: a bearer is attached only when the live `oauth.url === http.url ===` the transport's bound URL. Refresh goes only to the stored `tokenUrl`. The writer refuses an `oauth` whose `url` is not `http.url` or whose `tokenUrl` breaks MC-8891/8894.
- O3: one owner per entry, single-flight refresh, access token in memory only, every write rechecked against epoch, `gen`, binding and carrier identity, never `authRefreshes`, no `rev` from OAuth writes, sign-out invalidates.
- T-1/T-4/T-5: every OAuth request goes through `createOAuthEgress` (sets `sameOriginRedirects`, `redactHeaders` and log off, carries no slot header); every MCP request with a bearer goes through the transport.
- I7: no token, code, verifier, state or client secret in the fetch log, notices, `.bin`, `authRefreshes`, defHash, grants or audit. Pasted addresses are never logged.
- N1: defHash excludes OAuth (mcpServerHash.ts:19), so sign-in, refresh and sign-out keep always grants. N3: no run opens a browser, a dialog or a helper.
- MC-175 / T63: module OAuth is unchanged. MC-350: the reader is unchanged and unreadable records are never written. Record format: no new key (the slot `use` values and `oauth` shape are reserved since S1). `.rtb` carries OAuth slots through `mcpSlotCarriers` (mcpServerRecord.ts:396-419); `.bin` drops the field (S1); MC-3074/3076 apply to OAuth slots like any carrier.
- Dirty tracking: record commits assign a new array (:437); vault value writes land in place on the live carrier and reach effect 6a (PLAN c). No new persisted path.

## Acceptance scenarios
- AS1 (S2b-1) A record signed in through the real writer and given a refresh value lists tools: one refresh POST to `tokenUrl`, `Authorization: Bearer <access>` on MCP requests, the access token never persisted, a rotated refresh token saved in the slot, defHash unchanged, the always grant still covers.
- AS2 (S2b-1) Refresh failure:
  - a network error, 5xx, refused redirect or timeout keeps the slots and `oauth`;
  - `invalid_grant` empties only the refresh slot and keeps `oauth` and the client secret;
  - in both cases the server is skipped with `needsSignIn`, the others list, and no dialog, browser, helper request or `authRefreshes` write happens.
- AS3 (S2b-1) Sign-out removes `oauth` and both OAuth slots locally and makes no network request. A running reply's next call to that server is refused as changed (MC-8684). The next run sends no bearer. Always grants stay listed and valid.
- AS4 (S2b-1) Concurrency:
  - two concurrent listings make one refresh POST, as does Stop-then-resend;
  - sign-out, a URL edit, removal or a restore while a refresh is pending leaves no write, no cached token and no request with the new token.
- AS5 (S2b-1) OAuth egress: only to allowed origins, with no slot header, logging off (canary), redirect refused (no POST at the second host), Tauri only.
- AS6 (S2b-1) M27/I9: a header or bearer slot means no OAuth; a crafted or restored `oauth.url ≠ http.url` means no bearer and no refresh.
- AS7 (S2b-1) A full `.rtb` carries the OAuth slot envelopes; module OAuth is unchanged.
- AS8 (S2b-2) Discovery: 401 → resource metadata → AS metadata; origin fallback; issuer, resource, https and S256 checks; named failures (`no-registration`, `endpoint-refused`, `not-needed`).
- AS9 (S2b-2) Confirmations: same-origin https asks nothing; another origin asks once, naming every host; declining contacts none of them; an http server needs admission, same-origin endpoints and the clear-text confirmation.
- AS10 (S2b-2) Registration with `none` plus PKCE; reuse rule; re-registration on `invalid_client`.
- AS11 (S2b-2) Paste: correct address → exchange; wrong address, state mismatch or an `error` parameter → no exchange; cancel writes nothing; no request to account.sionyw.com.
- AS12 (S2b-2) An edit, removal, sign-out or restore while the paste prompt is open → no commit.
- AS13 (S2b-2) Locale parity and copy rules.

## Required tests
Classes: RR regression reproducer (pre-fix base 59e09dcd8, failing on the intended assertion through existing exports; DESIGNED, NOT DEMONSTRATED); CG compatibility guard (passes before and after); NM new-module guard (no valid pre-fix run; mutants falsify it); DX diagnostic. Fixtures (MC-329): records only from `addServerRecord` plus `writeServerRecord(...,'oauth-write')`, with slot values through the writer; restore cases use the runServerRestoreFixture.svelte.test.ts real full-`.rtb` pattern; network uses the transport `fetch` seam or the egress seam plus a recording fake AS; the log canary uses real `fetchNative` with the Tauri native layer mocked (globalApi.requestLogRedact.svelte.test.ts pattern).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| W1 | `oauth-write` refuses `oauth.url ≠ http.url`, an http `tokenUrl` on an https server, an other-origin http `tokenUrl`, userinfo, empty clientId | RR | 59e09dcd8: each commits (`ok`), the branch at :399-404 does not validate | model test, S1 writer record |
| W2 | `oauth-write` creates exactly the two OAuth slots (ids, uses, `key ''`), then writes both values; user slots unchanged; no `rev`; no invalidation | RR | 59e09dcd8: no OAuth slot in `secrets` | model test + vault mock |
| W3 | user slot named `oauth-refresh` refused on add and user-edit (`slot-name`) | RR | 59e09dcd8: accepted | model test |
| W4 | sign-out during a run: `serverChangedInRun` true, run client closed, transport closed | RR | 59e09dcd8: no invalidation (:440-442) | model + runServerClients |
| W5 | sign-out while a wrap of the refresh value is pending, then an immediate `oauth-write`: after settle no carrier holds the old value; the new record's slots hold only the new values | NM | n/a (no OAuth slot producer at base) | vault mock with deferred wrap |
| W6 | `writeOAuthSlotValue` refuses on a binding mismatch, a different carrier object (restore), a missing `oauth`, `oauth.url ≠ http.url`, restoring or read-only | NM | n/a | model test; restore fixture |
| T46' | the existing rev matrix with the new change shape | CG (updated) | passes after edit | mcpServerModel.svelte.test.ts:147 |
| L1 | OAuth egress token response with field `x_session_blob: CANARY` and a header canary: `getFetchLogs()` holds no canary, and no entry for the request | RR (via `libraryNativeFetch(..., {log:false})`) | 59e09dcd8: the flag is ignored; the response text is logged at stream finish and the unusual field is not masked by name | real fetchNative, native mock |
| E1 | egress refuses an origin outside `allowed`, userinfo, outside Tauri; refresh only to the exact stored `tokenUrl` | NM | n/a | egress seam |
| E2 | every egress request carries `sameOriginRedirects:true` and `redactHeaders:['Authorization']`; a mocked `NATIVE_REDIRECT_REFUSED` on refresh makes no second POST and keeps the tokens (M57) | NM | n/a | libraryNativeFetch → fetchNative mock |
| E3 | egress never sends slot headers or a bearer; only its own Basic header when given | NM | n/a | recording seam |
| B1 | the transport with `bearer` attaches `Bearer <t>`, strips the caller's Authorization; `current` failure → no send, `auth-required` / `secret-unavailable` | NM | n/a | libraryTransport test |
| B2 | a 401 → one `renew`, one resend with the new token; a second 401 → no third send, `auth-required`; no renewal → no resend | NM | n/a | same |
| B3 | `redactHeaders` contains `Authorization` with only a bearer source | NM | n/a | same |
| B5 | a pending `current` when the transport closes → no send, the owner is not called after close | NM | n/a | deferred owner |
| B7 | a token minted by a refresh and rejected before ever succeeding → no second refresh | NM | n/a | owner + transport |
| R1 | AS1 end to end through `listWorkspaceServerTools`: one refresh POST, bearer on handshake and list, rotation saved, defHash unchanged, the grant covers (T18 pattern), `authRefreshes` unchanged (M24, M26) | NM | n/a | writer fixture, fake AS |
| R2 | M32: URL edit then a 401 → no POST to `tokenUrl`, `needsSignIn` | NM | n/a | writer fixture |
| R3 | restore replaces the record (same id, different `at`, new carrier objects) while a refresh is pending → no rotation write, cache not served | NM | n/a | real `.rtb` restore fixture |
| R4 | M25: edit or removal while a refresh is pending → nothing written, no token cached | NM | n/a | deferred AS |
| R5 | M55: sign-out while a refresh is pending → refresh slot absent, `oauth` absent, no MCP request carries the new token | NM | n/a | deferred AS |
| R6 | M54: two concurrent listings → one POST; Stop during the pending refresh then a new run → one POST | NM | n/a | deferred AS, fake clock |
| R7 | MC-8896: `invalid_grant` → refresh slot `''`, `oauth` and client secret kept, `needsSignIn` | NM | n/a | fake AS |
| R8 | network error / 500 / timeout / `invalid_client` → everything kept, `needsSignIn`, next run retries | NM | n/a | fake AS |
| R9 | M42: refresh fails → no `alertConfirm`, `openURL` or helper request, the other servers list | NM | n/a | spies |
| R10 | M45: sign-out mid-run → the next call is refused by the gate (`server-changed`); the next run sends no Authorization; the always grant is still listed | NM | n/a | toolAuthorizeWorkspaceMcp pattern |
| R11 | M27: a record with a header slot and `oauth` → no bearer source; with a crafted `oauth.url ≠ http.url` → none | NM | n/a | writer fixture plus labelled hand edit for the crafted half |
| R12 | the vault slot is temporarily unavailable → `secretUnavailable`, nothing cleared | NM | n/a | vault mock |
| X1 | M28: a full `.rtb` export carries envelope lines for both OAuth slots | NM/CG | n/a (carrier union unchanged) | rtbExportKeys.test.ts pattern, writer fixture |
| X2 | T63: module client sends unchanged, OAuth path included | CG (passes before and after) | n/a | existing mcplib tests |
| X3 | T51 and T33b inventories updated exactly | DX | n/a | inventory tests |
| D1 | discovery: 401 with `resource_metadata` → PRM → AS metadata via path insertion; without → origin-level | NM | n/a | fake servers |
| D2 | an http/userinfo/fragment endpoint on an https server → `endpoint-refused`; S256 missing in the list → refused | NM | n/a | pure |
| D3 | another-origin endpoints → one confirmation naming every host; decline → zero requests to those hosts | NM | n/a | spies |
| D4 | http server: not admitted → refused; other-origin endpoint → refused; same origin → clear-text confirmation | NM | n/a | spies |
| D5 | no `registration_endpoint` → `no-registration` | NM | n/a | pure |
| D6 | PRM `resource` on another origin or path, issuer mismatch → refused | NM | n/a | pure |
| D7 | probe 2xx → `not-needed`, nothing written | NM | n/a | fake server |
| S3 | state mismatch, wrong origin or path, `error=access_denied` → no token request | NM | n/a | pure + flow |
| S4 | authorization URL has S256, `resource`, `state`, `redirect_uri = REDIRECT`; exchange sends the matching verifier and `resource` | NM | n/a | flow, fake AS |
| S5 | cancel at confirm or paste → no write, no registration after a declined confirm | NM | n/a | flow |
| S6 | no request to `account.sionyw.com`, no `mcpOAuthHelperConsent` | NM | n/a | spies |
| S7 | edit, removal, sign-out or restore while the paste prompt is open → no commit | NM | n/a | deferred `askAddress` |
| S8 | reuse: same `tokenUrl` reuses the client; a different one registers; `invalid_client` on exchange → one re-registration | NM | n/a | fake AS |
| S9 | success → `oauth` written with `tokenUrl = token_endpoint`, values in slots, no `rev`, the access token cached (the next listing makes no refresh POST) | NM | n/a | flow + owner |
| P1 | `pkcePair` verifier length 43, base64url, S256 matches RFC 7636 appendix B vector | NM | n/a | pure |
| LP | localeParity | CG | n/a | existing |

## Mutants to kill
S2b-1:
- MO1 bearer source built despite a header or bearer slot (R11).
- MO2 bearer source built when `oauth.url ≠ http.url` (R2, R11).
- MO3 the carrier-identity or binding check removed from `writeOAuthSlotValue` (R3, W6).
- MO4 the epoch or `gen` check at refresh settle removed (R4, R5).
- MO5 single flight removed (R6).
- MO6 refresh aborted by the run signal (R6 resend half).
- MO7 `invalid_grant` also clears `oauth` or the client secret, or a network error clears the refresh slot (R7, R8).
- MO8 egress log flag dropped (L1).
- MO9 egress `sameOriginRedirects` dropped (E2).
- MO10 egress accepts any URL for refresh (E1).
- MO11 egress forwards slot headers or a bearer (E3).
- MO12 the transport retries zero or two times (B2).
- MO13 no `Authorization` in `redactHeaders` (B3).
- MO14 the writer accepts `oauth.url ≠ http.url` or an http `tokenUrl` (W1).
- MO15 sign-out without `invalidateServerClients` (W4, R10).
- MO16 sign-out does not drop pending wraps, or `oauth-write` skips writing `''` values (W5).
- MO17 `oauth-write` mints `rev` (T46').
- MO18 the owner pushes to `authRefreshes` (R1).
- MO19 the transport sends without a token when `current` fails (B1).
- MO20 a closed transport calls the owner or sends (B5).
- MO21 the renew bound removed (B7).
- MO22 the cache keyed by entry id only (R3).
- MO23 the reserved slot name accepted (W3).

S2b-2:
- MS1 state not compared (S3).
- MS2 `plain` PKCE, or the verifier not sent (S4, P1).
- MS3 a non-https endpoint accepted (D2).
- MS4 another origin used without the confirmation, or a host missing from it (D3).
- MS5 an http server with another-origin endpoints accepted, or no clear-text confirmation (D4).
- MS6 helper host used (S6).
- MS7 no `no-registration` failure (D5).
- MS8 PRM resource or issuer mismatch accepted (D6).
- MS9 commit ignores the epoch or live URL after the paste (S7).
- MS10 pasted address of another origin or path accepted (S3).
- MS11 a client reused across `tokenUrl`s (S8).
- MS12 `resource` omitted (S4).
- MS13 `iss` mismatch accepted (S3).

## Critical contracts (opus-reviewer)
- S2b-1: (1) security boundary: owner plus transport bearer plus OAuth egress. The failure scenario: a token reaches another origin, a refresh goes to a non-stored URL, a token lands in the fetch log, or a slot header reaches an OAuth host. (2) Persisted write and commit order: `oauth-write`, `writeOAuthSlotValue`, sign-out. The failure scenario: a stale refresh resurrects a signed-out token or writes onto a restored record. Dirty tracking goes through the new-array assign plus in-place vault writes.
- S2b-2: security boundary. The failure scenario: an unvalidated endpoint, a missing host confirmation, an unchecked state, or a commit after a definition change. No persisted format change beyond calling S2b-1's writer.
- Senior-advisor: in the designer's view not expensive to reverse. There is no new persisted key, no native code, and record v1 stays provisional until S5. The orchestrator decides.

## Device rows (synthetic data only)
- D10 (Note 9, before S2b-2 coding): `adb shell am start -a android.intent.action.VIEW -d <synthetic AS authorize URL>` in the default browser. The synthetic AS redirects to `REDIRECT` (the exact constant), which fails. Record the browser and version, whether the address bar shows the full `http://127.0.0.1:<port>/risutanium-oauth?code=…&state=…`, and whether long-press copy and paste into a text field keep `code` and `state` intact, including any http→https upgrade. Repeat in Chrome if it is not the default. Also run on the PC default browser. A fail stops S2b-2 and returns to the maintainer (MC-8890 depends on it).
- D8a (S2b-1, Note 9 and PC): a harness `.rtb` built through the real writers (S3h/S4 precedent) with a signed-in record and refresh value, and a synthetic 401 MCP server plus AS.
  - The run refreshes once and lists, with no dialog or browser.
  - AS `invalid_grant` gives `needsSignIn` with the refresh slot cleared and `oauth` kept (inspected through CDP without printing values).
  - AS down gives `needsSignIn` with everything kept.
- D9b (S2b-1, Note 9 and PC): the token endpoint answers 307 to another host. The second host logs no connection and no POST, the notice shows, and the tokens are kept.
- D8b (S2b-2 on PC through `pnpm tauri dev` plus a CDP dynamic import of `mcpOAuthSignIn.ts`; Note 9 half in S5 with the button): an AS on another origin.
  - The confirmation names each host, and a decline means no request to them.
  - An accept opens the browser; pasting the failed address signs in and the next run lists with a bearer.
  - A tampered state is refused.

## en.ts keys (S2b-2 only; intent; translator writes 7 locales; ui-copy skill applies)
Group `language.utility.servers.signIn`:
- `otherHosts(server, hosts)`: ask before contacting other hosts, naming them.
- `clearText(server)`: warn that tokens travel unencrypted on this connection.
- `pastePrompt`: instruct the user to sign in, then copy the full address of the page that fails to load, and paste it.
- `wrongAddress`: the pasted text is not the sign-in return address.
- `stateMismatch`: the address belongs to another sign-in attempt, so start again.
- `denied(server)`: the server refused or the user declined.
- `noRegistration(server)`: the server does not let apps register; sign-in is unavailable.
- `endpointRefused(server, host)`: the server named an address the app will not use.
- `notNeeded(server)`: the server does not ask for sign-in.
- `failed(server)`: sign-in did not finish, so try again.
- `done(server)`: signed in.

Existing reused keys: `needsSignIn`, `secretUnavailable`, `appOnly`. S2b-1 adds none.

## Risks and trade-offs
- A device that fails D10 blocks MC-8890's mechanism. Running D10 first limits the cost.
- Anything listening on the loopback port receives the code, but it is useless without the verifier (PKCE) and is bound to state. The fixed port lets client reuse keep one registered redirect.
- Origin-level AS metadata plus named PRM only. A server needing OpenID discovery or path-only well-known PRM fails with a named error.
- A repeated `WWW-Authenticate` header collapses to one value natively (streamed_fetch.rs:750-758).
- Without `refresh_token`, sign-in lasts for the page session. With `expires_in` absent, a token is used until a 401.
- Sign-out reuses the "changed or removed" model and step text (MC-8684 wording), which may read oddly for a sign-out (O-4).
- The vault wrap of a rotated refresh value is pending until verified. A kill before the leave flush keeps the previous value, so the next refresh may get `invalid_grant` (MC-8896 clears, and the user signs in again).

## Premises
- REOPENED: libraryTransport.ts:1-198; untrustedFetch.ts:84-117; globalApi.svelte.ts:2406-2422, 2994-3076, 3249-3250, 3386-3389; mcpServerModel.svelte.ts:77-188, 297-445; mcpServerRecord.ts:98-223, 314-323, 396-436, 563-580; keyAccess.ts:23-48; keyVaultStore.svelte.ts:316-427; runServerTools.ts:200-221, 337-381, 497-579; runServerClients.ts:1-70, 245-293; mcplib.ts:177-202, 472-478, 685-694, 721-725; mcpWriterInventory.test.ts (whole); gateBypassInventory.test.ts:78-96; mcpServerNetworkConsent.ts exports; streamed_fetch.rs:750-758, 925; net_policy.rs:271, 384-386 (loopback allowed without `allowPrivate`); en.ts:1050-1051, 5890-5892; alert.ts exports; ui-copy.md.
- INHERITED FROM SIZING: module OAuth behaviour details (mcplib.ts:727-875); requestLogRedact name rules; `vertexToken.ts` and `anthropic.ts` `logFetch:false` precedent; Android manifest and deep-link facts; capability scope http/https; the 7 locale line numbers of `needsSignIn`. Own knowledge (flagged): RFC 6749 unknown-parameter rule, RFC 8414/9728 path rules, RFC 8252 loopback, mobile-browser address copy behaviour (D10 tests it).

## Disposition of the OAuth plan inputs
| input | disposition | where |
|---|---|---|
| M32 URL edit then 401 sends no refresh | the writer drops `oauth` and slots on a URL edit (:349, :371); `bearerFor` needs `oauth.url === http.url` | R2; MO2 |
| M24 sign-in writes `oauth` and slots, `authRefreshes` unchanged, module still pushes | `oauth-write` branch; owner never imports `registerRefresh`; T63 | W2, R1, S9, X2; MO18 |
| M26 refresh from slot, rotation saved, defHash unchanged, always covers | owner refresh + `writeOAuthSlotValue` | R1 |
| M25 write refused after a definition change or removal | epoch, `gen` and binding/carrier recheck | R4, R3, W6; MO3, MO4 |
| M27 bearer or header slot means no OAuth | `bearerFor` | R11; MO1 (sign-in half: O-1) |
| M28 `.rtb` lines include OAuth slot envelopes | carrier union unchanged | X1 |
| M42 failed refresh: no helper consent, skip, others list | the owner has no UI path | R9, R7, R8 |
| M45 sign-out then the next call refused, the next run no old Bearer | sign-out branch invalidates; owner cache dropped | W4, R10; MO15 |
| M54 one refresh for concurrent listings and Stop-then-resend | single flight not tied to the run signal | R6; MO5, MO6 |
| M55 sign-out during a pending refresh | `gen` and epoch check, pending wrap drop | R5, W5; MO4, MO16 |
| M57 307 to another host, no POST at the second host | native `sameOriginRedirects` through the egress | E2, D9b; MO9 |
| discovery used unvalidated (mcplib.ts:764-806) | library path validates (S2b-2); module path unchanged under MC-175/T63 | D1-D6 |
| `authorization_endpoint` to `openURL` | validated https/same-origin-http before `ui.open` | D2, S4 |
| `state` never compared; code through the helper | library path compares state and parses the pasted address; no helper (MC-8890) | S3, S6 |
| helper is a third-party host and its POST | never used for library servers | S6; MS6 |
| whether restore bumps the epoch | No (sizing, REOPENED). Binding plus carrier identity recheck at every write | R3, W6 |
| I7 for OAuth bodies and token responses in the fetch log | logging off for every OAuth request (MC-8895) | L1; MO8 |
| D8 (PLAN text: helper consent) | superseded by MC-8890; rewritten as D8a and D8b | Device rows |
| D9b | kept | Device rows |

## Open items
- O-1 (product/error choice, maintainer): sign-in on a record that also has a user header or bearer slot. M27 makes OAuth unused at run time there. Recommended: refuse sign-in with a named notice (one more key) rather than store tokens that are never sent.
- O-2 (interpretation of MC-8891, maintainer confirm): before the confirmation, the sign-in makes credential-free metadata GETs to the issuer host named by the server's resource metadata, because the hosts are unknown until then. MC-8891 names authorization, token and registration endpoints only. Recommended: allow those GETs; the confirmation precedes every registration, authorization and token request and also lists metadata hosts.
- O-3 (orchestrator decision checked against protocol, partly contradicted): "re-register only if the token endpoint rejects the client". A client the server has deleted usually fails at the authorization page with no redirect (RFC 6749 4.1.2.1, own knowledge), so the user never reaches the paste step and the trigger never fires. Recommended addition, no persisted change: when the paste is cancelled after a reused client, the next sign-in on this page registers a new client (an in-memory set).
- O-4 (copy, non-blocking): after a sign-out, the gate's changed-server text says "changed or removed".
- O-5 (device): the Note 9 half of D8b needs S5's button; the PC half runs in S2b-2 through Tauri dev and CDP.
- O-6 (routing): senior-advisor challenge judged unnecessary (see Critical contracts); the orchestrator decides.
- O-7 (interpretation of MC-8894): no loopback consent exists. Loopback http is admitted always (`admitServerUrl`) and allowed natively (net_policy.rs:271, 384-386). "Holds the LAN or loopback consent" is read as "admitted under the existing loopback or LAN rule".
- Size: about 44 KB, over the brief's 15-25 KB target, because of the full test table, the mutant list and the disposition table; the mechanism sections can be read alone.
- No location survey needed. Artifacts: this file only. No repository writes.
