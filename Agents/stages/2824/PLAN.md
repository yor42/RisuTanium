STATUS: PLAN READY

# #2824 plan r1: scheduled runs on a Node server use and renew MCP sign-ins

Base 98adb4fd9, worktree `.claude/worktrees/runneroauth`. Source read only. No test, server or network request was run.

## Summary
- The **server** renews. One new module, `server/node/mcpTokens.cjs`, holds the newest refresh token per sign-in in `save/__mcp-tokens.json`, renews one at a time, writes the file before it answers, and keeps the access token in memory only.
- Three POST routes: `token` (any signed-in page and the paired runner), `sync` and `forget` (pages only).
- The attended page still owns the saved slot and writes it only as a compare-and-set. The runner page never writes it.
- R1 is settled from source: one page's key-slot change is taken silently by the other pages. Pages copy the newest token when they use the sign-in, on load, and before a full `.rtb`. Never on a timer, and never because a run renewed.
- Runner: a picked sign-in server gets a bearer source. A dead sign-in reports `sign-in`; a failed attempt reports `unreachable`. Both texts exist.
- Card: the box unlocks. One existing string is reworded in 8 locales; no new key.
- Three stages, one PR. No question for the maintainer.
- All reproducers are DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
In scope:
1. A run uses a picked server the person signed in to, and may renew (MC-16800, MC-16801, MC-16802).
2. A renewal by a run or a page never costs the person their sign-in in normal use.
3. Sign-out, removal and a changed address end the server's stored copy. A new sign-in is never answered with an older one's token.
4. A full `.rtb` carries the newest token.
5. A run goes on without a server it cannot use and says why (MC-16192).

Out of scope: schedules, approvals, the schedule list, `nodeRunner*` boot code; Tauri and Android behaviour; revoking at the provider; the attended chat's wording for a failed renewal; retries inside a run.

GRILL D1 to D9 are all adopted; no departure.

## Decisions the brief asked for

### 1. R1: what store2 does with a key-slot-only change
Traced:
- `utilityMcpServers` is an ordinary top-level config field. It is not among the partitioned fields (`store2/codec/split.ts:64-74`).
- The fast-forward decides config per field, three-way (`fastForward/delta.ts:29-40`, `:52-68`).
  - Only the peer changed it: the peer's value is taken.
  - Both hold the same new value: nothing happens.
  - Both hold different new values: a conflict.
- A take is one field write with no wait and no park (`fastForward/prepare.ts` `takeField`, `fieldStep`).
- An existing test covers "only the peer changed" (applied) and "both changed" (park as `config:utilityMcpServers`): `ffPrepare.test.ts:145-160`.
- `setConnectionKey` on a page without a Keystore changes only the slot's `key` (`keyVaultStore.svelte.ts` `writeConnectionKey`), not `updatedAt`. So two pages copying the same token hold equal values.
- An open page learns of the commit through the feed, or at once when it is shown again (`nodePeerFeed.ts`), and takes it in one pass (`saveLoop.ts:2146-2170`).
- The runner page takes it in the same way and then commits nothing (`saveLoop.ts:2184-2187`).
- The runner's peer handler has no `resolve` (`runnerBootUi.ts:19-41`), so a conflict there parks and reloads it. That is a second reason the runner must never write the slot.

Conclusion: a copy does not park other pages. The one bad case is two pages holding two *different* new tokens before either saw the other's commit, a window of seconds. Rules that keep it small:
- Copy when this page got a `token` answer whose refresh token differs from the slot, once on load, and once before a full `.rtb`.
- No poll, no event and no copy triggered by a run.
- Compare-and-set: write only if the slot still holds exactly the value this request sent.

If a conflict still appears, either answer is harmless, because the server keeps the newest token.

### 2. Who sends the refresh
The server. With a page lease, a page that closes after the provider answered loses the only valid token. The runner page reloads often, so that is reachable. The server finishes and stores even when its caller is gone.

