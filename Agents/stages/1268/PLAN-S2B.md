STATUS: ACCEPTED at Gate 1 round 2 ([EDITORIAL], S2B-G1-r2.md); the round-2 notes at the end bind the stage briefs.

# #1268 S2b plan: OAuth sign-in for library (workspace) MCP HTTP servers (stages S2b-1, S2b-2), revision 2

Base: worktree 1268-s2b at origin/main 59e09dcd8 (clean except the untracked Agents/mc/1268-s2b.md). Paths are under src/ts/ unless given in full. Line numbers are at 59e09dcd8. Nothing was executed; every regression reproducer is DESIGNED, NOT DEMONSTRATED. Binding inputs: MC-8890..MC-8899 (Agents/mc/1268-s2b.md), PLAN.md section g, O2/O3, T-1..T-7, I7, I9, "OAuth plan inputs", the S3s amendments, the S3h/S4 handoffs. Revision 2 answers Gate 1 round 1 (S2B-S2B-G1-r1.md) and applies the orchestrator's choice of the reviewer's simpler path. Sections marked "as r1" refer to PLAN-S2B.r1.md, unchanged.

## Summary
1. S2b-1 (token owner): new `mcpOAuthStore.ts` holds the access token in memory per entry, refreshes single-flight against the stored token URL only, and hands the bearer to the transport, which attaches it, retries once after a 401 and redacts `Authorization`. A separate `createOAuthEgress(entryId)` in libraryTransport.ts sends every OAuth request with fetch logging off, cross-origin redirects refused and no slot headers. The writer gains a validating `oauth-write`, a checked slot-value writer and an invalidating sign-out. No locale keys.
2. S2b-2 (interactive sign-in): pure `mcpOAuthFlow.ts` adds discovery validation, PKCE and state; new `mcpOAuthSignIn.ts` runs probe → metadata → confirmations → registration → browser → pasted address → state compare → exchange → commit through S2b-1's writer. 12 en.ts keys plus 7 locales.
3. `mcplib.ts`, `oauthLogin`, `authRefreshes` and the module path stay byte-identical (T63, MC-175); `MCPClient` keeps `{send, oauth:'off'}` (T-7).
4. Restore guard: restore does not bump the epoch, but every restore flow opens `beginRestoreRun`, and from then until the page is replaced `guardRefusal()` refuses every model write (phases `asking`, `working`, sticky `pageEnding`); a committed restore reloads the page. Every OAuth write checks `guardRefusal`, epoch, `gen` and the live `oauth` binding field by field (`at` included). `current`, `renew` and refresh start recheck the live `oauth.url === http.url === boundUrl` synchronously. No carrier-identity check.
5. Rulings folded: MC-8898 (sign-in refused on a record with its own header or bearer slot, named notice), MC-8899 (credential-free metadata reads before the confirmation; plain-http sign-in under the existing loopback or LAN admission, same origin only, clear-text warning). Remaining open items are non-blocking.

## Requirements and scope
In: everything MC-8890..8899 and section g require for library HTTP servers on Tauri (desktop and Android): owner, refresh, sign-out, transport bearer, OAuth egress, writer branches, discovery (AS metadata at the origin, protected-resource metadata (PRM) named by the 401, `resource`), dynamic client registration, PKCE S256, the pasted loopback address with a state compare, confirmations, notices, locales.
Out: the sign-in and sign-out buttons and the library page (S5, MC-8893); module OAuth and the helper (T63); revocation (MC-8897); manual client entry (MC-8892); any native listener, intent filter or deep link (MC-8890); hosted Node and the plain web page (the transport refuses there, libraryTransport.ts:97-99); OpenID discovery; `mcplib.ts` edits (PLAN listed it provisionally; dropped).

## Approach and stages

### S2b-1: owner, refresh, sign-out, transport bearer, OAuth egress, writer
**Writer (`process/mcp/library/mcpServerModel.svelte.ts`, critical: persisted write).**
- `oauth-write` change becomes `{ oauth: {url, clientId, tokenUrl, at}, values: { refresh: string, clientSecret: string } }` (type at :80, branch at :399-404).
- It refuses with a new `ModelRefusalReason` `'oauth'` unless: `stored.kind === 'http'`; `oauth.url === stored.http.url` (I9); `tokenUrl` parses with no userinfo or fragment and is `https:`, or `http:` only when `stored.http.url` is `http:` and the origin is the same (MC-8891, MC-8894, MC-8899); `clientId` is 1..1024 characters; `at` is finite.
- It commits `oauth` plus exactly two app slots built fresh with `key ''`: `{id:'mcp:<id>:oauth-refresh', slot:'oauth-refresh', use:'oauth-refresh'}` and `{id:'mcp:<id>:oauth-client-secret', slot:'oauth-client-secret', use:'oauth-client-secret'}`, labelled through `slotLabel`. User slots are copied unchanged; earlier OAuth slots are replaced. New-array assign (:437); nothing else changes. `guardRefusal()` already runs first in `writeServerRecord` (:100-108).
- After the commit both values are written, `''` included, through `setConnectionKey` on the live carriers re-found by id through `vaultCarriers` (the `applySlotValues` pattern, :145-153). Writing both always supersedes a stale pending wrap for those ids (keyVaultStore.svelte.ts:336, `pending.delete(id)`).
- It never mints `rev` and never invalidates.
- New export `oauthWriteRefusal(id, binding): ModelRefusalReason | null`, synchronous: `guardRefusal()` if set; otherwise a refusal unless the live record is readable, not shared, `http`, has `oauth` equal to `binding` field by field (`url`, `clientId`, `tokenUrl`, `at`) and `oauth.url === http.url`.
- New export `writeOAuthSlotValue(id, binding, use, value)`, the only post-sign-in writer of an OAuth slot value (rotation, `invalid_grant` clear). In one synchronous step: `oauthWriteRefusal`, re-find the carrier by id through `vaultCarriers`, `setConnectionKey`. On a refusal it writes nothing and returns the reason.
- `sign-out` (:405-409): today's commit (removes `oauth` and the OAuth slots); then `setConnectionKey(oldSlot, '')` on each removed, now detached slot object, which drops any pending wrap by id and touches only detached objects (keyVaultStore.svelte.ts:336-343); then always `invalidateServerClients(id)` (epoch bump, run clients closed, `run.changed`; MC-8897, MC-8684). Today only a changed `rev` invalidates (:440-442).
- `validateServerDefinition` (mcpServerRecord.ts:563-580) also refuses a user slot named `oauth-refresh` or `oauth-client-secret` (new reason `'slot-name'`); otherwise a later `oauth-write` or user edit would make the record unreadable through the duplicate-name rule (:196-198). Record v1 is provisional until S5 (PLAN :173) and no writer UI exists, so no stored record is affected. The reader does not change.

