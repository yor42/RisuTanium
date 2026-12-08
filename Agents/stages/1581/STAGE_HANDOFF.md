# #1581 stage handoff: after S1 (daily usage counters), 2026-12-08

## State
- PR #1595 (branch `claude/1581-s1`), draft and ON HOLD. The maintainer ruled (MC-9519 addendum) that it stays unmerged until #1589 shows a safe save-path fix for statics, or shows that none exists. Head b4856c0c4, based on fee1c0d7c; rebase before any merge.
- Gates: Gate 1 opus-reviewer REJECT (rev 2), then EDITORIAL (rev 3); senior-advisor PROCEED WITH CHANGES; Gate 2 opus-reviewer (xhigh) EDITORIAL, with E1 and E2 fixed and closed. CI result: see the PR.
- Rulings: MC-9510 to MC-9519 in `Agents/mc/1581-s1.md` (tokens; one total grid; no backfill; clear and retention apply; day by purpose keys with mode at read time; Off keeps 14 months; no failed or cancelled counters; removed counts monthly entries only; statics plus #1589; the measurement and the hold).

## Architecture decided in S1
- Keys: `u2|<local YYYY-MM-DD>|<purpose>|<counter>` in `db.statics`, the seven ledger counters, overflow at `u2|ovf|<purpose>|<counter>` past a per-build cap of 30,000. Written in `record()` (usageCapture.ts) right after `recordUsage`.
- Module `src/ts/usage/usageDaily.ts`: `recordDailyUsage`, `withoutOldDailyUsage`, `readDailyTokens(statics, { from, to })` (per day: total, `byMode`, `byPurpose`; plus the undated overflow), `dailyModeOf`, `localDay`. Its header holds the rules for later builds (E1 to E5) and the known limitations.
- Predicates live in usageLedger.ts: `isDailyMemberKey`, `dailyMemberDay`, `isDailyOverflowKey`. `withoutClearedUsage` returns `dailyRemoved`. Retention: usageRetention.ts runs the own 14-month prune always and takes the later cutoff when a period is set.

## Measured cost (D1, Note 9 phone 2, synthetic)
The median of 12 unchanged save passes was 1.8 / 46.3 / 112.8 / 153.2 / 224.9 ms at 0 / 2k / 8.5k / 15k / 29,960 daily keys. The 25 ms #609 reference is crossed at about 1,000 keys. Raw run files are under `%TEMP%\risu-b715\1581-s1\d1\run1`. The measurement worktree `.claude/worktrees/apk-1581` (detached at 703b27057, carrying the scratch seeding patch) is kept for re-measuring after #1589.

## Next stages
- #1589 first (a store2 critical contract: skip copying and re-encoding an unchanged statics unit; designer plus opus-reviewer). Re-run D1 with the same APK recipe on its build to show the per-pass cost no longer grows with the daily keys.
- If #1589 finds no safe mechanism: S1 can change its container (for example month units) before merge, because no data has accrued.
- S2 (grid component, Statistics/Home placement) may stack on `claude/1581-s1` and consume `readDailyTokens`. It should avoid a deep reactive dependency on all of statics (advisor C8). S3 (Playground shortcut) and S4 to S6 (per-mode Home) are independent of S1; see the sizing report's stage list.

## Device rows owed (not run)
- Note 9 install over existing data: old statics load, the u2 keys survive an update, and a day key accrues after a send (MC-350).