- **Destination:** the same `requestChecked` with `PROXY_ROUTE_POLICY`, `maxRedirects: MAX_PROXY_REDIRECTS` and `sameOriginOnly: true` as `/proxy-library` (`server.cjs:1066`, `:1203`, `:1828-1840`; `libraryProxy.cjs:41-51`). Private addresses need `RISU_PROXY_ALLOW_PRIVATE=1` as today.
- **No `${NAME}` substitution** on this route.
- **Headers, all built by the server:** `accept: application/json`, `content-type: application/x-www-form-urlencoded`, `accept-encoding: identity`, `user-agent: node`. No `x-forwarded-for`, nothing taken from the caller.
- **Limits:** 30 s in total per `token` call (both attempts together), 64 KiB of answer. These are today's page limits (`libraryTransport.ts:299-300`).
- **Log:** only on failure, one fixed line with the provider's status number or an error code. Never an id, address, token, body or error message.

### 3. Access token
- The server caches it in memory per sign-in, never on disk. A page load or a new runner page life gets the cached one, so it causes no renewal and no rotation.
- The page keeps its own cache as today.
- After a 401 the caller sends the rejected token as `stale`. The server renews only if its cached token is that very token; otherwise it answers with the newer one.
- Freshness uses the page's rule: margin `min(30 s, lifetime / 2)`.

### 4. Odd providers
- **No new refresh token:** the used one stays.
- **No expiry:** the token is used until a 401 brings `stale`.
- **`proven` rule:** the answer says `minted: true` only when this call renewed. The page stores `fromRefresh = minted`. A token just minted and rejected before it worked is not renewed again; an unproven token from the cache may be renewed once.

### 5. Write order
| Moment | Effect of a crash or restart |
|---|---|
| Before the provider answers | Nothing stored. If the provider had already rotated, the token is lost (unavoidable for any client). |
| Provider answered, file not yet renamed | Same loss; the gap is one synchronous step. |
| File renamed, answer not sent | The new token is safe. The next call uses it. |
| Answer sent, page not yet saved | The new token is safe. The page copies it at its next use, load or export. |

- **The file cannot be written** (disk full): memory keeps the new token, the answer still succeeds, a `dirty` flag makes the next call write again. Losing it then needs a second failure.
- **Races:** `forget` raises a counter for the id. A renewal that ends under another counter stores nothing and answers `changed`. A restore needs no race rule, because entries are bound to the exact sign-in.

### 6. Version skew
- **Attended page, server without the route** (`mcpTokens` missing in `/api/caps`): today's path through `/proxy-library`, unchanged.
- **Runner page without the route:** no renewal at all; `unreachable`. It never spends the saved token.
- **Route gone while a page stays open** (404): a failed attempt; nobody is signed out.
- **Rollback to 0.1.5:** it ignores the file. Its start-up sweep removes only upload and hex-name temps (tag v0.1.5 `server.cjs:325-342`), and its key routes serve only hex names. Its pages renew directly and save the result.
- **Upgrading again:** the server's token may then be dead. It is tried first, then the saved one once. See Risks for strict providers.

## Mechanism

### File `save/__mcp-tokens.json`
Mode 0600, written as temp (`__mcp-tokens.json.tmp-<16 hex>`), fsync, rename, directory sync. Pattern: `workspaceState.cjs` `commit`, without a lease, since one process owns `save/`.
```
{"v":1,"entries":[{"id","url","clientId","tokenUrl","at","refresh","t","dead"?}]}
```
- An entry belongs to a sign-in: all five of `id, url, clientId, tokenUrl, at` must match. Several entries per id may exist, so a stale page or a restored backup never overwrites a newer sign-in.
- `t`: server time of the last change. `dead`: SHA-256 of the saved token that was last refused; `refresh` is then `''`.
- The client secret is **not** stored. The caller sends it with each request, as it does today.
- Unknown members are kept, because the parsed object is edited in place.
- Not valid JSON, another `v` or a wrong shape: `unreadable`, kept untouched. An I/O error is not `unreadable`; the next call reads again.
- The key routes accept or list only hex names (`server.cjs` `/api/read` `isHex`, `/api/list` and `/api/list-prefix` `keyFileNamePattern`), so the file is out of reach (MC-14212).

