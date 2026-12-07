[REJECT]

# Gate 1 round 1: #1268 S2b plan (PLAN-S2B.md), opus-reviewer

## Summary
The mechanism is sound and close to ready. Two SUBSTANTIVE findings block it. Both are small plan edits and neither needs a product decision.
- F1: MC-8895 requires proof that OAuth requests are never logged. As designed, nothing kills MO8 ("egress log flag dropped"), and nothing guards that OAuth code reaches the network only through the egress.
- F2: The discovery rules require https for the resource-metadata URL and the issuer. That refuses sign-in for a plain-http loopback or LAN server that follows the MCP protected-resource-metadata flow, which MC-8894 and MC-8899 allow.

The restore model is also mis-stated (E1). A committed restore reloads the page, and `guardRefusal` refuses every writer during the restore. The plan should name that as the restore guard. In the real app this is not a defect, but S7 and R3 need wording that matches it.

Rebuttals from a previous round: none (round 1).

## Findings

### F1 SUBSTANTIVE (fix-in-this-PR; plan-level: yes, Required tests L1/E2 and Mutants MO8): MC-8895 proof does not cover the egress, and the "only through the egress" rule has no guard
- L1 is classed "RR (via `libraryNativeFetch(..., {log:false})`)". Against 59e09dcd8 that half is a valid reproducer. The policy parameter is `{allowPrivate, redactHeaders?}` (untrustedFetch.ts:87), and `fetchNative` logs whenever `arg.logFetch` is not false (globalApi.svelte.ts:3063-3076, 3249-3250). An extra `log` key is ignored at run time, so the canary reaches `getFetchLogs()`.
- The flaw is the mapping. L1 calls `libraryNativeFetch` directly, so MO8 ("egress log flag dropped") leaves it green. E2 checks only `sameOriginRedirects` and `redactHeaders`. R1 and the S-rows use the egress or fetch seam with a fake AS, so they never observe the log. No row as written kills MO8.
- T-1 and MC-8895 ("every OAuth request") also have no guard. A mutant in which `mcpOAuthStore.ts` or `mcpOAuthSignIn.ts` sends discovery, registration, exchange or refresh through `untrustedNativeFetch`, `fetchNative`, `globalFetch` or the logged `createLibraryTransport` survives every listed test. T33b only pins the callers of `libraryNativeFetch` (gateBypassInventory.test.ts:89-96), and both transports sit in libraryTransport.ts.
- Required change:
  - Add an NM row L1b that drives `createOAuthEgress` with real `fetchNative` and the native mock, both for an owner refresh and for a sign-in exchange. Assert no canary and no log entry, and map MO8 to it.
  - Add a DX inventory row: the OAuth modules import no network function other than `createOAuthEgress`, and do not import `setConnectionKey`, so `writeOAuthSlotValue` stays the only post-sign-in value writer. Add a mutant for each.

### F2 SUBSTANTIVE (fix-in-this-PR; plan-level: yes, S2b-2 Pure `validateResourceMetadata` and Flow step 3): plain-http sign-in, allowed by MC-8894 and MC-8899, fails whenever the server names resource metadata
- The plan requires that `authorization_servers[0]` "is an https issuer" and that the `resource_metadata` URL is "(https, no userinfo)". On an http server the plan also uses that URL whenever the 401 names it, with no origin fallback.
- MC-8899 allows sign-in to an http server admitted under the loopback or LAN rule, with endpoints on the same origin and the clear-text warning. A loopback or LAN MCP server that follows the MCP authorization flow sends `resource_metadata=http://<same origin>/.well-known/oauth-protected-resource` and names its own http origin as issuer. The plan refuses that server, and D4 does not cover PRM, so the gap would only appear on a device.
- MC-8899's "credential-free https metadata reads" refers to reads of other hosts before the confirmation. It does not forbid same-origin http metadata for an http server, which MC-8894's same-origin rule already bounds.
- Required change:
  - When the server is http, the PRM URL, the issuer and the AS metadata URL must be on the server's own origin (http allowed). Otherwise https is required, as now.
  - Add a D4 or D1 variant: http loopback server, 401 with same-origin `resource_metadata`, then same-origin issuer, then the clear-text confirmation. A second variant names a different origin and expects `endpoint-refused`.
  - Add a mutant: https forced for an http server's same-origin metadata.

