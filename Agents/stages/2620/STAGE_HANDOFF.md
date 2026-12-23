# #2620 Node HTTP MCP stage M2: page sender and library UI on Node pages (stage handoff)

Date: 2026-12-23. Branch `claude/nodem2`, base `origin/main` 3b2136957, then `origin/main` merged in before the PR. Builds #2460 (MC-14768). Design: `Agents/stages/2457/DESIGN.md` r7, section 4 "M2". Dark until S4b #2455: the listing runs only in Utility/Hybrid runs (MC-14217), and the library UI sits behind the same gate.

## What landed

- **Sender** `nodeLibraryFetch` in `src/ts/network/untrustedFetch.ts`, reached from `libraryNativeFetch` on a non-Tauri Node page with `nodeCaps().libraryProxy === 1`.
  - The fragment is dropped first (Gate 1 I2). Then the `${NAME}` tripwire (`inRequest`) runs on the headers and query before any count, log, auth read or fetch.
  - `risu-url` and `risu-header` are serialized synchronously right after the check (I6). The request goes to `POST|GET /proxy-library` with `redirect: 'error'` and the page's `risu-auth`.
  - Marked answers map as follows:
    - `PROXY_DESTINATION_BLOCKED` gives `blocked-private`.
    - `PROXY_REDIRECT_CROSS_ORIGIN` gives `redirect-refused`.
    - Every other mark gives a `network` error.
  - Unmarked answers are returned as they are.
  - Fetch-log parity with `fetchNative`, with redacted headers.
- **Legacy SSE bound:** at most 2 open GET streams per page. A third gives `network`, and POSTs are not counted. A slot is released on close, abort, an already-aborted signal and a body read error.
- **Transport gate** (`src/ts/process/mcp/libraryTransport.ts`): Tauri or `nodeLibraryAvailable()`. `createOAuthEgress` stays Tauri-only.
- **Listing** (`src/ts/process/utility/runServerTools.ts`): the route is `native`, `node` or `null` (`null` keeps `appOnly`). On the `node` route:
  - stdio is skipped silently (MC-14767).
  - LAN access follows `privateProxy`, and `blocked-private` gives `needsServerLan`.
  - An OAuth-bound record is skipped before any token read or send, with `signInAppOnly` (P3). On `node`, `auth-required` gives `keyRejected` for a record with its own header or bearer key (MC-15560) and `signInAppOnly` otherwise (I3).
  - The bearer is null.
- **OAuth-bound predicate** `oauthBoundShape` lives in `mcpServerRecord.ts` (N3) and is shared by the listing, `rowRunState` and `mcpOAuthStore` (I5).
- **Library UI on Node** (`McpServerLibrary`, `McpServerSheet`, `WorkspaceServers`, `McpServerEditor`, `mcpServerRows`):
  - stdio rows, starters, the kind choice and the LAN consent control are hidden. Records are untouched.
  - OAuth-bound rows show "Sign-in needed", and sign-in answers app-only with no LAN question.
  - A caps failure reads as not allowed.
- **Copy:** `servers.needsServerLan`, `servers.signInAppOnly`, `servers.keyRejected`, `servers.page.needsServerLan` and `servers.workspace.run.needsServerLan` (en + 7 locales via translator; localeParity passes).
- **Not built (R-4):** scheduled runs advertise no HTTP MCP tools; deferred to #2612. Slots keep refusing `${NAME}` (P2). No plugin-provider refusal (MC-14640).

## Decisions

- Maintainer rulings MC-15560 and MC-15561 are in `Agents/mc/nodem2.md` (block 15560..15569; 15562..15569 unused). They were asked after Gate 2, and the maintainer answered.
- Gate 1 improvements adopted by the session's arbitration (not product rulings): I1, I2, I3, I5 and I6.
- I4 was not adopted. A `PROXY_DESTINATION_BLOCKED` from an inward redirect after a public hop (DNS rebinding) still shows the `needsServerLan` hint. This is rare, and the request is refused either way.