### Routes
All POST JSON, `Cache-Control: no-store`, `authenticatedRouteLimiter`, authorisation before the body is read. A sign-in item is `{id, url, clientId, tokenUrl, at, refresh}`.

| Route | Caller | Request | Answers |
|---|---|---|---|
| `/api/mcp-oauth/token` | `checkAuth`: any known key, the runner included | item with a non-empty `refresh`, plus `secret` (may be `''`) and optional `stale`; limit 128 KiB | 200 `{token, minted, expiresInMs: number or null, lifetimeMs, refresh}`; `refresh` is left out unless `callerRole(req) === 'other'` |
| `/api/mcp-oauth/sync` | `checkViewerKey` (runner: 403) | `{entries: item[], sweep: boolean}`, at most 64, `refresh` may be `''`; limit 2 MiB | 200 `{entries: [{id, refresh} or {id, dead: true}]}`, only where the page must change something |
| `/api/mcp-oauth/forget` | `checkViewerKey` | `{id, keepAt?, signIn?: true}`; limit 4 KiB | 200 `{ok: true}` |

Errors are `{error, code}`:
- 400 `mcp-oauth-bad-request`: wrong types, or strings over the limits (url 2048, client id 1024, others 8192).
- 409 `mcp-oauth-dead`: the provider answered `invalid_grant` to every candidate.
- 409 `mcp-oauth-refused`: the provider answered `invalid_client`.
- 409 `mcp-oauth-changed`: a `forget` came in meanwhile.
- 409 `mcp-oauth-unreadable`.
- 502 `mcp-oauth-unavailable`: network, timeout, blocked address, 5xx, 429, malformed or any other provider answer.
- 500 `mcp-oauth-io`.

The runner may name any sign-in, not only picked ones. Its page already reads the whole save, keys included, so a limit would protect nothing (REVIEW-RULE point 5). The pick is still enforced in `runServices.ts`.

### `token`, queued per id
1. Load the file if needed. Unreadable: 409.
2. If the entry is dead and `dead` equals the hash of the request's token: 409 dead, no request sent.
3. If the cached access token is fresh and is not `stale`: answer it with `minted: false`.
4. Candidates: the entry's token, then the request's token if different. Send the first. Only `invalid_grant` moves on to the second; any other failure ends the call and changes nothing.
5. Success: check the counter, store `refresh = new ?? used` and `t`, commit, cache the access token, answer.
6. All candidates dead: check the counter, store the dead mark, drop the cached token, answer 409 dead.

The caller closing its connection does not abort steps 4 to 6.

### `sync` and `forget`
- `sync` answers `{id, refresh}` when the matching entry holds a different live token, `{id, dead: true}` when the entry's `dead` matches the sent token, and nothing for an empty `refresh`.
- With `sweep: true` it drops entries the page did not name and whose `t` is older than 24 hours. The age rule protects a sign-in made on another page while this one was loading.
- `forget` drops all entries of the id except `at === keepAt`, plus their cached tokens. With `signIn: true` on an unreadable file it writes a fresh empty file, so a new sign-in is the repair (D9).

### Page: new `src/ts/process/mcp/library/mcpOAuthNode.ts`
Requests only; it touches no slot and no provider address. Pattern: `folderBackendNode.ts` `send`, with a source seam for tests.
- `nodeTokensAvailable()`: `nodeLibraryCaps()` with `mcpTokens`.
- `requestNodeToken(item, signal)`: returns `token`, `dead`, `refused` or `retry`; limit 65 s. Anything unexpected is `retry`.
- `requestNodeSync(items, sweep, limitMs)` and `forgetNodeTokens(id, keepAt?, signIn?)`. Neither rejects. `forgetNodeTokens` does nothing off Node, without the route and on the runner page.

