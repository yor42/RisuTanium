# #1266 (T3) closeout stage handoff

Closeout of #1266, branch `claude/1266` off origin/main 4c12056ae, PR body "Closes #1266". Earlier stages: `STAGE_PLAN_HANDOFF.md` (plan, Gate 1), `STAGE_S1_HANDOFF.md` to `STAGE_S4_HANDOFF.md` (PRs #1308, #1317, #1332, #1337). Rulings for this stage: `Agents/mc/1266.md`, MC-10750..10753; MC-10754..10759 unused.

## State found at start
The staging brief assumed nothing was built. In fact the plan and S1-S4 were merged, and Hybrid conversations already persist (`RUNNABLE_MODES` in `process/utility/conversations/conversationModel.ts`); #1581 S5 lists them on the Hybrid Home. The brief's open product questions were already settled by MC-7200..7208, so only closeout choices were asked (MC-10750).

## What this PR delivers
- MC-7503 leftover: `rtbConfirmText` (`src/ts/drive/rtbExportEntry.ts`) appends the existing key `settingsShellDataScopeFullRtbHint` ("A full backup includes your saved Utility and Hybrid conversations, including any file text quoted in them.") as its own paragraph, before the optional vectors note. Only the classic "Save RisuTanium Backup (.rtb)" button shows this confirm; the Settings shell path skips it and shows the same sentence as its scope hint. No new string, so no locale work.
- D7 apparatus (MC-10752): `Agents/Tools/save-gen/utility-conversations-rtb.harness.ts` writes a real, restorable `.rtb` with synthetic Utility/Hybrid conversations at tiers default (200 conversations, ~100 MiB canonical), 2x (400, limits doubled) and 5000 (5000, count limit raised to 5000 as a user could). It generates only with `RTB_GENERATE=1`, writes only under OS temp, and restores each file with the real verify/plan/commit code to compare every turn. README section added.
- F-2 (MC-10751): no code change. Main already shows the reason, a disabled Resume and an "Open read-only" button.
- D9 (MC-10753): PASS by unit test T30 plus the device-shown deleted-workspace banner.
- Korean: the 7 S4 compaction keys that #1343 skipped were reviewed in this session under the 2026-12-05 ruling; no change.

## Gates and tests
- Tier 1 (one sentence in an existing confirm plus a diagnostic tool); no Gate 1.
- Gate 2: fresh adversarial-reviewer (Sonnet), [EDITORIAL]. The one wording finding in MC-10751 was applied. Report: `%TEMP%/risu-b715/1266close/g2-review.md`.
- Reproducer: with only `rtbExportEntry.ts` reverted to 4c12056ae, 4 tests in `rtbExportEntry.test.ts` fail; with the change all pass.
- `src/ts/drive`, `src/lib/SettingsShell` and `UserSettings.rtbExport.svelte.test.ts`: 332 files, 6134 passed, 1 skipped.
- svelte-check: 0 errors, 6 warnings, all already on main.
- Generator: all three tiers built and round-tripped; same seed gives the same SHA-256 twice; a run without the env var writes nothing (report `%TEMP%/risu-b715/1266close/d7-gen-report.md`).

## Device rows
- D7 Note 9 phone 2: PASS (diagnostic). Pinned APK: release MEASURE build of ab7af4e96 (contains S1-S4), test-signed, SHA-256 BF781708...94C7. Fixtures `%TEMP%/rtb-utility-conv-bduv5O/` (default c190f075, 5000 f83e974b, 2x 37c5daa7). Each tier was restored through Load Backup Locally by CDP file-chooser injection, with Wi-Fi off; the lease ended clean (census equal to baseline). Result: `%TEMP%/risu-b715/1266close/dev/d7-result.md`.

| Tier | Confirm to home | PSS at home | History open | After relaunch | Resume first row |
|---|---|---|---|---|---|
| default, 200 | 24.3 s | 215,048 KB | 354 ms | 200 kept, 483 ms | 512 ms |
| 5000 | 42.9 s | 226,420 KB | 3,616 ms | 5000 kept, 4,051 ms | 825 ms |
| 2x, 400 | 46.4 s | 222,280 KB | 625 ms | 400 kept, 615 ms | 546 ms |

- The first run landed on the first-run Welcome steps because the fixture left `didFirstSetup` false. The generator was fixed (second commit) and every tier was rerun.
- Leftover: History open time at 5000 rows goes to #1845 (MC-10754).

## Next
Nothing is owed for #1266. Lane A merges #1836 (merge commit) and removes the worktree.