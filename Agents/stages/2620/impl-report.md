STATUS: IMPLEMENTED (verified locally; localeParity fails only on the 2 new keys missing in the 7 locales, as expected)

# #2620 M2 implementation report (worktree nodem2, no commit)

## Summary
All of Gate 1 E1-E5, I1, I2, I3, I5, I6 applied; I4 not applied. 49 test files run: 48 pass, 1 fails (`src/lang/localeParity.test.ts`, 7 tests, only the 2 new `en.ts` keys missing from ko, cn, zh-Hant, ja, vi, de, es). `pnpm check`: 0 errors, 9 warnings (all pre-existing, none in changed files).

## Changed files
Production:
- `src/ts/network/untrustedFetch.ts`: `nodeLibraryFetch` sender (fragment drop I2, tripwire, synchronous proxy-header serialization I6, 2-GET stream bound with release-on-every-path E1, mark mapping, fetch-log parity), `nodeLibraryCaps`/`nodeLibraryAvailable`, `setNodeLibrarySourceForTests`, Node branch in `libraryNativeFetch`, header comment names the server as enforcer on a Node page (E5).
- `src/ts/process/mcp/libraryTransport.ts`: gate `native || nodeLibraryAvailable()` then re-check `closed`; header comment. `createOAuthEgress` unchanged (Tauri-only).
- `src/ts/process/utility/runServerTools.ts`: route `native | node | null`; stdio silently skipped on `node`; OAuth-bound skipped with `signInAppOnly` before any slot read or send; `lan = privateProxy` on `node`; `needsServerLan`; `auth-required` on `node` gives `signInAppOnly` (I3); transport `allowPrivate` = `privateProxy` on `node`; bearer null on `node`.
- `src/ts/process/mcp/library/mcpOAuthStore.ts`: exported `oauthBoundShape(record)`; `liveCheck` now uses it (I5, accepted export).
- `src/lib/Utility/mcpServerRows.ts`: `libraryOnNodePage()`, `RunStateContext.oauthUsable`, `needsSignIn` via `oauthBoundShape`.
- `src/lib/Utility/McpServerLibrary.svelte`, `McpServerSheet.svelte`, `WorkspaceServers.svelte`, `McpServerEditor.svelte`: Node-page hiding (stdio rows, stdio starter, kind select, LAN toggle, LAN step of sign-in), `oauthUsable:false`, workspace `lanAllowed` from `nodeCaps().privateProxy`.
- `src/lang/en.ts`: two keys under `language.utility.servers`, after `appOnly`.

Tests (new): `src/ts/network/tests/nodeLibraryFetch.test.ts` (46), `src/ts/process/mcp/tests/libraryTransport.node.test.ts` (5), `src/ts/process/utility/tests/runServerToolsNode.svelte.test.ts` (16), `src/lib/Utility/tests/McpServerNodePage.svelte.test.ts` (11), `src/ts/storage/tests/nodeLibrarySender.test.ts` (15, real server fixture).
Tests (edited): `src/ts/process/mcp/tests/gateBypassInventory.test.ts` (+2 rows M2-T12/T13), `src/lib/Utility/tests/mcpServerRows.test.ts` (+4 rows M2-T8r, and a `stores.svelte` mock, see deviations).

## New en.ts keys (language.utility.servers)
- `needsServerLan: (server: string) => \`${server} is on a local network. The server reaches it only when its operator sets RISU_PROXY_ALLOW_PRIVATE=1.\``
- `signInAppOnly: (server: string) => \`${server} needs a sign-in, which works only in the app. Its tools are unavailable in this reply.\``
(Text from DESIGN.md section 4 M2 Copy. Existing keys reused: `needsLan`, `appOnly`, `signIn.appOnly`, `needsSignIn`.)

## Gate 1 items
- E1: release listener attached synchronously at count time; any throw after counting (auth read, marked refusal, fetch rejection) releases before propagating; tests: marked 504 frees the slot, failing auth frees it, abort+cancel frees once.
- E2: platform and caps read sit inside `nodeLibraryCaps`'s guard (the platform read is a lazy `import`), so the `{ isTauri: true }`-only mocks of existing suites keep passing without edits; K12 row: plain web page with a caps source claiming `libraryProxy` is not available.
- E3: rerun list built by grep over importers (44 files plus `nodeLibraryProxy.test.ts`); T12 scans under `src/` only; C3 evidence is the single production caller `utilityConversation.svelte.ts`.
- E4: all readable program records are hidden in the library, shared duplicates included (chosen rule); when every entry is a program the list is empty with the intro and no "no servers" line.
- E5: header comment updated.
- I1: fixture rows (`nodeLibrarySender.test.ts`): `Mcp-Session-Id: ${RISU_X_KEY}` from the upstream and a legacy endpoint `/messages?k=${RISU_X_KEY}`; the fake never receives the value or a request to the endpoint; the listing gives no tools.
- I2: fragment dropped before the check and `risu-url` (unit row).
- I3: `auth-required` on `node` gives `signInAppOnly` (runServerToolsNode 401 row).
- I5: one predicate `oauthBoundShape`, used by `liveCheck`, the Node listing and `rowRunState`.
- I6: proxy headers and body bytes serialized right after the tripwire (unit row mutates the headers object while the auth read is pending).

