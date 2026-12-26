# #2824 Gate 2 r1 remediation: DONE (uncommitted in the worktree, head a7ba161e7)

## Summary
- E1 to E5 are closed. No file outside the allowed list was written and no git write was made.
- Final run: exit 0, 10 files and 342 tests passed. 23 server and token mutants and 1 page mutant were all killed, and both baselines passed.
- `pnpm check`, a type check and a build were not run (the brief forbids `pnpm`). The changed test files have not been type checked.
- The E1 mechanism is built as written. It has two rare holes (see "Holes in the mechanism"). Neither was changed silently.

## Checklist
1. E1 as written: DONE, in `server/node/mcpTokens.cjs`.
   - `known` holds the hashes. `remember` caps it at 32 and drops the oldest; `isForeign` defines foreign.
   - `sync` gives a foreign token no change.
   - `renew` ignores the cache for a foreign token and tries it first. `invalid_grant` for it lists it and moves on. Any other failure writes nothing.
   - `known` is checked in `isStoredEntry`; a missing one is valid.
   - The list is written before the answer, and a file is written only when something changed.
   - Choice within the spec: `sync` lists a sent token only when it is not foreign. A foreign token sent to `sync` is never listed.
2. Tests for E1: DONE.
   - a and b: `nodeOAuthScheduled`, "a saved token that is newer than the server's", with real page code, the real server and the strict provider. a uses a one-second token so that no cached token is left.
   - c: `nodeMcpTokens` routes, "40 renewals by the runner", with a paired runner. The page load is a `sync` request, not the page code.
   - d and e: module rows in "known tokens". e covers a provider that is down and one that refuses the client.
   - f: routes, "a token handed out before a restart".
3. E4: DONE. gzip, deflate and br are decoded with `maxOutputLength` 64 KiB. The bytes received are limited to 64 KiB too. `identity` is still requested.
4. E2, E3, E5: DONE.
   - E2: readme, the first OAuth paragraph now speaks of sign-in only.
   - E3: comment in `connectAll` corrected. The PR body line is yours.
   - E5: the title is now "leaves no entry". The cached token cannot be observed after `forget`: an entry is created only by a renewal, which overwrites (success) or deletes (dead) the cached token first, and a failed one creates no entry.
5. Three tests for the surviving mutants: DONE. They are the `unmoved` check after the answer (`mcpOAuthNode`), a dead sign-in drops its cached token, and the sweep tells two sign-ins of one server apart.
6. Mutants: DONE, table below.

## Findings
| Finding | Status |
|---|---|
| E1 | ADDRESSED |
| E2 | ADDRESSED |
| E3 | ADDRESSED (comment only; no code change, as dispositioned) |
| E4 | ADDRESSED |
| E5 | ADDRESSED (true title) |
| Improvements (3 tests) | ADDRESSED; the `mcplib.ts` console line stays |

## Holes in the mechanism (not changed; for your decision)
Both need a page whose token is older than the server's and not listed. That means a backup or rollback from before the server had the entry, or a token pushed out by 32 newer ones.

H1. A provider with reuse detection:
1. Export a `.rtb` holding R1 before the server has an entry for this sign-in.
2. The sign-in moves on to R3 on the server.
3. Restore the `.rtb`. R1 is foreign, so `sync` leaves it.
4. The next use sends R1 to the provider first. A provider that revokes the whole grant on reuse would also end R3.

At a7ba161e7 the load copy replaced R1 before it was sent. Main sends R1 too. Rare.

H2. A provider that answers a used token with anything but `invalid_grant`:
1. Same start: the page holds a stale, unlisted R1.
2. Each use tries R1 first and gets, for example, `400 invalid_request`.
3. As written, "any other failure changes nothing", so R1 is never listed, the stored token is never tried and `sync` never corrects the page.
4. The sign-in stays unreachable until the person signs in again. Rare.

A possible correction for H2 is to try the stored token after any 4xx answer to the foreign one. It is not applied.

## Files changed (all under C:\Projects\RisuTanium\.claude\worktrees\runneroauth)
- `server/node/mcpTokens.cjs`: header comment, `known`/`remember`/`isForeign`, `store`, new `listTokens`, `readAnswer`, `renew`, `sync`.
- `server/node/readme.md`: one paragraph.
- `src/ts/process/utility/schedules/runServices.ts`: the one comment.
- `src/ts/storage/tests/nodeMcpTokens.test.ts`
- `src/ts/storage/tests/nodeOAuthScheduled.test.ts`
- `src/ts/storage/tests/oauthFakeProvider.ts`: an answer body may be a `Buffer`.
- `src/ts/process/mcp/library/tests/mcpOAuthNode.svelte.test.ts`
- Line endings are as before. The untracked `G2-DISPOSITIONS.md` and `g2-r1.md` were not touched.

