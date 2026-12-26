STATUS: COMPLETE (stage 1, server only; no type check run, CI does it)

# #2824 stage 1: build report

## Summary
- The server module, three routes, the `mcpTokens: 1` cap, the readme paragraph, the tests and the fake provider are in place. Nothing calls the routes yet.
- `nodeMcpTokens.test.ts` passes 36/36 (exit 0). The guard run passes 243/243 in 10 files (exit 0).
- 27 mutants in scratch copies, all killed; the unmutated baseline in the same run passes 36/36.
- No amendment requested. No git write. All tests used 127.0.0.1, synthetic names and synthetic tokens.

## Checklist
1. **File and entries.** `save/__mcp-tokens.json` is `{"v":1,"entries":[...]}`, mode 0600, written as temp, fsync, rename, directory sync. An entry matches only on all five of `id, url, clientId, tokenUrl, at`. A dead entry has `refresh: ''` and `dead` = SHA-256 of the refused saved token. The parsed object is edited in place, so unknown top-level and entry members are kept. Bad JSON, another `v` or a wrong shape latches `unreadable` and the file is left alone. A read error is not latched: that call answers 500 `mcp-oauth-io` and the next one reads again.
2. **Routes.** `token` uses `checkAuth`; `sync` and `forget` use `checkViewerKey`. All three have `no-store`, `authenticatedRouteLimiter`, authorisation before the body parser, and limits of 128 KiB, 2 MiB (64 items) and 4 KiB. `refresh` is in the answer only when `callerRole(req) === 'other'`, so it is left out for the runner and for an unreadable binding.
3. **Queue.** `token` and `forget` run on one queue per id. There is no counter and no `mcp-oauth-changed`.
4. **Refresh request.** `requestChecked` with `PROXY_ROUTE_POLICY`, `MAX_PROXY_REDIRECTS` and `sameOriginOnly: true`. Form: `grant_type`, `refresh_token`, `client_id`, `client_secret` only when non-empty, `resource` = `url` only when non-empty (as `refreshForm`). One 30 s limit covers both attempts; the answer is capped at 64 KiB; a compressed answer is a failed attempt; no `${NAME}` substitution; headers are fixed by the server.
5. **Durability.** The file is renamed before the answer resolves. A failed write keeps the token in memory, still answers 200, and every later `token`, `sync` or `forget` writes again. The route passes no abort signal, so a caller that leaves does not stop the renewal.
6. **No leaks.** Log lines are fixed text plus a status number or an error code. Error answers are fixed strings. A body-parser refusal is answered by a route-level handler and never reaches the server's final handler, which logs `error.message` (that message can quote the body).
7. **`sync`, sweep, repair.** An empty `refresh` gets the live token when all five fields match; a dead entry never does. The sweep (only with `sweep: true`) drops unnamed entries whose `t` is older than 24 h, with their cached tokens. A `forget` with `signIn: true` on an unreadable file renames it to `__mcp-tokens.json.unreadable` (one kept) and writes a fresh file.
8. **Tests and mutants.** S1 to S17 as amended, plus rows for unknown members and temps, a failed `forget` write and request validation. Mutant table below.

## Files changed (worktree `C:\Projects\RisuTanium\.claude\worktrees\runneroauth`)
- `server\node\mcpTokens.cjs` (new)
- `server\node\server.cjs`: one `require`, the create/`load()`/body-refusal block and three routes after `/proxy-library`, and `mcpTokens: 1` in `/api/caps` (additive)
- `server\node\readme.md`: "MCP server route" section only. The "Known limitation" sentence is replaced by one new paragraph.
- `src\ts\storage\tests\nodeMcpTokens.test.ts` (new)
- `src\ts\storage\tests\oauthFakeProvider.ts` (new)

