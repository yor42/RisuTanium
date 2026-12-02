# Stage handoff: #1092 aged-collector live run flake

PR: claude/1092-flake (Refs #1092). Test-only change.

## Evidence (last 100 ci.yml runs, 2026-12-01 window)
- Runs: 80 success, 2 failure, 18 cancelled. Neither failure is this test: 46763593606 (shard 3/3, TypeError null '0') and 46572896678 (shard 2/3, timed out after 22 min); 0 occurrences of "No aged retire was applied".
- The test runs in unit shard 2/3. Duration in the 8 runs whose shard 2 logs were read: 105.9, 122.8, 123.1, 123.1, 138.3, 138.9, 138.9, 139.3 s (min 105.9, median ~131, max 139.3). Local run: 125.8 s.
- Shard timing: shard 1/3 took 24m29s in PR #1178 against the 25-minute limit and timed out once in PR #1177 (per lane A); not changed here.

## Change
- Fixture `agedQuietExhausted`: the writer-free round of an aged run ends when its time is spent AND at least 8 collector passes completed in the round, or at a hard ceiling of 3x the time budget. Previously wall clock only. quietPasses resets per round.
- Assertions in nodeLiveServer.test.ts untouched.
- New nodeLiveServerFixture.agedQuiet.test.ts: guard on the predicate (the flake itself is not reproduced; red against a clock-only rule by mutant).

## Limits
- Reduces, does not prove removal of, the load sensitivity: the floor counts passes, not sightings a minimum age apart; the original failure was seen once. Hence `Refs`, not `Closes`.
- Gate 2 (adversarial-reviewer): EDITORIAL, no blockers. Report: %TEMP%\risu-b715\1092-gate2.md.
