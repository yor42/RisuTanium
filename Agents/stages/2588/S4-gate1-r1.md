[EDITORIAL]

# Gate 1, round 1: #3097, the sync folder row becomes visible on phones

Plan: `reports/plan-r2.md`, sha256 65831da8... Snapshot: 326003117; the only untracked file is `Agents/mc/syncshow.md`, not mine.

## Summary

I found no way in which the plan puts saved data at risk, leaks a key, gives an outsider power or leaves the app stuck. The mechanism is sound and matches the source. The findings below are one wrong count with a test pattern to correct, plus small additions. Take them as numbered checklist items for the implementer. The plan does not need a rewrite or another round.

## Findings

**E1. EDITORIAL, fix-in-this-PR. T14 misses 17 Vietnamese strings, and the Vietnamese count is 116, not 99.**
- The plan's count and T14's word list look for `máy tính` in lower case only. 17 more strings outside the kept keys start with a capital, "Máy tính này" ("This computer").
- They are `stop.noFolder`, `stop.damagedKey`, `stop.damagedKeyUnnamed`, `result.pulled`, `result.pulledUnnamed`, `dialog.lossSince`, `dialog.lossJoin`, `dialog.lossJoinUnnamed`, `dialog.lossAll`, `dialog.lossAllUnnamed`, `dialog.brokenKey`, `dialog.joinUnreadable`, `dialog.divergedTitle`, `dialog.changedSince`, `dialog.keyTitle`, `dialog.keyTitleUnnamed`, `forget.text`.
- How a user gets there: any Vietnamese phone user, if the translator misses one of them. T14 would stay green. Likelihood: low, because the translator works from the list of 118 keys and the copy gets a review. Lost: nothing saved; a phone calls itself a computer, also in the "loses everything" questions.
- Correct: match without regard to case (`/máy tính/iu`), expect 116 for vi, and change "99 to 119" to "115 to 119" in "Changed since r1" and in the T14 row. M13 should also put back one capitalised Vietnamese string.
- Why not SUBSTANTIVE: the scope, the key list and the behaviour are right. A number and a pattern's case flag are wrong, and the closing condition is exact.

**E2. EDITORIAL, fix-in-this-PR. More comments go stale than the one the plan names.** These also say that the hold is for a restore only:
- the class comment of `KeepScreenOnBridge.kt`
- the comment above the hold in `busyActions.ts` ("A backup restore keeps the Android screen on...")
- the second comment in `MainActivity.kt` ("A new page life holds no restore...")

The internal error in `src/ts/drive/sync/pageDeps.ts`, "A sync folder runs on the desktop app only.", is also untrue. Its condition is the store kind `tauri`, which includes Android, so it blocks nothing. No user effect.

**E3. EDITORIAL, fix-in-this-PR. Row test T24 still carries the measurement flag.** The plan replaces T23. T24 also stubs the flag and names it, so remove both there. Otherwise the test suggests that a flag still matters.

**E4. EDITORIAL, fix-in-this-PR. The second way to the warning has no named test.** The plan says the warning covers both ways in. The source agrees: the message action `choose-folder` goes through `toSync(true)`, and the check is on `status.state === 'none'`. Add one case that starts from the message with state `none`. A mutant that ties the warning to `pickFirst === false` would otherwise survive.

**E5. EDITORIAL, known-limitation. One more case where the "Other pages..." sentence stands without its button.** The button is hidden while the run is being cancelled and while a detached Modules round is running (`PatternTask.svelte`). The plan names only the `store` phase. It is rare and short, and nothing is lost. Add it to that line in the PR body.

## Maintainer questions

None. The plan's conditional question (what the text says if the MEGA run does not pass) stands as planned.

Texts the plan wrote itself, for the PR body: the title "Before you choose a folder", the new `folder.desktopOnly`, and "Tested with MEGA on a paid plan." as the fallback. The first two are ordinary copy. The third follows from MC-17525. None needs an extra question.

## Non-blocking improvements (advisory)

- **S1 may end inconclusive.** It needs a Sync of at least 5 minutes, but L1's ceiling is 1 GB. At the 5.8 MB/s measured in N8, 1 GB of large files takes about 3 minutes. Use many small images, or a shorter screen timeout.
- **Lease and MEGA.** The census stops on an unknown third-party package. If the lease lapses while MEGA is installed, a new `start` would stop. The plan covers only the end of the appointment. Add one line on renewing in time.
- **"Last look" section.** Two facts are missing. The base files `sync-base-<id>.json` in the data folder are fixed by the first release too; their format is the same as on PCs, and they hold no device tag. A new root `kind` in the record is a further extension point, because older builds read it as "newer". Neither calls for a change.
- **`dialog.lowSpaceUpload`** says "on the drive of the sync folder", which reads oddly on a phone. It is understandable and not wrong.
- **The card's line** is not part of the dialog's screen-reader description. This is the same as for a restore today.
- **`folder.desktopOnly`** is also the text for `folder-unsupported`. On Android that appears only if the native folder plugin is missing, which I could not reach by reading.

## Simpler path

None found. The plan already reuses the existing prompt screen, the card's subtitle line and the counted screen hold. It adds no new mechanism.

## What I checked

| Question of the brief | Result | How |
|---|---|---|
| 1 Gate | Holds. `works` in `DataSyncFolderRow.svelte` is the only gate. The Rust `measure` parts are test hooks, and the commands are registered in every build | source |
| 2 Warning | Holds. It covers both ways to a first pick. Cancel, Back and Escape all end as "not confirmed" before anything is chosen or written. A covering alert gives the screen back. A reload drops the press | source |
| 3 Hold | Holds. Every `sync` entry ends through `finally`, release is idempotent, `pagehide` releases all, and a new page clears the native flag. The only long hold is an unanswered question inside a run, which the plan names. The desktop is unchanged | source |
| 4 Card lines | Match the plan's table, except E5 | source |
| 5 Record and permission row | The table is accurate against `record.rs`, `store.rs`, `authority.rs`, `key.rs` and `pick.rs`. Nothing costly is missing | source |
| 6 Wording | 118 rows, all keys exist, none twice. I compared all old and new English texts: no lost consequence, remedy, argument or plural, and none untrue on a PC or a phone. Every string that keeps "PC" is reachable on a PC only. Translation counts are right except Vietnamese (E1) | scripts and reading |
| 7 Tests | Each reproducer I traced (T1, T3, T7 to T11, T17) can fail on the base for its named reason, and the mutants look killed, except as in E1 and E4 | reasoning only |
| 8 Device rows | The guard allows the named calls. AC8 is really tested: M2 is real; M3 is real or, after two tries, a named imitation; M5's waiting time is a named imitation | source of guard and scripts; no device used |
| 9 Product choices | See Maintainer questions | plan against MC-17520 to MC-17525 |

**Executed**
- `sha256sum` of the plan: matches.
- The designer's `count.mjs` and my `diff.mjs` and `loc.mjs` against the snapshot.
- Existing tests on the unchanged base through `lightrun.mjs`: `src/ts/syncFolder/tests`, `src/lib/SyncFolder`, `src/lib/SettingsShell/data`, `keepScreenOn.test.ts`, the `busyActions` restore tone and token tests, and `UserSettings.syncFolder`. Exit 0, 25 files, 513 tests passed.

**Not executed**
- The plan's new tests and mutants do not exist yet, so nothing shows them failing on the base. The implementer and Gate 2 must show that.
- No build, no `pnpm check`, no device and no MEGA run.

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncshow/scratch/`: `diff.mjs`, `loc.mjs`, `base-tests.log`. Nothing was written in the repository.