### Page: `mcpOAuthStore.ts`
- `runRefresh`: read `nodeTokensAvailable()` before the slot reads, then the existing `unmoved` checks. Available: new `refreshThroughServer`. Not available and `isRunnerPage()`: retry failure. Otherwise the existing code, unchanged.
- `refreshFor` and `renew` pass `stale`.
- New `adoptSlot(entryId, binding, sent, value)`: returns at once on the runner page; reads the live slot synchronously; writes through `writeOAuthSlotValue` only when it still equals `sent`. Used for a newer token and for clearing after `dead`.
- `token` answer: cache with `fromRefresh = minted`. A refused slot write does not discard the access token here, because the server holds the refresh token.
- `BearerOutcome` failure gains optional `retry?: true` (`libraryTransport.ts:29`). The transport ignores it, so attended behaviour stays.
- `onServerInvalidated` listener, unscoped case: also `forgetNodeTokens(entryId, liveShape(entryId)?.binding.at)`. This one hook covers sign-out, removal and a changed address, because the model writes the list before it invalidates (`mcpServerModel.svelte.ts:514-525`, `:651-654`). Workspace switches are scoped and do not reach it.
- `completeSignIn`, after success: `forgetNodeTokens(entryId, result.binding.at, true)`. A late delivery cannot remove the new sign-in, because of `keepAt`.
- New `copyNodeTokens(limitMs)`: builds items from readable, unshared OAuth records, calls `sync`, applies the answers through `adoptSlot`. `sweep` is true only when the list and every record in it are readable. Skipped on the runner page, on a read-only page and during a restore. Never rejects.

### Other page callers
- `bootstrap.ts`: in the writable branch after `saveDb()`, next to `irisImportAtBoot`, on a Node page that is not the runner: lazy import and `copyNodeTokens(10_000)`, not awaited. It must follow `saveDb()` so its write is marked as a change.
- `rtbExportEntry.ts`: `RtbEntryDeps.newestTokens?()`, awaited beside `deps.vectors()` before the confirm (limit 3 s). The export's own save step then commits it. Before the confirm, so the click that opens the file dialog is not spent on it.
- `nodeStorage.ts`: optional `mcpTokens?: boolean` in `NodeCaps`. Optional keeps typed test fixtures unchanged; `NO_CAPS` leaves it out.

### Runner: `runServices.ts`
- `recordReason` no longer answers `sign-in`.
- `connectAll` imports `bearerFor` (on its own line; `gateBypassInventory.test.ts` pins the existing import line), keeps `access.rawUrl` in `prepared`, and builds `bearerFor(row.id, rawUrl)` right before the transport.
- The source is wrapped to note its last outcome in `row.signIn`: `null`, `'sign-in'` or `'unreachable'` (`retry`); `secret-unavailable` gives `key-missing`. An outcome after the signal aborted is not noted, so a close or Stop keeps its own reason.
- The reason of a refusal is `row.signIn ?? credentialReason(row, note)`, in the listing and in `call`. `call` resets it with `row.latest`. This closes F1: a source that fails makes the transport throw before any fetch (`libraryTransport.ts:174-185`).
- `oauth: 'off'` stays, so a 401 in the handshake throws and opens nothing (`mcplib.ts:676-679`).

### Card: `ScheduleRunServices.svelte`
- Drop `locked`. `isTicked` and `isChanged` use the definition hash for every row. The hash leaves out the sign-in (`mcpServerHash.ts:4-23`), so old ticks count (MC-16802).
- Show the sign-in note only when the record is bound to a sign-in and its refresh slot is empty.
- `cardExternalSignIn` becomes: "Needs a sign-in. Runs go on without this server until you sign in to it in the server library." The translator updates the 7 other locales.

## Approach and stages
Each stage leaves a working app. One PR, one Gate 2, critical-contract reviewer (`persisted-read-write-gc`, `security-boundary`).