### E1 EDITORIAL (known-limitation wording): the plan states the restore premise without the guard that actually decides
- Sizing is right that restore does not bump the epoch: runServerClients.ts:250-256 is the only bump, and its callers are the model (:441, :514), workspaceConfig.ts:523 and workspaceModel.svelte.ts:180.
- The plan leaves out two facts:
  - Every restore flow opens `beginRestoreRun`. Any committed, permitted-partial or unknown end sets the sticky `pageEnding` (restoreInProgress.ts:27-39, 60-73), and `backupLoad` covers the working phase. So `guardRefusal()` (mcpServerModel.svelte.ts:100-108) refuses `writeServerRecord`, including `completeSignIn`'s `oauth-write`, and the planned `writeOAuthSlotValue` from the moment a restore is asked until the page goes.
  - The page is then replaced (restoreReload.ts:14-20; rtbBootRestore.ts:167), so the owner's in-memory cache and its pending refreshes do not survive into restored data.
- Consequences for the plan:
  - The carrier-identity check is defence in depth against an in-page database swap, and only the test fixture produces one.
  - The cited fixture (runServerRestoreFixture.svelte.test.ts:63) mocks `restoreInProgress` to false and assigns `DBState.db`. Under that simulation two holes would show:
    - `completeSignIn` as specified rechecks only epoch, `gen`, `http.url` and readable-not-shared. S7's restore half fails when the restored record keeps the same URL.
    - `current` compares only the cached binding with the live one, not the live `oauth.url === http.url === boundUrl`. A swapped record with another URL would make the owner refresh against the new binding while the transport stays pinned to the old origin.
- Recommended wording:
  - Name `guardRefusal` and the restore phases as the restore guard for every OAuth write, and specify S7's restore half with a real `beginRestoreRun` plus a `committed` end.
  - Keep R3 as the identity case.
  - Have `current`, `renew` and refresh start recheck the live `oauth.url === http.url === boundUrl` synchronously. That is cheap, and it makes the plan's own I9 text true at use as well as at build.

### E2 EDITORIAL: carrier identity also changes on a rename
- `rename` (mcpServerModel.svelte.ts:396-398) and a `user-edit` that changes the name (:339-342, :371-385, with `readServerRecord` copying slots at mcpServerRecord.ts:171-178) commit new slot objects, the OAuth slots included.
- Svelte proxies are otherwise stable: a property's proxy is cached in its source (svelte 5.57.3, node_modules/svelte/src/internal/client/proxy.js:179-200), and an already-proxied value is kept (:45). So identity holds across unrelated writes and the `===` design works.
- A rename that lands while a refresh is in flight makes `writeOAuthSlotValue` refuse the rotated refresh token, and the plan discards the access token as well. With a rotating AS the stored refresh token is then dead, and the next refresh gets `invalid_grant`, so the user signs in again. It is rare; name it in Risks, or see Simpler path.

### E3 EDITORIAL: fold the rulings and complete the notice map
- Line 1 still says "OPEN PRODUCT QUESTIONS", and O-1, O-2 and O-7 are answered by MC-8898 and MC-8899. Fold them into the text and cite the IDs.
- MC-8898 needs a notice key that is not in the key list (O-1 itself said "one more key").
- Map every named failure to a key or to "no notice": `unsupported-client`, `busy`, `app-only` (reused `appOnly`), `oversize`, `declined`, `cancelled`, and `secret-unavailable` when a reused client's secret cannot be read.