## Red before green
Method: scratch copy at `C:\Users\yor42\AppData\Local\Temp\nodem2\scratch` (outside the repository, node_modules junction), the 10 production files restored from `git show HEAD:path`, the new test files unchanged; for the second run a one-line no-op `setNodeLibrarySourceForTests` stub was appended to the base `untrustedFetch.ts` so the afterEach did not mask assertions. Logs: `red-base.txt`, `red-base2.txt` in the same folder. Result: 33 of 87 failed in run 2 (first run: 91 of 133 failed, setup-level); `nodeLibraryFetch.test.ts` fails 46/46 at base (module exports absent, `setNodeLibrarySourceForTests is not a function`). Failing assertions at base (excerpt):
- runServerToolsNode: Node + cap lists tools: `expected [] to deeply equal ['a_tool']`; OAuth-bound, private literal, 401, refused destination, reference rows: `expected ['appOnly'] to deeply equal [...]`; stdio: `expected [ Array(1) ] to deeply equal []` (desktopOnly notice).
- libraryTransport.node: send off Tauri `expected +0 to be 1`; the close-during-wait row fails.
- McpServerNodePage: stdio shown (`['Docs','Local files']`), `server-empty` list not empty, badge `['Signed in']` vs `['Sign-in needed']`, workspace labels `[]`, kind select not null, LAN toggle present.
- mcpServerRows M2-T8r: `expected 'signedIn' to be 'needsSignIn'`.
- nodeLibrarySender (fixture): JSON, SSE, legacy: `expected ['appOnly'] to deeply equal []`; private rows `['appOnly']`; runner key rows fail (sender absent).
- gateBypassInventory M2-T12: `expected [] to deeply equal ['ts/network/untrustedFetch.ts']`.
Compatibility guards (pass before and after, by design): Tauri and plain-web rows (`libraryNativeFetch`, availability, listing appOnly, `needsLan` on Tauri, stdio `desktopOnly` on plain web), M2-T13, the default-context row of M2-T8r, the page-less server substitution control row, the tripwire unit rows' base-state not applicable (module absent). The listing rows for a hand-edited reference-in-query address pass at base trivially (appOnly sends nothing); the tripwire is proven by the unit rows and the fixture rows that call the real sender. No mutants were run (separate run).

## Commands and results (worktree, `node node_modules/vitest/vitest.mjs run ...`)
- Existing consumers (44 files from grep of `listWorkspaceServerTools|createLibraryTransport|untrustedFetch|runServerTools|mcpServerRows|libraryNativeFetch|McpServerLibrary|McpServerSheet|WorkspaceServers|McpServerEditor|mcpOAuthStore` plus `mcpWriterInventory`, `localeParity`, `nodeLibraryProxy.test.ts`) plus the 5 new files: 49 files, 848 tests, 841 passed, 7 failed (localeParity only, one per non-English locale, the 2 missing keys). Log: `final-run.txt`.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): exit 0, `COMPLETED 12936 FILES 0 ERRORS 9 WARNINGS`. Log: `check.txt`.

## Deviations from the plan, with reasons
1. `nodeLibraryFetch` loads `platform` and `secretRef` lazily (dynamic import); a static import broke existing node-environment suites (`mcplib.*`, `utilityConversationNodeLoad`) that import `untrustedFetch` without a `window`. `libraryNativeFetch` therefore awaits a platform read before choosing the branch (one extra microtask on Tauri). A failed read answers "not a Node page" (needed for `transport.redirect.test.ts`, whose platform mock lacks `isNodeServer`).
2. `mcpServerRows.ts` imports `oauthBoundShape` from `mcpOAuthStore`, which loads a large graph; `mcpServerRows.test.ts` got a `stores.svelte` mock (plain object) to avoid an unhandled error from `parser.svelte` (the selection state undefined through an import cycle). No other suite needed a change.
3. Hidden program entries: shared (duplicate) readable program entries are hidden too (E4 choice).
4. `McpServerNodePage.svelte.test.ts` uses the real `pageStorageMode` (`setPageStorageMode`) because `enableMcpServer` needs it.
5. `WorkspaceServers.svelte` reads `nodeCaps` through a dynamic import in an effect; unknown reads as allowed (as before). A caps failure reads as not allowed.
6. The fixture file uses `// @vitest-environment node` and a plain-object `DBState` mock; the legacy path needs a `document` stub (`EventTarget`), set in the test.
7. Gate row M2-T7 `K9` extra rows added (auth failure, marked refusal, already aborted signal).

## Environment notes and incidents
- First Edit was refused by the guard (worktree=none); I stopped and handed back WRITE REFUSED; the grant was registered and I continued. No repository path was written around a refusal.
- Later bulk edits to granted files (`McpServerEditor.svelte`, `mcpServerRows.ts`, the edited tests, `untrustedFetch.ts` hunks) used short Python in-place edits on those same granted files, preserving CRLF in files that have it (the two edited test files `mcpServerRows.test.ts` is LF in the worktree, `gateBypassInventory.test.ts` is CRLF).
- The worktree `node_modules` junction was replaced by a real folder with `pnpm install --offline --frozen-lockfile` inside the worktree (the junction link itself removed with `cmd /c rmdir`); installed svelte 5.61.1. No tracked file changed (git status shows only the files above).
- Not run: mutants (separate run), full suite (CI), device checks.

## Assumptions and amendment requests
Assumptions: new test files keep LF (index is LF; `autocrlf` gives the other files CRLF in the worktree). No amendment requests.
