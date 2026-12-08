# #1268 (T5) STAGE_S2B2_HANDOFF: interactive sign-in, pasted address, notices

## Completed
- Stage PR from `claude/1268-s2b2` (`Refs #1268`), base origin/main a3ab3a1af. S2b-2 of PLAN-S2B.md (rev 2) with the Gate 1 round 2 notes, MC-9241 and MC-9360. No caller of `signInServer` yet: S5 adds the button.
- Maintainer ruling this stage (Agents/mc/1268-s2b2.md): MC-9360 (REDIRECT = `http://127.0.0.1:53682/risutanium-oauth`, the address D10 passed with on Note 9).

## Architectural decisions
- Pure helpers (`mcpOAuthFlow.ts`): `REDIRECT`, `parseWwwAuthenticate`, `validateResourceMetadata`, `asMetadataUrl`/`originMetadataUrl`, `validateAsMetadata`, `pkceChallenge`/`pkcePair`/`newState`, `registrationBody`/`parseRegistration` (MC-9241: no secret, or a secret with `client_secret_post`; anything else `unsupported-client`), `authorizationUrl` (sets, never appends), `parsePastedAddress`.
- Flow (`mcpOAuthSignIn.ts`, new): `signInServer(entryId, ui = defaultUi, seams = {})` per plan steps 1-9; every request through `createOAuthEgress`; one confirmation naming every non-server host, metadata hosts included (MC-8891, MC-8899), or the clear-text confirmation for an http server (MC-8894); client reuse only on the same URL and `tokenUrl` and not after a cancelled paste (`forceRegister`, in memory); exchange recheck then `completeSignIn`; secret only as a form field.
- Notices: group `language.utility.servers.signIn`, 13 keys (the plan's 12 plus `appOnly`, because `servers.appOnly` speaks of "this reply"); an endpoint refusal with no parseable host shows `failed`.

## Gate record
- Gate 1: PLAN-S2B.md rev 2 (plan PR #1502), carried unchanged; MC-9360 settles the plan's port placeholder.
- Implementation: Sonnet coder part A (pure helpers), part B (flow, en.ts, inventories, L1b part b), translator (7 locales).
- Gate 2 round 1 opus-reviewer [REJECT] (F1: metadata hosts in the confirmation untested; F2, F4, F7 editorial), remediation (tests, empty-host mapping, two en strings, retranslation), fresh opus-reviewer Gate 2 round 2 [APPROVE] (26 hand mutants killed; 89 files, 2030 tests; svelte-check 0 errors).

## Accepted limitations
- F3 (copy, for S5): a LAN http server without consent gets `endpointRefused` naming its own host; S5 owns the LAN consent prompt before sign-in.
- F5: the flow's egress `allowed` origin is the request's own origin; every URL is validated before the call, so the egress rule adds no second line here.
- F6: `parseWwwAuthenticate` may read parameters of a later challenge in the same header; every URL still passes `metadataUrlAllowed`.
- F8: the S6 rows (no helper host, no helper consent) are compatibility guards, not reproducers.
- An unreadable record's `failed` notice shows an empty server name.
- N-E4: after a first sign-in, a running reply keeps its bearer-less transport until the next reply.
- O-8: no notice for `restoring` and `busy`; `failed` for `read-only`.

## Unresolved and owed
- Device rows owed to lane A (not run here): D8a, D9b, D8b (the PC half includes an http loopback synthetic server with same-origin PRM and AS reaching the clear-text confirmation; the Note 9 half needs S5's button).
- `src/styles/tests/packBase.svelte.test.ts` cannot load `@tailwindcss/oxide` through the shared node_modules junction locally (not hoisted); unrelated to this diff, CI installs fresh.

## Next stage
S5 (server page UI: sign-in and sign-out buttons calling `signInServer` and `signOutServer`, LAN consent before sign-in, O-4 and F3 copy). Its own session, worktree and PR, started only after the maintainer is asked.
