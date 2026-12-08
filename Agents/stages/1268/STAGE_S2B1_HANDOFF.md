# #1268 (T5) STAGE_S2B1_HANDOFF: OAuth token owner, refresh, sign-out, transport bearer, OAuth egress, writer

## Completed
- Stage PR from `claude/1268-s2b-oauth` (`Refs #1268`), base origin/main 28f457ed2. S2b-1 of PLAN-S2B.md (rev 2) with the Gate 1 round 2 notes N-E1..N-E3. No locale keys, no UI, no caller of `completeSignIn` yet (S2b-2).
- Maintainer rulings this stage (Agents/mc/1268-s2b1.md): MC-9240 (this PR is S2b-1 only), MC-9241 (secret only as client_secret_post; S2b-2 refuses Basic clients).

## Architectural decisions
- Writer (`mcpServerModel.svelte.ts`): validating `oauth-write` (refusal `oauth`), two fresh OAuth app slots, values written after the commit, no `rev`, no invalidation; `oauthWriteRefusal` and `writeOAuthSlotValue` (the only post-sign-in value writer); sign-out clears the detached slots and always invalidates; N-E1 refuses a carrier id held by a stored connection. `validateServerDefinition` refuses the reserved slot names (`slot-name`).
- Egress (`libraryTransport.ts` `createOAuthEgress`): fetch logging off (`untrustedFetch.ts` `log:false`), `Authorization` redacted, same-origin redirects, no slot headers or bearer, 64 KiB cap, 30 s timeout, private network only with the entry's consent.
- Transport bearer: `TransportSpec.bearer` with `current`/`renew`/`markProven`, one resend after a 401 only for a different token, `secret-unavailable` mapped to the existing notice.
- Owner (`mcpOAuthStore.ts`): in-memory token per entry, single-flight refresh to the stored `tokenUrl` only, `liveCheck` (I9) at build, `current`, `renew` and refresh start, N-E2 refusal before the POST, settle rechecks gen, epoch and `oauthWriteRefusal`; `invalid_grant` clears only the refresh slot (MC-8896); `completeSignIn` and `signOutServer`.
- Refresh client authentication: `none` without a stored secret, else `client_secret_post` (MC-9241).
- Run path: `prepareHttpRef` binds the bearer to the stored `http.url` string (Gate 2 ruling: I9 holds; for writer-produced records it equals the admitted URL).

## Changed files
See the PR diff (21 source and test files under src/ts, plus this file and Agents/mc/1268-s2b1.md).

## Gate record
- Gate 1: PLAN-S2B.md rev 2, accepted at round 2 [EDITORIAL] (plan PR #1502).
- Implementation: three bounded Sonnet coder dispatches (writer; egress, wire helpers and bearer; owner, run path and inventories).
- Gate 2 round 1 opus-reviewer [REJECT] (F1: the secret-unavailable notice was untested; F2-F5 editorial), remediation, fresh opus-reviewer Gate 2 round 2 [APPROVE] (S2B1-G2-r1.md, S2B1-G2-r2.md).

## Accepted limitations
- F6: two concurrent sends that both get a 401 on one unproven refreshed token may cost one extra refresh each; bounded, never a loop.
- F7: a restore that opens during the egress's consent lookup still lets that refresh POST go out; the settle discards the result (same window as a restore during the POST).
- N1 (Gate 2 round 2): the egress's Basic client-auth option has no caller under MC-9241; kept as part of the egress contract, unused.
- Equivalent mutants: MO20b (top-of-send closed check), MO4 epoch-only, run-path admission URL.

## Unresolved and owed
- S2b-2 inputs: MC-9241 (refuse `client_secret_basic` and a secret with no named method as `unsupported-client`; the exchange uses client_secret_post); N-E4 wording; DX1 gains `mcpOAuthSignIn.ts` by one list entry; L1b part (b).
- Device rows: none for S2b-1 (no UI, no native change). D10 (Note 9) must pass before S2b-2 coding; D8a, D9b, D8b as in PLAN-S2B.md.

## Next stage
S2b-2 (interactive sign-in, pasted address, notices, 12 en.ts keys plus 7 locales): its own session, worktree and PR, started only after the maintainer is asked and after D10 passes. Critical contracts security-boundary and persisted-read-write-gc; Gate 2 by opus-reviewer. The brief pastes PLAN-S2B.md's S2b-2 sections, the round-2 notes and MC-9241. It needs a new MC block from lane A (this session used 9240..9241 of 9240..9249).