## Gates and evidence (copies in this folder)

- Plan: `PLAN.md` (designer). Gate 1: `g1-r1.md` [EDITORIAL] (opus-reviewer), with E1-E5 applied in the build.
- Implementation: `impl-report.md` and `impl-report-2.md` (sonnet-coder). Translations: `tr-report.md`.
- Independent mutant run: `mutants.md` (opus-reviewer, scratch only).
  - 77 mutants: 65 killed, 5 argued equivalent, 7 test gaps.
  - The gaps (K16b, K19m, K5b, K5c, K9g, K9i, K19q) and the equivalent K2b were closed in `impl-report-2.md`. Each is killed in a scratch copy.
- Red before green: no RR applies, since today's Node `appOnly` is intended behaviour. The NR rows fail at base, 77 of 133 rows with the seam stub (`mutants.md`).
- Gate 2: `g2-r1.md` [EDITORIAL] (opus-reviewer, security boundary). It ruled on secret handling, key-slot reference refusal and scheduled-run advertising, and all three hold.
  - Its one editorial finding (the fixture row did not assert the absence of `risu-header` upstream) was applied by the session. The row passes.
- `pnpm check`: 0 errors. The target suites pass. Two `utilityConversation*NodeLoad` files timed out under `pnpm check` load and pass when run alone.

## Process notes

- The session runs from the main checkout, so the guard saw `worktree=none`, and the coder and translator needed exact instance grants. Both stopped on the refusal, were granted, then resumed. Grants were revoked after each hand-back.
- The worktree's `node_modules` junction was replaced by a real folder (`pnpm install --offline --frozen-lockfile` in the worktree) because main's install lags the svelte pin.
- `src/lib/Utility/tests/mcpServerRows.test.ts` has LF in the working copy and LF in the index. The committed bytes are unchanged in style.

## Gate 2 advisories folded in (maintainer choice, 2026-12-23)

The maintainer was asked with AskUserQuestion and chose to fold all four Gate 2 advisories into this PR (`impl-report-3.md`, translations `tr-report-2.md` and `tr-report-3.md`):
- N1 (MC-15560): on Node, a 401 from a server with its own key gives `keyRejected`; `signInAppOnly` only for servers without one. `keyRejected` reads "{server} didn't accept the key saved for it. Check the key in {server}'s settings. Its tools are unavailable in this reply." (maintainer wording).
- N2: a concurrency row (three parallel GET streams, exactly one refusal), which kills G21.
- N3: `oauthBoundShape` moved to `mcpServerRecord.ts`, which has no OAuth-store or reactive-state import (`mcpServerRows.test.ts` no longer mocks `stores.svelte`).
- N4 (MC-15561): Node rows at a private address while `privateProxy` is off show "Host must allow local addresses" (maintainer wording).
The post-Gate-2 head (records, editorial line, merge of origin/main, N1-N4) had independent re-checks: `g2-recheck.md`, `g2-recheck-2.md`, and `g2-recheck-3.md` for the final wording and record edits.

## Evidence on the merged tree

- Before N1-N4: the 48 suites importing the changed modules, localeParity among them, passed (762 tests), and `pnpm check` gave 0 errors.
- After N1-N4: see `impl-report-3.md`, `g2-recheck-2.md` and `g2-recheck-3.md`. The "Gates and evidence" results above are for the Gate 2 snapshot before the merge.

## Leftovers

- HTTP MCP for scheduled runs: #2612 (deferred, R-4).
- stdio on Node: MC-14767 (scope cut, later ticket).
- I4 hint wording, as above. Not adopted at Gate 1; there is no follow-up issue, since it is rare and the request is refused either way.
- ko `keyRejected` wording: `g2-recheck-3.md` B1 suggests a closer rendering; left for the maintainer, who edits ko directly (MC-058).
