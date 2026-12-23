STATUS: 21 killed / 0 survived (M1-M12, M13a-d, M14a-d, M15; every plan-named killing test failed in its run)

# #2625 mutants (scratch copy C:/Users/yor42/AppData/Local/Temp/oauth2625/mut, worktree untouched)

Baseline in scratch (no edit, all 9 test files): 9 files, 163 tests passed.
Command per mutant: `node node_modules/vitest/vitest.mjs run <files> --testTimeout=180000 --reporter=verbose` (script run-mutants.ps1; per-mutant logs and .bak originals in oauth2625/mutlogs/, machine summary in mutlogs/summary.txt). Edits were exact single-occurrence string replacements (script aborts on 0 or >1 matches), written without BOM, CRLF intact after each edit (checked), file restored from backup and SHA256 compared after each run (all equal).

Files: LT=src/ts/process/mcp/libraryTransport.ts, SI=src/ts/process/mcp/library/mcpOAuthSignIn.ts, RS=src/ts/process/utility/runServerTools.ts, MR=src/lib/Utility/mcpServerRows.ts, UF=src/ts/network/untrustedFetch.ts.

| mutant | exact edit (changed text) | killing tests run and result | verdict |
|---|---|---|---|
| M1 | LT `if (!tauri && !(await nodeLibraryAvailable())) {` -> `if (!tauri) {` | libraryTransport.node T1 (route case); nodeOAuthRoundTrip T7, T7l, T7d, T7g, T7p, T7s3, T7s4; mcpOAuthSignIn.node T3a, T3b2-4, T3c1-3: 15 failed | killed |
| M2 | LT same line -> `if (false) {` | oauthEgress "E1 refusals > outside the app it refuses with no fetch" (T2); libraryTransport.node "guard: without the route it answers app-only" (T1g): 2 failed | killed |
| M3 | LT `redactHeaders: ['Authorization'], log: false }` -> `redactHeaders: ['Authorization'] }` | libraryTransport.node T1 route case; nodeOAuthRoundTrip T7l: 2 failed | killed |
| M4 | UF `policy.log === false ? undefined : addFetchLog` -> `addFetchLog` (nodeLibraryFetch ignores policy.log) | untrustedFetch T8 "log false adds no log entry"; nodeOAuthRoundTrip T7l: 2 failed | killed |
| M5 | LT `            if (tauri) {` (consent read block) -> `            if (true) {` | libraryTransport.node T1 route case ("reads no page consent"): 1 failed | killed |
| M6 | SI `const lan = caps !== null ? caps.privateProxy === true : (await getAllowPrivate()) \|\| await hasServerLanConsent(entryId, httpUrl)` -> `const lan = (await getAllowPrivate()) \|\| await hasServerLanConsent(entryId, httpUrl)` | mcpOAuthSignIn.node T3b1, T3b2 (also T3a, T3b3): 4 failed | killed |
| M7 | SI `if (!tauri && caps === null) {` -> `if (!tauri) {` | mcpOAuthSignIn.node T3a, T3b1-4, T3c1-3; nodeOAuthRoundTrip T7, T7l, T7d, T7g, T7p, T7s3, T7s4: 15 failed | killed |
| M8 | RS before the "On a Node page the page's own toggle" comment, inserted `if (route === 'node' && record.oauth !== undefined) { return skip(notice(`needsSignIn:${ref.id}`, servers.needsSignIn(ref.name))) }` (stand-in for the removed skip: the removed `oauthBoundShape` import and `signInAppOnly` string no longer exist) | runServerToolsNode T4 + own-header-key row; nodeOAuthRoundTrip T7, T7l, T7d, T7g, T7s4: 7 failed | killed |
| M9 | RS `const bearer = bearerFor(ref.id, rawUrl)` -> `const bearer = route === 'node' ? null : bearerFor(ref.id, rawUrl)` | runServerToolsNode T4; nodeOAuthRoundTrip T7, T7l, T7d, T7g, T7s4: 6 failed | killed |
| M10 | RS `: notice(`needsSignIn:${ref.id}`, servers.needsSignIn(ref.name))` (Node no-key branch) -> `: notice(`keyRejected:${ref.id}`, servers.keyRejected(ref.name))` | runServerToolsNode T4b: 1 failed | killed |
| M11 | RS `? notice(`keyRejected:${ref.id}`, servers.keyRejected(ref.name))` (ownKey branch) -> `? notice(`needsSignIn:${ref.id}`, servers.needsSignIn(ref.name))` | runServerToolsNode own-header-key and own-bearer-key 401 rows (T4c): 2 failed | killed |
| M12 | MR `return refresh === undefined \|\| !context.hasKey(refresh) ? 'needsSignIn' : 'signedIn'` -> `return 'needsSignIn'` | McpServerNodePage T6 (library) and T6 (workspace): 2 failed | killed |
| M13a | SI `if (!tauri && !(await ui.confirm(` -> `if (false && !(await ui.confirm(` | mcpOAuthSignIn.node T3c1, T3c2, T3c3: 3 failed | killed |
| M13b | SI same -> `if (!tauri && allowReuse && !(await ui.confirm(` | mcpOAuthSignIn.node T3c3: 1 failed | killed |
| M13c | SI `openPage(context.name)))) {` -> `openPage(context.name)))) { forceRegister.add(entryId)` | mcpOAuthSignIn.node T3c2: 1 failed | killed |
| M13d | SI same -> `if (!(await ui.confirm(` | mcpOAuthSignIn.svelte T3c4 (plus S4/S9 complete sign-in, D1/D7 D1, D4a); mcpOAuthSignIn.node run alongside: 4 failed | killed |
| M14a | SI `caps !== null && admission.reason === 'needs-lan' ? 'needs-server-lan' : 'endpoint-refused'` -> `'endpoint-refused'` | mcpOAuthSignIn.node T3b1; McpServerNodePage T6e-i: 2 failed | killed |
| M14b | SI `kind === 'blocked-private' && context.lanOrigin !== '' && origin === context.lanOrigin ? 'needs-server-lan' : egressReason(error)` -> `egressReason(error)` | mcpOAuthSignIn.node T3b3; nodeOAuthRoundTrip T7p: 2 failed | killed |
| M14c | SI `    if (caps !== null) {` (sets context.lanOrigin) -> `    if (true) {` | mcpOAuthSignIn.svelte T3t "a probe the app refuses as private is a network failure": 1 failed | killed |
| M14d | SI `&& origin === context.lanOrigin ? 'needs-server-lan'` -> `? 'needs-server-lan'` | mcpOAuthSignIn.node T3b4: 1 failed | killed |
| M15 | UF `assertNoSecretRef(arg.headers, target);` -> `/* removed */` | nodeOAuthRoundTrip T7s1, T7s2, T7s3, T7s4: 4 failed | killed |

Notes: M8 is a behavioural stand-in (see edit), since the original skip text cannot be restored verbatim. In M6/M7/M1 extra tests beyond the plan's list also failed (more kills, no gaps). Every plan-named killing test appeared in its mutant's failing list.

## Checks
- Restore: after each mutant the scratch file was restored from the .bak and SHA256 matched (restoreHashEqual=True x21); final scratch vs worktree hash of all 5 mutated files equal (True x5).
- Worktree `git status --short` before vs after: identical (0 differences; before-file oauth2625/status-before.txt, after-file status-after.txt). The worktree was only read.
- C:/Projects/RisuAI/node_modules: 0 `_patch__` files under monaco-editor. Only vitest cache writes after the start time: `node_modules/.vite/vitest/<hash>` (77 files under node_modules/.vite) and a `node_modules/.vite-temp` entry; no package files patched.
- Scratch node_modules junction removed with `cmd /c rmdir` (non-recursive); real vitest.mjs still present.
