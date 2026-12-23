STATUS: PLAN READY

# #2620 M2 (#2460): Node HTTP MCP page sender and library UI on Node pages: build plan r1

Designer, first plan. Base: worktree `C:\Projects\RisuAI\.claude\worktrees\nodem2`, branch `claude/nodem2` at `origin/main` 3b2136957 (W2a #2617 and M1 #2619 merged). Reads only. Authority: `Agents/stages/2457/DESIGN.md` r7 section 4 "M2", MF1-MF10, M2-T1..T11, mutants; MC-14767 (scope cut, stdio hidden), MC-14768 (product ruling), MC-14831 = nodews-design-P2 (product ruling, slots refuse `${NAME}`), MC-14832 = P3 (scope cut, OAuth-bound skipped), MC-14640 (no plugin-provider refusal), MC-14217 (dark until S4b), nodes3b4a-P2/MC-14060 (scheduled runs do not advertise HTTP MCP; read as this ticket's bound, follow-up #2612). Handoffs: `Agents/stages/2619/STAGE_HANDOFF.md`, `Agents/stages/2617/STAGE_HANDOFF.md`. Paths: `U/` = `src/ts/process/utility/`, `M/` = `src/ts/process/mcp/`, `L/` = `src/lib/Utility/`, `N/` = `src/ts/network/`.

## Summary

- One sender `nodeLibraryFetch` in `N/untrustedFetch.ts`, reached only through `libraryNativeFetch` on a non-Tauri Node page; tripwire first, then the 2-GET-stream bound, fetch-log parity, `/proxy-library` request, mark-to-error mapping.
- Availability `nodeLibraryAvailable()` over W2a's `nodeCaps()` (no second caps reader); the transport gate becomes `tauri || nodeLibraryAvailable()`; `createOAuthEgress` stays Tauri-only.
- Listing in `U/runServerTools.ts` picks a route `native | node | null`; on `node`: stdio skipped silently, LAN from `privateProxy`, OAuth-bound records skipped with `signInAppOnly` before any send, `blocked-private`/`needs-lan` give `needsServerLan`.
- Library UI on Node pages hides stdio records, stdio starters, the kind choice and the LAN toggle; OAuth-bound rows read `needsSignIn`; render-only, records untouched.
- Dark: listing and UI are unreachable on Node pages until S4b (gates REOPENED below); M2 touches neither gate.
- No regression reproducer applies (Node `appOnly` is today's intended behaviour); every new rule is NR, proven by the mutant list; desktop/Android/plain-web rows are CG. No open product questions. Size: about 200-280 prod / 450-600 test lines.

## Requirements and scope

In: sender, availability, transport gate, listing route, UI hiding and labels, two `en.ts` keys under `language.utility.servers` (`needsServerLan(server)`, `signInAppOnly(server)`; copy as DESIGN.md:212) plus the 7 locales by the translator (MC-058), tests. Existing keys checked: `servers.needsLan`, `servers.appOnly`, `servers.signIn.appOnly` exist (`src/lang/en.ts:7242`, `:7249`, `:7277`); no server-LAN or app-only sign-in notice with a server name exists, so the two keys are new.
Out: stdio on Node (MC-14767, #2623); MCP OAuth on Node (MC-14832, #2625); any scheduled-run listing (R-4, #2612); S4b gate changes; `server/**` (M1 is merged); `nodeStorage.ts` (W2a's `nodeCaps` used as is, `src/ts/storage/nodeStorage.ts:470-533`).

## Approach and stages

One PR, one coder, in this order.

1. **Sender** (`N/untrustedFetch.ts`).
   - `libraryNativeFetch` (`:85-122`) gains a first branch: `!isTauri && isNodeServer` (from `src/ts/platform`) returns `nodeLibraryFetch(url, arg, policy)`; otherwise unchanged (CG). Speech never reaches it off Tauri (`U/speech/transport.ts:102-107`), and the OAuth egress refuses off Tauri first (`M/libraryTransport.ts:373-375`), so the transport is its only Node caller.
   - `nodeLibraryFetch(url, arg, policy)`, exported for tests, with a source seam shaped like W2a's (`M/folder/folderBackendNode.ts:22-34`): `NodeLibrarySource = { origin?, fetch?, authHeader? }`, `setNodeLibrarySourceForTests`. Steps, in this order:
     1. `assertNoSecretRef(arg.headers, url)` (`src/ts/secretRef.ts:414-429`; same grammar as the server's substitution, `server/node/envSecretRef.cjs:38-44`, `:109-116`).
     2. For a GET, the stream bound (below).
     3. A log entry unless `policy.log === false`, as `fetchNative` does it (`src/ts/globalApi.svelte.ts:3236-3249`): the upstream `arg.headers` with `policy.redactHeaders`, never the proxy headers.
     4. `fetch(origin + '/proxy-library', {method, body (POST: UTF-8 bytes of arg.body ?? ''), signal: arg.signal, redirect: 'error', cache: 'no-store', headers})`. The headers are `risu-url: encodeURIComponent(url)`, `risu-header: encodeURIComponent(JSON.stringify(arg.headers))` (the `/proxy2` encoding, `globalApi.svelte.ts:3596-3607`, decoded by `server/node/server.cjs:1606-1643`), `risu-auth`, and for a POST only `content-type: application/octet-stream`.
     5. Map the answer.
   - Auth: `nodeServerAuthHeader()` (`nodeStorage.ts:465-467`, dynamic import as W2a does). This differs from the design's `getNodeServerProxyAuth`, which also writes `localStorage.risuauth` (`:112-119`, `:442-444`): designer resolution D-2.
   - Mark mapping, read from the `risu-proxy-error` header only (`server/node/libraryProxy.cjs:5-7`, `:64-81`). The body is cancelled before any throw, and the error message carries the code, never the body.
     - `PROXY_DESTINATION_BLOCKED` gives `NativeDestinationError('blocked-private', hostname)`.
     - `PROXY_REDIRECT_CROSS_ORIGIN` gives `'redirect-refused'`.
     - Any other mark (`PROXY_UPSTREAM_UNREACHABLE`, `PROXY_REDIRECT_INVALID`, `PROXY_TIMEOUT`, `PROXY_REQUEST_INVALID`, `SECRET_REF_UNAVAILABLE`, policy codes) gives a plain `Error`, which the transport records as `network`.
     - An unmarked answer is returned as a Response, whatever its status.
     - The log entry of a marked refusal becomes `success:false` with the code; `markFetchLogRefused` is not exported (`globalApi.svelte.ts:2137`), so the entry is set in place. Otherwise the response is passed through `attachFetchLogResponse`.
   - **Legacy SSE bound:** the module-level `openStreams` is at most `NODE_LIBRARY_GET_STREAMS = 2`.
     - Counted: every GET. A GET past the bound throws `Error` (`network`) before the log entry and the fetch, so nothing is sent. POSTs are never counted.
     - Release: exactly once (an idempotent `released` flag), at the first of: the fetch rejects (abort included); the response has no body; the body ends, errors or is cancelled (the body is wrapped in a pass-through `ReadableStream` before `attachFetchLogResponse`); `arg.signal` aborts (a listener, removed on release).
     - The transport links every request to its close signal (`M/libraryTransport.ts:200`). The legacy GET passes no signal of its own (`M/mcplib.ts:621-624`), so a client close releases its stream.
2. **Availability and transport gate.**
   - In `N/untrustedFetch.ts`: `nodeLibraryCaps(): Promise<NodeCaps | null>` (non-Tauri, `isNodeServer`, `(await nodeCaps()).libraryProxy`, else null; never rejects) and `nodeLibraryAvailable() = (await nodeLibraryCaps()) !== null`.
   - `M/libraryTransport.ts:138-140` becomes `if (!native && !(await nodeLibraryAvailable()))` with `native = seams.isTauri ?? platformIsTauri`, then re-checks `closed` after the await.
   - The header comment (`:6-7`) changes: on a Node page the server enforces the destination and redirect rules.
   - `createOAuthEgress` is unchanged.
3. **Listing** (`U/runServerTools.ts:307-372`, `:536-622`).
   - Before the loop, when `!tauri`: `caps = await nodeLibraryCaps()`, then a `stopped()` check. `route = tauri ? 'native' : caps ? 'node' : null`.
   - Stdio: on `node`, `continue` with no notice. Otherwise as today (`:350-357`, so a plain web page keeps `desktopOnly`).
   - `null` keeps `appOnly` (`:359-362`).
   - `prepareHttpRef` takes `route` and `privateProxy`. On `node`, right after the record read (`:550-557`), `bearerFor(ref.id, rawUrl) !== null` (`M/library/mcpOAuthStore.ts:254-257`, via `liveCheck` `:98-110`) gives `skip(signInAppOnly)`, before any slot read or send. `lan = privateProxy` instead of the page toggle and consent (`:559`). `needs-lan` gives `needsServerLan` (`:568-569`). The returned `bearer` is null on `node`.
   - The transport spec on `node` uses `allowPrivate: async () => privateProxy`, so no page consent is read (`:398`).
   - `failureNotice` takes the route: on `node`, `blocked-private` gives `needsServerLan` (`:248-249`).
4. **UI** (`L/`).
   - `mcpServerRows.ts` gains `libraryOnNodePage()` (`isNodeServer && !isTauri`, from platform) and a `RunStateContext.oauthUsable?: boolean` (default true). With `false`, a record with `oauth`, no user header or bearer slot and `oauth.url === http.url` (the `liveCheck` shape) returns `needsSignIn`, never `signedIn`. An `oauth` record that carries its own key falls through to `ok` (`:101-136`).
   - `McpServerLibrary.svelte`: on Node it skips readable `stdio` entries (`:144-175`) and `kind === 'stdio'` starters (`:178-203`; the http `deepwiki` starter stays, D-1), and `badgeOf` passes `oauthUsable:false` (`:43-56`).
   - `McpServerSheet.svelte`: skips readable stdio records (`:75-97`).
   - `WorkspaceServers.svelte`: skips rows whose live record is stdio (`:118-133`). `lanAllowed` comes from `nodeCaps().privateProxy` (a `$state` filled by an `$effect`, unknown reads as allowed as today, `:36-37`) instead of `checkLan`, and `oauthUsable:false`.
   - `McpServerEditor.svelte` on Node:
     - The new-server kind `<select>` is replaced by the HTTP label (`:415-428`).
     - The LAN toggle is hidden: `lanShown = lanApplies && !nodePage`, which also replaces `lanApplies` in the account-block and save-first conditions (`:532-552`).
     - `signIn()` skips the page-LAN consent step and calls `signInServer`, which answers `app-only` (`:341-380`; `M/library/mcpOAuthSignIn.ts:320-321`).
   - Nothing here writes; unreadable and duplicate entries render as today.
5. **Copy**: two keys in `en.ts` inside `utility.servers`, after `appOnly` (`:7249`); translator for ko, cn, zh-Hant, ja, vi, de, es.

## Expected files

Prod: `src/ts/network/untrustedFetch.ts`, `src/ts/process/mcp/libraryTransport.ts`, `src/ts/process/utility/runServerTools.ts`, `src/lib/Utility/mcpServerRows.ts`, `McpServerLibrary.svelte`, `McpServerSheet.svelte`, `WorkspaceServers.svelte`, `McpServerEditor.svelte`, `src/lang/en.ts` + 7 locales. Not `nodeStorage.ts`.
Tests:
- New: `src/ts/network/tests/nodeLibraryFetch.test.ts`, `src/ts/process/mcp/tests/libraryTransport.node.test.ts`, `src/ts/process/utility/tests/runServerToolsNode.svelte.test.ts`, `src/ts/storage/tests/nodeLibrarySender.test.ts` (fixture E2E), `src/lib/Utility/tests/McpServerNodePage.svelte.test.ts`.
- Edited: `src/ts/process/mcp/tests/gateBypassInventory.test.ts` (rows added), `src/lib/Utility/tests/mcpServerRows.test.ts` (rows added).
- Adjacent live tickets (W2b #2618, UI-1 #2647, E6 #2645, E2 #2677) also add `en.ts` keys elsewhere; S4a-1 #2605 is server/runner side. Keep the `en.ts` hunk inside `utility.servers`; new test files rather than edits of shared suites.

## Invariants and compatibility

- C1 (secret handling, changed contract): no `${NAME}` reference, whole or after a scheme prefix, in a header or query value ever reaches `/proxy-library` from a page; the throw precedes every fetch (MC-14831; the server would otherwise substitute it, `server.cjs:1669-1697`). Slot values travel to the page's own server in `risu-header` as `/proxy2` already carries provider keys; they are masked in the fetch log by `redactHeaders`; `risu-auth` is never logged.
- C2 (key-slot reference refusal): unchanged; the record writers are untouched (`M/library/mcpServerModel.svelte.ts`).
- C3 (scheduled-run advertising): unchanged; `listWorkspaceServerTools` has one caller, the attended owner (`U/utilityConversation.svelte.ts:2083`); the runner's scheduled run uses a tool-free loop (`U/schedules/tests/nodeRunnerRun.test.ts:48` imports `newToolFreeLoop`). M2 adds no scheduled-run listing (R-4).
- C4 (destination enforcement on Node): private and redirect rules are the server's (M1, I11); the page judges `needs-lan` only by `privateProxy`, never by its own toggle or consent store.
- C5 (OAuth on Node, I12): no bearer, no egress, no refresh on a Node page; an OAuth-bound record sends nothing.
- C6 (desktop and Android, I8): Tauri branch, gate, listing, UI byte-for-byte in behaviour; plain web page keeps `appOnly` and its current UI.
- C7 (I9, MC-175/223/350): no record, DB or `.bin`/`.rtb` shape change; hidden records untouched.
- C8 (MC-14640): no provider refusal added; destinations only.
- C9 (dark until S4b, REOPENED):
  - The send path refuses before the listing. `utilityAvailable()` needs a desktop or Android transport (`U/utilityAvailable.ts:8-10`); it is checked at `U/utilityConversation.svelte.ts:1501-1503`, and `:2003-2006` fails the turn before the listing at `:2080-2092`.
  - The UI is unreachable. `WorkspaceManager.svelte` (which mounts `WorkspaceServers`, `McpServerSheet` and the lazily loaded `McpServerLibrary`, `L/WorkspaceManager.svelte:968-977`) is imported only by `UtilityScreen.svelte` (`:121`, `:677`). That screen is mounted only under `utilityScreenMounts` (`src/lib/ChatScreens/DefaultChatScreen.svelte:663-665`), which requires `utilityVisible` (`L/utilityGate.ts:12-22`, desktop or Android transport).
  - These two gates keep M2 dark, and S4b replaces them (MC-14217). That Hybrid shares the same owner gate is INFERRED from the comment at `:2070-2072`.

## Acceptance scenarios

- A1 Node page, cap on: an HTTP server lists its tools and a call returns, over streamable JSON, streamable SSE and legacy SSE, with `Mcp-Session-Id` round-tripped (A13).
- A2 No cap, older server, or plain web page: one `appOnly` notice, zero `/proxy-library` requests (MF9).
- A3 Cross-origin redirect: `redirectRefused`, upstream B never hit (MF1).
- A4 `privateProxy` false: a private literal gives `needsServerLan` and sends nothing; a name the server resolves privately gives `needsServerLan`; `privateProxy` true sends (MF2).
- A5 OAuth-bound record: `signInAppOnly`, zero sends; the same server with a header slot runs (MF8).
- A6 A reference in a slot value or a query value: `inRequest` refusal, zero fetches (MF10).
- A7 Three legacy SSE servers: the third gets `unreachable`; closing one frees a slot (MF7).
- A8 stdio references on Node: no tool, no notice.
- A9 Node UI: no stdio rows, no stdio starter, no kind choice, no LAN toggle; OAuth-bound rows `needsSignIn`; sign-in answers `signIn.appOnly` without a LAN prompt; DB unchanged; desktop UI unchanged.
- A10 Runner page: same sender, the runner key's auth, no prompt or alert on any path.
- A11 Desktop/Android listing, transport and egress unchanged.

## Required tests

Classes: NR new rule (no Node library route exists at 3b2136957; proven by its mutants), CG compatibility guard (passes before and after). No RR: Node `appOnly` at base is intended, not a defect. Several NR rows also fail at base on their assertions (e.g. M2-T2 gets `appOnly`), noted for information only. Fixtures:
- MCP upstreams are `http.createServer` fakes bound to 127.0.0.1.
- The real server is `startNodeServer` (`src/ts/storage/tests/nodeServerFixture.ts:191`), with the `nodeNetGuard.cjs` preload and name map as `nodeLibraryProxy.test.ts:26-31`, `:185-186` set them up (main and `RISU_PROXY_ALLOW_PRIVATE=1`).
- Runner keys come from `nodeScheduleKeys` (`createKeyPair`, `loginAndPair`).
- Records via `addServerRecord`/`writeServerRecord`, except M2-T6, which is a hand-edited raw record as a restore from another build delivers it (the writers refuse references).
- Caps via `setNodeCapsSourceForTests`; platform via `vi.mock('src/ts/platform')`.
- Synthetic data only; no external host.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| M2-T1 | Sender shape: URL, method, `redirect:'error'`, `risu-url`/`risu-header` encoded, `risu-auth`, octet-stream on POST only, POST body bytes equal, GET bodiless. Marks map: `PROXY_DESTINATION_BLOCKED` gives `blocked-private` with host; `PROXY_REDIRECT_CROSS_ORIGIN` gives `redirect-refused`; `PROXY_UPSTREAM_UNREACHABLE`, `PROXY_REDIRECT_INVALID` and `PROXY_TIMEOUT` give a plain Error. An unmarked 403, 404 and 400 come back as Responses with body. Log rows: entry present with redacted slot header and no `risu-auth`; none with `log:false`; a marked refusal logged `success:false` with the code | NR | - (module export absent at base) | source seam (recording fetch) |
| M2-T2 | (a) `libraryNativeFetch` on Node (not Tauri) calls the sender, never `fetchNative`; on Tauri `fetchNative` only. (b) `nodeLibraryAvailable`: Node + cap true; Node without cap, failed caps, plain web false. (c) Transport `isTauri:false`: sends when available, refuses `network` with zero fetches when not; re-checks `closed` after the gate await. (d) Listing on Node with the cap sends; without it, and on a plain web page, one `appOnly` and zero sends | NR + CG (plain web, Tauri rows pass before and after) | rows (b)-(d) Node+cap: base gives `appOnly` | platform mock, caps source, `fetch` seam; `runServerToolsNode.svelte.test.ts`, `libraryTransport.node.test.ts` |
| M2-T3 | E2E through the real listing, run client, transport, `libraryNativeFetch`, sender, `/proxy-library` and a fake MCP upstream: tools listed and one call through the registered run client returns, for a JSON, an SSE-response and a legacy SSE (404 then GET) fake; `Mcp-Session-Id` seen by the fake on later requests. (b) stdio reference on Node: no tool, no notice, `workspaceStdio` never imported (harness) | NR | - | `nodeLibrarySender.test.ts` (fixture + fakes; DOM environment if `MCPClient`'s legacy path needs `document`, `M/mcplib.ts:630-648`, coder verifies) + harness |
| M2-T4 | OAuth-bound record (as `completeSignIn` leaves it): zero fetch calls, `signInAppOnly:<id>` notice, no token read; same record plus a header slot runs and sends its header; on Tauri the OAuth-bound record still uses its bearer (CG) | NR + CG | - | fetch counter, `runServerToolsNode` |
| M2-T5 | `privateProxy:false` + `http://10.0.0.7/mcp` with the page toggle on and a page consent granted: `needsServerLan`, zero sends, consent store never read; `privateProxy:true`: one send. Fixture: `https://private.test/mcp` on main gives `needsServerLan` (server-refused); `http://10.0.0.7` on the private-on server reaches the route (guard log shows the attempt) | NR | - | harness + fixture |
| M2-T6 | Raw record whose slot value is `${RISU_X_KEY}` (header slot), `Bearer`-slot value `${RISU_X_KEY}`, and URL `...?k=${RISU_X_KEY}`: sender throws `SecretRefError` kind `inRequest` with zero fetch calls (unit); listing gives zero sends (harness); against the fixture with `RISU_X_KEY` set, the fake upstream never receives the value | NR (security) | - | fetch counter; fixture |
| M2-T7 | Two GETs open, third throws `network` with zero fetch; a concurrent POST still sends; each release path frees one slot (body read to end, body cancel, signal abort before the head, signal abort after the head, fetch rejection, null body); abort followed by cancel of the same stream frees one slot only (two new GETs: one sent, one refused) | NR | - | sender unit with gated fake fetch |
| M2-T8 | jsdom, platform Node: library hides readable stdio entries and the filesystem starter, keeps deepwiki; sheet hides stdio; workspace hides stdio rows and labels a private-literal row by `privateProxy` (false: `needsLan` label; true: none) with page consent never read; OAuth-bound badge `needsSignIn` with a refresh key present; editor: no kind select, no LAN toggle, sign-in shows `signIn.appOnly` with `alertConfirm` never called; `DBState.db.utilityMcpServers` and workspace configs deep-equal before and after mount and clicks. Desktop rows of the existing suites unchanged | NR + CG | - | `McpServerNodePage.svelte.test.ts`; existing four suites |
| M2-T8r | `rowRunState` with `oauthUsable:false`: OAuth-bound `needsSignIn` with key; OAuth + header slot `ok`; default context unchanged | NR + CG | - | `mcpServerRows.test.ts` |
| M2-T9 | Desktop and Android listing, transport, OAuth bearer, egress, UI: existing suites unchanged | CG | passes before and after | suites below |
| M2-T10 | Runner page: the sender's default auth is `nodeServerAuthHeader` (nodeStorage module mocked: called; `getNodeServerProxyAuth` 0 calls); every failure path (each mark, the bound, the tripwire, fetch rejection) throws without calling an alert, `window.prompt` or `confirm`. Fixture: a paired runner key as `authHeader` gets a 200 through `/proxy-library` from the fake | NR | - | sender unit; fixture + `loginAndPair`. The runner key's no-prompt check (`nodeStorage.ts:390-408`) is S3a's and covered by its suites; a run on a live runner page is S4b's |
| M2-T11 | Locale parity | CG | - | `src/lang` `localeParity` |
| M2-T12 | Inventory: the `'/proxy-library'` literal and `nodeLibraryFetch` appear in production only in `N/untrustedFetch.ts`; T33b's `libraryNativeFetch` caller list unchanged (`gateBypassInventory.test.ts:98-118`). Behaviour: `createOAuthEgress` on a Node page with the cap answers `app-only`, zero fetch | NR + CG | - | `gateBypassInventory.test.ts`, `libraryTransport.node.test.ts` |
| M2-T13 | `listWorkspaceServerTools` production callers equal `[U/utilityConversation.svelte.ts]` (R-4 bound) | CG | passes before and after | `gateBypassInventory.test.ts` |

Existing suites to rerun (changed-module consumers):
- The 29 files from `rg -l "listWorkspaceServerTools|createLibraryTransport|untrustedFetch|runServerTools" -g "*.test.ts" src`. Among them: `N/tests/untrustedFetch.test.ts`, `N/libraryNativeFetch.log.svelte.test.ts`, `M/tests/libraryTransport*.test.ts`, `oauthEgress`, `oauthRefreshLog`, `oauthSignInLog`, `mcplib.*`, `mcp.workspaceServer`, `runServerClients`, `gateBypassInventory`, `workspaceStdio`, `stdioApprovalList`, `U/tests/runServerTools`, `runServerOAuth`, `runServerRestoreFixture`, `utilityServerListing`, `utilityScriptListing`, `utilityConversation*NodeLoad`, `utilityFolderRun`, `utilityGrantRun`, `U/speech/tests/speechNodeLoad`, `transport.redirect`, `scriptings.untrustedFetch`, `plugins/apiV3/v3.untrustedFetch`, `v3.fetchLogsRedact`, `globalApi.deferredSecret`, `usage/usageCallSites`.
- The `L/tests/` suites `mcpServerRows`, `McpServerLibrary`, `McpServerSheet`, `McpServerEditor`, `WorkspaceServers`, `utilityGate`, plus `mcpWriterInventory`.
- `src/ts/storage/tests/nodeLibraryProxy.test.ts`, `src/lang`, and `pnpm check`.

## Mutants to kill

Scratch copies only, never in-place (W2a incident).

| # | Mutant (breaks one rule) | Must fail |
|---|---|---|
| K1 | tripwire removed, or moved after the fetch | M2-T6 |
| K2 | refusal by status instead of mark (403 unmarked read as blocked) | M2-T1 |
| K3 | `redirect:'error'` dropped | M2-T1 |
| K4 | cross-origin mark mapped to `network`; unreachable mapped to `blocked-private` | M2-T1 |
| K5 | `risu-auth` omitted; `risu-header` sent unencoded | M2-T1, M2-T3 |
| K6 | log written with `log:false`; `redactHeaders` not applied; proxy headers logged | M2-T1 |
| K7 | SSE bound removed; bound 3 | M2-T7 |
| K8 | POSTs counted | M2-T7 |
| K9 | release on abort dropped; on cancel dropped; on fetch rejection dropped; double release | M2-T7 |
| K10 | Node branch missing in `libraryNativeFetch` (falls to `fetchNative`) | M2-T2a, M2-T3 |
| K11 | transport gate Tauri-only | M2-T2c, M2-T3 |
| K12 | `libraryProxy` unchecked; `isNodeServer` unchecked (plain web true) | M2-T2b/d |
| K13 | `closed` not re-checked after the gate await | M2-T2c |
| K14 | OAuth egress gate widened to Node | M2-T12 |
| K15 | stdio still `desktopOnly` on Node; stdio handed to `listWorkspaceStdio` on Node | M2-T3b |
| K16 | OAuth-bound skip removed (bearer built); skip keyed on `record.oauth` alone (header-slot record skipped) | M2-T4 |
| K17 | page toggle or consent used for `lan` on Node; `privateProxy` ignored | M2-T5 |
| K18 | `needsLan` text on Node for `needs-lan` or `blocked-private` | M2-T5 |
| K19 | UI: stdio entry, sheet row or workspace row shown; filesystem starter shown; deepwiki hidden; kind select shown; LAN toggle shown; LAN prompt in sign-in; `signedIn` shown; `lanAllowed` from page consent; a write on render | M2-T8, M2-T8r |
| K20 | a second production caller of `/proxy-library` | M2-T12 |

Equivalent, not required: `isNodeServer` alone without `!isTauri` in `libraryNativeFetch` (no build sets both).

## Risks and trade-offs

| Risk | Effect | Mitigation / accepted |
|---|---|---|
| Unmarked 400/429/413 before the handler (auth, limiter, body cap; M1 handoff) are indistinguishable from an upstream's own status | the MCP client sees an HTTP error, so the notice is `unreachable` or the session fails | accepted: the outcome is a no-tool notice, nothing leaks; design keeps "unmarked returned as is" |
| A GET that answers non-2xx holds its slot until its body ends or the client closes | at most one run's life | accepted; release on close covered by M2-T7 |
| `localhost`/loopback URLs mean the server host on Node | a record made on desktop reaches the server's loopback | as `/proxy2` (MC-874, MC-14201); docs belong to S4b |
| Slot values now cross the page's own server | memory of the server process | same trust as `/proxy2` provider keys; never in a response (M1-T9) |
| The `privateProxy` cap is memoized per page life | an operator env change needs a reload | as `nodeCaps` (W2a) |
| Shared `en.ts` with W2b/UI-1/E6/E2 | merge conflicts | hunk confined to `utility.servers` |

Critical contracts for Gate 2 (opus-reviewer): security enforcement (C1, C4, C5; failure: reference substituted server-side, page consent widening a server destination, OAuth token egress from a Node page).

## Premises

| Premise | Status |
|---|---|
| Transport gate, OAuth egress gate, listing `appOnly`, `prepareHttpRef` LAN and bearer, `failureNotice` | REOPENED (`M/libraryTransport.ts:134-140`, `:370-375`; `U/runServerTools.ts:243-258`, `:307-372`, `:536-622`) |
| `bearerFor` non-null exactly when `liveCheck` passes (oauth, http, no user header/bearer slot, urls equal) | REOPENED (`mcpOAuthStore.ts:98-110`, `:254-257`) |
| Mark names and pre-handler unmarked answers | REOPENED (`server/node/libraryProxy.cjs:20-91`, `proxyPolicy.cjs:205-207`); M1 handoff |
| `/proxy2` header encoding read by the shared reader; substitution of headers and query only | REOPENED (`globalApi.svelte.ts:3596-3607`; `server.cjs:1606-1643`, `:1669-1697`; `envSecretRef.cjs:109-116`) |
| `nodeCaps`, `nodeServerAuthHeader`, runner branch of the auth check, `isRunnerPage` | REOPENED (`nodeStorage.ts:390-408`, `:465-533`; `U/schedules/runnerPage.ts:70-76`) |
| UI render points and current `desktop` predicate | REOPENED (`L/` files cited in Approach; `M/stdioSpawn.ts:12-17`; `M/library/mcpStarters.ts:21-31`) |
| Only the attended owner lists servers; speech native transport only on Tauri | REOPENED (grep; `U/speech/transport.ts:102-107`) |
| Dark gates | REOPENED (C9); Hybrid via the same owner INFERRED |
| Page admission: only `http:` private literals are `needs-lan` | REOPENED (`mcpServerRecord.ts:482-508`) |
| M1 route and caps `libraryProxy:1`; legacy SSE GET carries no signal | REOPENED (`libraryProxy.cjs`; `mcplib.ts:605-630`) |
| Test-environment fetch for the fixture E2E | INFERRED; coder confirms |

## Open items

No product questions. Designer resolutions for Gate 1 (not product rulings; Kind: none proposed, no MC entry needed):
- D-1 "Starters hidden" read as stdio starters only, under MC-14767; the HTTP `deepwiki` starter stays. If Gate 1 reads the design as all starters, the change is one condition and a flipped M2-T8 row.
- D-2 The sender's auth is `nodeServerAuthHeader` (W2a's choice), not `getNodeServerProxyAuth`, which also writes `localStorage.risuauth`. Same key and check.
- D-3 The marked `PROXY_REDIRECT_INVALID` gives `network` (M1 note).
- D-4 SSE release semantics as in stage 1.

Coordination: translator dispatch for the 7 locales after the English keys land; the orchestrator issues the coder's instance write grant before dispatch (M1 incident).

Artifacts: this file only.