### E4 EDITORIAL: interface and wire details for the coder
- `createOAuthEgress.request` has no entry id, yet its `allowPrivate` needs `hasServerLanConsent(entryId, url)`. Put the entry id in the egress or in the rule.
- The T51 scan `/\boauth\s*=(?!=)/` (mcpWriterInventory.test.ts:61) matches any local variable named `oauth`, for example the step 8 binding object in `mcpOAuthSignIn.ts` or the owner. Say whether such code renames the variable or the row widens.
- `authorizationUrl` should set, not append, parameters the endpoint query already holds (RFC 6749 3.1 forbids repeats).
- `client_secret_basic` form-urlencodes the id and secret before base64 (RFC 6749 2.3.1).
- The probe should send the MCP streamable `Accept: application/json, text/event-stream`, so a strict server answers 401, not 406 (which the plan would report as `failed`).
- All three wire points are own knowledge, flagged.

## Checks requested by the brief

1. **Token only to its pinned origin; egress redirect and headers; log off.**
   - The transport pins and checks the origin before any header is built, and strips a caller's `Authorization` (libraryTransport.ts:107-116, 73-74). The plan adds `Authorization` to `redactHeaders` when a bearer is set, which is needed because today `policy.redactHeaders` is sent only with slots (:145-147).
   - The egress builds its own headers and always sets `sameOriginRedirects` through `libraryNativeFetch` (untrustedFetch.ts:89-91). The native redirect policy honours it (streamed_fetch.rs:812-830).
   - `logFetch:false` leaves `logEntry` undefined, which skips both the request log and the response log (globalApi.svelte.ts:3063-3076, 3249-3250, 3285).
   - Result: sound, except the proof gap in F1 and the at-use I9 recheck in E1.
2. **Single flight, epoch and record recheck, sign-out races.**
   - Single flight independent of the run signal, `gen` plus epoch plus binding at settle, sign-out bumping `gen` before the write, and the listener on `onServerInvalidated` (runServerClients.ts:268-283) are coherent.
   - An unscoped invalidation of an OAuth record comes only from a URL edit (which drops `oauth`), a slot change (after which M27 disables OAuth), removal or sign-out. So aborting a pending refresh there loses nothing worth keeping.
   - Sign-out against a pending `setConnectionKey`: `writeConnectionKey(..., '')` runs `pending.delete(id)` (keyVaultStore.svelte.ts:336-343). An in-flight pump sees the entry gone and stops (:381-384), and `settle` re-finds the carrier by id and checks `expect` (:406-412). An immediate re-sign-in on the same ids is served by the same pump loop. Nothing is resurrected. W5 and MO16 cover it.
   - Restore: see E1.
3. **Writer branch.**
   - `readServerRecord` accepts the two OAuth slots on http (mcpServerRecord.ts:104, 154-160, 214-219).
   - `oauth` has four keys and stays outside defHash (mcpServerHash.ts:4-20). There is no `rev`, and the new-array assign is kept (mcpServerModel.svelte.ts:437).
   - Vault writes land in place on the live carrier, the S2a path.
   - `.bin` removes `utilityMcpServers` (backuplocal.ts:346). `.rtb` carries OAuth slots through `mcpSlotCarriers` (mcpServerRecord.ts:396-419). Settings and share exclusion are unchanged, since no new key is added.
   - The `'slot-name'` refusal is needed: today `validateServerDefinition` refuses OAuth uses but not the reserved names (:567-580).
   - Result: sound.
4. **State and PKCE of the pasted address; no third-party host.** `parsePastedAddress` checks origin and path, then `error`, then `state`, then `code`, plus `iss` when present. The verifier is S256 from 32 random bytes and is kept in the call only, with no helper host. Result: sound (minor wire points in E4).
5. **Module OAuth unchanged.** `mcplib.ts` is not touched; it imports only types from libraryTransport (mcplib.ts:5). X2 is the existing CG. Result: sound.
6. **Tests and mutants.**
   - W1-W4 are valid reproducers against 59e09dcd8: the base `oauth-write` branch validates nothing (mcpServerModel.svelte.ts:399-404), and sign-out does not invalidate (:440-442).
   - L1 is valid as a reproducer but does not kill MO8 (F1).
   - The other mutants map.
   - Gaps: F1, F2, and the restore half of S7 (E1).
