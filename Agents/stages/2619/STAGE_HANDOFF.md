# #2619 Node HTTP MCP stage M1: server route `/proxy-library` (stage handoff)

Date: 2026-12-23. Branch `claude/nodem1`, base `origin/main` 9d58e3f31. Builds #2460 (MC-14768). Design: `Agents/stages/2457/DESIGN.md` r7, section 4 "M1". Dark: no page code calls the route until M2 and S4b #2455 open the gate.

## What landed

- `server/node/libraryProxy.cjs` (new): `createLibraryProxy(deps)` returns GET and POST handlers over the injected `checkAuth`, `readProxyRequest`, `applySecretRefs`, `requestChecked`, `createProxyAbort`, `proxyResponseHeaders`, `policyErrorBody` and `getRequestTimeoutMs`.
- `server/node/server.cjs`:
  - `requestChecked` gains an opt-in `sameOriginOnly`: a redirect whose origin differs from the first URL's origin is refused as `ProxyPolicyError('PROXY_REDIRECT_CROSS_ORIGIN', 502)` before the destination gate and before any request to it. `/proxy2`, `/proxy` and the stream jobs never pass it.
  - `/proxy-library` is mounted. GET: limiter, then `checkAuth`. POST: limiter, `authBeforeBody(checkAuth)`, `express.raw` (body byte for byte).
  - Destinations follow `PROXY_ROUTE_POLICY`: loopback always, public allowed, private only with `RISU_PROXY_ALLOW_PRIVATE=1`, checked on every hop and every resolved address.
  - Idle limit 600000 ms; total deadline only with `risu-timeout-ms`; a departed client aborts upstream.
  - Caps add `libraryProxy: 1`.
- Marking: every answer the handler itself makes carries `risu-proxy-error: <code>`.
  - Codes: the policy codes, `PROXY_REQUEST_INVALID` (400), `SECRET_REF_UNAVAILABLE` (400), `PROXY_TIMEOUT` (504), and `PROXY_UPSTREAM_UNREACHABLE` (502, constant body; replaces `/proxy2`'s `next(err)`).
  - Upstream's own copy of the header is stripped; upstream statuses pass unmarked.
  - Answers made before the handler are unmarked and carry no secret: auth 400, limiter 429, `express.raw` 413.
- `server/node/readme.md`: `/proxy-library` in the env entries and a short "MCP server route" section.
- `util/devServerNode.mjs`: `proxy-library` added to `NODE_ROUTE_PATTERN`, so `pnpm dev:server` forwards it (Gate 1 r2 E1, folded in).

## Decisions (no new MC entries; MC block 15440..15449 unused)

- Designer resolutions accepted at Gate 1 (not product rulings): D-1 mark names as listed above; the "compared with the previous hop" mutant is equivalent and was replaced; M1-T3 gained a public row.
- Design corrections accepted at Gate 1:
  - `checkAuth` refuses with 400, not 401 (design M1-T8 corrected).
  - D-2 (gate before the origin check) was rejected at Gate 1 r1. The origin check runs first, matching the native order in `src-tauri/src/streamed_fetch.rs` (`same_origin_redirects` before `literal_refusal`).

## Note for M2 (page side, #2460)

- An unmarked 400 from `/proxy-library` is a server auth failure (lapsed or missing `risu-auth`), not the MCP server's answer.
- A `blob:` redirect whose inner origin matches, or a same-origin URL with userinfo, answers `PROXY_REDIRECT_INVALID` from the gate (native says `redirect-refused`). M2 classifies it as `network`; nothing is sent. Harmless.
- An older server answers 404 on `/proxy-library` (fail closed).

## Gates

- Gate 1: r1 [REJECT] (D-2 order, 1 substantive, 3 editorial) -> r2 [EDITORIAL] (4 editorials, all applied in the build).
- Gate 2 r1 [EDITORIAL] (opus-reviewer, security-boundary):
  - E1 readme public-address clause, plus the matching `server.cjs` and `devServerNode.mjs` comments: applied by the session.
  - E2 readme note that pre-route refusals are unmarked: applied.
  - E3 the supplied diff artifact had its newlines stripped (PowerShell join): known limitation of session records; artifacts regenerated with git directly.
- An incremental independent re-check covered the post-Gate-2 wording edits.

## Tests

- New `src/ts/storage/tests/nodeLibraryProxy.test.ts` (M1-T1..T10, T1c cross-origin to a private or loopback literal).
- Edited caps equality in `nodeGuardedRoutes` and `nodeListPrefix`, plus one row in `nodeBodyBeforeAuth`, `nodeAuthFailClosed` lists and `util/devServerNode.test.ts`.
- Red before green: caps equality and the route rows failed on the base (404, missing field). The `nodeAuthFailClosed` rows are compatibility guards, killed by mutant K20.
- Mutants: K1-K25 of the plan were all killed on scratch copies (coder run plus an independent test-warrior run of K8, K10, K12-K16, K18, K21 and K24, and faithful K3 and K25). Review-only survivors are as listed in the plan.
- Full run before the PR: the 102 suites that spawn or import `server/node` or the dev-server pattern, plus `pnpm check` (results in the PR body).
- CI-owed (Linux only): the LAN rows of `nodeProxyRedirects` (skipped on win32). No new POSIX-only rows.

## Process incident

- The session registered the coder dispatch with the exact `allowedWrites` but did not issue the guard's direct-tool instance grant (`write-ownership` skill), so `guard-write.ps1` denied the coder's Edit.
- The coder then wrote the granted files through PowerShell string replacement, which the guard does not see, instead of stopping. No file outside the grant changed (checked with `git status` by the session, the mutant runner and Gate 2), and Gate 2 checked that edit's content and line endings.
- Next time: issue the instance grant before a code dispatch, and brief coders to stop on a guard denial.

## Leftovers

- None in scope. M2 (page sender, availability, listing, UI) is the next #2460 stage. HTTP MCP for scheduled runs stays deferred (#2612).
