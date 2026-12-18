# MC entries for the shard2241 session (#2241 CI unit-test timeout; block 13190-13199)

### MC-13190 — shard2241: raise the unit-test timeout to 30 minutes, keep four shards, 2026-12-18

- Tag: session disposition, not a maintainer ruling. Date: 2026-12-18. Related: #2241, #1188.

Of the last 60 `ci.yml` runs on yor42/RisuTanium (`gh run view --json jobs`), 25 ran the unit tests (the rest skipped them). Shard minutes, 100 shard jobs: maximum 24.2 (shard 2, run 50212314845), then 23.1 (shard 1), 22.5 (shard 2), 21.9 (shard 1 and shard 4), 21.8, 21.6, 21.5. Every shard has been the slowest at least once (vitest assigns files by path hash, so the heavy shard rotates), so a fifth shard would not remove the peak. `timeout-minutes` goes from 25 to 30; the shard count, the `CI gate` contract and `fail-fast: false` are unchanged.
