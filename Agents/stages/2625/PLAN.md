STATUS: PLAN READY

# #2625 MCP OAuth sign-in and refresh on Node pages: plan r2 (designer)

Base: worktree `C:/Projects/RisuAI/.claude/worktrees/oauth2625` at 88eba0c0d, clean except the untracked `Agents/mc/oauth2625.md`. Read-only; no test runs; no LSP. Paths are relative to the worktree. `M/` = `src/ts/process/mcp/`, `U/` = `src/ts/process/utility/`, `L/` = `src/lib/Utility/`. Rulings: MC-15850..15856 (Kind: product ruling, except MC-15852, a scope cut), MC-15560/15561.

## Summary
- The four page-side refusals become "Tauri, or a Node page whose server offers `/proxy-library`", the predicate the transport already uses (`M/libraryTransport.ts:140`). No server change, no new route or store, no format change (MC-15850, MC-15851).
- On a Node page, sign-in takes the server's `privateProxy` and never reads the page toggle or consent. A private-address refusal ends `needsServerLan(name)` with nothing more sent. This covers the page admission (`http:` private literal) and a server `blocked-private` on the MCP server's own origin (https, or a name that resolves privately) (MC-15855, S1).
- Off Tauri, one confirm comes right before every `ui.open` (MC-15853; one new key). `signInAppOnly` is removed (MC-15856). The two-page rotation limitation is named in the Node readme (MC-15854).
- The required tests include a real round trip (page, real `server/node/server.cjs`, loopback fake AS and MCP). They now also pin the `${NAME}` tripwire against AS-issued tokens and discovered URLs (S2).

## Changes from r1
| finding | answer |
|---|---|
| S1 (MC-15855 covers server-side refusals) | ADDRESSED. Step 2c gives the reason and notice mapping for the admission and the server refusal. New rows T3b1-T3b4, T3t and T7p; mutants M14a-M14d. |
| S2 (tripwire on OAuth inputs) | ADDRESSED. Rows T7s1-T7s4 cover a discovered resource-metadata URL, a discovered registration endpoint, the sign-in access token, and the refresh-issued access and refresh tokens. They are compatibility guards; mutant M15 removes `assertNoSecretRef` from `nodeLibraryFetch`. Added to Invariants "Kept". |
| E1 (settled rulings, confirm placement, step-1 order) | ADDRESSED. Status line and Open items updated. Step 2b places the confirm before every `ui.open`, including the re-registration iteration; decline gives `declined`, no open and no `forceRegister.add`. T3c has four rows; T3a and T7 script the confirm. Step 2a keeps the caps await before `liveEntry`/`ownerStamp`. |
| E2 (T6e contradicts MC-15855) | ADDRESSED. Split into T6e-i (`privateProxy` false: `needsServerLan`, nothing sent) and T6e-ii (true: probe 200, `notNeeded`). |
| E3 (citations, PARTIAL) | ADDRESSED. Citations corrected (consent reads `libraryTransport.ts:410-415`, admission `mcpOAuthSignIn.ts:339-340`, open `:362`). C2 PARTIAL closed using the review's trace. |
| A2 (L1 rotation) | Adopted in L1. |
| A3 (caps-failure badge) | Named in Risks as a known cosmetic limitation. |
| A4 | No action, as the review says. |
| Simpler path `libraryRoute()` | Not adopted. The transport send (`:140`) and the listing (`U/runServerTools.ts:365-370`) are already correct, so the helper would edit two sites this ticket otherwise leaves alone and add a new export. It would not touch S1's cause, which was the notice mapping, not the route answer. Drift is held instead by reusing the two existing predicates verbatim: `nodeLibraryAvailable()` in the egress, as `:140` does, and `nodeLibraryCaps()` plus `privateProxy` in sign-in, as the listing does. Rows T1/T3b/T4 pin each site. |

