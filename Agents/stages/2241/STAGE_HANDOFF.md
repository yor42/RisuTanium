# Stage handoff, #2241

- Change: `.github/workflows/ci.yml` unit-test job `timeout-minutes` 25 to 30, comment updated. Four shards, `fail-fast: false` unchanged.
- Data: MC-13190 in `Agents/mc/shard2241.md` (25 runs, max shard 24.2 min, heavy shard rotates).
- Tests: `.github/scripts/ci-gate.test.sh` and `ci-relevance.test.sh` pass. No application code changed.
- Next: the PR's own CI run shows the new timing; lane A merges.