**Stage 1: server.** `mcpTokens.cjs`, wiring and three routes in `server.cjs`, `mcpTokens: 1` in `/api/caps`, readme. Nothing calls it yet. Tests S1 to S16.
- Export `createMcpTokens({fs, saveDir, requestChecked, policy, maxRedirects, log, randomBytes, now, timeoutMs})` with `load`, `token`, `sync`, `forget`, plus `parseTokenAnswer`.
- Wire it after `createLibraryProxy`; call `load()` there. It never throws and removes leftover temps.

**Stage 2: attended pages.** `mcpOAuthNode.ts`, `mcpOAuthStore.ts`, `libraryTransport.ts` (type only), `nodeStorage.ts`, `bootstrap.ts`, `rtbExportEntry.ts`. Runs still skip sign-in servers. Tests P1 to P10, F1, E2.

**Stage 3: runs and card.** `runServices.ts`, `ScheduleRunServices.svelte`, `en.ts` and 7 locales, the readme sentence. Tests R1 to R7, C1 to C3, E1, E3.

Write and run E1, E2 and R1 against the base first and record the failure. They import only modules that exist there.

## Expected files
| File | Change | Lines, about |
|---|---|---|
| `server/node/mcpTokens.cjs` | new | 330 |
| `server/node/server.cjs` | require, create, 3 routes, 1 cap | +45 |
| `server/node/readme.md` | sign-in paragraph (:168), run sentence (:61), the file | 3 edits |
| `src/ts/process/mcp/library/mcpOAuthNode.ts` | new | 130 |
| `src/ts/process/mcp/library/mcpOAuthStore.ts` | server path, `adoptSlot`, `copyNodeTokens`, hooks, header comment | +130 |
| `src/ts/process/mcp/libraryTransport.ts` | `retry?` in a type | 2 |
| `src/ts/storage/nodeStorage.ts` | cap | +4 |
| `src/ts/bootstrap.ts` | load call | +9 |
| `src/ts/drive/rtbExportEntry.ts` | one dep | +12 |
| `src/ts/process/utility/schedules/runServices.ts` | bearer and reasons | +35, -3 |
| `src/lib/Utility/ScheduleRunServices.svelte` | unlock, note rule | +8, -8 |
| `src/lang/*.ts` | one string, 8 files | 8 |
| tests | see below | 900 |

`untrustedFetch.ts` is not touched.

## Invariants and compatibility
- I1. One renewal at a time per server entry id.
- I2. A renewed token is in the file before it is answered, except when the file cannot be written.
- I3. A stored token goes only to the `tokenUrl` of its own sign-in.
- I4. The runner page never writes the save, never gets a refresh token from the route and never renews by itself (MC-14630, MC-14823). `RUNNER_TOOL_KEYS` is unchanged.
- I5. Only `invalid_grant` clears a slot, and only the value that was refused.
- I6. No token or secret in a URL, log, notice, run record or error text.
- I7. The run starts no sign-in, page or dialog.
- `.bin`: unchanged; it carries no MCP servers (`backuplocal.ts:429`), and an import keeps the page's own (`storeImport.ts:829`).
- `.rtb`: same format, with a fresher value. The server file is never in a backup.
- Tauri and Android: no new request, no new write.
- The saved record format is unchanged, so 0.1.5 reads it.

## Acceptance scenarios
| # | Scenario | Tests |
|---|---|---|
| A1 | Provider rotates. The person signs in, ticks the server; two runs use it with no page open. Later a page uses it without a new sign-in. | E1, R1 |
| A2 | Two pages, one with an older save, use the sign-in one after the other. Both work. | E2, S1 |
| A3 | A run renews while pages are open: no question, no parked page. | F1, P1, P2 |
| A4 | Provider down or slow: the run reports "couldn't be reached"; nobody is signed out. | S8, P4, R3 |
| A5 | Sign-in ended at the provider: the run reports "needs a sign-in" and goes on; the badge changes when a page next loads or uses it. | S7, P8, R2 |
| A6 | Sign-out, removal, changed address: the server's copy is gone, also during a renewal. | S5, P7 |
| A7 | Signing in again: the tick stays; the new sign-in is used, never the old token. | S4, S6, R7 |
| A8 | A tick made before the update works; the box can be ticked. | R7, C1, C2 |
| A9 | Restoring an older backup of the same sign-in: still works. Of another sign-in: that one applies. | S4, S14, E2 |
| A10 | Full `.rtb` after runs renewed: holds the newest token. | P10, E3 |
| A11 | Server restarts after a renewal, or the page closes during one: still works. | S2, S3 |
| A12 | Unreadable server file: kept; signing in again repairs it. | S10 |
| A13 | Server without the route: attended sign-ins work as today. | P6 |