**Pure wire helpers (`process/mcp/library/mcpOAuthFlow.ts`, new, no IO).** S2b-1 part:
- `refreshForm({refreshToken, clientId, clientSecret, authMethod, resource})`.
- `parseTokenResponse(status, contentType, text)` → `{ok, accessToken, tokenType, refreshToken?, expiresIn?}` or `{error:'invalid_grant'|'invalid_client'|'other'|'malformed'}`; requires JSON, an `access_token` string and `token_type` absent or case-insensitively `bearer`; parses an error body only on 400/401.
- `basicCredentials(id, secret)` = base64 of `formEncode(id) + ':' + formEncode(secret)` (each part `application/x-www-form-urlencoded` first, RFC 6749 2.3.1; own knowledge, flagged).
- `metadataUrlAllowed(url, serverUrl)` and `endpointAllowed(url, serverUrl)`: parse; no userinfo, no fragment; when the server URL is `http:`, the origin must equal the server's (http then allowed); otherwise `https:` is required and any origin passes (other origins go to the confirmation). One rule for MC-8891, MC-8894 and MC-8899.

**OAuth egress (`process/mcp/libraryTransport.ts`, new export `createOAuthEgress`, critical: security boundary).**
- A separate function in the same file, so `libraryNativeFetch` keeps exactly two callers (T33b, gateBypassInventory.test.ts:89-96).
- `createOAuthEgress(entryId)` returns `{ request(url, {method:'GET'|'POST', form?|json?, accept?, basic?: {id, secret}}, rule: {allowed: (origin) => boolean, signal}) }` with a bounded result `{status, contentType, wwwAuthenticate, text}`; text over 64 KiB fails as `'oversize'`.
- It refuses a URL with userinfo or an origin the rule does not allow, never takes slots or a bearer, and builds headers itself: `Accept` (default `application/json`; the probe passes `application/json, text/event-stream`, the MCP streamable form, so a strict server answers 401 rather than 406), `Content-Type`, and `Authorization: Basic <basicCredentials>` only from `basic`.
- It always passes `redactHeaders:['Authorization']` and `log:false` to `libraryNativeFetch`, which sets `sameOriginRedirects:true` itself (untrustedFetch.ts:89-91). Tauri only; aborts on its signal plus its own 30 s timeout.
- `allowPrivate = global toggle || await hasServerLanConsent(entryId, url)` (mcpServerNetworkConsent.ts:112, async), so only the entry's consented origin gets private-network access.
- `network/untrustedFetch.ts`: the policy parameter (:87) gains `log?: false`, mapped to `nativeArg.logFetch = false` (fetchNative honours it at globalApi.svelte.ts:3063-3076; the response log at :3249 is skipped when `logEntry` is undefined; `vertexToken.ts` precedent). Only the egress sets it.

**Transport bearer (`createLibraryTransport`).**
- `TransportSpec` gains `bearer?: BearerSource`: `{ current(signal), renew(stale, signal), markProven(token) }`, outcomes `{token} | {fail:'auth-required'|'secret-unavailable'}`.
- With `bearer`, `redactHeaders` includes `Authorization` (today empty with OAuth only, :64-73, :145-147); the caller's `Authorization` is still stripped (:111-116).
- Per send: after the origin check, await `current(closedSignal)`, then recheck `closed`; a failure records the kind and throws without sending.
- On a 401: `renew(token)`; a different token → cancel the 401 body and resend the same string body once; otherwise return the 401 and record `auth-required` (:169-171). Never a second retry. The first non-401 answer calls `markProven(token)`.
- `close()` drops the bearer reference (:182-196).
- `TransportFailure` gains `'secret-unavailable'`, mapped by `failureNotice` (runServerTools.ts:209-221) to the existing `secretUnavailable`; `auth-required` keeps `needsSignIn` (en.ts:5890).

**Owner (`process/mcp/library/mcpOAuthStore.ts`, new, critical: security boundary).**
- State per entry, in memory only: `{binding, token, expiresAt, fromRefresh, proven, gen}` plus `refreshing: Map<entryId, {promise, gen, epoch, controller}>`.
- `liveCheck(entryId, boundUrl)`, synchronous: the live record is readable, `http`, not shared, has no user slot of use `header` or `bearer` (M27), has `oauth`, and `oauth.url === http.url === boundUrl`. Returns the live binding or null.
- `bearerFor(entryId, boundUrl): BearerSource | null`: null when `liveCheck` fails.
- `current`: `liveCheck` first; on failure drop the cache and return `auth-required`. Serve the cached token when the cached binding equals the live one field by field and the token is not within 30 s of `expires_in`. Otherwise join or start the single-flight refresh, which a run Stop does not abort: the caller races it against its own `closedSignal`, so stop-then-resend shares it (M54).
- `renew(stale)`: `liveCheck` first. A different valid cached token is returned. A `stale` that came from a refresh and was never proven drops the cache and returns `auth-required` (one refresh per token against a server that rejects every token). Otherwise refresh.
- Refresh:
  - Start: `liveCheck`, then record `{binding, gen, epoch}` with `epoch = readServerStamp(id,'').epoch` (runServerClients.ts:47-52).
  - Read the refresh and client-secret carriers through `vaultCarriers` and `connectionKey` (keyAccess.ts:23). `VaultKeyUnavailableError` → `secret-unavailable`, everything kept. Empty refresh value → `auth-required`.
  - POST `refreshForm` only to `binding.tokenUrl` through the egress, `allowed = origin === new URL(tokenUrl).origin`, exact URL check.
  - Settle, in one synchronous step: `gen` and epoch unchanged and `oauthWriteRefusal(id, binding)` null (this carries `guardRefusal`); any failure discards the result (no cache, no write). On success a rotated `refresh_token` goes through `writeOAuthSlotValue(id, binding, 'oauth-refresh', new)` (a refused write discards the token too), then the token is cached with the binding.
  - `invalid_grant`: after the same settle checks, `writeOAuthSlotValue(id, binding, 'oauth-refresh', '')`; `oauth` and the client secret are kept (MC-8896). Any other error, network failure, redirect refusal, oversize or timeout keeps everything. Both return `auth-required`.
