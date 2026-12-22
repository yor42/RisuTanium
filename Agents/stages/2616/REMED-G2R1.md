STATUS: DONE

# Remediation of Gate 2 r1 editorial findings E1-E4 (#2616)

## Changes (both files stay CRLF; 0 bare-LF lines checked)
- E1 `server/node/server.cjs`: comment above `/api/workspace/fs/bound` now says it answers from the switch file and needs a passed root (404 otherwise).
- E2 `nodeWorkspaceRoutes.test.ts`: the "nothing to remove" test now also runs `clearAll()` on an empty state (no rows, no junk) and asserts no `open:` call. W1-T7r asserts the state file bytes are equal after the second restore-clear.
- E3: the "oversize read" row now sets `fs.sizes.set(FILE, 10)` so the stat passes. Its content is a valid v1 file plus 4 MiB of spaces. Pure spaces fail JSON parsing anyway, so it would not have isolated the length check.
- E4: the E1 junk row now does `switchOn(Y, okEnsure)` after `switchOn(X)` and asserts `"X"` appears once in the second written file.

## Red/green (scratch copy, workspaceState.cjs mutated there only)
| Mutant | Result | Failing row |
|---|---|---|
| none (scratch) | 77 passed, 1 skipped | |
| R3 clearAll early return disabled | RED (1 failed) | dropRow, switchOff and clearAll with nothing to remove open no file |
| P67b `bytes.length > STATE_LIMIT_BYTES` disabled | RED (1 failed) | an oversize read is kept |
| R1 `junk = nextJunk;` dropped | RED (1 failed) | E1: a junk key never overrides a written row |
| restored | green | |

Notes:
- The first P67b attempt with the all-space buffer stayed green because parsing failed anyway. Fixed as described under E3, then red.
- The W1-T7r byte assertion is not a killer for R3 on its own: the rewritten empty file is byte-identical. The unit row kills R3.

## Final
Worktree: `nodeWorkspaceRoutes.test.ts` + `nodeWorkspaceRoot.test.ts` with the plugin-less config at scratch2\wt.config.mjs: 2 files passed, 77 passed, 1 skipped (the POSIX-only row).

Command: `node node_modules/vitest/vitest.mjs run --config scratch2\wt.config.mjs src/ts/storage/tests/nodeWorkspaceRoutes.test.ts src/ts/storage/tests/nodeWorkspaceRoot.test.ts`

Scratch tree junction link removed (only the link; the main node_modules is intact). workspaceState.cjs in the worktree was never edited.

`git -C C:\Projects\RisuAI status --short` shows none of my files (the worktree is its own checkout). The worktree status shows only the existing W1b change set plus my two edited files.

E5 untouched.
