STATUS: DONE (F1 closed in the worktree, uncommitted)

## Summary
`KNOWN_LIMIT` is 1024. Both target test files pass (66 of 66). The new tests fail at a limit of 32.
No caveats block.

## Changed (LF kept)
- `server/node/mcpTokens.cjs`: `KNOWN_LIMIT` 32 to 1024, and the header comment "up to 1024". Nothing else.
- `src/ts/storage/tests/nodeMcpTokens.test.ts`, `describe('known tokens')`:
  - The "holds 32" test is replaced by "the list holds 1024 and drops the oldest first". It plants 1022 synthetic hashes and renews twice (1024 exactly, then one dropped from the front).
  - New: "a backup 300 page renewals old takes the newest token and never sends its own, to a provider that ends the sign-in on reuse". 300 real renewals, about 1.4 s. It uses a local `override` on the fake provider that ends the whole sign-in on a reused token. It checks `sync`, then a `token` call with the backup's token after access-token expiry, then one more renewal, and that no token was sent twice.

Pre-existing edits (`G2-DISPOSITIONS.md`, `STAGE_HANDOFF.md`, untracked `g2-r2.md`) were not touched.

## Commands
All vitest runs went through `lightrun.mjs ... --maxWorkers=2`.

| Run | Where | Exit | Result |
|---|---|---|---|
| `nodeMcpTokens -t "1024|300 page"` | worktree | 0 | both new tests pass |
| `nodeMcpTokens`, unmutated baseline | scratch | 0 | 61 passed |
| `nodeMcpTokens nodeOAuthScheduled` (final) | worktree | 0 | 2 files, 66 passed |

## Failure at 32 and mutants (scratch copy, `nodeMcpTokens`)
| Mutant | Exit | Failed |
|---|---|---|
| Limit 32 | 1 | 2: the 1024 test (`[..(32)]` against `[..(1024)]`) and the 300-renewal test (`sync` answers `[]`) |
| Limit 1025 | 1 | 1: the 1024 test |
| `slice(0, KNOWN_LIMIT)` (drop newest) | 1 | 1: the 1024 test |
| Limit 32, with the `sync` assertion removed from the scratch test | 1 | the 300-renewal test: the `token` call with the backup's token gets no access token (`minted` undefined). This shows the reuse half fails on its own, not only the `sync` assertion. |

## Left out
- No `pnpm check`, build or full suite (the brief excludes them), and no real provider or browser.
- No scope amendment is needed.

## Housekeeping
The scratch copy is in `runneroauth/rem2/s/`. Its `node_modules` junction was removed as a link and the real `node_modules` is intact. A small edit script of mine, `runneroauth/rem2-edit.py`, sits one level above `rem2/` (outside the scratch-copy folder; it only edited the two named files). No git writes; no processes left running.
