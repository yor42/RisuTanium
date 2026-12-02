# #1182 stage handoff: orphan assets after a killed native import

Date 2026-12-02. Base origin/main `e7029c078`. Branch `claude/1182-orphans`. PR `Refs #1182` (findings only, no application code, no device used).

## Completed
- `Agents/Findings-2026-12-02-1182-orphan-assets.md` answers the four questions with READ, TESTED and INFERRED labels. Recommendation: leave the asset lifecycle as designed (the startup asset sweep collects unreferenced assets after at least two launches 24 h apart); no code change.

## Decision the maintainer owes
Only a product call, not a lifecycle change: the sweep's automatic limit (50,000 files, "a placeholder until measured") can leave orphans uncollected on a library near that size. Choose whether to file a follow-up to measure or raise it, or to hint the person toward the Settings clean-up. A cleanup-on-abort journal would be Tier 2 and a critical contract; not recommended.

## Tests
Existing sweep tests run: sweepRun, sweepLimit, sweepNativeJobStop, 48 passed. No new tests.

## Device rows owed (lane A queues; optional)
Observe the 9,363 files across two further launches at least 24 h apart (count `assets/` against the profile's references).