## Requirements and scope
In scope (issue #2625; MC-15850, 15851, 15853-15856):
- R1: Node sign-in uses the same paste flow. REDIRECT stays `http://127.0.0.1:53682/risutanium-oauth` (`M/library/mcpOAuthFlow.ts:146`). Every network call goes through `/proxy-library`.
- R2: Node refresh uses the same egress. The page keeps only the in-memory access token.
- R3: tokens stay in the record's slots (plain on Node) and are shared by every page of the server.
- R4: no token, code, verifier or client secret appears in the page fetch log, the server console, error text, notices or a `.bin`.
- R5: `.bin` leaves MCP servers out; full `.rtb` carries them (both as today).
- R6: a plain web page keeps refusing. Tauri and Android behaviour is unchanged.
- R7 (MC-15855): on a Node page with `privateProxy` false, sign-in to a private-address server shows `needsServerLan(name)` and sends nothing further.
- R8 (MC-15853): off Tauri, one confirm immediately precedes each opening of the provider page.
- R9 (MC-15854): the two-page rotation limitation is shipped and named.

Out of scope: the runner using OAuth servers (MC-15852, scope cut, follow-up #2824); a server callback page (MC-15850); a server-side token store (MC-15851); hardening against plugins reading slots (MC-15851, MC-14640).

## Approach and stages
One PR with two stages on one branch.

**S1: application code.**
1. **Egress** `createOAuthEgress` (`M/libraryTransport.ts:375-464`).
   - Read `tauri = seams.isTauri ?? platformIsTauri` once. Refuse `app-only` when `!tauri && !(await nodeLibraryAvailable())`, which is the `:140` predicate.
   - The consent block (`:410-415`) runs only when `tauri`. Off Tauri, `allowPrivate` is `false`; `nodeLibraryFetch` never reads it (`untrustedFetch.ts:255-343`).
   - `log:false` and `redactHeaders:['Authorization']` stay (`:436`).
   - Docs at `:1-8` and `:370-374` name the Node route.
2. **Sign-in `run`** (`M/library/mcpOAuthSignIn.ts:318-423`).
   - **2a, step 1 (E1 order).** Read `tauri` once. When off Tauri, `caps = await nodeLibraryCaps()` (`untrustedFetch.ts:172`) runs first, before `liveEntry`/`ownerStamp`; `null` returns `app-only`. The start snapshot stays one synchronous step. `lan` is `tauri ? (today's consent read at :339) : caps.privateProxy === true`. Off Tauri, `privateProxy` needs no await. This is the rule of `U/runServerTools.ts:598`.
   - **2b, confirm (MC-15853).** In the loop (`:358-408`), build the authorization URL into a local (`clientFor`, `pkcePair()` and `newState()` as today). Then, off Tauri only, `await ui.confirm(<new key>(context.name))`.
     - Decline returns `{ok:false, reason:'declined'}`: silent, no open, no `forceRegister.add`.
     - Accept calls `ui.open(url)` with no await in between.
     - Because the confirm is inside the loop, it also precedes the second open after an `invalid_client` re-registration.
     - Tauri: no confirm.
   - **2c, private-address mapping (MC-15855, S1).** Add `SignInReason` `'needs-server-lan'`, and in `noticeFor` map it to `servers.needsServerLan(context.name)` (`src/lang/en.ts:7284`). `Context` gains `lanOrigin: string`: `''` on Tauri, and on Node the origin of the admitted server URL, set right after admission.
     - Admission on Node: `admission.reason === 'needs-lan'` returns `needs-server-lan` before any egress exists (0 sends). Other admission failures keep `endpoint-refused`. On Tauri, every admission failure keeps `endpoint-refused` (unchanged).
     - Egress refusal: `call()` (`:148-155`) receives the context (threaded through `getJson` and `clientFor`). When the error kind is `blocked-private` and the request's origin equals `context.lanOrigin`, it throws `Stop('needs-server-lan')`. Otherwise it uses `egressReason` as today. The `Stop` ends `run`, so nothing more is sent.
     - In practice the probe (`:173`, server origin) is the request refused. Same-origin metadata, registration and token requests map the same way.
     - **Stated choice:** a `blocked-private` on another origin (a separate AS host) keeps today's `network` → `signIn.failed`. MC-15855 governs a private-address MCP server, `needsServerLan`'s text names the server as being on a local network, and Tauri maps any `blocked-private` to `failed` today (`egressReason` `:77-83`). See Open items Q4 (non-blocking).
     - Tauri: `lanOrigin` is `''`, so mapping and notices are unchanged.
   - Update the module doc (`:23-28`).
3. **Listing** `U/runServerTools.ts`.
   - Delete the Node skip at `:592-595`.
   - `:661` builds `bearerFor(ref.id, rawUrl)` on both routes.
   - In `failureNotice` `auth-required` on `node` (`:263-270`), give `ownKey ? keyRejected : needsSignIn` (MC-15856, MC-15560).
   - Update the route doc (`:77-81`).
4. **Rows.** Remove `oauthUsable` from `RunStateContext` and its branch (`L/mcpServerRows.ts:111-115`, `:146-148`) and from the callers `L/McpServerLibrary.svelte:74` and `L/WorkspaceServers.svelte:112`. Update the docs at `L/mcpServerRows.ts:120` and `L/McpServerEditor.svelte:120`.
5. **Strings.**
   - Delete `servers.signInAppOnly` (`en.ts:7286`) from en and the 7 locales (MC-15856). The deletion needs no translation; `localeParity` checks it.
   - Add one key, `servers.signIn.<openPage>(server)`. The draft is `Open the sign-in page for ${server}?`; the final copy follows `docs/workflow/ui-copy.md`. The translator writes the 7 locales (MC-058, MC-15853).
   - Keep `signIn.appOnly` (plain web page) and `servers.appOnly`.
6. **`server/node/readme.md`**, section "MCP server route" (`:140-142`): one paragraph covering:
   - sign-in and refresh use this route;
   - tokens sit plain in the saved data;
   - a private-address MCP or authorization server needs `RISU_PROXY_ALLOW_PRIVATE=1`;
   - the known limitation that two pages refreshing a rotating sign-in at once may both need a new sign-in (MC-15854).

**S2: tests**, per Required tests. Inverted rows replace M2-T4, M2-T8, M2-T8r, M2-T12 and `McpServerNodePage` `:298-303`. Two files are new.

No change to `mcpOAuthStore.ts` (`runRefresh` reaches the egress at `:168`), `untrustedFetch.ts`, `server/node/*.cjs`, the store2 codec or the export code.

## Expected files
- **Production:**
  - `M/libraryTransport.ts`, `M/library/mcpOAuthSignIn.ts`, `U/runServerTools.ts`
  - `L/mcpServerRows.ts`, `L/McpServerLibrary.svelte`, `L/WorkspaceServers.svelte`, `L/McpServerEditor.svelte` (comment only)
  - `src/lang/en.ts` and `src/lang/{cn,de,es,ja,ko,vi,zh-Hant}.ts`
  - `server/node/readme.md`
- **Tests (existing):**
  - `M/tests/libraryTransport.node.test.ts`, `M/tests/oauthEgress.test.ts`
  - `M/library/tests/mcpOAuthSignIn.svelte.test.ts` (adds the Tauri rows T3t and T3c4)
  - `U/tests/runServerToolsNode.svelte.test.ts`
  - `L/tests/mcpServerRows.test.ts`, `L/tests/McpServerNodePage.svelte.test.ts`
  - `src/ts/drive/tests/binExportMcpServers.svelte.test.ts`, `src/ts/drive/tests/rtb/rtbExportMcpServers.test.ts`, `src/ts/drive/tests/rtb/settingsExcludesMcpServers.test.ts`
  - `src/ts/network/tests/untrustedFetch.test.ts`
- **Tests (new):**
  - `M/library/tests/mcpOAuthSignIn.node.svelte.test.ts` (platform mocked as Node; caps mocked)
  - `src/ts/storage/tests/nodeOAuthRoundTrip.test.ts` (harness of `nodeLibrarySender.test.ts:1-236`)
- **Must stay green:**
  - `M/tests/gateBypassInventory.test.ts` M2-T12/M2-T13
  - `nodeLibrarySender.test.ts`
  - `mcplib.oauthLogFetch`, `mcpOAuthFlow`, `mcpOAuthStore*`, `globalApi.requestLogRedact`, `localeParity`

## Invariants and compatibility
Changed contracts (critical; Gate 1 and Gate 2 go to `opus-reviewer`):
- **C1, security enforcement: the OAuth egress platform gate** changes from Tauri-only to Tauri or the Node route. Failure scenario: the egress runs on a page with no route and `libraryNativeFetch` falls to `fetchNative` (`untrustedFetch.ts:95-100`) without enforcement.
- **C2, the token-log rule on a new path.** Failure scenario: an OAuth request lands in `nodeLibraryFetch`'s `addFetchLog` (`:293-301`) or in the server console.
  - Server log sites reachable from the route: `libraryProxy.cjs:79` (code only); `checkAuth` refusal (`server.cjs:1595`); the final handler (`:3919`, path and error message).
  - `readProxyRequest` and `applySecretRefs` have no console call. `envSecretRef.cjs` throws only `SecretRefUnavailableError(name)`, answered 400 naming the reference. The trace is complete (review E3).
- **C3, persisted slots written by Node pages.** Plain `key` on platform `none` (`src/ts/connections/keyVaultStore.svelte.ts:354-363`). Failure scenarios: a rotated refresh token is lost on reload, or a stale page overwrites a newer one (MC-15854 accepts the latter). The write path is the existing desktop `none` path (INFERRED). L1 gives execution evidence.
- **C4, the Node private-address rule extended to sign-in and egress.** `privateProxy` decides. The page toggle and consent are never read, and refusals map to `needsServerLan` (MC-15561, MC-15855).

Kept:
- **The `${NAME}` tripwire on every Node send.** `assertNoSecretRef(arg.headers, target)` (`untrustedFetch.ts:262-263`; `src/ts/secretRef.ts:414-429`) runs on header values, including `Bearer `/`Token ` prefixes, and on query values. It runs before serialization.
  - New attacker-controlled inputs now reach it: discovered URLs, from `resource_metadata` and from AS endpoints (whose query `validateAsMetadata` does not restrict, `mcpOAuthFlow.ts:257-310`), and AS-issued tokens, which become `Authorization: Bearer` (`libraryTransport.ts:204`, `:217`). T7s1-T7s4 pin it.
  - The server substitutes only the URL and headers, never the body (`server.cjs:1684`). A refresh token or client secret in a form body is never substituted.
- Cross-origin redirects are refused on both routes.
- `.bin` deletes `utilityMcpServers` (`src/ts/drive/backuplocal.ts:427`), and the page is the `.bin` producer (`server/node/exportJob.cjs:1-2`).
- Settings-only `.rtb` excludes the servers (`settingsFields.ts:234`), and full `.rtb` carries the plain slots.
- MC-3074/3076 envelopes are untouched. A restored Android envelope reads `''` on Node and gives `needsSignIn`, and a new sign-in replaces it with a plain value.
- MC-175/223/350: no format or migration change. MC-14831 writers are unchanged; MC-14640 adds no provider guard.
- Runner (MC-15852): it lists no servers (M2-T13), `openURL` returns on the runner (`src/ts/globalApi.svelte.ts:2557-2560`) and `bearerFor` has one caller. No new guard.

## Acceptance scenarios
- **A1, Node sign-in:** unchanged clear-text or other-hosts confirms, then the new open confirm, a new tab, the paste, registration and exchange via `/proxy-library`, plain slots, the `done` notice and a `signedIn` row.
- **A2, Node run:** the listing carries `Bearer`. On 401 or expiry, one refresh runs and the rotated refresh token is stored.
- **A3, Node `auth-required`:** `needsSignIn` with no own key, `keyRejected` with one. `invalid_grant` clears only the refresh slot.
- **A4, Node private address (MC-15855):**
  - With `privateProxy` false, a `http:` private literal gives `needsServerLan` with 0 sends.
  - An https or privately resolving server refused by the server on the probe gives `needsServerLan` after exactly 1 send, and nothing after it.
  - With `privateProxy` true, sign-in proceeds.
  - In all cases the page toggle and consent reads are 0.
  - A separate AS origin refused gives `failed` (stated choice).
- **A5, plain web page:** sign-in shows `signIn.appOnly` with nothing sent, and the listing shows `appOnly`.
- **A6, Tauri and Android:** unchanged. No caps read, no new confirm, the existing mapping.
- **A7, logs:** no OAuth request appears in the page fetch log. Server output, notices and error text carry no secret. MCP sends log `Authorization` as redacted.
- **A8, exports:** `.bin` holds no MCP field or token. Full `.rtb` restores binding and slots byte-equal. Settings-only excludes them.
- **A9, shared sign-in:** a second page refreshes with the stored token.
- **A10, runner:** no listing, browser or refresh.
- **A11, tripwire:** a `${NAME}` value in a discovered URL query or an AS-issued token never reaches any upstream substituted.
- **A12, the open confirm (MC-15853):**
  - Off Tauri, the confirm precedes every open; declining is silent and opens nothing.
  - Tauri has no confirm.

## Required tests
Pre-fix base for every reproducer: 88eba0c0d. Every reproducer is DESIGNED, NOT DEMONSTRATED until the session shows it red on that base for the stated reason.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1/A2: the Node egress sends once through the `fetch` seam with `{log:false, redactHeaders:['Authorization'], allowPrivate:false}`; `getAllowPrivate`/`hasServerLanConsent` reads 0 (replaces M2-T12, `libraryTransport.node.test.ts:93-103`) | regression reproducer | rejects `OAuthEgressError` `app-only`; 0 calls | caps mock (`:20-29`) |
| T1g | Node page without the route: `app-only`, 0 calls | compatibility guard (passes before and after) | n/a | `h.libraryProxy=false` |
| T1t | Tauri: the egress reads 0 caps | compatibility guard | n/a | `isTauri:true` seam |
| T2 | plain web page: `app-only`, no fetch (`oauthEgress.test.ts:100-105`) | compatibility guard | n/a | as is |
| T3a | A1 unit: Node sign-in with the confirm scripted `true` ends `{ok:true}`; plain slots without `keyWrapped`; `done` | regression reproducer | `{ok:false, reason:'app-only'}` | new Node sign-in file; `addServerRecord` |
| T3b1 | A4: `privateProxy` false, `http://10.0.0.7/mcp` gives `needs-server-lan` and the notice `needsServerLan(name)`; fetch 0; confirm 0; toggle and consent reads 0 | regression reproducer | `app-only` | caps mock |
| T3b2 | A4: `privateProxy` true, same URL: the probe is sent; toggle and consent reads 0 | regression reproducer | `app-only`, 0 sends | caps mock |
| T3b3 | A4: `https://lan.example/mcp`; the seam throws `NativeDestinationError('blocked-private', host)` on the probe; gives `needs-server-lan` and `needsServerLan(name)`; fetch exactly 1; no confirm or open; toggle and consent reads 0 | regression reproducer | `app-only` | fetch seam |
| T3b4 | A4 stated choice: an https server whose `resource_metadata` names another https origin; the seam refuses that origin `blocked-private`; gives `network` and `signIn.failed`; no further send | regression reproducer | `app-only` | fetch seam |
| T3c1 | A12: Node: the confirm with the new key text immediately precedes `ui.open` (ordered call log) | regression reproducer | `app-only` | scripted ui |
| T3c2 | A12: Node decline with a reused stored client gives `declined`, no open, no notice; a second sign-in reuses the client (no registration POST, so `forceRegister` stayed clear) | regression reproducer | `app-only` | stored binding fixture |
| T3c3 | A12: Node `invalid_client` on a reused client: the second iteration asks the confirm again before the second open (confirms 2, opens 2, interleaved) | regression reproducer | `app-only` | `/token` answers `invalid_client` once |
| T3c4 | A6: Tauri: no open-confirm (the existing happy path's confirm texts are unchanged) | compatibility guard | n/a | existing Tauri seams |
| T3t | A6: Tauri: the probe refused `blocked-private` gives `network` and `failed`; admission `needs-lan` with the toggle off gives `endpoint-refused` | compatibility guard (passes before and after) | n/a | `mcpOAuthSignIn.svelte.test.ts` seams |
| T3p | A5: plain web row (`mcpOAuthSignIn.svelte.test.ts:682-687`) | compatibility guard | n/a | as is |
| T4 | A2: a Node signed-in server is listed and the send carries `Bearer` (replaces M2-T4, `runServerToolsNode.svelte.test.ts:298-310`) | regression reproducer | keys `[signInAppOnly:ID]`, 0 calls | `signedIn()` helper |
| T4b | A3: 401, no own key, gives `needsSignIn:ID` (replaces `:325-330`) | regression reproducer | `signInAppOnly:ID` | `rig.handler` 401 |
| T4c | A3: own key plus 401 gives `keyRejected` | compatibility guard (MC-15560) | n/a | as is |
| T5 | rows without `oauthUsable`: refresh held gives `signedIn`, empty gives `needsSignIn` (replaces M2-T8r) | compatibility guard | n/a | `bound()` |
| T6 | Node library and workspace rows with the refresh held show `signedIn` (replaces `McpServerNodePage` `:215-218`, `:273-277`) | regression reproducer | badge `needsSignIn` | `addSignedIn` |
| T6e-i | Editor Sign in, `LAN_URL`, `privateProxy` false: notice `needsServerLan('Lan')`; no request, no confirm; toggle and consent reads 0 (replaces `:298-303`) | regression reproducer | notice `signIn.appOnly` | fixture default (`:26`) |
| T6e-ii | Same with `privateProxy` true: the probe answers 200, so the notice is `signIn.notNeeded('Lan')`; toggle and consent reads 0 | regression reproducer | `signIn.appOnly` | fake Node source |
| T7 | A1+A2 round trip on `main` (loopback reachable, as M2-T3): sign-in with the default seams and scripted ui (confirm `true`, `open` captures `state`, paste REDIRECT with `code`/`state`); list tools with `Bearer ACCESS-1`; the fake rejects it; one refresh; the slot holds REFRESH-2 and MCP sees ACCESS-2; AS hits carry no `risu-auth` | regression reproducer | outcome `app-only`, no AS hit | built by the real producers (MC-329); synthetic tokens |
| T7l | A7, same run: no `addFetchLog` call for AS paths; no argument, `main.output()` or notice contains CODE-1, the verifier, ACCESS-*, REFRESH-* or the client secret; MCP log calls name `Authorization` in `redactHeaders` | regression reproducer (red on base only because nothing is sent; the log rule is a guard) | as T7 | as T7 |
| T7d | A9: reset the OAuth store and `DBState.db` to a JSON copy; the listing refreshes with the stored token | regression reproducer | `signInAppOnly` | as T7 |
| T7g | A3: `/token` gives `invalid_grant`; the refresh slot is `''`, `needsSignIn`, no token in the output | regression reproducer | `signInAppOnly` | as T7 |
| T7p | A4 round trip: `https://private.test/mcp` on `main` (the net guard resolves it to 10.0.0.7, as M2-T5 `nodeLibrarySender.test.ts:349-356`) gives `needs-server-lan`; `sent` is exactly 1; `attempts(main)` unchanged | regression reproducer | `app-only`, `sent` 0 | `nodeNetGuard.cjs` NAMES |
| T7s1 | A11: the probe's 401 names `resource_metadata="<fake>/.well-known/oauth-protected-resource?k=${RISU_X_KEY}"` (same origin); no fake hit on that path; no hit anywhere contains `lib-secret-value` | compatibility guard (passes on base only because nothing is sent) | n/a | `main` env `RISU_X_KEY` |
| T7s2 | A11: AS metadata whose `registration_endpoint` is `<fake>/register?k=${RISU_X_KEY}`; no hit on `/register`; no SECRET anywhere | compatibility guard (as T7s1) | n/a | as T7s1 |
| T7s3 | A11: `/token` issues `access_token: "${RISU_X_KEY}"`; sign-in commits; the listing sends no MCP request carrying `Authorization`; no hit contains SECRET | compatibility guard (as T7s1) | n/a | as T7s1 |
| T7s4 | A11: after a normal sign-in the fake rejects ACCESS-1; the refresh answer issues `access_token: "${RISU_X_KEY}"` and `refresh_token: "${RISU_X_KEY}"`; MCP never sees SECRET; a following refresh's `/token` body holds the literal reference, never SECRET (the body is not substituted) | compatibility guard (as T7s1) | n/a | as T7s1 |
| T8 | `nodeLibraryFetch` with `log:false` calls `addFetchLog` 0 times, otherwise once | compatibility guard | n/a | `untrustedFetch.test.ts` |
| T9 | A8 `.bin`: an OAuth-bound record written by `writeServerRecord(...,'oauth-write')` on platform `none`; the bytes contain no token and no `utilityMcpServers` | compatibility guard | n/a | `binExportMcpServers` T3 harness |
| T9r | A8 full `.rtb` restores binding and slot `key` byte-equal; settings-only excludes them | compatibility guard | n/a | existing rtb harnesses |
| T10 | A10: M2-T13 and the `openURL` runner return | compatibility guard | n/a | existing |
| L1 | Live, PC Chrome via CDP on a scratch prod server with a synthetic loopback AS and MCP. Steps: the confirm, then the tab opens; paste; a tool runs; force a rotation (the fake rejects ACCESS-1); reload; a second refresh succeeds with REFRESH-2 (C3 persistence of the rotated token); the console holds no token | diagnostic (acceptance evidence for C3 and MC-15853 in a real browser) | n/a | synthetic only (live-checks.md) |

## Mutants to kill
Run in scratch copies only.

| id | mutant (one rule each) | test that must fail |
|---|---|---|
| M1 | egress gate keeps refusing on Node | T1, T3a, T7 |
| M2 | egress gate removed | T2, T1g |
| M3 | egress `log:false` dropped | T1, T7l |
| M4 | `nodeLibraryFetch` ignores `policy.log` | T8, T7l |
| M5 | egress reads page consent on Node | T1 |
| M6 | sign-in `lan` uses the page toggle on Node | T3b1, T3b2 |
| M7 | sign-in step 1 still Tauri-only | T3a, T7 |
| M8 | Node OAuth skip restored in the listing | T4, T7 |
| M9 | `bearer` stays `null` on `node` | T4, T7 |
| M10 | `failureNotice` Node no-key branch gives anything but `needsSignIn` | T4b |
| M11 | `failureNotice` own-key branch gives `needsSignIn` | T4c |
| M12 | rows read `needsSignIn` for any bound record | T6 |
| M13a | open-confirm skipped off Tauri | T3c1 |
| M13b | confirm only on the first loop iteration | T3c3 |
| M13c | decline adds to `forceRegister` (or returns a notice) | T3c2 |
| M13d | confirm also on Tauri | T3c4 |
| M14a | Node admission `needs-lan` gives `endpoint-refused` | T3b1, T6e-i |
| M14b | Node `blocked-private` on the server origin gives `network` | T3b3, T7p |
| M14c | the `needs-server-lan` mapping also applies on Tauri | T3t |
| M14d | `lanOrigin` check dropped (any origin's `blocked-private` gives `needs-server-lan`) | T3b4 |
| M15 | `assertNoSecretRef` removed from `nodeLibraryFetch` | T7s1, T7s2, T7s3, T7s4 (the server substitutes, as the guard at `nodeLibrarySender.test.ts:311-326` shows) |

Equivalent, not required: dropping only the sign-in step-1 guard on a plain web page, which the egress still refuses.

## Risks and trade-offs
- **Pop-up activation.** The open follows the confirm's click continuation (`openUrlOnWeb` opens synchronously, `src/ts/openUrlWeb.ts:43-45`). Real browsers are settled only by L1. Safari is stricter.
- **Two-page rotation (MC-15854, accepted).** Single-flight is per page (`M/library/mcpOAuthStore.ts:49`, `:209-229`). The worst case is that both pages need a new sign-in; no leak or damaged record results. Named in the readme.
- **`NODE_LIBRARY_GET_STREAMS` (2).** With two legacy SSE streams open, the discovery GETs fail as `network`. Accepted; rare.
- **Header size.** A very large JWT bearer in `risu-header` can exceed Node's 16 KiB default. This already applies to bearer slots. Accepted.
- **Hops.** Tokens cross the page-to-Node hop and any reverse proxy, the same as every Node key. Private-only posture.
- **Known cosmetic limitation (A3).** With the caps read failing, a bound row shows `signedIn` while the listing says `appOnly`. It is transient, since page and server ship together.
- **Q4.** A private separate AS host shows `failed` rather than the LAN notice. The remedy is the same env var, which the readme names.

## Premises
- **REOPENED this round:**
  - sign-in `run`, `discover`, `call`, `egressReason`, `noticeFor`, `signInServer` (`mcpOAuthSignIn.ts:77-155`, `:172-299`, `:318-448`)
  - the egress (`libraryTransport.ts:370-464`) and `:140`
  - `failureNotice` and the Node skip and bearer (`runServerTools.ts:253-272`, `:365-370`, `:592-662`)
  - `admitServerUrl` (`mcpServerRecord.ts:497-523`)
  - `nodeLibraryFetch`, `nodeLibraryCaps`, `nodeLibraryAvailable`, `libraryNativeFetch` (`untrustedFetch.ts:90-97`, `:159-188`, `:255-343`)
  - `assertNoSecretRef` (`secretRef.ts:406-429`)
  - `parseTokenResponse` and `validateAsMetadata` (`mcpOAuthFlow.ts:73-143`, `:257-310`)
  - strings (`en.ts:7276-7328`)
  - the `nodeLibrarySender.test.ts` harness and the M2-T5/M2-T6 rows (`:72-375`)
  - `McpServerNodePage.svelte.test.ts` fixture (`:26`, `:43-52`, `:91`, `:298-303`)
  - `SignInReason` has no consumer outside its module (grep over `src`: 1 file)
- **REOPENED in r1, not re-read:** `keyVaultStore` on `none`, `runRefresh`, the `libraryProxy.cjs`/`server.cjs` route and log sites, `.bin`/`.rtb` leave-out and exclusion, `openURL`.
- **INHERITED FROM SIZING:** the `.rtb` key-line machinery (`exportKeys.ts:100-115`), the `/api/caps` fields, the locale list.

## Open items
- Settled: Q1 → MC-15853 (b); Q2 → MC-15854 (a); Q3 → MC-15855 (a); D1 → MC-15856. Invariant I12 of the Node design is superseded per MC-15856; no design-record edit.
- **Q4** (non-blocking, error behaviour outside MC-15855's wording). A Node server refusal `blocked-private` on an authorization server whose origin differs from the MCP server's.
  - Plan: keep today's `failed`, which is unchanged behaviour and not a new decision.
  - Alternative: `needsServerLan(name)`, which has the same remedy but names the MCP server as the private one.
  - Recommended: keep `failed`. The orchestrator may ask; nothing blocks on it.
- **Translator dispatch** for the one new key (MC-058). The `signInAppOnly` deletion needs no translator.
- **No location survey needed.**
- **Artifacts:** this file (`PLAN-r2.md`). `PLAN.md` stays r1, as the coordinator asked. No repository writes, no execution, no LSP, no secrets read.