Pre-existing untracked `Agents\mc\runneroauth.md` and `Agents\stages\2824\` are untouched. Existing files keep CRLF; the new files are CRLF too.

## Verification
All vitest runs went through `node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`.

| Run | Files | Exit | Count |
|---|---|---|---|
| New tests, final tree | `nodeMcpTokens.test.ts` | 0 | 36 passed |
| Guards | `nodeMcpTokens`, `nodeCaps`, `nodeRunnerBackstop`, `nodeRunnerToolKeys`, `nodeRoutesUnchanged`, `nodeLibraryProxy`, `nodeLibrarySender`, `nodeOAuthRoundTrip`, `nodeBodyBeforeAuth`, `nodeAuthFailClosed` (all `src/ts/storage/tests/*.test.ts`) | 0 | 243 passed, 10 files |

## Mutants
Method: `...\risu-b715\runneroauth\mutants.mjs` makes, per mutant, a copy of `server/node` with the edit and a copy of the test file pointing at that module and that `server.cjs`. All copies run in one vitest run, and each file is reported separately. Result log: `...\risu-b715\runneroauth\mutants.log`. S ids name the failing test.

| Mutant | Result | Killed by |
|---|---|---|
| (baseline, no mutation) | 36/36 pass | |
| no per-id queue | killed, 8 fail | S1, S5, S6, S10 |
| answer before the file is written | killed, 21 fail | S2 and others |
| abort the renewal when the caller closes | killed | S3 |
| match entries by id only | killed, 8 fail | S4 |
| `forget` does not wait for the queue (replaces the dropped counter mutant) | killed | S5 |
| ignore `keepAt` | killed | S6 |
| do not try the saved token after the stored one | killed | S7 |
| treat every provider error as dead | killed, 5 fail | S8 |
| lose the used token when none is returned | killed | S9 |
| ignore `stale` | killed | S9 |
| no expiry margin | killed | S1 |
| read error taken as unreadable | killed | S10 |
| `token` overwrites an unreadable file | killed | S10 |
| unreadable file deleted instead of renamed aside | killed | S10 |
| forget the new token when the write fails | killed | S11 |
| no retry of a failed write | killed | S11 |
| `sameOriginOnly: false` | killed | S12 |
| drop `resource` | killed | S17 |
| sweep without the age rule | killed | S14 |
| `sync` gives nothing for an empty `refresh` | killed | S14 |
| give `refresh` to the runner | killed | S15 |
| give `refresh` when the binding is unreadable | killed | S15 |
| allow the runner on `sync` | killed | S15 |
| allow the runner on `forget` | killed | S15 |
| body read before authorisation | killed | S15 |
| log the error message instead of its code | killed | S8, S16 |
| parser errors reach the logging handler | killed | S15, S16 |

Earlier mutant attempts that do not count:
- The first scratch copy lacked `patches/` and `util/`, so vitest never started ("KILLED ... no report" lines).
- The first combined run rewrote only the header comment's module path, so module rows ran unmutated (false "SURVIVED" lines).
- Both faults were fixed and the script now rejects them; the table is from the last run only.

## Choices the plan did not settle (for Gate 2)
- String limits: `url` 2048, `clientId` 1024, everything else, `tokenUrl` included, 8192.
- A body over a route's limit answers 413 with code `mcp-oauth-bad-request`.
- `forget` whose write fails answers 500 `mcp-oauth-io`; memory has already dropped the entries and a later call writes.
- `forget` without `signIn` on an unreadable file answers 409 `mcp-oauth-unreadable`.
- `unreadable` stays latched until a sign-in replaces the file or the server restarts.

## Left out, assumed
- Not run: `pnpm check`, a build, the full suite (per the brief). The two new TypeScript files are not type-checked.
- The readme paragraph speaks of pages and scheduled runs renewing through the server; that is true only once stages 2 and 3 land in the same PR.
- The readme run sentence (a run goes on without a server "that needs a sign-in") is left for stage 3.
- Real provider behaviour is not verified.

## Incidents
- One of my background mutant runs hit the default 10 minute limit and was stopped by the harness.
- I stopped my own slow mutant run (PIDs 7944 and 14460) before replacing it. No other session's process was touched.
- The scratch `node_modules` junction was removed as a link only; the worktree's `node_modules` is intact.
