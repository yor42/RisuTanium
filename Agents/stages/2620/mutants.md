STATUS: COMPLETE (independent mutant run, not a gate verdict): 77 mutants, 65 killed, 12 survived. Of the 12 survivors, 5 are equivalent and 7 are test gaps. Probe assertions run in scratch kill all 7 gaps.

# #2620 M2 mutant run (nodem2-mut-3)

## Summary

- **Snapshot.** Worktree `C:\Projects\RisuAI\.claude\worktrees\nodem2`, HEAD `3b2136957`, plus the uncommitted diff (17 files) and the 5 untracked test files. The SHA-256 of the `git diff` output is `2445FB9F...` before and after the run. The short hashes of the untracked files are unchanged: McpServerNodePage `F7824FD29767`, nodeLibraryFetch `159C0B17FD4B`, libraryTransport.node `90A2F9811BF5`, runServerToolsNode `384F3416430F`, nodeLibrarySender `A9FE8CC219A8`.
- **Runtime.** Node v24.19.0, vitest 4.1.12 (the worktree's own `node_modules`), Windows 11.
- **Method.** Mutants ran only in the scratch copy `C:\Users\yor42\AppData\Local\Temp\nodem2\scratch`, which was resynced from the worktree with robocopy /MIR before the run. A harness applied each mutation as an exact-match string edit, with one match required. It ran vitest with `node <worktree>\node_modules\vitest\vitest.mjs run <files> --reporter=json`, then restored the file and checked its hash. No pnpm was run.
- **Baseline.** With no mutation, the 7 targeted files gave 133 of 133 passed, exit 0 (`nodem2\mut3-baseline.txt`).
- **Survivors that need attention:**
  1. **K16b (security-adjacent, C5).** This is the plan's own K16 literal, "OAuth-bound skip removed (bearer built)", and it survives every M2-T4 row. With the mutant in place, the bearer source reads the refresh token and the client secret from the vault into page memory. It then calls `createOAuthEgress`, which throws `app-only`, so the notice is still `signInAppOnly` and nothing is sent. The outcome therefore holds only through the egress gate (K14, which is killed). The test named "...reads no token..." does not assert any token read on the bearer path.
  2. **K19m.** The sign-in row passes at base. Its consent mock answers true, so the LAN prompt branch can never be reached, and the plan's A9 rule "sign-in without a LAN prompt" has no reproducer.
  3. **K5b/K5c.** Wire encoding is never exercised with a `%` in a value or an address.
  4. **K9g.** Release on a body read error is not tested.
  5. **Minor:** K2b, K9i and K19q.
- **Equivalent survivors:** K12c, K13, K16d and K17e (reasons below), plus K2b against the current M1 server.
- **Cleanup.** Worktree `git status --short` is byte-identical before and after. `node_modules` is unchanged: the Monaco link still targets the `_patch__` copy, `.pnpm/lock.yaml` still has `patchedDependencies` (line 17), and the `.modules.yaml` and `lock.yaml` hashes are unchanged. Both scratch junction links were removed with `cmd /c rmdir`, link only. No scratch node processes are left.

## Mutant table

Test file abbreviations:

| Abbreviation | Test file |
|---|---|
| F | `src/ts/network/tests/nodeLibraryFetch.test.ts` |
| TN | `src/ts/process/mcp/tests/libraryTransport.node.test.ts` |
| RN | `src/ts/process/utility/tests/runServerToolsNode.svelte.test.ts` |
| UI | `src/lib/Utility/tests/McpServerNodePage.svelte.test.ts` |
| FX | `src/ts/storage/tests/nodeLibrarySender.test.ts`, the real `server.cjs` fixture |
| GB | `gateBypassInventory.test.ts` |
| MR | `src/lib/Utility/tests/mcpServerRows.test.ts` |

Production file abbreviations:

| Abbreviation | Production file |
|---|---|
| U | `src/ts/network/untrustedFetch.ts` |
| LT | `libraryTransport.ts` |
| RST | `runServerTools.ts` |
| ROWS | `mcpServerRows.ts` |
| LIB, SHEET, WS, ED | `McpServerLibrary`, `McpServerSheet`, `WorkspaceServers`, `McpServerEditor` (`.svelte`) |
| SP | `schedules/schedulePrepare.ts` |

In the "failed/total" column, "total" is the number of tests in the files run.

| id | mutation | file | tests run | result (failed/total) | failing test(s) / note |
|---|---|---|---|---|---|
| K1a | tripwire removed | U | F, RN, FX | KILLED 11/77 | F M2-T6 header/bearer/query rows; F "a GET refused by the tripwire takes no stream slot"; FX "a slot value holding a reference...", "a reference in the address query...", "a session id ... never echoed back", "a legacy endpoint ... never posted to"; RN M2-T6 rows |
| K1b | tripwire moved after the fetch | U | F, RN, FX | KILLED 11/77 | same rows. FX "session id ... never echoed back" fails because the real server substituted `RISU_X_KEY` and the fake upstream received the secret, which proves the server-side substitution end to end. F I6 row also fails |
| K1c | tripwire checks headers only, not the URL | U | F, RN, FX | KILLED 5/77 | F M2-T6 query row and GET-slot row; FX query and legacy-endpoint rows; RN query row |
| K1d | URL fragment removal dropped | U | F, FX | KILLED 1/61 | F "a URL fragment is dropped before the check and the send" |
| K1e | I6: `risu-header` serialized after the auth await | U | F | KILLED 1/46 | F "the proxy headers are serialized from what the check saw..." |
| K2a | unmarked 403 read as blocked (status instead of mark) | U | F, FX | KILLED 1/61 | F "an unmarked 403 is the upstream answer..." |
| K2b | marked refusal mapped by status: `status===403` replaces `mark==='PROXY_DESTINATION_BLOCKED'` | U | F, FX | SURVIVED 0/61 | Equivalent against the current server, gap against the contract. See Survivors |
| K2c | marked refusal mapped by status: `status===502` gives redirect-refused | U | F, FX | KILLED 2/61 | F "the mark PROXY_UPSTREAM_UNREACHABLE / PROXY_REDIRECT_INVALID is a plain Error" |
| K2d | raw mark echoed without the pattern check | U | F | KILLED 1/46 | F "a mark that is not a server code is never echoed" |
| K2e | refused body not cancelled | U | F | KILLED 1/46 | F "the refused body is cancelled" |
| K3 | `redirect:'error'` dropped | U | F, FX | KILLED 1/61 | F "a POST goes to /proxy-library ..." (`expected undefined to be 'error'`) |
| K4a | cross-origin mark mapped to a plain Error | U | F | KILLED 1/46 | F "the mark PROXY_REDIRECT_CROSS_ORIGIN is a redirect-refused refusal..." |
| K4b | unreachable mark mapped to blocked-private | U | F | KILLED 1/46 | F "the mark PROXY_UPSTREAM_UNREACHABLE is a plain Error..." |
| K5a | `risu-auth` omitted | U | F, FX | KILLED 10/61 | F request-shape rows; FX M2-T3 rows (the server refuses without auth) |
| K5b | `risu-header` sent unencoded | U | F, FX | SURVIVED 0/61 | test gap; the probe kills it |
| K5c | `risu-url` sent unencoded | U | F, FX | SURVIVED 0/61 | test gap; the probe kills it |
| K5d | octet-stream content type dropped on POST | U | F, FX | KILLED 1/61 | F "a POST goes to /proxy-library..." |
| K6a | log written with `log:false` | U | F | KILLED 1/46 | F "log:false writes no entry" |
| K6b | `redactHeaders` not passed to the log | U | F | KILLED 1/46 | F "the entry holds the upstream headers with the redaction list..." |
| K6c | proxy headers logged | U | F | KILLED 1/46 | same row |
| K6d | refusal not marked failed in the log | U | F | KILLED 1/46 | F "a marked refusal is logged as failed with its code" |
| K7a | SSE bound removed | U | F | KILLED 6/46 | F "two GETs open, the third is refused...", release rows |
| K7b | bound 3 (comparison `+1`) | U | F | KILLED 6/46 | same |
| K7c | bound 3 (constant `= 3`) | U | F | KILLED 6/46 | same |
| K8 | POSTs counted in the bound | U | F | KILLED 2/46 | F "two GETs open, ... and a POST still goes", "POSTs are never counted" |
| K9a | abort listener not attached | U | F | KILLED 1/46 | F "an abort after the head frees the slot..." |
| K9b | release on cancel dropped | U | F | KILLED 1/46 | F "cancelling the body frees the slot" |
| K9c | release in the catch dropped (fetch rejection, auth, refusal) | U | F | KILLED 2/46 | F "a rejected fetch frees the slot", "a marked refusal on a GET frees the slot at once" |
| K9d | release on the marked-refusal throw only dropped (G1 E1 variant) | U | F | KILLED 1/46 | F "a marked refusal on a GET frees the slot at once" |
| K9e | double release (once-guard removed) | U | F | KILLED 1/46 | F "an abort followed by a cancel of the same stream frees one slot only" |
| K9f | release on body end dropped | U | F | KILLED 1/46 | F "reading the body to its end frees the slot" |
| K9g | release on body read error dropped | U | F | SURVIVED 0/46 | test gap; the probe kills it |
| K9h | release on a null body dropped | U | F | KILLED 3/46 | F "an answer without a body frees the slot", "an already aborted signal...", M2-T10 no-ask row |
| K9i | already-aborted signal keeps its slot (pre-check removed) | U | F | SURVIVED 0/46 | near-equivalent under real fetch; the probe kills it |
| K9j | never release a slot (decrement removed) | U | F | KILLED 10/46 | all M2-T7 release rows |
| K9k | releasing wrapper skipped on GET | U | F | KILLED 5/46 | end, cancel and aborted rows |
| K10 | Node branch missing in `libraryNativeFetch` | U | F, FX | KILLED 7/61 | F "a Node page sends through the sender and never reaches fetchNative"; FX M2-T3 JSON/SSE/legacy rows and others |
| K11 | transport gate Tauri-only | LT | TN, RN, FX | KILLED 13/36 | FX M2-T3 rows; TN "off Tauri it sends when the server offers the route"; RN listing rows |
| K12a | `libraryProxy` cap unchecked | U | F, TN, RN | KILLED 3/67 | F "not available without the route..."; TN "...refuses as a network failure ... when the server lacks the route"; RN "without the route, one appOnly notice..." |
| K12b | `isNodeServer` unchecked (plain web treated as Node) | U | F, TN, RN | KILLED 4/67 | F "guard: a plain web page reaches fetchNative only", "guard: a plain web page is never available, even when a caps source claims the route"; RN plain-web row |
| K12c | `isTauri` unchecked in `onNodePage` | U | F, TN, RN | SURVIVED 0/67 | equivalent (as the plan says) |
| K13 | `closed` not re-checked after the gate await | LT | TN | SURVIVED 0/5 | equivalent (an existing later check). See Survivors |
| K14 | OAuth egress gate widened to Node | LT | TN, GB | KILLED 1/26 | TN "on a Node page with the route, the egress answers app-only and sends nothing" (GB does not cover it) |
| K15a | stdio still `desktopOnly` on Node | RST | RN | KILLED 1/16 | RN "a program server gives no tool and no notice..." |
| K15b | stdio handed to `listWorkspaceStdio` on Node | RST | RN | KILLED 1/16 | same row (`stdioImported`/`stdioListed`) |
| K16a | OAuth-bound skip removed, bearer still null | RST | RN | KILLED 1/16 | RN "an OAuth-bound server sends nothing, reads no token..." |
| K16b | OAuth-bound skip removed and bearer built on Node (the plan's K16 literal) | RST | RN | SURVIVED 0/16 | **test gap**; probe 2 kills it. See Survivors |
| K16c | skip keyed on `record.oauth` alone | RST | RN | KILLED 1/16 | RN "the same server with its own header key is not bound and runs with that header" |
| K16d | bearer built on Node, skip kept | RST | RN | SURVIVED 0/16 (0/18 with probe 2) | equivalent |
| K17a | page toggle/consent used for `lan` on Node | RST | RN, FX | KILLED 3/31 | RN "privateProxy false: ... page toggle and consent are never read"; FX "with the server allowing private destinations the same literal reaches the route" |
| K17b | `lan` always true on Node | RST | RN, FX | KILLED 2/31 | RN privateProxy-false row; FX "a private literal is refused by the page as needsServerLan, with nothing sent" |
| K17c | `lan` always false on Node | RST | RN, FX | KILLED 2/31 | RN privateProxy-true row; FX private-on server row |
| K17d | transport `allowPrivate` on Node reads page consent | RST | RN | KILLED 1/16 | RN "privateProxy true: ... page toggle and consent still unread" |
| K17e | transport `allowPrivate` on Node always true | RST | RN, FX | SURVIVED 0/31 | equivalent (the sender never reads `allowPrivate`) |
| K17f | listing `privateProxy` forced true | RST | RN, FX | KILLED 2/31 | RN privateProxy-false row; FX private-literal row |
| K18a | `needsLan` text on Node for `needs-lan` | RST | RN, FX | KILLED 2/31 | RN privateProxy-false row; FX private-literal row |
| K18b | `needsLan` text on Node for `blocked-private` | RST | RN, FX | KILLED 2/31 | RN "a destination the server refuses gives needsServerLan..."; FX "a name the server resolves privately ... needsServerLan" |
| K18c | `auth-required` on Node gives `needsSignIn` (I3) | RST | RN | KILLED 1/16 | RN "a server that answers 401 gives the same notice..." |
| K19a | library shows stdio entries | LIB | UI | KILLED 3/11 | UI library rows (program hidden, empty list, duplicate) |
| K19b | library shows the filesystem starter | LIB | UI | KILLED 1/11 | UI "program records and the program starter are not shown..." |
| K19c | library hides the DeepWiki starter | LIB | UI | KILLED 1/11 | same row |
| K19d | library `oauthUsable` dropped | LIB | UI | KILLED 1/11 | UI "an OAuth-bound server reads needs-sign-in..." (library) |
| K19e | library writes on render (drops stdio records) | LIB | UI | KILLED 2/11 | UI "...nothing is written" (`stored()` compare), empty-list row |
| K19f | sheet shows stdio rows | SHEET | UI | KILLED 1/11 | UI "program records are not offered" |
| K19g | workspace shows stdio rows | WS | UI | KILLED 1/11 | UI "a program row is not shown and the config is untouched" |
| K19h | workspace `lanAllowed` from page consent (serverLan ignored) | WS | UI | KILLED 1/11 | UI "a private-address row follows the server..." |
| K19i | workspace page-consent effect runs on Node | WS | UI | KILLED 1/11 | same row (consent read counter) |
| K19j | workspace `oauthUsable` dropped | WS | UI | KILLED 1/11 | UI "an OAuth-bound row reads needs-sign-in..." |
| K19k | editor shows the kind select | ED | UI | KILLED 1/11 | UI "a new server has no kind choice..." |
| K19l | editor shows the LAN toggle | ED | UI | KILLED 1/11 | UI "a private-address server shows no LAN toggle" |
| K19m | editor sign-in asks the LAN question on Node (`!nodePage` guard dropped) | ED | UI | SURVIVED 0/11 | **test gap**; the probe kills it. See Survivors |
| K19n | `rowRunState` `oauthUsable` branch removed | ROWS | MR, UI | KILLED 3/30 | MR M2-T8r first row; UI library and workspace OAuth rows |
| K19o | `rowRunState` keyed on `oauthUsable` alone (shape check dropped) | ROWS | MR, UI | KILLED 2/30 | MR "a server that carries its own key is not OAuth-bound...", "a binding on another address is not the bound shape" |
| K19p | workspace serverLan unknown read as not allowed | WS | UI | KILLED 1/11 | UI private-address row |
| K19q | workspace caps failure read as allowed | WS | UI | SURVIVED 0/11 | test gap (UI label only) |
| K20 | second production caller of `/proxy-library` (literal in RST) | RST | GB | KILLED 1/21 | GB "M2-T12 the library proxy route is named ... only by the network wrapper" |
| K21 | scheduled run lists workspace servers (call added in `schedulePrepare.ts`) | SP | GB | KILLED 1/21 | GB "M2-T13 only the attended owner lists workspace servers..." |

Coverage against the brief's extra list:

| Brief item | Mutant | Result |
|---|---|---|
| remove the tripwire | K1a | KILLED |
| move the tripwire after the fetch | K1b | KILLED |
| send an OAuth-bound record | K16a | KILLED |
| send an OAuth-bound record with the bearer built | K16b | SURVIVED, gap |
| advertise HTTP MCP tools to scheduled runs | K21 | KILLED (only by the source inventory; no runtime path exists today, the scheduled run uses `newToolFreeLoop`) |
| drop the fragment removal | K1d | KILLED |
| count POSTs | K8 | KILLED |
| never release on abort or error | K9a, K9c, K9j | KILLED |
| never release on body error | K9g | SURVIVED, gap |
| map a marked refusal by status | K2c | KILLED |
| map a marked refusal by status (403 only) | K2b | SURVIVED |
| page LAN consent instead of `privateProxy` | K17a, K17d, K19h, K19i | KILLED |

All plan mutants K1 to K20 and the G1 E1 K9 variant (K9d) were applied. Every one is killed except the K16 "bearer built" literal (K16b) and the K13 equivalent.

## Survivors

| id | verdict | reason / missing assertion |
|---|---|---|
| K16b | **TEST GAP** (C5, security-adjacent; outcome held by defence in depth) | Traced with temporary markers in scratch (`results-diag.json`, `json/K16b-diag.log`). With the skip removed and `bearerFor` built on Node, `current()` runs `runRefresh`. That reads the refresh token (length 9) and the client secret (length 8) through `keyAccess.connectionKey` (`mcpOAuthStore.ts:159-160`), then calls `createOAuthEgress(entryId).request`, which throws "OAuth works only in the app" (`libraryTransport.ts:376-377`). The outcome is `auth-required`, and `failureNotice` gives `signInAppOnly` on the node route, so the notice is the same and nothing is sent. M2-T4's "reads no token" claim is asserted only through `rig.keyReads`, the listing's injected `connectionKey` seam; the bearer source bypasses that seam. **Missing assertion:** wrap `src/ts/connections/keyAccess` `connectionKey` with a read counter and assert zero reads during the OAuth-bound listing. Probe 2 (`probe-RN2.txt`) passes on the implementation (18 of 18) and kills K16b (`expected [ …(2) ] to deeply equal []`); K16d still survives it, as an equivalent should. The test name currently overclaims. |
| K19m | **TEST GAP** | The row "sign-in on a private-address server asks no LAN question..." passes at base (red runs A and B). `hasServerLanConsent` is mocked to return true, so `!(await hasServerLanConsent(...))` is false and the prompt can never be reached, whatever the `!nodePage` guard does. If the guard regressed, a Node page would show the LAN consent prompt and write a page consent before the app-only notice. That is wrong UI and a pointless consent write; it has no effect on enforcement, because the server decides. **Missing assertion:** `h.allowPrivateReads` and `h.consentReads` stay 0 through sign-in (or the row makes consent answer false). The probe passes on the implementation and kills K19m (`expected 1 to be +0`). |
| K5b, K5c | **TEST GAP** | The server decodes `risu-url` and `risu-header` with `decodeURIComponent` (`server/node/server.cjs:1613`, `:1632`). An unencoded value is changed only when it contains a `%` escape: slot value `a%41b` becomes `aAb`, and query `q=a%26b` becomes `q=a&b`. Every test value is free of `%`. A non-Latin-1 header value would instead make `fetch` throw. The effect is a silently altered upstream request, not a leak. **Missing assertion:** a header value and an address carrying `%XX` round-trip unchanged through `risu-header`/`risu-url`. The probe kills both. |
| K9g | **TEST GAP** | No row has the upstream body error mid-stream, for example when the server destroys a cut stream (`libraryProxy.cjs:59-62`). Today the slot would still be freed when the client closes and aborts the linked signal (the G1 E1 reasoning), so the effect is bounded. **Missing assertion:** a GET whose body errors frees its slot once the read rejects. The probe kills it. |
| K9i | NEAR-EQUIVALENT / minor gap | With the `aborted` pre-check removed, a listener added to an already-aborted signal never fires. But real `fetch` rejects at once on an aborted signal, and the catch then releases. The existing row's fake throws, so it cannot tell the two apart. The mutant is observable only with a fetch that ignores the signal, which the probe uses to kill it. Advisory. |
| K2b | EQUIVALENT against the M1 server; gap against the "the mark decides" contract | The only marked 403 the server sends is `PROXY_DESTINATION_BLOCKED` (`proxyPolicy.cjs:206`, status 403). The other marks are 400, 502 or 504 (`libraryProxy.cjs:26-81`, `server.cjs:1100-1230`), so status and mark coincide today. **Suggested assertion:** a marked 403 with another code is a plain Error, and `PROXY_DESTINATION_BLOCKED` at 502 is still blocked-private. The probe kills it. Advisory. |
| K19q | TEST GAP (UI label only) | No UI row makes `nodeCaps` reject, so the rule "a caps failure reads as not allowed" (impl-report deviation 5) is unguarded. **Missing assertion:** with `nodeCaps` rejecting, a private-address row shows the `needsLan` label. Not probed: it needs a change to the mock. |
| K12c | EQUIVALENT | The plan says so, and G1 confirmed it: no build sets both `isTauri` and `isNodeServer` (`__NODE__` is only in the Node server's HTML). |
| K13 | EQUIVALENT | The send path has a pre-existing check `if (closed) return refuse('closed', ...)` after `await spec.allowPrivate()` (`libraryTransport.ts:193-195`). There is no fetch between the gate await and that check, and the bearer path has its own closed check (`:178`). A close during the availability wait still ends as `closed`, with nothing sent. The new re-check at `:141-143` only changes the reason when the URL is also off-origin (`origin-refused` first); nothing is sent either way. The TN row "a close during the availability wait ends the send as closed" therefore does not prove the new re-check. It fails at base only because base refuses as `network`. The claim is true but it rests on the older check. |
| K16d | EQUIVALENT | The OAuth-bound skip runs before the bearer line. For every record that is not `oauthBoundShape`, `bearerFor` returns null, because `liveCheck` uses the same predicate (`mcpOAuthStore.ts:262-265`, `:287-299`). |
| K17e | EQUIVALENT | `nodeLibraryFetch` never reads `policy.allowPrivate` (diff of `untrustedFetch.ts`, and the header comment "`allowPrivate` is not read there"). |

Probe result details (scratch only; the probe text was appended to scratch copies of F, RN and UI and is gone after the resync):
- **Unmutated run (`probe-clean.json`):** 79 of 79 passed. `probe2-clean.json`: 18 of 18 passed.
- **Mutated (`results-probe.json`):**
  - K2b: KILLED (`expected NativeDestinationError ... to not be an instance of NativeDestinationError`)
  - K5b: KILLED (`expected { 'X-Key': 'aAb' } to deeply equal { 'X-Key': 'a%41b' }`)
  - K5c: KILLED (`'...?q=a&b'`)
  - K9g: KILLED
  - K9i: KILLED
  - K19m: KILLED
  - K16b: SURVIVED the `unwrapKey` probe (the vault answered without unwrap), then was KILLED by probe 2 (`results-probe2.json`).

## Red before green (new and edited test files against base production code)

Base production code is `git show HEAD:<file>` for all 15 changed production and locale files, copied into `C:\Users\yor42\AppData\Local\Temp\nodem2\scratch-base`. The new and edited test files are unchanged.

- **Run A (pure base, `mut3/redA.txt`):** 133 tests, 91 failed, 42 passed.
  - All 46 F rows, all 15 FX rows and 12 RN rows fail with `setNodeLibrarySourceForTests is not a function`. That error comes from the afterEach, which masks the assertions, so these are setup-level failures.
- **Run B (base plus the new `en.ts` and a no-op `setNodeLibrarySourceForTests` export, `mut3/redB.txt`):** 133 tests, 77 failed, 56 passed. Without the 46 F rows this is 33 of 87, which matches the coder's report.

Failing rows in run B, with the assertion each fails on:

| Test file | Rows failing at base | Failing assertions |
|---|---|---|
| UI | 10 of 11 | Library: `['Docs','Local files']` instead of `['Docs']`; entry list has length 1 or 2 instead of 0; badge `['Signed in']` instead of `['Sign-in needed']`. Sheet and workspace: `['Docs','Local files']`. Workspace LAN: `[]` instead of `['Needs local network access']`. Workspace OAuth: `[]` instead of `['Sign-in needed']`. Kind select not null; LAN checkbox not null. **Passes at base:** the sign-in row (see K19m). |
| MR | 1 of 4 new rows | `expected 'signedIn' to be 'needsSignIn'`. The other 3 rows are compatibility guards. |
| F | 44 of 46 | Module exports are absent (`nodeLibraryFetch`/`nodeLibraryAvailable` is not a function). The 2 guard rows ("a Tauri page / a plain web page reaches fetchNative only") pass. |
| FX | 9 of 15 | The M2-T3 JSON/SSE/legacy rows give `['appOnly']` instead of `[]`; session-id row `expected 0 to be greater than 0`; the 3 M2-T5 rows give `['appOnly']` or `expected 0 > 0`. **Passes at base:** the 5 M2-T6/I1 rows (base sends nothing, so they pass trivially) and "the upstream never sees the page auth or the proxy headers". That last row passes vacuously at base: it loops over `fake.hits` with no `hits.length > 0` assertion (minor vacuity). |
| GB | 1 | M2-T12: `expected [] to deeply equal ['ts/network/untrustedFetch.ts']`. M2-T13 passes, as a compatibility guard. |
| TN | 2 | "off Tauri it sends..." fails with `Error: Workspace servers work only in the app`; the close-during-wait row fails with `expected +0 to be 1` (`capsReads`). The other 3 are compatibility guards. |
| RN | 10 of 16 | "Node page lists the server tools": `[]` instead of `['a_tool']`. stdio: `[Array(1)]` instead of `[]` (`desktopOnly`). OAuth-bound and 401 rows: `['appOnly']`. Header-key row: `[]` instead of `['a_tool']`. M2-T5 rows: `['appOnly']`, or `[]` instead of `['a_tool']`. M2-T6 slot rows: `['appOnly']`. **Passes at base:** the 5 guard rows and the query-reference row (passes trivially, as the coder states). |

Consequences:
- The sign-in-without-LAN-prompt row and the FX "upstream never sees the page auth" row are not reproducers, and the coder's guard list does not name them as such.
- Every other new-rule row fails at base on a behavioural assertion once the afterEach seam no longer masks it.

## Evidence and commands

- **Mutant runs.** `node C:\Users\yor42\AppData\Local\Temp\nodem2\mut3\run-mutants.mjs`, run in the background with cwd set to the scratch copy. Mutant specs are in `mut3\mutants.mjs`. Per-mutant vitest JSON and logs are in `mut3\json\<id>.json|.log`. Aggregate: `mut3\results.json` (identical to `results-main.json`); readable tally in `mut3\tally.txt`.
- **Restoration.** The harness checked each restore by hash. After the run, `robocopy <worktree>\src <scratch>\src /MIR /L` showed 0 copied and 0 mismatched.
- **Baseline.** `nodem2\mut3-baseline.txt`: 7 files, 133 of 133 passed.
- **Worktree unchanged.** `git status --short` before and after are byte-identical (`nodem2\mut3-status-before.txt`, `-after.txt`). The SHA-256 of the `git diff` output is `2445FB9F...6E6D` before and after.
- **Labels.** Every KILLED/SURVIVED label comes from execution. The equivalence verdicts for K12c, K13, K16d, K17e and K2b come from reading source at the cited lines. K16b's mechanism comes from execution with markers.

## Open items / recommendations (advisory; no verdict)

1. **M2-T4 (K16b).** Add a `connectionKey` read counter, or an equivalent "no refresh flight / no egress call" assertion, to the OAuth-bound row. Either that, or reword the test name so it does not claim "reads no token" for the bearer path. This is the plan's named K16 mutant.
2. **M2-T8 sign-in row (K19m).** Assert zero reads of the toggle and the consent, or make consent answer false so the prompt branch could be reached.
3. **M2-T1 (K5b, K5c).** Add a `%XX` value in a header and in the address.
4. **M2-T7 (K9g).** Add a body-error release row.
5. **Optional.** Add status-swapped mark rows (K2b), a fetch that ignores the signal (K9i), and a caps-failure UI row (K19q).
6. **Optional.** In the FX row "the upstream never sees the page auth or the proxy headers", add `expect(fake.hits.length).toBeGreaterThan(0)`.

## Artifacts (all outside the repository)

- **Scripts** (`C:\Users\yor42\AppData\Local\Temp\nodem2\mut3\`): `run-mutants.mjs`, `mutants.mjs`, `mutants-main.mjs`, `summarize.mjs`, `tally.mjs`
- **Mutant results** (same folder):
  - main run: `results.json`, `results-main.json`, `run-all.log`, `tally.txt`, `json\*`
  - probe runs: `results-probe.json`, `results-probe2.json`, `results-diag.json`
  - probe sources and clean runs: `probe-F.txt`, `probe-RN.txt`, `probe-RN2.txt`, `probe-UI.txt`, `probe-clean.json/.log`, `probe2-clean.json/.log`
- **Red-before-green runs** (same folder): `redA.json/.log/.txt`, `redB.json/.log/.txt`
- **Worktree snapshots and baseline** (`C:\Users\yor42\AppData\Local\Temp\nodem2\`): `mut3-status-before.txt`, `mut3-status-after.txt`, `mut3-diff-before.txt`, `mut3-diff-after.txt`, `mut3-baseline.txt`
- **Scratch copies:**
  - `C:\Users\yor42\AppData\Local\Temp\nodem2\scratch`: resynced to the worktree. Its `node_modules` junction was created by an earlier session and is now removed (link only).
  - `C:\Users\yor42\AppData\Local\Temp\nodem2\scratch-base`: created by this run. It holds the base production files, the worktree `en.ts` and the seam stub; its junction is removed (link only).
