# #2838 stage handoff, 2026-12-24

- Stage: single (Tier 1, one Gate 2). Branch `claude/shards`, base 34f043794. The PR closes #2838.
- Decision (session disposition): six unit-test shards, split by recorded duration. It replaces MC-13190's "keep four shards", itself a session disposition. The `ci.yml` edit is under the maintainer's approval of #2838 (2026-12-24, relayed by lane A). No other job, permission, trigger, action or the gate changed.
- Data: over 45 runs of the old hash split, shard 2 was the slowest in 25; runners differ by about 1.6x.
- Files: `.github/workflows/ci.yml`, `.github/scripts/ci-gate.test.sh`, `vitest.config.ts`, `util/testShards.mjs`, `util/testShardSequencer.mjs`, `util/testTimings.json`, `util/updateTestTimings.mjs`, `util/checkShards.mjs`, `util/testShards.test.mjs`.
- Tests: `util/testShards.test.mjs` 5/5, `ci-gate.test.sh` pass, `checkShards.mjs` 5092 files each once, `pnpm check` 0 errors (run by the Gate 2 reviewer). Gate 2: EDITORIAL.
- Unresolved: `docs/workflow/gates.md` "CI ownership" still says four shards (lane A, governance).
- Next: read the six shard times from the PR's CI run. If they drift apart later, refresh the timing list with `util/updateTestTimings.mjs`.
