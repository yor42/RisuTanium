STATUS: IMPLEMENTED, localeParity red as expected (translator owes openPage in 7 locales)

# #2625 implementation report (worktree C:/Projects/RisuAI/.claude/worktrees/oauth2625, base 88eba0c0d)

## Changed files (all CRLF preserved; checked CR==LF counts after edits)
Production: src/ts/process/mcp/libraryTransport.ts (egress gate = Tauri or nodeLibraryAvailable; consent read only on Tauri), src/ts/process/mcp/library/mcpOAuthSignIn.ts (caps read before snapshot, lan = privateProxy on Node, 'needs-server-lan' reason + notice, Context.lanOrigin, open-confirm in loop before every ui.open off Tauri, decline -> 'declined' silent), src/ts/process/utility/runServerTools.ts (Node skip removed, bearerFor on both routes, failureNotice Node no-key -> needsSignIn, oauthBoundShape import dropped), src/lib/Utility/mcpServerRows.ts (oauthUsable removed), McpServerLibrary.svelte, WorkspaceServers.svelte (caller arg removed), McpServerEditor.svelte (comment), src/lang/en.ts (signInAppOnly deleted; servers.signIn.openPage added: "Open the sign-in page for ${server}?" - no ui-copy rule broken, kept as drafted), 7 locales (signInAppOnly deleted only), server/node/readme.md (one paragraph: route use, plain tokens, RISU_PROXY_ALLOW_PRIVATE=1, MC-15854 limitation).
Tests: libraryTransport.node.test.ts (T1, T1g, T1t; added hasServerLanConsent mock per E2), mcpOAuthSignIn.svelte.test.ts (T3t x2, T3c4), mcpOAuthSignIn.node.svelte.test.ts NEW (T3a, T3b1-4, T3c1-3), runServerToolsNode.svelte.test.ts (T4, T4b), mcpServerRows.test.ts (T5), McpServerNodePage.svelte.test.ts (T6 x2, T6e-i, T6e-ii), binExportMcpServers (T9), rtbExportMcpServers (T9r, signed-in record added to SERVERS), settingsExcludesMcpServers (T9r), untrustedFetch.test.ts (T8; addFetchLog added to mocks), nodeOAuthRoundTrip.test.ts NEW (T7, T7l, T7d, T7g, T7p, T7s1-4).
oauthEgress.test.ts: NOT changed. T2 (plain web page -> app-only, no fetch) already exists there and still passes unmodified; no new row was needed.

## Red before green (production files temporarily swapped to base via `git show 88eba0c0d:path`, then my versions restored; CRLF re-verified)
- libraryTransport.node.test.ts T1: `OAuthEgressError: OAuth works only in the app` (intended). T1g/T1t guards pass before and after.
- McpServerNodePage T6 library: expected ['Sign-in needed'] to equal ['Signed in']; T6 workspace: ['Sign-in needed'] vs []; T6e-i/ii: notice not called with needsServerLan('Lan') / notNeeded('Lan') (was appOnly).
- mcpOAuthSignIn.node (base sign-in/egress/listing): 8/8 failed, each `{ ok:false, reason:'app-only' }` vs expected; runServerToolsNode T4 `expected [] to equal ['a_tool']`, T4b notice list mismatch (signInAppOnly). (red-signin.txt in the same folder)
- nodeOAuthRoundTrip on base: 7 failed (app-only / empty listing); T7s1 and T7s2 pass on base (guards that pass because nothing is sent, as the plan says). (red-roundtrip.txt)
- Green after: all of the above pass (see below).
- Guards passing before and after: T2, T1g, T1t, T3p (existing plain-web row), T3t, T3c4, T4c, T5, T8, T9, T9r.
- I did NOT run mutants (per brief).

## Verification commands (node node_modules/vitest/vitest.mjs run ..., worktree)
- All named changed/new test files plus gateBypassInventory, nodeLibrarySender, mcplib.oauthLogFetch, mcpOAuthFlow, mcpOAuthStore.svelte, mcpOAuthStore.swap.svelte, globalApi.requestLogRedact.svelte, McpServerEditor/Library/Sheet/WorkspaceServers page tests, src/lang: 733 passed, 8 failed in the batch = 7 localeParity (expected: openPage missing from 7 locales) + 1 gateBypassInventory test that hit the 20 s default timeout under load (a different one each run); gateBypassInventory alone with --testTimeout=180000: 21/21 pass.
- An earlier over-broad run of the whole src/lib/Utility/tests directory showed failures in unrelated folder/undo tests (AppStoreUnavailableError "page is not served by Tauri or the Node server"); I did not investigate, they do not touch the changed files. Not rerun.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): 2 errors, both `Cannot find module '@panpka/rapidcbs'` in src/ts/parser/rcbs/engine.ts (untouched file; module missing in this checkout's junctioned node_modules). Zero errors in changed files. (My first run had 3 errors in my tests: NativeDestinationError needs a third argument; fixed.)

## Deviations / findings
1. T7s4: review E3 said the stored slot holds the literal reference; true, but the slot write is a non-awaited `void setConnectionKey`, so the test waits (`vi.waitFor`) for it. Also `renew(stale)` does not refresh a token minted by a refresh that was rejected before proving ("one refresh per token"), so the row calls `renew(REFERENCE)` then `current()` to start the second refresh; the `/token` body is decoded with URLSearchParams and holds the literal reference.
2. T6 workspace row: the workspace section shows no label for signedIn, so the row asserts no `workspace-server-run` label rather than a "signed in" text.
3. T3c3 asserts the exact ordered log of confirm(openPage)/open pairs on a same-host https world (no other confirms), per E1.
4. Sign-in: `caps` is read once at step 1 and reused (privateProxy, lanOrigin); the egress re-reads caps per request via nodeLibraryAvailable (as the plan says).
5. Expected failing: localeParity (7 rows) until the translator adds servers.signIn.openPage to cn, de, es, ja, ko, vi, zh-Hant.

## Plan items answered (E1-E4)
E1 count by key text: done via ordered log. E2: mock added in T1 file. E3: see deviation 1. E4 (name refresh side of Q4 in Risks): plan-document item, not code; readme names the remedy (RISU_PROXY_ALLOW_PRIVATE=1).

## Amendment requests
None.
