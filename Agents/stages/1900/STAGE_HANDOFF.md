# #1900 stage handoff

- Change: `pnpm-workspace.yaml` overrides gain `'onnxruntime-node>tar': ^8.0.2`; `pnpm-lock.yaml` regenerated with pnpm 11.28.10 (`pnpm install --lockfile-only`, real worktree, no junction).
- Lock result: `tar@8.1.5` (was 7.5.24) on the path `onnxruntime-node@1.21.0 -> tar`. tar 8 has no dependencies, so `@isaacs/fs-minipass`, `chownr`, `minipass`, `minizlib` and `yallist` 5.0.0 left the lock. No other package entry changed (diff is 7 additions, 45 deletions).
- Note: tar 8 needs Node >=22; CI uses Node 24 and onnxruntime-node's postinstall stays blocked by `allowBuilds`.
- Tests: none locally; CI (pnpm check, build, unit shards) covers the lock.
- Open: report whether the 22 Dependabot alerts closed after merge.
