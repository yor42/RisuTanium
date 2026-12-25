# Findings 2026-12-25: reload during a native `.rtb` copy (#2734) and the remaining native restore rows (#2507)

Ticket session `claude/rstrows`. Refs #2734, #2507, #2566 (DV-DEF3), #2690 (DN1, DN3). Raw files stay in scratch, not committed: `%TEMP%\risu-b715\rstrows\run\` (`result.md`, `rec-*.jsonl`, `mem-*.log`, screenshots). One `device-tester` ran the rows; the timelines and rates below were recomputed by the session from the raw recordings.

## Answer

1. **#2734 is not a defect.** In all three runs with a native copy running at the reload (two on a saved profile, one on a first start), the copy was picked up and its card shown until it ended. DN3 saw no card because no native copy was running when the page reloaded.
2. **Deflated assets restore at 27 to 42 MiB/s, stored ones at 70 MiB/s** (debug build, one Note 9, three runs each).
3. **A plain restore uses less memory than a sealed one**: about 33 MB less resident memory at the median, same file, same build.

## Build and set-up

| Item | Value |
|---|---|
| APK | debug, commit `79ab1cd7b`, SHA-256 `8B0587CF190751A79048393366DF1F23FEA34A17A2FFAD87AD8FEACA22816CEE`, read back equal on the phone |
| Against `origin/main` `268b07e4d` | no difference in `src-tauri/src/native_rtb_restore.rs`, `native_import.rs`, `src-tauri/gen/android`, `bootstrap.ts`, `exportTask.ts`, `busyActions.ts`, and the files directly in `src/ts/drive` and `src/ts/drive/rtb` (`git diff --stat` with `:(glob)` paths). `src/ts/drive/sync` does differ; the restore code does not import it |
| Phone | Note 9 `29f3cde9193f7ece`, system language Korean, Wi-Fi off, lease `rstrows-d1`, released clean |
| Files (synthetic) | `rst-m` 50,000 small assets, 522 MB, plain; `rst-ms` the same, sealed; `rst-dp` 1,000 larger assets, stored, 298 MB; `rst-dd` the same assets, all deflated, 117 MB |
| Route | the app's own picker, the file pressed through the guard's `pick --name`, so the page had a content link |
| Recorder | one CDP session that survives the reload: card, interrupted text and the native job's own status every 100 ms, from the first script of the new page |

## #2734: reload during the copy

"Native before" is what the native job reported up to the reload. Times are after the reload.

| Row | File on a saved profile | Reload at | Native before | Card after the reload | Interrupted text |
|---|---|---|---|---|---|
| L1 (3 runs) | the file already restored there | bar 40 | nothing | none | 2.0, 2.2, 2.8 s |
| L2b | a file with new assets | bar 40 | nothing yet | none | 2.0 s |
| L2a | a file with new assets | 20 MB copied | copying | from 1.4 s to 80.9 s, no gap | 81.5 s |
| L2c | a file with new assets | 20 MB copied | copying | from 2.0 s to 89.0 s, no gap | 89.5 s |
| C6 | first start, no saved data | 20 MB copied | copying | from 1.5 s to 81.2 s, no gap | 81.8 s |

- The last native `copying` answer came at 81.3, 89.0 and 81.3 s in L2a, L2c and C6, so the card lasted as long as the copy.
- The text appeared once per run. After L2a, L2b and L2c a force-stop and relaunch showed it no more.
- **Bar 40 is not proof of a running copy.** The card moves to "Copy files" before the native job is opened and planned (`rtbRestoreEntry.ts`, `rtbRestoreCopy.ts`). When every asset is hash-named and already stored with equal size, no native job is opened at all (`rtbAssetPlan.ts` counts those as present, and `nativeLinkDecision` answers null for an empty copy list). A stored asset with a literal name stays in the copy list, so it does open a job.
- **What DN3 did:** it reloaded at bar 40, with a file the app had exported from that same library. L1 repeats that and gives the same picture: no card, Home at about 2 s, the text once. The language of the DN3 text does not decide it: the follower's end text is in the saved language too (seen in L2c).
- Limit: DN3's own recordings are on another PC and were not read, so "no job was running in DN3" is inferred from its file and its reload point, and reproduced here, not read from its log.

## #2507: rows run now

**Inflate throughput (DV-DEF3).** Bytes are unpacked bytes, 284.1 MiB per run, first to last `copying` answer, fresh profile each time.

| File | Runs (MiB/s) | Copy time |
|---|---|---|
| stored | 70.0, 70.0, 70.0 | 3.9 to 4.0 s |
| deflated | 41.9, 34.8, 27.3 | 6.7, 8.1, 10.3 s |

No bar value for this row is written in the repository. The deflated rate fell from run to run at a battery temperature of 31.1 to 32.5 C; the cause was not looked into. A debug build is slower than a release build at this work, so these are not release figures.

**Memory (plain against sealed).** Same file, same build, app in front, one sample about every 5 s inside the copy.

| kB, min / median / max | Plain (16 samples) | Sealed (27 samples) |
|---|---|---|
| VmRSS | 376,284 / 393,942 / 395,124 | 424,468 / 426,556 / 429,100 |
| VmHWM | 420,988 | 435,956 |
| TOTAL Pss | 284,311 / 285,100 / 288,603 | 297,985 / 302,553 / 313,007 |
| Native heap Pss | 52,560 / 56,778 / 58,093 | 66,271 / 75,363 / 78,635 |

One run each. Copy rate in these runs, with the sampler on: plain 5.55, sealed 3.51 MiB/s.

**Rows left open by `Findings-2026-12-22-nra-native-pick-rows.md`.**
- DV3, the notification's restore line for a restore from the first screen: seen in C6, `Restore line shown` 13:04:04.725 and `ended` 13:05:26.374, once each, across the reload.
- DN1, pressing "Restore a backup" while the copy runs: the button could not be reached. The card makes the page behind it inert, and the page would not scroll. No picker opened. The busy refusal itself (MC-15041) was therefore not seen.
- The Settings picker route of F3 (D6a): used for every row on a saved profile; the native job's status showed the copy.

**Not run, accepted by the maintainer (MC-16431):** a real restore past 2 hours, the 6-hour limit of Android 15, the log line of a refused unseal, the command counts of the cold desktop restore.

## Also seen

- The reattach card can mix two languages. On a phone set to Korean with the app set to English, the title, subtitle and step stayed Korean (the start-up language, as MC-15221 expects) while "This step can't be stopped midway" was English: that line is read when it is drawn, the others when the card is made. Cosmetic.
