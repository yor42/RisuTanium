# Stage handoff #1188: unit tests in four shards

PR #1204 (branch claude/1188-shards, head 0521543d9 plus this file). Refs #1188, not Closes.

Decision: shards 3 to 4 (ci.yml matrix, --shard denominator, labels; gates.md wording). The 25-minute limit is unchanged. No test skipped or weakened; no retries.

Evidence before (30 runs, vitest step, min/median/max): shard 1 14.9/19.4/24.2 min, shard 2 14.8/18.5/23.9, shard 3 13.0/15.4/20.0; setup ~13 s, queue 2-3 s; one shard-1 job cancelled at 25.2 min. vitest 4.1.12 sorts specs by sha1 of the path and gives each shard an equal file count, so runtime balance is not tunable.
Dry run of that assignment over 3616 spec files: 4 x 904, all covered, disjoint. ci-gate.test.sh matrix check passes.

After (PR run 46821001327): shard 1 18.0, shard 2 16.2, shard 3 16.8, shard 4 11.8 min of vitest. Largest 18.5 min job, 6.5 min below the limit, from one run.

Remaining: one run shows the largest shard at 18.5 min but the split is still uneven (11.8 to 18.0). Close #1188 after a few more main runs keep the max under about 20 min; if shard 1 drifts back toward 23, go to 5 shards or an explicit file list. Not done: per-file timing (CI does not upload vitest-report.json).
Gate 2: adversarial-reviewer APPROVE, report %TEMP%\risu-b715\reports\1188-gate2.md.