## Required tests
Only invented local providers and MCP servers on 127.0.0.1, synthetic tokens. A strict fake provider: each refresh token works once, and `invalid_grant` for a used one. Shared helper `src/ts/storage/tests/oauthFakeProvider.ts`, modelled on `startFake` in `nodeOAuthRoundTrip.test.ts`.

Classes: RR = regression reproducer, NR = new-rule test (no pre-fix base, because the module does not exist there), CG = compatibility guard.

Server, `src/ts/storage/tests/nodeMcpTokens.test.ts` (module with an injected `requestChecked` and a real temp folder; S3, S12, S15 and S16 on the real server through `startNodeServer`):

| Id | Test | Class |
|---|---|---|
| S1 | Two calls at once: one provider request, same access token, second `minted: false`. A later call reuses the cache. | NR |
| S2 | At the moment `token` resolves, the file on disk already holds the new refresh token. | NR |
| S3 | Real server: caller aborts while the provider holds its answer, then hard kill and restart after the write; the next call works on the strict provider. | NR |
| S4 | Another `at`, `clientId`, `url` or `tokenUrl`: the stored token is not sent and its entry is unchanged; the request's own token is used. | NR |
| S5 | `forget` during a renewal: 409 changed, nothing stored, no cached token left. | NR |
| S6 | `forget` with `keepAt` keeps that sign-in and drops the others. | NR |
| S7 | `invalid_grant` for the stored token, then the different saved one is tried once and works. Both dead: 409 dead; the next call sends nothing; a new `at` is not dead. | NR |
| S8 | 500, 429, timeout, refused connection, 200 with HTML, 400 `other`: 502 and the file is byte-equal. `invalid_client`: 409 refused, file byte-equal. | NR |
| S9 | No new refresh token: the old one stays. No `expires_in`: reused until `stale`, then one renewal. | NR |
| S10 | Unreadable file (bad JSON, `v: 2`): 409, bytes unchanged; `forget` with `signIn` replaces it and the next `token` works. A read error is 500, and the next call works. | NR |
| S11 | The write fails once: the answer succeeds, the next call uses the new token and the file then holds it. | NR |
| S12 | Real server: cross-origin redirect, a private name without the env setting and an answer over 64 KiB are 502; the redirect target gets no request. | NR |
| S13 | `parseTokenAnswer` and `parseTokenResponse` agree over one table of answers. | NR |
| S14 | `sync`: only newer tokens; `dead` only for the refused saved token; empty `refresh` gets nothing. Sweep drops an unnamed entry older than 24 h, keeps a younger one, and drops nothing with `sweep: false`. | NR |
| S15 | Real server: no auth is refused before the body on all three routes; the paired runner gets a token without `refresh`, and 403 on `sync` and `forget`; a bad body is 400. | NR |
| S16 | Real server: `/api/list`, `/api/list-prefix` and `/api/read` do not reach the file; server output holds no token, secret or provider address after success and failure. | NR |

Page, new `src/ts/process/mcp/library/tests/mcpOAuthNode.svelte.test.ts` (real store and model, scripted own-server `fetch`):