Existing assertions I changed:
- S2: the stored entry now has `known`.
- S7 (first): the planted entry lists the saved token. In its second part the unlisted `REFRESH-saved` is now tried first.
- S8: the gzip row is renamed "broken compressed data" (still refused).
- S5: title.

## Commands
All vitest runs used `lightrun.mjs ... vitest.mjs run <files> --maxWorkers=2`.

| Run | Where | Exit | Result |
|---|---|---|---|
| First run: `nodeMcpTokens nodeOAuthScheduled mcpOAuthNode` | worktree | 1 | 109 passed, 1 failed (S2 shape, then updated) |
| Base: same files, new tests on a7ba161e7 code | `rem1/base` | 1 | 89 passed, 21 failed |
| Mutants: `node mutants.mjs` | `rem1/m` | script 0, vitest 1 | table below |
| Final: the 8 named filters | worktree | 0 | 10 files, 342 passed |

The final run started after the last source edit, a comment reflow in `mcpTokens.cjs`. The mutants ran on the text before that reflow. Logs are `final.log`, `base.log` and `mutants.log` in `rem1/`.

## Base failures (21, on a7ba161e7)
- a, b: `expected 'REFRESH-2' to be 'REFRESH-3'`, the load copy overwrote the newer saved token.
- c: fails only on the `known` assertion (`undefined`). Its behaviour part (the newest token at load, no used token sent) passes on the base, so that part is a guard.
- d (2 rows), e (2 rows): a foreign token got the stored or cached one (for e, `expected 200 not to be 200`).
- f: after the restart the foreign token was given `REFRESH-3` instead of nothing.
- Listing, handout and cap rows (6): no `known` on the base.
- E4: gzip, deflate and br decode rows.
- Malformed `known` (2 rows): accepted by the base.
- S2 and S7: changed expectations.

Guards that also pass on the base: no write when nothing changed, expansion over the limit refused, unknown encoding, sweep by whole sign-in, dead drops the cached token, `unmoved` after the answer.

## Mutants
Unmutated baseline in the scratch copy: 65/65 (server and end to end), 45/45 (page).

| Mutant | Result (failing tests) |
|---|---|
| Handed by `sync` not recorded | killed (3) |
| Handed by a cached answer not recorded | killed (1) |
| Handed by a renewal not recorded | killed (4) |
| Sent token not recorded (all three sites) | killed (18 server, 3 end to end) |
| Token sent to `sync` not recorded | killed (1) |
| Record a token only the runner's renewal produced | killed (2) |
| Use the cache for a foreign token | killed (5, including end to end b) |
| Stored token first for a foreign one | killed (7, including a and b) |
| `sync` answers a foreign token | killed (7, including a and b) |
| Foreign token recorded before it is tried | killed (2) |
| Refused foreign token not recorded | killed (1) |
| No cap | killed (1) |
| Cap drops the newest | killed (1) |
| `sync` always writes | killed (1) |
| `token` always writes | killed (1) |
| `sync` answers before the file is written | killed (6) |
| `token` answers a handout before the file is written | killed (2) |
| `known` not validated | killed (2) |
| A dead sign-in keeps its cached token | killed (1) |
| Sweep compares the id only | killed (1) |
| No decoding | killed (3) |
| No decoded limit | killed (3) |
| Unknown encoding read as plain | killed (1) |
| No `unmoved` check after the server answered | killed (1) |

E2 and E3 are text only and have no mutant.

## Left out and assumptions
- A raw deflate stream (no zlib header) and the `x-gzip` alias stay failed attempts. A browser accepts both, so main did. The disposition named gzip, deflate and br only.
- `known` longer than 32 in a file is accepted and cut at the next addition; only a non-array or a non-string member makes the file unreadable.
- A token handed out in an answer that never arrives stays listed. That is harmless.
- No real provider, browser or runner page was used.
- Both `node_modules` junctions in the scratch copies were removed as links. No process of mine is still running.
- Amendment requests: none.
