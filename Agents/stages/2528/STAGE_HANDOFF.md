# STAGE_HANDOFF: #2528 native restore stall line

Base `origin/main` `07c2ba6c5`, branch `claude/nrstall`. Tier 2 (Android lifecycle adjacent notification state; no critical contract: no persisted data, copy/commit order, wake lock or deferred-stop change). Refs #2504, #2522, MC-14445, MC-15223. Start any later stage only after the maintainer is asked (MC-3621, MC-3622).

## What this delivered

- `KeepAliveNotice.kt`: `RestoreStallTracker` (pure, injected clock) and `RESTORE_STALL_MS` = 5 min. Stalled = the restore's `(copied, planned)` pair unchanged for the bound on `elapsedRealtime`; any change of the pair, a copy end (`copied < 0`) or a new job restarts or clears it. `RestoreLine` gains `stalled` (no default), so entering/leaving a stall is a line change and the existing repost rule applies. A stalled card keeps the title with the frozen percent and the determinate bar, adds the stall text, has no action (MC-14444); its public version's title is the stall text.
- `KeepAliveService.kt`: one per-instance tracker, fed by the only reader `readRestoreLine()` (every build, the 2 s check, the 15 s poll path). No new timer. Diagnostic log lines "Restore line stalled" / "Restore line moving" (no content).
- Strings: `keepalive_restore_stalled` = "Restore is waiting on the backup file." in `values` plus the 7 locales (translator), line endings and final-newline state kept. No `en.ts`/locale parity change: the page shows no stall text.
- `NativeRestoreLineTest.kt`: T1-T11 (slow-but-moving guard, enter, exit on bytes, exit on end, new job lower count, deep-sleep jump, repost identity, stalled plan, tracker feed, lock interplay, key in all 8 folders).
- No Rust, `NativeImportKeepAlive.kt`, #2566, #2523 A, #2522 change.

## Decisions (`Agents/mc/nrstall.md`)

MC-15330 (product ruling, "Plain and calm"). The 5 min bound and the public-title choice are technical choices recorded in the plan, no MC. MC-15331..15339 unused.

## Gates

- Plan by the `designer` (`PLAN.md`); Gate 1 `adversarial-reviewer` (Sonnet): [EDITORIAL], 0 substantive; E1 to E4 folded in (English line now names the restore so the public card carries it; known limitation of a single large present-target read; deep-sleep gap counts; factor-30 comment). Reject streak 0.
- Implementation: one `sonnet-coder`; translator for the 7 locales.
- Gate 2: see the PR body for the verdict.
- Reports (scratch): `%TEMP%\risu-b715\nrstall\` `G1.md`, `impl-report.md`, `tr-report.md`, `G2.md`.

## Evidence

- Targeted Gradle run (JDK 17, `:app:testUniversalDebugUnitTest`): NativeRestoreLineTest 23, KeepAliveNoticeTest 112, NativeImportKeepAliveTest 27, all pass. Reproducers red on a base-equivalent seam, green after; mutants M1-M14 killed per the implementer report. CI is the full run.

## Device rows OWED (not run)

Note 9 via lease and the adbg guard, synthetic files, never the Fold 7 or Tab S9. A stall needs a scratch DocumentsProvider whose proxy fd blocks reads (outside the repo); not built here.
- D1 reads blocked over 5 min: title "Restoring backup: N%", stall text, frozen determinate bar, no Stop, logcat "Restore line stalled".
- D2 release the block: text gone within about 2 s, percent moves, "Restore line moving".
- D3 reads fail while stalled: restore card ends, no stall text left.
- D4 secure lock screen with hidden content: public card shows the stall line.
- D5 throttled reads (1 MiB per 60 s) for 15 min: no stall line.
- D6 (optional) stall past 1 h with screen off, then release: wake lock retaken, line clears.
- D7 device language ko and de: line fits or ellipsizes acceptably in the collapsed card.

## Known limitations

- One large present-target CRC read or a stuck target write can look stalled; self-clears at the next byte change.
- The tracker is per service instance and in memory; a new instance restarts the window.
- The in-app `rtbRestoreCopying` alert has no stall state although Rust exposes `idleMs` (candidate follow-up beside #2522).
