# #1268 (T5) STAGE_S3H_HANDOFF: HTTP run path (library transport, entry epoch, run-owned clients, listing, RD)

## Completed
- PR from `claude/1268-s3h` (`Refs #1268`), stage S3h of Agents/stages/1268/PLAN.md rev 4 (sections b invalidation wiring, d, g's `oauth:'off'`), under the stage plan accepted at the stage Gate 1 (round 2 [EDITORIAL]).
- Rust RD: `NetPolicy.same_origin_redirects` (`#[serde(default)]`, so `{allowPrivate}` still parses); `build_client`'s redirect policy refuses every hop that changes scheme, host or port with `NATIVE_REDIRECT_REFUSED (cross-origin): <host>` (src-tauri/src/{net_policy,streamed_fetch}.rs).
- JS native plumbing: `NativeInternal` gains `sameOriginRedirects` and `redactHeaders`; `addFetchLog` masks the named header values; only `libraryNativeFetch` (network/untrustedFetch.ts) sets them, from its third parameter, never from `arg`; `NativeDestinationError{kind: 'redirect-refused' | 'blocked-private', host}`.
- Pure modules: `process/mcp/workspaceServerUrl.ts` (`wsmcp:<http|stdio>/<entryId>/<defHash>`), `process/mcp/serverToolText.ts` (Q5 caps), `network/mcpServerNetworkConsent.ts` (`consent/mcp-server-network.json` v1, keep-unreadable; writer has no UI caller before S5). `baseCapability` treats `wsmcp:stdio/` as `stdio-call`; `auditServer`/`describeServer` name `wsmcp:` servers; `getModuleMcpEntries` drops `wsmcp:` URLs.
- mcplib: two constructor options only, `send` and `oauth: 'helper' | 'off'` (private field `oauthMode`), both defaulting to today's behaviour; all 7 `untrustedNativeFetch` sites go through one private helper (T63 shows module clients send byte-identical requests).
- Transport O1 `process/mcp/libraryTransport.ts`: single egress of a library client; origin pin (URL checked = URL sent, no userinfo); attaches slot headers itself; sets `sameOriginRedirects` on every request and `redactHeaders` for secret-carrying servers; terminal close aborting in-flight requests; refuses outside Tauri (AR7).
- O2 and run clients `process/mcp/runServerClients.ts`: per-entry and per-entry-per-workspace epochs (SA5 scoped disable), `ServerStamp` taken with the ref resolution and compared before `build()` and at settle (Gate 1 S1), `live` set from construction; Stop, budget expiry, run end and invalidation close.
- Listing `process/utility/runServerTools.ts` (`listWorkspaceServerTools`): loop state created before the listing, `endRunServerClients` in the run's `finally` (Utility and Hybrid through the shared `runSend`, AR8); HTTP in parallel under a 20 s budget; caps and collision skips in ref order; notices in `utilityConversation.serverNotices` (rendered by S5, AR4); an entry invalidated after its listing settled offers no tools (Gate 1 N2); a Stop reports no false `serverChanged` (Gate 2 S1).
- `createMCPClient` refuses every `wsmcp:` URL (AR6; S3s replaces the stdio half); the `wsmcp:http/` dispatch only gets an existing run client. `advertisedFor` gains `servers?` (with a workspace only). Invalidation calls in model edit/remove (`mcpServerModel.svelte.ts`) and workspace disable (`workspaceConfig.ts`).
- en.ts `language.utility.servers` (17 keys) plus 7 locales (translator; Korean by the session, reviewed by the orchestrator; the maintainer reviews afterwards).

## Stage amendments (answers)
- SA1 met: native cancel drops the reqwest future on desktop and Android (`cancel_streamed_fetch`); pending SSE waits are raced against close outside `MCPClient`; the transport discards late responses. A request already on the wire may complete at the server (I4 limit).
- SA2 met: 10 `NetPolicy` literals updated (net_policy.rs 9, streamed_fetch.rs 1); T56 passes.
- SA5 met: disable invalidation is scoped to runs bound to that workspace (`wsEpochs`; T54b).
- SA6 met: reqwest 0.12.28 is the app's resolved version (src-tauri/Cargo.lock; 0.13.5 only for tauri and the updater); redirect.rs:239-251 strips only Authorization, Cookie, Proxy-Authorization and WWW-Authenticate cross-host, :349-353 re-sends reusable bodies on 307/308; the custom policy error is the enforcement point (T52 note).
- Stage-plan amendment requests accepted at Gate 1: AR1 (T27c to S3s), AR2 (`ok` and `changed` refs listed with the current defHash, per MC-7993), AR4, AR5 (T23 here), AR6, AR7, AR8. AR3 withdrawn (gateBypassInventory.test.ts exists; T33 scans live there).

## Test results
- New rows (stage plan revision 2): T56 (Rust), T30, T57, T57-CG, T33a-c, T-RD, T12, T23, T24, T24b, T24c, T25, T26, T39, T39a, T41, T48, T61, T62, T63, T64a-e, T64d0, T64dw, T64dx, T64dz, T65, T54, T54b, T10 (S3h part), T10m, T11, T13h, T27, T31, T32, T58. T24b/T25 use a real full `.rtb` restore fixture (MC-329).
- Reproducers on b9f3da867 (source swapped to base, tests unchanged, restored byte-identically): T11 (2 failures), T12 (1), T23 auditServer (1) and describeServer (4), T30 (2: a short slot header value logged) fail on the intended defect and pass after. The other rows are new-module guards or compatibility guards (T63, T33a, T57-CG pass before and after).
- Mutants: every mutant the stage plan maps to S3h rows was killed across the coder, test-warrior and Gate 2 runs (M9, M10, M11, M20, M22, M23, M24, M31, M39, M47, M48, M49, M50, M53, M56, M58, M59, M60, M62, M63, M-H1..M-H19); Gate 2 E7 (`runStopped` settle check to `run.ended`) is equivalent (defence in depth).
- Rust: `cargo test --lib` 782 passed, 0 failed (src-tauri, local Cargo.lock: reqwest 0.12.28).
- Repo-wide source-scan set (175 readFileSync scanners, areaParts, StudioPresetAdvancedForm provider, localeParity, four fieldRegistry files): 181 files, 6060 passed, 3 skipped. svelte-check: 0 errors.
- Targeted run (process/utility, process/mcp, network, globalApi, plugins/apiV3, lang, drive/tests/rtb, connections): all pass. A whole-folder run of src/ts/process/tests shows 10 failures (hook timeouts at 10 s, plus three tests that fail only in the folder run); the same 10 fail identically on origin/main 2177171f5 without this change, and every one passes when run alone (pre-existing folder-run flakiness, not this PR).

## Gate record
- Stage Gate 1: round 1 [REJECT] (S1 epoch window between the record and slot read and client construction; E1-E7); round 2 [EDITORIAL] (N1 direct T64d0 row, N2 fix taken, N3 notice), folded into the implementation.
- Gate 2: round 1 [REJECT] (S1 false `serverChanged` after a Stop; E1-E7); remediation S1, E1, E2, E5; fresh Sonnet re-check [ACCEPT] (MC-3767: the fix does not touch the contract).

## Known limits and leftovers
- E3 (carry to S4): the `wsmcp:` call path ignores `approvedSnapshot`; no live gap today (slot approvals exist only for `internal:workspace`); S4 must add the compare as the first synchronous step if it extends slot approval to workspace servers.
- E4: only `description` is stripped of control and bidi characters; strings inside `inputSchema` and results are capped only (PLAN d, MC-7999).
- E6: a restored record's header-slot name is checked against the token pattern but not the refused names (`Host`, `Cookie`, ...); the slot still goes only to the record's own origin. Candidate for S5 or S2b (reader in mcpServerRecord.ts).
- Workspace deletion during a run does not close run clients before the run ends; S4's definition recheck refuses the calls. Recommended: treat deletion as disable per ref in S5 or a follow-up.
- Notices have no rendering surface until S5; nothing calls the LAN consent writer before S5 (per-server half of D3 moves to S5).
- Listeners of abandoned SSE waits stay until page unload (bounded per closed client).
- `getToolList` paging (E7 of stage Gate 1) is a Risks line.
- T51 holds: no non-test writer of records, refs or OAuth fields was added.
- No new maintainer decisions, so no MC entries (block MC-8510..8519 unused).

## Device rows owed (synthetic data; Note 9 and the PC sandbox profile; none run in this session)
- Seed: no UI writes a record before S5; a scratch harness outside the repository builds a full `.rtb` with a writer-shaped record, a slot and a workspace ref through the real writers and export (S2a precedent). If the app refuses the file, the rows move to S5.
- D2: `http://127.0.0.1` synthetic server on the phone if one can run there; record the cleartext result over the Rust path; otherwise PC loopback only.
- D3: LAN server on a private IP literal: `needsLan`, then the global toggle lists it (the per-server toggle half moves to S5).
- D9: a secret-carrying server (header slot) answering 302/307 to another host: `redirectRefused`, the second host logs no connection and no header; a secret-less server shows the same; a same-origin redirect lists tools; Stop during listing on the Note 9: the server sees its socket close (SA1 Android observation).

## Next stage
S3s (stdio owner kind: `admitWorkspaceStdio`, spawnHash, admission-first `ensureMCP`, admitted-spec spawn, epoch kill, restore clear; replaces the stdio half of the `createMCPClient` refusal; T27c moves there per AR1), its own session, worktree and PR, started only after the maintainer is asked. Read PLAN.md section e, this file and the repository.