- `onServerInvalidated` listener (runServerClients.ts:281), registered at module load like workspaceStdio.ts: an unscoped invalidation bumps `gen`, drops the cache and aborts a pending refresh; a scoped (workspace disable) one changes nothing.
- `completeSignIn(entryId, start: {epoch, gen, httpUrl, binding: Binding | null}, result: {binding, values, accessToken, expiresIn?})`, the S2b-2 commit: in one synchronous step it rechecks epoch, `gen`, the live record readable and not shared, the live `http.url === start.httpUrl`, and the live `oauth` equal to `start.binding` field by field (both absent counts as equal); then `writeServerRecord(id, {oauth: result.binding, values}, 'oauth-write')`, whose `guardRefusal` refuses in any restore phase. On `ok` it bumps `gen` and caches the access token with the new binding. It does not invalidate: a running reply's next request picks up the new bearer through `current`.
- `signOutServer(entryId)`: bump `gen`, drop the cache, abort the refresh, then `writeServerRecord(id, {}, 'sign-out')`; the writer invalidates and the listener repeats the drop idempotently.
- OAuth modules never name a local `oauth`; they use `binding`, `nextBinding`, `startBinding` (T51 below).

**Run path (`process/utility/runServerTools.ts`).** `prepareHttpRef` (:497-579) leaves slot reading unchanged and, after the defHash recheck (:569-572), sets `bearerFor(ref.id, admission.url)`; the `build` closure (:356-363) passes `bearer` to `createLibraryTransport`. No refresh token enters the run; the listing still sets `ref.slots = []` (:376-380).

**Inventories.**
- T51 (mcpWriterInventory.test.ts): `writeServerRecord` becomes `[MODEL, OWNER]`; `writeOAuthSlotValue` and `oauthWriteRefusal` are named only in `[MODEL, OWNER]`. The `/\boauth\s*=(?!=)/` row (:61) stays `[MODEL, reader]` and the `delete ….oauth` row `[MODEL]`: satisfied by local naming (object-literal keys `oauth:` do not match); the row is not widened.
- T33b (gateBypassInventory.test.ts:89-96): importers gain the owner and, in S2b-2, `mcpOAuthSignIn.ts`.
- New DX1 (gateBypassInventory.test.ts or a sibling): for `mcpOAuthStore.ts`, `mcpOAuthSignIn.ts` and `mcpOAuthFlow.ts`, the named imports from `libraryTransport` are only `createOAuthEgress` plus types, and the text has no `\b(fetchNative|globalFetch|untrustedNativeFetch|untrustedGlobalFetch|libraryNativeFetch|createLibraryTransport|setConnectionKey|writeConnectionKey)\b`, no `(?<![\w.])fetch\(`, no `XMLHttpRequest` or `WebSocket`. OAuth code thus reaches the network only through the egress, and `writeOAuthSlotValue` stays the only post-sign-in value writer. Textual, with T33b's accepted alias and dynamic-import limit (A13).

