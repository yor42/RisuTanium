DONE

## Rows added (nodeWorkspaceRoutes.test.ts, CRLF kept: 799 CRLF = 799 LF; import gained rmSync)
Both in describe 'W1-T5r and W1-T6r to W1-T9r', before the garbage/v2 test.each.
- P-8: turn X on, rmSync its folder, GET /api/workspace -> folders [{id:X,on:true,files:0,bytes:0}].
- P-9: DELETE /api/workspace/<Z> (never created) -> 200 {ok:true,folder:'removed'}.

## Mutants (scratch copy only, server/node/server.cjs)
- R4: in GET, the loop over rowIds without a scanned folder: `folders.push({ id, on: true, files: 0, bytes: 0 })` replaced by `void 0`.
- R5: in DELETE: `if(removed.ok === true){` -> `if(removed.ok === true && removed.folder !== 'absent'){` (absent answers 'kept').

## Red/green
| Tree | Result |
|---|---|
| scratch3\tree, R4+R5 | 2 failed (P-8, P-9), 77 passed, 1 skipped |
| worktree, real code | 2 files passed, 79 passed, 1 skipped |

Command: node node_modules/vitest/vitest.mjs run --config <cfg> src/ts/storage/tests/nodeWorkspaceRoutes.test.ts src/ts/storage/tests/nodeWorkspaceRoot.test.ts
Cfg: scratch3\vitest.cfg.mjs (tree root) / scratch\vitest.node.config.mjs (worktree).
The scratch junction was removed with Item.Delete(); the main node_modules is intact.

## git status (worktree)
Only the pre-existing W1b files plus nodeWorkspaceRoutes.test.ts (already untracked/new); none of my scratch files appear. The main checkout shows no nodeWorkspaceRoutes path.
Each mutant was not run alone; both rows failed together under R4+R5 (P-8 on R4's missing row, P-9 on R5's 'kept').
