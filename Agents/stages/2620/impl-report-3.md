# impl-report-3 (nodem2, advisories N1-N4)

No commits, no git writes. Line endings kept (ed.py preserves each file's EOL).

## Changed files (all in the grant)
- src/ts/process/mcp/library/mcpServerRecord.ts: new exported `oauthBoundShape` (N3).
- src/ts/process/mcp/library/mcpOAuthStore.ts: local definition removed, imports it from mcpServerRecord (N3). It no longer exports it.
- src/ts/process/utility/runServerTools.ts: imports `oauthBoundShape` from mcpServerRecord (N3); `PreparedRef.ownKey` (= the record has header/bearer slots, read from the record shape, no secret read); `failureNotice` takes `ownKey`; `auth-required` on the node route gives `keyRejected:<id>` when ownKey, else `signInAppOnly:<id>`; non-node keeps `needsSignIn` (N1).
- src/lib/Utility/mcpServerRows.ts: drops the mcpOAuthStore import (N3); `RowRunState` + `'needsServerLan'`; `RunStateContext.onNodePage`; the lan branch returns `needsServerLan` on a Node page, else `needsLan` (N4).
- src/lib/Utility/WorkspaceServers.svelte: passes `onNodePage: nodePage`, maps `needsServerLan` to `text.run.needsServerLan` (N4).
- src/lib/Utility/McpServerLibrary.svelte: new `serverLan` state read once per mount from `nodeCaps().privateProxy` (dynamic import, unknown = no label, caps failure = false); a `server-needs-server-lan` label on private-literal http rows when false (N4). This label surface is new in the library (the library had no lan label before). McpServerSheet.svelte: no change needed (no run state).
- src/lang/en.ts: three keys (below).
- Tests: mcpServerRows.test.ts (onNodePage rows; the stores.svelte mock and its writable/Database imports removed, passes without it), McpServerNodePage.svelte.test.ts, runServerToolsNode.svelte.test.ts, nodeLibraryFetch.test.ts.

## New en.ts keys (translator owns the 7 locales)
- `utility.servers.keyRejected(server)`: "${server} rejected its key. Check the key in the server's settings. Its tools are unavailable in this reply."
- `utility.servers.page.needsServerLan`: "Server must allow local addresses"
- `utility.servers.workspace.run.needsServerLan`: "Server must allow local addresses"

## Red before green (scratch copy C:\Users\yor42\AppData\Local\Temp\nodem2\scratch3, HEAD versions of runServerTools, mcpServerRows, WorkspaceServers, McpServerLibrary, mcpOAuthStore)
- N1: header and bearer 401 rows FAIL (expected keyRejected notice; got signInAppOnly). Tauri guard row passes before and after (compat guard).
- N4: the library label rows FAIL (no label, `[]`), the workspace rows FAIL (`Needs local network access` vs `Server must allow local addresses`).
- N2: the row passes on real code (the slot take is already atomic; it is a regression guard). Mutant in scratch3: an `await` (5 ms) between the limit check and `openStreams++` in `nodeLibraryFetch`; the row FAILS (`expected [] to have a length of 1`), 50 others pass.
- mcpServerRows.test.ts onNodePage rows were not run red (the HEAD helper imports the OAuth store, which needs the removed mock); the Node page rows cover the same behaviour.

## Verification (worktree)
- Five touched suites: 5 files, 142 tests pass.
- suites3.txt (the old 48 plus every test importing mcpServerRecord or mcpOAuthStore, nodeLibraryFetch, libraryTransport.node): 61 files, 1083 tests pass, 7 fail. All 7 failures are localeParity (ko, cn, zh-Hant, vi, de, es, ja), missing exactly the 3 new keys above. No other failure.
- `pnpm check` equivalent (svelte-check, heap 8192, free RAM 36 GB): 0 errors, 9 warnings (6 files, existing).

## Omissions / assumptions
- Locales not touched. The library label shows only when `privateProxy` is false or caps failed; before caps answer, no label.
- ownKey means any header/bearer slot with a value on the record (OAuth-refresh slots excluded, as the prepared `slots` list holds only those).
- No amendment requests.