| Id | Test | Class |
|---|---|---|
| P1 | With the route: one request to `/api/mcp-oauth/token`, none to `/proxy-library`; the slot takes the newer token. An equal token writes nothing. | NR |
| P2 | Runner page: token used, database byte-equal afterwards, also on `dead`. Runner without the route: no request at all, `retry`. | NR |
| P3 | The slot changed during the request: neither a newer token nor `dead` touches it. | NR |
| P4 | 502, 404, 500, network error: slot kept, `retry` set. | NR |
| P5 | `minted: true` and rejected: no second request. `minted: false` and rejected: one request with `stale`. | NR |
| P6 | Without the route: today's path. The existing `nodeOAuthRoundTrip.test.ts` and `mcpOAuthStore.svelte.test.ts` stay unedited and green. | CG |
| P7 | Sign-out, removal and a changed address each send `forget` without `keepAt`; sign-in sends `keepAt` and `signIn`; a workspace switch sends none; Tauri and runner send none. | NR |
| P8 | `copyNodeTokens`: copies, clears on `dead`, `sweep: false` with an unreadable record; no request on the runner page, a read-only page or during a restore. | NR |
| P9 | `gateBypassInventory.test.ts`: `mcpOAuthNode.ts` requests only `/api/mcp-oauth/` and names no slot writer. `mcpWriterInventory.test.ts` stays green. | CG |
| P10 | `rtbExportEntry` test: `newestTokens` settles before `run`; a rejecting or slow one does not stop the export. | NR |
| F1 | `ffPrepare.test.ts`: only the peer changed a slot `key`: applied, no wait. Both changed it to the same value: applied, nothing written. | CG (passes before and after) |

Runs, `runServices.svelte.test.ts` (T20 there is replaced by R1):

| Id | Test | Class, base and expected failure |
|---|---|---|
| R1 | A picked sign-in server is listed and called with `Authorization: Bearer`. | RR. Base 98adb4fd9: no tool offered, reason `sign-in`, no request to the server. DESIGNED, NOT DEMONSTRATED |
| R2 | `dead`: `sign-in`, nothing sent to that server, a second server is used. | NR |
| R3 | `retry` before the listing, and in the middle of a run: `unreachable`. | NR |
| R4 | The server rejects a freshly minted token: `sign-in` after one renewal. | NR |
| R5 | No dialog, no opened page; the report's JSON holds no token, address or id. | CG |
| R6 | Un-ticked or stopped while a token is awaited: the reason is `turned-off`, or the call answers stopped. | NR |
| R7 | A pick made before the sign-in, and one made before a second sign-in, both work. | NR |

Card, `ScheduleRunCard.svelte.test.ts` (the two sign-in tests at :888 and :901 are replaced):

| Id | Test | Class |
|---|---|---|
| C1 | A signed-in server can be ticked, is saved with its hash and shows no sign-in note. | RR. Base: the box is disabled and nothing is saved. DESIGNED, NOT DEMONSTRATED |
| C2 | A tick made before the sign-in shows ticked; after a changed address it shows "changed". | NR |
| C3 | An empty refresh slot shows the note and the box still works. | NR |

End to end, new `src/ts/storage/tests/nodeOAuthScheduled.test.ts` (real server, real store and run object; the setup of `nodeOAuthRoundTrip.test.ts`; `isRunnerPage` switchable; `nodeCaps` mock passes `mcpTokens` through):

| Id | Test | Class, base and expected failure |
|---|---|---|
| E1 | Real sign-in, strict provider. Two runner page lives use a copy of the save; then the attended page, with its original save and an expired token, lists tools. Its slot ends with the newest token. | RR. Base: the first run offers nothing, reason `sign-in`. DESIGNED, NOT DEMONSTRATED |
| E2 | Two attended pages with the same saved token renew one after the other. | RR (MC-15854). Base: the second gets `invalid_grant`, its slot is cleared, `auth-required`. DESIGNED, NOT DEMONSTRATED |
| E3 | After a run renewed, `copyNodeTokens` puts a token into the slot that the provider accepts. | NR |

Also run: `pnpm check`, `localeParity`, `nodeCaps`, `nodeRunnerBackstop`, `nodeRunnerToolKeys`, `nodeRoutesUnchanged`, `oauthRefreshLog`, `unattendedServices`.

