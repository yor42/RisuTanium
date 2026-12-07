[EDITORIAL]

# Gate 1 round 2: #1268 S2b plan (PLAN-S2B.md rev 2), opus-reviewer

## Summary
- Round 1's F1, F2 and E1-E4 are closed. I checked each one against source, not against the plan's own claims.
- Dropping carrier identity added no substantive defect. Every OAuth write path is refused by `guardRefusal` in every restore phase:
  - `completeSignIn` (its `oauth-write`)
  - `writeOAuthSlotValue` (rotation and the `invalid_grant` clear)
  - sign-out
- A model write lands only on the record with that id, and only when no other entry shares the id. Slot carriers are bound to their record id by the reader.
- The one way a value write can leave its record is onto a stored connection given a crafted `mcp:` id (E1). Only crafted data reaches it.
- Four EDITORIAL findings follow. None blocks. E2 corrects a Risks line that is wrong for rotating authorization servers, and suggests a cheap refresh-start guard.

Rulings on the round-1 findings (the plan's dispositions answer them):
- F1 ACCEPTED as addressed.
- F2 ACCEPTED as addressed.
- E1 ACCEPTED as addressed. The orchestrator took the simpler path.
- E2 ACCEPTED as addressed.
- E3 ACCEPTED as addressed.
- E4 ACCEPTED as addressed.

## Round-1 closure (verified against 59e09dcd8 source)
- **F1 closed.**
  - `fetchNative` logs unconditionally unless `arg.logFetch` is false (globalApi.svelte.ts:3063-3076). No setting gates it, so a test needs no log toggle.
  - `libraryNativeFetch` takes `policy: {allowPrivate, redactHeaders?}` and builds `nativeArg` from `method`, `headers`, `signal` and `body` only (untrustedFetch.ts:84-104). An extra `log` key is dropped at run time, so L1 fails on 59e09dcd8 for the intended reason: RR valid.
  - L1b asserts "no entry for either URL". That kills MO8 even where requestLogRedact masks `access_token` or `refresh_token` by name. It also kills MO24, since `fetchNative` and `untrustedNativeFetch` log by default.
  - DX1 adds the egress-only textual guard and the `setConnectionKey`/`writeConnectionKey` ban, which covers MO25 and MS18.
  - T33b stays consistent:
    - `libraryNativeFetch` is still named only in untrustedFetch.ts and libraryTransport.ts (gateBypassInventory.test.ts:90), because the egress lives in libraryTransport.ts.
    - The importer list (:92) gains the owner and the sign-in module, as the plan states.
- **F2 closed.**
  - `metadataUrlAllowed` and `endpointAllowed` apply to the PRM URL, the issuer and every endpoint. For an http server they require the server's own origin (http allowed); otherwise https on any origin.
  - Loopback is always allowed natively regardless of `allowPrivate` (net_policy.rs:155-158, test :272-274). So the egress formula `global || hasServerLanConsent` reaches a loopback server, as the existing run path does (runServerTools.ts:360).
  - D4a, D4b, MS14 and MS15 map.
- **E1 closed.**
  - `guardRefusal` (mcpServerModel.svelte.ts:100-108) uses `restoreInProgress()`, which is true in `asking`, `working` and sticky `pageEnding` (restoreInProgress.ts:60-73).
  - `liveCheck` at `current`, `renew` and refresh start closes the at-use I9 hole.
  - S7, W6 and R3a now use the real `beginRestoreRun`.
- **E2 closed.** `defHash` excludes the name (mcpServerHash.ts:4-23), so a rename or a name-only user edit bumps neither `rev` nor the epoch. The rotated value goes to the carrier re-found by the id-based slot id. The Risks claim is correct.
- **E3 closed.** The status line is updated, MC-8898 and MC-8899 are folded in, `ownKey` is added, and the notice map lists every named outcome.
- **E4 closed.** `createOAuthEgress(entryId)` is added. T51 is kept by local naming: `/\boauth\s*=(?!=)/` matches neither `oauth:` keys nor `oauth ===` (mcpWriterInventory.test.ts:61). The plan also adds:
  - `searchParams.set`, with S4 and MS17
  - form-encoded Basic credentials, with P2
  - the streamable `Accept` header on the probe, with D7

## Restore-phase and record-binding check (brief's specific question)
Execution status: none of this was executed; it is traced in source.

| OAuth write | path to the guard | refused in asking / working / pageEnding |
|---|---|---|
| `completeSignIn` `oauth-write` (record and both values) | `writeServerRecord` runs `guardRefusal()` first (mcpServerModel.svelte.ts:307-311). The values are written only after the commit, so a refusal writes nothing. | yes |
| `writeOAuthSlotValue` (rotation) | `oauthWriteRefusal` → `guardRefusal()` in the same synchronous step, before `setConnectionKey` | yes |
| `invalid_grant` refresh-slot clear | the same `writeOAuthSlotValue` | yes |
| sign-out (record, detached clears, invalidation) | `writeServerRecord` guard first. The detached clears and the invalidation run after the commit. The owner's in-memory drop precedes the write and persists nothing. | yes |

Same-record binding:
- `writeServerRecord` finds the entry by id and refuses `shared` (duplicate-id) entries (:316-322).
- The reader requires every slot id to be `mcp:<recordId>:<slot>` (mcpServerRecord.ts:142).
- `mcpSlotCarriers` skips unreadable and shared records (:404).
- So a carrier found by `mcp:<id>:oauth-refresh` among the slots belongs to that record only.
- Rename and user-edit replace slot objects but keep ids, and the vault settle re-finds by id with a key/keyWrapped precondition (keyVaultStore.svelte.ts:102-108, 406-412). A rotation therefore stays on the right record without identity.
- Exception: see E1.

Pre-existing behaviour, not introduced by S2b and not a finding: the vault's asynchronous wrap settle does not consult `guardRefusal`. A wrap queued before a restore began can settle onto a carrier with the same id and an unchanged precondition. This is the S2a vault contract and applies to connections too.

## Findings

### E1 EDITORIAL (known-limitation, or an optional one-line parity check): OAuth value writes and reads can reach a crafted connection that holds an `mcp:` id
- `vaultCarriers` lists stored connections before MCP slots, and the first holder of an id wins (mcpServerRecord.ts:421-435, documented there).
- The user-value path refuses that case before any write: `valueRefusal` returns `'invalid'` when `storedConnections` holds the slot id (mcpServerModel.svelte.ts:182-185). The reason given is that a clear would drop that connection's pending typed key.
- The plan's `oauth-write` values ("the applySlotValues pattern") and `writeOAuthSlotValue` re-find by id through `vaultCarriers` with no such check. On a crafted database they would:
  - write the refresh token into a connection's key
  - clear that connection's key with `''`
- The owner would also read a connection's key as the refresh token and POST it to `tokenUrl`.
- It is only reachable with crafted data: connection ids are `conn-<n>` (connections.ts:166-176). The existing run path already reads header and bearer slots the same way (runServerTools.ts:543), so this does not block.
- Recommended, if cheap:
  - `writeOAuthSlotValue`, the `oauth-write` value write and the owner's reads refuse when `storedConnections(DBState.db)` holds the carrier id.
  - Or they require the found carrier to be the live record's slot with the named `use`.
  - Otherwise record it as a one-line limitation.

### E2 EDITORIAL (Risks wording; optional guard): a refresh refused only by the guard can leave the stored refresh token revoked
- Refresh start runs `liveCheck`, which does not include `guardRefusal`. The settle does include it, and MO26 even requires the check when there is no rotation.
- With a rotating authorization server, a refresh that starts during a restore's `asking` phase, or on a read-only page (pageStorageMode `too-new` / `backend-unavailable`), goes like this:
  1. The server rotates and revokes the old refresh token.
  2. The settle refuses the write and discards the new token.
  3. After a cancelled restore, or when the user returns to a writable build, the next refresh gets `invalid_grant`. MC-8896 clears the slot and the user signs in again.
- Risks line 260 says a cancelled restore "leaves the slots intact for the next run". The slots are intact, but the token in them may be dead.
- The trigger is rare: restore dialogs are modal, and read-only pages are degraded modes. Two cheap fixes:
  - correct the wording
  - or check `oauthWriteRefusal(id, binding)` at refresh start, before the POST, so the app never spends a refresh token it cannot save. R3a and W6 would then also assert that no POST is sent while a run is open.

### E3 EDITORIAL (test-design precision): R3 rows and MO26
- **MO26, second half** ("the settle skips `oauthWriteRefusal` when there is no rotation"): it is killed only if R3a includes a token response without `refresh_token`. As written, R3a asserts "no rotation write", which implies a rotating response. Name both variants.
- **R3b and the hoisted mock:** R3b cites the runServerRestoreFixture pattern. That file hoists `vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))` at file level (runServerRestoreFixture.svelte.test.ts:63). Copied into the file that holds R3a and W6, it would silently turn their "real restoreInProgress" restore halves into no-ops.
  - State that R3b assigns `DBState.db` with the real module and no run open.
  - Or put R3b in its own file.

### E4 EDITORIAL (wording): the plan says a running reply picks up a new bearer, which holds only after a re-sign-in
- Plan line 67 says that after `completeSignIn` "a running reply's next request picks up the new bearer through `current`". That holds only when the run's transport was built with a bearer source.
- On a first sign-in, `bearerFor` returned null at prepare time (no `oauth`), and `oauth-write` does not invalidate. The running reply keeps a bearer-less transport until the next run.
- No behaviour change is needed; correct the sentence.

## Tests and mutants
- RR rows hold against 59e09dcd8 by trace. Each assertion fails for the intended reason:
  - W1: the reader accepts an empty `clientId` (mcpServerRecord.ts:318-322), and the base branch validates nothing (mcpServerModel.svelte.ts:399-404), so every case commits.
  - W2: no OAuth slots are created.
  - W3: `SLOT_PATTERN` accepts `oauth-refresh`, and the base has no reserved-name refusal.
  - W4: sign-out keeps `rev`, so the invalidation at :440-442 does not fire.
  - L1: the extra key is dropped (untrustedFetch.ts:95-102).
- NM, CG and DX classes are labelled honestly.
- Mutant mapping, with the gap noted in E3:
  - MO3 maps to R3b (same URL, `at` differs).
  - MO22 maps to R13.
  - MO24 and MO25 map to DX1, and MO24 also to L1b.
  - MO26 maps to W6 and R3a.
  - MS14 and MS15 map to D4a and D4b.
  - MS16 maps to S10.
  - MS17 maps to S4.
  - MS18 maps to DX1.

## Simpler path (advisory, MC-777)
None found beyond the round-1 simplification already taken. Moving the `guardRefusal` check to refresh start (E2) would make the settle guard almost redundant. Keep both: the check at start avoids spending the refresh token, and the check at settle closes the race.

## Evidence
- Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\1268-s2b, HEAD 59e09dcd8b0c9110ef48e107cdc5d66f72c9bef4. `git status --short` shows only `?? Agents/mc/1268-s2b.md`.
- Execution: no tests or mutants were run. Every claim above is reasoning from primary source at this snapshot.
- Source reopened:
  - `src/ts/process/mcp/library/mcpServerModel.svelte.ts` (whole)
  - `src/ts/drive/restoreInProgress.ts` (whole)
  - `src/ts/process/mcp/library/mcpServerRecord.ts`: 95-224, 300-325, 340-440
  - `src/ts/process/mcp/library/mcpServerHash.ts` (whole)
  - `src/ts/connections/keyVaultStore.svelte.ts`: 102-108, 300-440, plus a grep of the other settle sites
  - `src/ts/connections/keyAccess.ts` (whole)
  - `src/ts/connections/connections.ts`: 161-176
  - `src/ts/network/untrustedFetch.ts`: 30-117
  - `src/ts/globalApi.svelte.ts`: 3056-3080, plus a grep of logFetch and the log sites
  - `src/ts/process/utility/runServerTools.ts`: 490-581
  - `src/ts/process/mcp/runServerClients.ts`: 40-56, 245-284
  - `src/ts/process/mcp/libraryTransport.ts` (grep: closed, redactHeaders, Authorization)
  - `src/ts/process/mcp/tests/gateBypassInventory.test.ts` (whole)
  - `src/ts/process/mcp/tests/mcpWriterInventory.test.ts` (whole)
  - `src/ts/process/utility/tests/runServerRestoreFixture.svelte.test.ts` (grep: vi.mock, DBState.db)
  - `src-tauri/src/net_policy.rs` (grep: allow_private, loopback)
  - grep of `kind: 'read-only'` sites
- Binding authority: Agents/mc/1268-s2b.md MC-8890..MC-8899 (whole). PLAN.md rev 4 was not reopened this round. Its section g, O3, I9 and the OAuth inputs are taken as round 1 verified them, and the plan's disposition table was checked against them.
- Enumerations:
  - OAuth write paths: 4 listed, COMPLETE against the plan's own writer list (`oauth-write`, `writeOAuthSlotValue`, `invalid_grant` via the same function, sign-out).
  - Not counted as OAuth writes: other writers of OAuth slots are `rename`, `user-edit`, the key-material reasons and the vault settle. These are existing paths; all go through `writeServerRecord` (guarded) except the vault settle (noted).

## Artifacts
This report file only: this report (written to session scratch, copied here as S2B-G1-r2.md). No repository writes, no git or index operations.