### S2b-2: interactive sign-in, pasted address, notices
**Pure (`mcpOAuthFlow.ts` additions).**
- `parseWwwAuthenticate(value)`: Bearer challenge → `resource_metadata`, `scope`, `error`.
- `validateResourceMetadata(json, serverUrl)`: `resource` has the server's origin and is a path prefix of the server URL; `authorization_servers[0]` passes `metadataUrlAllowed(issuer, serverUrl)`.
- `asMetadataUrl(issuer)`: RFC 8414 path insertion. Origin-level fallback `<server origin>/.well-known/oauth-authorization-server`, as in the module (mcplib.ts:764-782).
- `validateAsMetadata(json, expectedIssuer, serverUrl)`: an object whose `issuer` equals the expected issuer (origin fallback: issuer origin equals the server origin); `authorization_endpoint` and `token_endpoint` present; no `registration_endpoint` → `no-registration` (MC-8892); `code_challenge_methods_supported`, when present, includes `S256`; every endpoint passes `endpointAllowed(url, serverUrl)`, else `endpoint-refused`.
- `pkcePair()`: 32 bytes from `crypto.getRandomValues`, base64url verifier, S256 challenge through `crypto.subtle.digest` (not the module's two-UUID verifier). `newState()`: 32 bytes, base64url.
- `registrationBody(redirectUri)`: `client_name`, `redirect_uris:[REDIRECT]`, `grant_types:['authorization_code','refresh_token']`, `response_types:['code']`, `token_endpoint_auth_method:'none'`. `parseRegistration` accepts 200 or 201 with `client_id`; an optional `client_secret` comes with its `token_endpoint_auth_method` (`none`, `client_secret_post`, `client_secret_basic`; any other → `unsupported-client`).
- `authorizationUrl(...)` starts from the endpoint URL and uses `searchParams.set` (not append) for `response_type=code`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, `state`, `resource=<server URL>`, plus `scope` only when the 401 named one. Other existing parameters stay; none repeats (RFC 6749 3.1; own knowledge, flagged).
- `parsePastedAddress(text, REDIRECT, expectedState, issuer)`: origin and path must equal `REDIRECT`'s (else `wrong-address`); then `error` (`denied` for `access_denied`, else `failed`); then `state` (`state-mismatch`); then `code`; `iss`, when present, must equal the issuer (`failed`).
- `REDIRECT` = one constant `http://127.0.0.1:<fixed port>/risutanium-oauth`, not a browser-restricted port; D10 uses this exact constant; the app never listens on it (MC-8890). `resource` is always sent (RFC 6749 servers ignore unknown parameters; own knowledge, flagged).

**Flow (`process/mcp/library/mcpOAuthSignIn.ts`, new).** `signInServer(entryId, ui = defaultUi)` → `{ok:true} | {ok:false, reason}`. `ui = {confirm(text), askAddress(text), open(url), notice(text)}`, defaulting to `alertConfirm`, `alertInput` (alert.ts:443, :464), `openURL` (globalApi.svelte.ts:2406-2422) and the existing alert notice. S5 calls it; tests inject `ui`. One sign-in per entry at a time (`busy`). Steps:
1. Guards: Tauri only (`app-only`); the record readable, `http`, not shared (`failed`); no user header or bearer slot, else `own-key` with no request (MC-8898); `admitServerUrl(url, global || await hasServerLanConsent(id, url))` ok, which for `http:` is the existing loopback (always) or LAN (consent) admission (MC-8899). Record `start = {epoch, gen, httpUrl, binding: live oauth or null}`.
2. Probe: one unauthenticated JSON-RPC `initialize` POST to the server URL through the egress, pinned to the server origin, `Accept: application/json, text/event-stream`. 2xx → `not-needed`; anything but 401 → `failed`. On 401 read `WWW-Authenticate` (a repeated header name keeps one value natively, streamed_fetch.rs:750-758).
3. Metadata (credential-free GETs, allowed before the confirmation by MC-8899): with `resource_metadata`, the URL must pass `metadataUrlAllowed` before any request to it (else `endpoint-refused`); it is fetched and validated, and the issuer passes `metadataUrlAllowed` before its AS metadata is fetched. Without it, the origin-level AS metadata. So an http server's metadata stays on its own origin, http allowed; an https server's is https on any origin.
4. Confirmations (MC-8891, MC-8894, MC-8899): `hosts` = hosts of the authorization, registration and token endpoints plus metadata hosts that differ from the server's origin. https server, empty set: no question. https server, non-empty: one confirmation naming the server host and every host (`URL.host`, ASCII/punycode). http server: `hosts` is empty by step 3 and `endpointAllowed`; one clear-text confirmation. Cancel → `declined`, no further request, no write.
5. Client: reuse the stored `oauth.clientId` and client-secret value only when `start.binding` exists, its `url === httpUrl`, its `tokenUrl` equals the discovered `token_endpoint`, and the entry is not in this page's in-memory `forceRegister` set; an unreadable reused secret → `secret-unavailable`. Otherwise register through the egress (registration origin approved in step 4). `invalid_client` from the token endpoint for a reused client → register once and restart at step 6. A paste cancelled after a reused client adds the entry to `forceRegister` (a deleted client usually fails at the authorization page and never reaches the paste; no persisted change).
6. Browser and paste: `pkcePair`, `state`, authorization URL; `ui.open(url)`, then `ui.askAddress(prompt)`; cancel → `cancelled`. Parse the pasted address against the stored state. Verifier and state stay in this call only, never stored or logged.
7. Exchange: recheck epoch, `gen` and the live `http.url`, then POST `grant_type=authorization_code, code, redirect_uri, client_id, code_verifier, resource` (secret per auth method: form field or `basic`) to `token_endpoint` through the egress; parse.
8. Commit: `completeSignIn(entryId, start, {binding: {url: httpUrl, clientId, tokenUrl: token_endpoint, at: now}, values: {refresh: refresh_token ?? '', clientSecret: secret ?? ''}, ...})`. No `refresh_token` → valid for this page session only. A refused commit → `changed` (epoch, `gen`, URL or binding moved) or the model's `restoring`/`read-only`.
9. Notice per the map.

**Notice map (every named outcome).** ok → `done(server)`; `own-key` → new `ownKey(server)` (MC-8898); `app-only` → existing `appOnly`; `secret-unavailable` → existing `secretUnavailable`; `not-needed` → `notNeeded`; `no-registration` and `unsupported-client` → `noRegistration` (copy: no registration this app can use); `endpoint-refused` → `endpointRefused(server, host)`; `wrong-address` → `wrongAddress`; `state-mismatch` → `stateMismatch`; `denied` → `denied`; `failed`, `oversize`, `changed`, `read-only`, network or timeout → `failed(server)`; `declined`, `cancelled` → no notice (the user chose); `busy` → no notice (the first sign-in's prompt is on screen); `restoring` → no notice (the restore flow owns the screen and the page is replaced).

## Expected files
- S2b-1, new: `process/mcp/library/mcpOAuthStore.ts`, `process/mcp/library/mcpOAuthFlow.ts`, tests under `process/mcp/library/tests/` and `process/mcp/tests/`.
- S2b-1, changed: `process/mcp/libraryTransport.ts`; `network/untrustedFetch.ts`; `process/mcp/library/mcpServerModel.svelte.ts`; `process/mcp/library/mcpServerRecord.ts` (validation only); `process/utility/runServerTools.ts`; `process/mcp/tests/{mcpWriterInventory,gateBypassInventory}.test.ts`; `process/mcp/library/tests/mcpServerModel.svelte.test.ts` (T46 change shape).
- S2b-2, new: `process/mcp/library/mcpOAuthSignIn.ts` and its tests. Changed: `mcpOAuthFlow.ts`, `src/lang/en.ts`, 7 locales (translator), gateBypassInventory (importer, DX1 list).
- Not touched: `mcplib.ts`, `mcp.ts`, `runServerClients.ts`, `restoreInProgress.ts`, `src-tauri/**`, `AndroidManifest.xml`, `secretFields.ts`, `.rtb`/`.bin` code, the record reader.
- Ownership: one coder per stage in the S2b worktree; the translator owns the 7 locale files in S2b-2.

## Invariants and compatibility
- I9: a bearer is attached only when the live `oauth.url === http.url ===` the transport's bound URL, checked when the source is built and again at `current`, `renew` and refresh start. Refresh goes only to the stored `tokenUrl`. The writer refuses an `oauth` whose `url` is not `http.url` or whose `tokenUrl` breaks the scheme and origin rule.
- O3: one owner per entry, single-flight refresh, access token in memory only, every OAuth write rechecked against `guardRefusal`, epoch, `gen` and the live binding field by field in one synchronous step, never `authRefreshes`, no `rev` from OAuth writes, sign-out invalidates.
- Restore: `guardRefusal` (phases `asking`, `working`, `pageEnding`; restoreInProgress.ts:60-73) refuses every OAuth write from the start of a restore until the page is replaced (restoreReload.ts:18-20, rtbBootRestore.ts:167). The owner adds no restore hook.
- T-1/T-4/T-5 and MC-8895: every OAuth request goes through `createOAuthEgress` (log off, `redactHeaders`, `sameOriginRedirects`, no slot header), proven at run time by L1b and textually by DX1; every MCP request with a bearer goes through the transport.
- Discovery scheme rule: http server → every metadata URL, issuer and endpoint on its own origin; https server → https everywhere, other origins only after the confirmation (MC-8891, MC-8894, MC-8899).
- I7: no token, code, verifier, state or client secret in the fetch log, notices, `.bin`, `authRefreshes`, defHash, grants or audit; pasted addresses never logged.
- N1: defHash excludes OAuth (mcpServerHash.ts:19), so sign-in, refresh and sign-out keep always grants. N3: no run opens a browser, dialog or helper.
- MC-175 / T63: module OAuth unchanged. MC-350: reader unchanged, unreadable records never written. No new record key (slot `use` values and `oauth` shape reserved since S1). `.rtb` carries OAuth slots through `mcpSlotCarriers` (mcpServerRecord.ts:396-419); `.bin` drops the field (S1); MC-3074/3076 apply to OAuth slots like any carrier.
- Dirty tracking: record commits assign a new array (:437); vault value writes land in place on the live carrier (effect 6a, PLAN c). No new persisted path.

## Acceptance scenarios
AS1-AS13 as r1, with these changes:
- AS4 adds: a binding change or an open restore while a refresh is pending leaves no write and no cached token.
- AS5 adds: logging off for both refresh and exchange; OAuth modules reach the network only through the egress.
- AS6 adds: a live URL that moved after the source was built means no bearer and no refresh.
- AS8 adds: an http loopback server with same-origin http PRM and issuer reaches the clear-text confirmation; other-origin metadata for an http server is refused with no request to it.
- AS10 adds: `forceRegister` after a cancelled paste.
- AS12 reads: an edit, removal, sign-out or a real restore run while the paste prompt is open → no commit.
- AS13 adds: MC-8898 refusal; every named outcome shows its mapped notice or none.

## Required tests
Classes: RR regression reproducer (pre-fix base 59e09dcd8, failing on the intended assertion through existing exports; DESIGNED, NOT DEMONSTRATED); CG compatibility guard (passes before and after); NM new-module guard (no valid pre-fix run; mutants falsify it); DX diagnostic or inventory. Fixtures (MC-329): records only from `addServerRecord` plus `writeServerRecord(...,'oauth-write')`, slot values through the writer; restore cases use the real `restoreInProgress` module (`beginRestoreRun`, `end('committed')`, `resetRestoreInProgressForTests` in `afterEach`), never a mock of it; an in-page record swap uses the runServerRestoreFixture.svelte.test.ts pattern; network uses the transport `fetch` seam or the egress seam plus a recording fake AS; log canaries use real `fetchNative` with the Tauri native layer mocked (globalApi.requestLogRedact.svelte.test.ts pattern).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| W1 | `oauth-write` refuses `oauth.url ≠ http.url`, an http `tokenUrl` on an https server, an other-origin http `tokenUrl`, userinfo, empty clientId | RR | 59e09dcd8: each commits (`ok`); the branch at :399-404 does not validate | model test, S1 writer record |
| W2 | `oauth-write` creates exactly the two OAuth slots (ids, uses, `key ''`), then writes both values; user slots unchanged; no `rev`; no invalidation | RR | 59e09dcd8: no OAuth slot in `secrets` | model test + vault mock |
| W3 | user slot named `oauth-refresh` refused on add and user-edit (`slot-name`) | RR | 59e09dcd8: accepted | model test |
| W4 | sign-out during a run: `serverChangedInRun` true, run client closed, transport closed | RR | 59e09dcd8: no invalidation (:440-442) | model + runServerClients |
| W5 | sign-out while a wrap of the refresh value is pending, then an immediate `oauth-write`: after settle no carrier holds the old value; the new slots hold only the new values | NM | n/a | vault mock with deferred wrap |
| W6 | `writeOAuthSlotValue` refuses and writes nothing when only `at` differs; `clientId` or `tokenUrl` differs; `oauth` missing; `oauth.url ≠ http.url`; a real `beginRestoreRun()` is open (`asking`); after `end('committed')` (`pageEnding`); read-only. It writes when all match, also after a rename | NM | n/a | model test, real restoreInProgress |
| T46' | the existing rev matrix with the new change shape | CG (updated) | passes after edit | mcpServerModel.svelte.test.ts:147 |
| L1 | `libraryNativeFetch(..., {log:false})` with a token response carrying `x_session_blob: CANARY` and a header canary: `getFetchLogs()` holds no canary and no entry for the request | RR | 59e09dcd8: the key is ignored at run time; the response text is logged and the field is not masked by name | real fetchNative, native mock |
| L1b | `createOAuthEgress` driven by (a, S2b-1) an owner refresh whose request carries the refresh token and whose response carries an access-token canary, and (b, S2b-2) a sign-in exchange carrying code and verifier: `getFetchLogs()` holds no canary and no entry for either URL | NM | n/a | real fetchNative, native mock, writer fixture |
| DX1 | OAuth modules import from `libraryTransport` only `createOAuthEgress` and types, and name no other network function, no `fetch(`, no `setConnectionKey`/`writeConnectionKey` | DX (inventory) | n/a | source scan |
| E1 | egress refuses an origin outside `allowed`, userinfo, outside Tauri; refresh only to the exact stored `tokenUrl`; `allowPrivate` true only with the entry's consent for that origin | NM | n/a | egress seam, consent mock |
| E2 | every egress request carries `sameOriginRedirects:true` and `redactHeaders:['Authorization']`; a mocked `NATIVE_REDIRECT_REFUSED` on refresh makes no second POST and keeps the tokens (M57) | NM | n/a | libraryNativeFetch → fetchNative mock |
| E3 | egress never sends slot headers or a bearer; only its own Basic header when given | NM | n/a | recording seam |
| B1 | transport with `bearer` attaches `Bearer <t>`, strips the caller's Authorization; `current` failure → no send, `auth-required` / `secret-unavailable` | NM | n/a | libraryTransport test |
| B2 | a 401 → one `renew`, one resend with the new token; a second 401 → no third send, `auth-required`; no renewal → no resend | NM | n/a | same |
| B3 | `redactHeaders` contains `Authorization` with only a bearer source | NM | n/a | same |
| B5 | a pending `current` when the transport closes → no send, the owner is not called after close | NM | n/a | deferred owner |
| B7 | a token minted by a refresh and rejected before ever succeeding → no second refresh | NM | n/a | owner + transport |
| R1 | AS1 end to end through `listWorkspaceServerTools`: one refresh POST, bearer on handshake and list, rotation saved, defHash unchanged, the grant covers (T18 pattern), `authRefreshes` unchanged (M24, M26) | NM | n/a | writer fixture, fake AS |
| R2 | M32: URL edit then a 401 → no POST to `tokenUrl`, `needsSignIn` | NM | n/a | writer fixture |
| R3 | refresh pending; (a) a real `beginRestoreRun()` opens before settle → no rotation write, no cached token, the next `current` refreshes; also after `end('committed')`; (b) the record is swapped in-page for one with the same URL and a different `at` → same result | NM | n/a | real restoreInProgress; restore-fixture swap |
| R4 | M25: edit or removal while a refresh is pending → nothing written, no token cached | NM | n/a | deferred AS |
| R5 | M55: sign-out while a refresh is pending → refresh slot absent, `oauth` absent, no MCP request carries the new token | NM | n/a | deferred AS |
| R6 | M54: two concurrent listings → one POST; Stop during the pending refresh then a new run → one POST | NM | n/a | deferred AS, fake clock |
| R7 | MC-8896: `invalid_grant` → refresh slot `''`, `oauth` and client secret kept, `needsSignIn` | NM | n/a | fake AS |
| R8 | network error / 500 / timeout / oversize / `invalid_client` → everything kept, `needsSignIn`, next run retries | NM | n/a | fake AS |
| R9 | M42: refresh fails → no `alertConfirm`, `openURL` or helper request; the other servers list | NM | n/a | spies |
| R10 | M45: sign-out mid-run → the next call is refused by the gate (`server-changed`); the next run sends no Authorization; the always grant is still listed | NM | n/a | toolAuthorizeWorkspaceMcp pattern |
| R11 | M27: a record with a header slot and `oauth` → no bearer source; a crafted `oauth.url ≠ http.url` → none | NM | n/a | writer fixture plus labelled hand edit for the crafted half |
| R12 | the vault slot is temporarily unavailable → `secretUnavailable`, nothing cleared | NM | n/a | vault mock |
| R13 | a bearer source built and a token cached; the live `http.url` is then hand-changed without invalidation (labelled) → `current` returns `auth-required`, no MCP request carries a bearer, no refresh POST | NM | n/a | writer fixture plus labelled hand edit |
| X1 | M28: a full `.rtb` export carries envelope lines for both OAuth slots | NM/CG | n/a (carrier union unchanged) | rtbExportKeys.test.ts pattern, writer fixture |
| X2 | T63: module client sends unchanged, OAuth path included | CG (passes before and after) | n/a | existing mcplib tests |
| X3 | T51 and T33b inventories updated exactly | DX | n/a | inventory tests |
| D1 | 401 with `resource_metadata` → PRM → AS metadata via path insertion; without → origin-level | NM | n/a | fake servers |
| D2 | https server: an http, userinfo or fragment endpoint or metadata URL → `endpoint-refused`; S256 missing in the list → refused | NM | n/a | pure |
| D3 | another-origin endpoints → one confirmation naming every host; decline → zero requests to those hosts | NM | n/a | spies |
| D4 | http server: not admitted → refused; other-origin endpoint → `endpoint-refused`; same-origin endpoints → clear-text confirmation | NM | n/a | spies |
| D4a | http loopback server, 401 with same-origin http `resource_metadata` and a same-origin http issuer → PRM GET, AS metadata GET, clear-text confirmation shown | NM | n/a | fake loopback server, spies |
| D4b | http loopback server whose 401 names `resource_metadata` on another origin, or whose PRM names an issuer on another origin → `endpoint-refused`, zero requests to that origin | NM | n/a | same |
| D5 | no `registration_endpoint` → `no-registration` | NM | n/a | pure |
| D6 | PRM `resource` on another origin or path, issuer mismatch → refused | NM | n/a | pure |
| D7 | probe 2xx → `not-needed`, nothing written; the probe carries `Accept: application/json, text/event-stream` | NM | n/a | fake server |
| S3 | state mismatch, wrong origin or path, `error=access_denied`, `iss` mismatch → no token request | NM | n/a | pure + flow |
| S4 | authorization URL has S256, `resource`, `state`, `redirect_uri = REDIRECT`, each once even when the endpoint query already holds `client_id` or `state`; exchange sends the matching verifier and `resource` | NM | n/a | flow, fake AS |
| S5 | cancel at confirm or paste → no write; no registration after a declined confirm | NM | n/a | flow |
| S6 | no request to `account.sionyw.com`, no `mcpOAuthHelperConsent` | NM | n/a | spies |
| S7 | while `askAddress` is pending: an edit, removal or sign-out → no commit (`changed`); a real `beginRestoreRun()` then `end('committed')` → no commit (`restoring`, no notice) | NM | n/a | deferred `askAddress`, real restoreInProgress |
| S8 | same `tokenUrl` reuses the client; a different one registers; `invalid_client` on exchange → one re-registration; a cancelled paste after reuse → the next sign-in registers | NM | n/a | fake AS |
| S9 | success → `oauth` written with `tokenUrl = token_endpoint`, values in slots, no `rev`, access token cached (the next listing makes no refresh POST) | NM | n/a | flow + owner |
| S10 | MC-8898: a record with a user header or bearer slot → `own-key`, `ownKey` notice, zero requests | NM | n/a | flow, spies |
| S11 | every outcome in the notice map shows its key, or no notice where the map says so | NM | n/a | flow, `ui.notice` spy |
| P1 | `pkcePair` verifier length 43, base64url; S256 matches the RFC 7636 appendix B vector | NM | n/a | pure |
| P2 | `basicCredentials` form-encodes id and secret (a `:`, space and `%` in each) before base64 | NM | n/a | pure |
| LP | localeParity | CG | n/a | existing |

## Mutants to kill
S2b-1:
- MO1 bearer source built despite a header or bearer slot (R11).
- MO2 bearer source built when `oauth.url ≠ http.url` (R2, R11).
- MO3 `oauthWriteRefusal` compares the binding without `at`, or skips it (W6, R3b).
- MO4 the epoch or `gen` check at refresh settle removed (R4, R5).
- MO5 single flight removed (R6).
- MO6 refresh aborted by the run signal (R6 resend half).
- MO7 `invalid_grant` also clears `oauth` or the client secret, or a network error clears the refresh slot (R7, R8).
- MO8 egress drops `log:false` (L1b).
- MO9 `sameOriginRedirects` dropped from `libraryNativeFetch` (E2).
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
- MO22 `current` serves the cache without rechecking the live `oauth.url === http.url === boundUrl` (R13).
- MO23 the reserved slot name accepted (W3).
- MO24 the owner sends the refresh through `fetchNative` or `untrustedNativeFetch` instead of the egress (DX1; L1b also fails).
- MO25 the owner writes a rotated value with `setConnectionKey` instead of `writeOAuthSlotValue` (DX1).
- MO26 `guardRefusal` removed from `oauthWriteRefusal`, or the settle skips `oauthWriteRefusal` when there is no rotation (W6 restore half, R3a).

S2b-2:
- MS1 state not compared (S3).
- MS2 `plain` PKCE, or the verifier not sent (S4, P1).
- MS3 a non-https endpoint accepted on an https server (D2).
- MS4 another origin used without the confirmation, or a host missing from it (D3).
- MS5 an http server with other-origin endpoints accepted, or no clear-text confirmation (D4).
- MS6 helper host used (S6).
- MS7 no `no-registration` failure (D5).
- MS8 PRM resource or issuer mismatch accepted (D6).
- MS9 commit ignores the epoch, live URL or a restore after the paste (S7).
- MS10 pasted address of another origin or path accepted (S3).
- MS11 a client reused across `tokenUrl`s (S8).
- MS12 `resource` omitted (S4).
- MS13 `iss` mismatch accepted (S3).
- MS14 https forced for an http server's same-origin metadata (D4a).
- MS15 an http server's other-origin PRM URL or issuer accepted or fetched (D4b).
- MS16 sign-in proceeds on a record with a header or bearer slot (S10).
- MS17 `authorizationUrl` appends rather than sets (S4).
- MS18 the probe goes through `createLibraryTransport` or `fetchNative` (DX1).

## Critical contracts (opus-reviewer)
As r1, with the persisted-write failure scenario now "a stale refresh resurrects a signed-out token, or writes during a restore or onto a changed binding", and S2b-2's adding "a commit during a restore". Senior-advisor: not required (orchestrator decision, round 1).

## Device rows (synthetic data only)
D10 (Note 9, before S2b-2 coding; a fail stops S2b-2 and returns to the maintainer), D8a, D9b and D8b as r1. Addition to D8b's PC half: an http loopback synthetic server with same-origin PRM and AS reaches the clear-text confirmation and signs in.

## en.ts keys (S2b-2 only; intent; translator writes 7 locales; ui-copy skill applies)
Group `language.utility.servers.signIn`: `otherHosts(server, hosts)` ask before contacting other hosts, naming them; `clearText(server)` tokens travel unencrypted on this connection; `pastePrompt` sign in, then copy the full address of the page that fails to load and paste it; `wrongAddress` the pasted text is not the sign-in return address; `stateMismatch` the address belongs to another sign-in attempt, start again; `denied(server)` the server refused or the user declined; `noRegistration(server)` the server offers no registration this app can use, so sign-in is unavailable; `endpointRefused(server, host)` the server named an address the app will not use; `notNeeded(server)` the server does not ask for sign-in; `failed(server)` sign-in did not finish, try again; `done(server)` signed in; `ownKey(server)` (MC-8898) this server already sends its own key, so sign-in is not used. Reused: `needsSignIn`, `secretUnavailable`, `appOnly`. S2b-1 adds none.

## Risks and trade-offs
- A device that fails D10 blocks MC-8890's mechanism; D10 runs first.
- Anything listening on the loopback port receives the code, useless without the verifier and bound to state. The fixed port lets client reuse keep one registered redirect.
- Origin-level AS metadata plus named PRM only; OpenID discovery or path-only well-known PRM fails with a named error.
- A repeated `WWW-Authenticate` header collapses to one value natively (streamed_fetch.rs:750-758).
- Without `refresh_token`, sign-in lasts for the page session; without `expires_in`, a token is used until a 401.
- Sign-out reuses the "changed or removed" model and step text (MC-8684 wording) (O-4).
- A rotated refresh value's vault wrap is pending until verified; a kill before the leave flush keeps the previous value, so the next refresh may get `invalid_grant` (MC-8896 clears; the user signs in again).
- Rename (E2): with no carrier-identity check, a rename or name-only user edit during a refresh keeps the `oauth` field values and the id-based slot ids (`mcp:<id>:oauth-refresh`), so the rotated token is written to the live carrier re-found by id. The rename case disappears.
- In-page swap without a restore run occurs only in the test fixture (G1 E1). The field-by-field check (`at` included) and the live URL recheck refuse a swapped record that differs; a swap to an identical binding is not distinguished, and in the app no swap happens without `guardRefusal` and a reload.
- A refresh settle refused by an open restore returns `auth-required`, so a listing during the restore's `asking` phase may show `needsSignIn` once; a committed restore replaces the page, a cancelled one leaves the slots intact for the next run.

## Premises
- REOPENED (round 1): the list in PLAN-S2B.r1.md "Premises", at 59e09dcd8.
- REOPENED (this revision): mcpServerModel.svelte.ts:95-108 (`guardRefusal`) and its export list; restoreInProgress.ts (whole: phases, sticky `pageEnding`, `resetRestoreInProgressForTests`); restoreReload.ts:18-20 and rtbBootRestore.ts:167 (reload, by grep); mcpWriterInventory.test.ts:28-63 (T51 `oauth =` row at :61); gateBypassInventory.test.ts:1-103; untrustedFetch.ts:80-117 (`sameOriginRedirects` hard-set, policy shape); mcpServerNetworkConsent.ts:112 (`hasServerLanConsent(entryId, url)`, async); export names `connectionKey`/`setConnectionKey` (keyAccess.ts:23, :46), `connectionKey`/`writeConnectionKey` (keyVaultStore.svelte.ts:274, :322), `globalFetch` (globalApi.svelte.ts:1808), `fetchNative` (:2994), `untrustedNativeFetch` (untrustedFetch.ts:41); MC-8898 and MC-8899 (Agents/mc/1268-s2b.md:33-39).
- INHERITED FROM SIZING: module OAuth details (mcplib.ts:727-875); requestLogRedact name rules; `vertexToken.ts`/`anthropic.ts` `logFetch:false` precedent; Android manifest and deep-link facts; capability scope http/https; the 7 locale lines of `needsSignIn`; no restore caller of the epoch bump (also stated in G1 E1).
- Own knowledge (flagged): RFC 6749 unknown-parameter rule, 2.3.1 Basic encoding, 3.1 no repeated parameters; RFC 8414/9728 path rules; RFC 8252 loopback; MCP streamable `Accept`; mobile-browser address copy (D10 tests it).

## Disposition of the OAuth plan inputs
As r1, with these rows changed:
| input | disposition | where |
|---|---|---|
| M32 URL edit then 401 sends no refresh | writer drops `oauth` and slots on a URL edit (:349, :371); `bearerFor` and `current` need `oauth.url === http.url === boundUrl` | R2, R13; MO2, MO22 |
| M25 write refused after a definition change, removal or restore | epoch, `gen`, binding and `guardRefusal` at every write | R3, R4, W6; MO3, MO4, MO26 |
| M27 bearer or header slot means no OAuth | `bearerFor`/`liveCheck`; sign-in half MC-8898 | R11, S10; MO1, MS16 |
| whether restore bumps the epoch | no; `guardRefusal` and the page reload are the restore guard | W6, R3, S7 |
| I7 / MC-8895 for OAuth bodies in the fetch log | logging off for every OAuth request; egress-only network access | L1, L1b, DX1; MO8, MO24, MS18 |

## Gate 1 round 1 dispositions
- F1 ADDRESSED: L1b (NM) drives `createOAuthEgress` with real `fetchNative` and the native mock for an owner refresh (S2b-1) and a sign-in exchange (S2b-2), asserting no canary and no log entry; MO8 maps to L1b. DX1 pins that OAuth modules import no network function but `createOAuthEgress` and never `setConnectionKey`/`writeConnectionKey`; mutants MO24, MO25, MS18. L1 stays the RR for the `libraryNativeFetch` flag.
- F2 ADDRESSED: `metadataUrlAllowed`/`endpointAllowed` require the server's own origin (http allowed) for an http server and https otherwise, checked before each metadata GET (Flow step 3, `validateResourceMetadata`). D4a (same-origin PRM on http loopback → clear-text confirmation), D4b (other origin → `endpoint-refused`, no request); mutants MS14, MS15.
- E1 ADDRESSED (orchestrator chose the simpler path): `guardRefusal`, the restore phases and the page reload are the restore guard; `expect.carrier`, carrier identity and the old MO22 are dropped; every OAuth write checks `guardRefusal`, epoch, `gen` and the live binding field by field (`at` included) through `oauthWriteRefusal`; `current`, `renew` and refresh start run `liveCheck`. S7, W6 and R3a use a real `beginRestoreRun` and a committed end. R13 and the new MO22 cover the at-use recheck; MO26 covers the guard.
- E2 ADDRESSED: Risks; the rename case disappears.
- E3 ADDRESSED: status line changed; O-1, O-2, O-7 folded with MC-8898 and MC-8899; `ownKey` added; the notice map covers `unsupported-client`, `busy`, `app-only`, `oversize`, `declined`, `cancelled`, `secret-unavailable` and the rest (S11). O-3 folded as accepted (Flow step 5, S8). O-6: no advisor.
- E4 ADDRESSED: `createOAuthEgress(entryId)`; T51 satisfied by local naming, row not widened; `authorizationUrl` sets parameters (S4, MS17); `basicCredentials` form-encodes before base64 (P2); probe `Accept: application/json, text/event-stream` (D7).

## Open items
- O-4 (copy, non-blocking): after a sign-out, the gate's changed-server text says "changed or removed".
- O-5 (device): the Note 9 half of D8b needs S5's button; the PC half runs in S2b-2 through Tauri dev and CDP.
- O-8 (non-blocking error behaviour): the notice map shows no notice for `restoring` and `busy`, and `failed` for `read-only`; the orchestrator may overrule without changing the mechanism.
- No location survey needed. Artifacts: this file, revised in place (PLAN-S2B.r1.md untouched). No repository writes.

## Gate 1 round 2 notes (orchestrator dispositions; carried into the S2b-1 and S2b-2 stage briefs)
Gate 1: opus-reviewer round 1 [REJECT] (F1 fetch-log proof and egress-only guard, F2 same-origin http metadata; S2B-G1-r1.md), designer revision 2, fresh opus-reviewer round 2 [EDITORIAL] (S2B-G1-r2.md). Each note below is an amendment the stage takes, not a new product decision.
- N-E1 (taken, S2b-1): `writeOAuthSlotValue`, the `oauth-write` value write and the owner's slot reads refuse when `storedConnections(DBState.db)` holds the carrier id, the parity check `valueRefusal` already makes for user values; one NM row and one mutant (check removed).
- N-E2 (taken, S2b-1): refresh start checks `oauthWriteRefusal(id, binding)` (which includes `guardRefusal`) before the POST, so the app never spends a refresh token it cannot save; R3a and W6 also assert that no POST is sent while a restore run is open. The Risks line on a cancelled restore is reworded accordingly.
- N-E3 (taken, S2b-1): R3a has two variants, a rotating token response and one without `refresh_token`, so both halves of MO26 are killed. R3b lives in its own test file (the restore fixture's hoisted `restoreInProgress` mock must not reach R3a or W6).
- N-E4 (wording, S2b-2): after a first sign-in, a running reply keeps its bearer-less transport until the next reply; only a re-sign-in on a transport built with a bearer source is picked up through `current`. No behaviour change.
- Round 2's simpler-path note needs no action.
- O-8: the notice map stands as written (no notice for `restoring` and `busy`, `failed` for `read-only`). O-4 stays a copy note for S5.