## Mutants to kill
| Mutant | Must fail |
|---|---|
| Remove the per-id queue | S1 |
| Answer before the file is written | S2 |
| Abort the renewal when the caller closes | S3 |
| Match entries by `id` only | S4 |
| Drop the counter check after the provider answered | S5 |
| Ignore `keepAt` | S6 |
| Treat every provider error as dead | S8 |
| Do not try the saved token after the stored one is dead | S7 |
| Treat a read error as unreadable, or overwrite an unreadable file on `token` | S10 |
| Forget the new token when the write fails | S11 |
| `sameOriginOnly: false` | S12 |
| Sweep without the age rule | S14 |
| Give `refresh` to the runner; allow the runner on `sync` | S15 |
| Log the error message instead of its code | S16 |
| Remove the runner check in `adoptSlot` | P2 |
| Remove the compare in `adoptSlot` | P3 |
| `fromRefresh: true` always | P5 |
| No `forget` in the invalidation listener | P7 |
| Runner falls back to the direct path without the route | P2 |
| Ignore `row.signIn` in `runServices` | R2 |
| Map `retry` to `sign-in` | R3 |
| Note an outcome after an abort | R6 |
| Keep the old lock in the card | C1 |

## Risks and trade-offs
Known limitations, one line each in the PR body:
- The server process dies between the provider's rotation and the file write: sign in again.
- Strict providers may end the whole sign-in when a used token is sent. That can follow a rollback and new upgrade, an old tab left open across the update, or a save that was renewed on another device: sign in again.
- A `.rtb` moved to another device shares one rotating sign-in; whichever renews first ends the other.
- A provider that gives no refresh token: runs report "needs a sign-in".
- Two pages copy two different tokens within seconds: the existing "changed on both pages" question. Any answer is fine.
- A stale page can bring back an entry just after a sign-out; it is removed at a page load a day later.
- After a sign-in ended, the badge changes only when a page loads or uses the server.

Trade-offs:
- A second plain-text copy of the refresh token on the server (accepted in MC-16800).
- The token parser exists twice, because server code cannot import page code. S13 keeps them equal.
- Merge contact: `server.cjs` and `readme.md` are shared with other tickets; the edits there are additive.

## Premises
REOPENED in source:
- F1: `libraryTransport.ts:174-185`, `runServices.ts:137-145`, `:391-396`, `:512-532`.
- F2: `mcpOAuthStore.ts:174-187`; only `invalid_grant` clears.
- R1: the files cited in decision 1.
- The runner may pass today's write check: `oauthWriteRefusal` refuses only a restore, a read-only page or a moved binding (`mcpServerModel.svelte.ts:110-118`, `:535-559`).
- Address policy, redirects, and `checkViewerKey` refusing the runner: `server.cjs:1066`, `:1203-1280`, `:2567-2585`.
- The full `.rtb` saves first: `rtbExport.ts`, `emit({ phase: 'saving' })` then `saveFirst`.
- The invalidation order in the model, and that unscoped invalidations come only from the model.

INHERITED FROM SIZING: rotation is usual for public clients; the arm's `services` pick is the permission.

NOT VERIFIED:
- Real provider behaviour, including reuse detection and whether every provider honours `accept-encoding: identity`. A compressed answer is treated as a failed attempt.
- Every pre-fix failure named above.
- A real browser with several pages. F1 proves the decision, not the whole page.

## Questions for the maintainer
None. Every choice follows from MC-16800 to MC-16802 or an accepted GRILL default. No new decision entry is proposed.

## Open items
- The PR body needs a release-note line (MC-16802): schedules that already had a signed-in MCP server ticked now use it.
- The translator role updates `cardExternalSignIn` in 7 locales, late in stage 3.
- `Agents/mc/runneroauth.md` already says which rulings it amends; the readme's "Known limitation" sentence at :168 is replaced in stage 1.