7. **Stages and ownership.** S2b-1 and S2b-2 are coherent, and `mcpOAuthFlow.ts` grows in S2b-2. The translator owns the 7 locales. No product decision is missing after MC-8898 and MC-8899. O-3 and O-6 are taken as the orchestrator decided; I agree an advisor is not needed.

## Simpler path (advisory, MC-777)
The carrier-identity machinery is there because restore does not bump the epoch. But a restore already blocks every writer through `guardRefusal` and then reloads the page (E1).
- A simpler rule: every OAuth write checks `guardRefusal`, epoch, `gen` and the live binding field by field (`at` included), and `current` also rechecks `boundUrl`.
- That removes `expect.carrier`, MO22 and the rename false positive (E2), and the failure class covered stays the same in the real app.
- Keep identity only if the orchestrator wants defence against in-page database swaps.

The owner, transport bearer and egress split is proportionate. No rewrite is suggested.

## Evidence
- Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\1268-s2b, HEAD 59e09dcd8b0c9110ef48e107cdc5d66f72c9bef4. `git status --short` showed only `?? Agents/mc/1268-s2b.md`.
- Execution: no tests were run. Every finding is reasoning from primary source at that snapshot; L1's base failure was traced in source, not executed.
- Source read (REOPENED):
  - `src/ts/process/mcp/libraryTransport.ts` (whole)
  - `src/ts/network/untrustedFetch.ts` (whole)
  - `src/ts/globalApi.svelte.ts`: 2994-3103, 3103-3230, 3230-3420
  - `src/ts/process/mcp/library/mcpServerModel.svelte.ts` (whole)
  - `src/ts/process/mcp/library/mcpServerRecord.ts`: 60-440, 482-582
  - `src/ts/connections/keyVaultStore.svelte.ts`: 290-440
  - `src/ts/connections/keyAccess.ts` (whole)
  - `src/ts/process/mcp/runServerClients.ts` (whole)
  - `src/ts/process/utility/runServerTools.ts`: 195-235, 330-390, 490-581
  - `src/ts/process/mcp/library/mcpServerHash.ts`
  - `src/ts/process/mcp/tests/mcpWriterInventory.test.ts` (whole)
  - `src/ts/process/mcp/tests/gateBypassInventory.test.ts`: 60-103
  - `src/ts/network/mcpServerNetworkConsent.ts` exports
  - `src/ts/drive/restoreInProgress.ts` (whole)
  - `src/ts/secretRef.ts` head
  - `src/ts/process/utility/tests/runServerRestoreFixture.svelte.test.ts` (grep)
  - `src-tauri/src/streamed_fetch.rs`: 745-760 and the redirect-policy grep
  - `node_modules/svelte` 5.57.3 `proxy.js`: 40-50, 170-204
  - Greps: `writeServerRecord(` callers, `invalidateServerClients(` callers, `beginRestoreRun(` callers, restore reload in `src/ts/drive`, the en.ts keys, the alert.ts exports, the mcplib import.
- Binding authority read:
  - `Agents/stages/1268/PLAN.md` sections g, Stages, Persisted format, Expected files, Invariants, Required tests T62-T66, Mutants, "OAuth plan inputs", Stage amendments, Open items D8/D9 and D9b, "Amendments after acceptance"
  - `Agents/mc/1268-s2b.md` MC-8890..8899 (whole)
- `size-report.md` was searched only, for restore-guard terms (no matches). It was not accepted as evidence.
- Enumerations: the writer-callers grep is COMPLETE (non-test callers are none outside the model's own definitions). The invalidation-callers grep is COMPLETE (4 call sites). The `beginRestoreRun` non-test callers are COMPLETE (backuplocal.ts, settingsRestore.ts).

## Artifacts
This report file only: this report (written to session scratch, copied here as S2B-G1-r1.md). No repository writes, no git or index operations.
