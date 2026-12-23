STATUS: DONE (all six survivor groups closed; each new row fails with its mutant in scratch2 and passes on the real code)

# nodem2-impl-2: test gaps from the mutant run

Only the five granted test files were edited; no production file touched (`git status` shows no production change from this task; the locale files shown there were changed by the translator).

## Added or strengthened rows
1. K16b, `runServerToolsNode.svelte.test.ts`: the OAuth-bound row is renamed ("...reads no refresh token or client secret from the vault, builds no OAuth egress...") and now also asserts zero reads through `keyAccess.connectionKey` (a counting wrapper of the real function, so the bearer source's own reads show) and zero `createOAuthEgress` calls (counting wrapper over the real function).
2. K19m, `McpServerNodePage.svelte.test.ts`: the LAN consent mock now answers false (the prompt branch is reachable); the sign-in row asserts no toggle read, no consent read, no grant, no revoke, no confirm, and the app-only notice. Other rows were unaffected.
3. K5b/K5c, `nodeLibraryFetch.test.ts`: header value `a%41b` and address `?q=a%26b` arrive decoded back to the same strings and the headers equal `encodeURIComponent(...)` exactly.
4. K9g: a GET whose body errors mid-stream frees its slot once the read rejects.
5. K9i: an already-aborted signal with a fetch that ignores the signal and answers keeps no slot.
6. K19q: with `nodeCaps` rejecting, a private-address workspace row shows the `needsLan` label.
Also added: K2b (the mark, not the status, decides: marked 403 with another code is a plain Error; `PROXY_DESTINATION_BLOCKED` at 502 is blocked-private) and, in `nodeLibrarySender.test.ts`, `fake.hits.length > 0` in the "upstream never sees the page auth" row (it was vacuous when nothing was sent).

## Mutants (scratch copy `C:\Users\yor42\AppData\Local\Temp\nodem2\scratch2`, worktree untouched; driver `mut4.py`, output `mut4-out.txt`)
| id | mutation | result | failing row |
|---|---|---|---|
| K16b | OAuth-bound skip removed and bearer built on Node | KILLED 1/16 | the renamed OAuth-bound row |
| K19m | `!nodePage` guard dropped before the LAN question in sign-in | KILLED 1/12 | "sign-in on a private-address server asks no LAN question..." |
| K5b | `risu-header` sent unencoded | KILLED 1/50 | "a percent sequence in a header value and in the address arrives unchanged" |
| K5c | `risu-url` sent unencoded | KILLED 1/50 | same row |
| K9g | release on body read error dropped | KILLED 1/50 | "a body that errors mid-stream frees its slot..." |
| K9i | already-aborted pre-check removed | KILLED 1/50 | "an already aborted signal keeps no slot..." |
| K19q | caps failure read as allowed | KILLED 1/12 | "a failed caps read leaves a private-address row needing LAN" |
| K2b | `status === 403` replaces the mark | KILLED 1/50 | "the mark, not the status, decides..." |
All mutated scratch files were restored; `cmp` against the worktree is identical for the four production files touched.

## Verification (worktree)
- The five files plus the earlier consumer suites (44 files, `nodeLibraryProxy`, `localeParity`): 49 files, 853 tests, all passed (`final-run-2.txt`). `localeParity` now passes because the translator's locale edits are in the worktree.
- `pnpm check` (8 GB heap): exit 0, `0 ERRORS 9 WARNINGS` (`check-2.txt`).
No production change needed; no amendment requests.
