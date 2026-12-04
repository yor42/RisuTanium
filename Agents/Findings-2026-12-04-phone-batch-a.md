# Findings 2026-12-04: phone batch A (#166, #195, #282, #301 owed measurements)

`Refs #166, Refs #195, Refs #282, Refs #301`. Docs only: no application code, no issue closed, no pass/fail decided for rows that have no bar. Raw numbers come from device-runner results (not judged by the runner); this file compares them with the bars that exist and lists what is still owed.

## Preconditions (checked)

- CHORE-846 is on main: PR #85, merge `a58b9a9ec` (commit `24966c11d`). The legacy boot save sequence is gone: `bootSaveSequence` has no hit under `src/**/*.ts` on `origin/main`.
- Build: MEASUREMENT build of `origin/main` at `215978d8f` (`build-apk.ps1 -Kind release -Measure`, build tree had only eol churn: `git diff --ignore-cr-at-eol --stat` empty), test-key signed, sha256 `B97389A3BADABEF16EFEB360D80CA13A7198BB3849DBF18B5204DF171D3C599C`, base.apk read back equal by the lease helper. Label: MEASUREMENT build, not for the release key. The runner's cold-start helper prints the main checkout HEAD (`6462bc12e`) in its own `commit` field; that is the helper reading the wrong tree, not the APK source.
- Hardware: Samsung Note 9 (SM-N960N, Exynos 9810, Android 10, WebView 156.0.8078.47), phone 1 `29f3cde9193f7ece`, Wi-Fi off, synthetic fixtures. Battery 29.6 C at start, 31.1 to 32.0 C after import and boot rows.
- Lease runs: `phone-batch-a` (attempt 1, stopped at the picker, nothing measured) and `phone-batch-a2` (attempt 2). Both ended with the helper `end`, status ok, `needsReset=false`.
- Maintainer ruling in this session (2026-12-04): adb touch on the native picker is allowed for these rows (MC-7330).

Raw runs (not in the repo): `%TEMP%\risu-pbAdev\pbA-result.md` (attempt 1), `%TEMP%\risu-pbA2dev\pbA2-result.md` (attempt 2, with screenshots, logcat and the CDP profile file).

## #166 DQ-R5-A: .bin import time, 1.27 GB synthetic (bar: under 30 min, MC-6592)

| Observation | Value |
|---|---|
| Fixture | `m2-mix18k.bin`, 1,331,537,701 B (1269.9 MiB), 485 characters, 100 modules, 18,101 files listed in the confirm box, about 52 MB of data excluding images |
| Push to phone | 44 s (adb) |
| Whole import wall time | about 8 min 38 s (picker tap 01:01:56.6Z to page reload 01:10:34.9Z, resolution about 15 s) |
| Final step ("file copy" sheet) | first seen 01:03:15.4Z at the latest, until the reload: about 7 min 19 s (start bound +/- 15 s) |
| Confirm box estimate | "about 15 min on a mid-class phone", needs about 2 GB free (103.3 GB free) |
| After import | home shows Characters (485); app process 218,679 KB at 01:12:28Z (same pid as before the reload) |
| Battery temperature | 29.6 C before, 32.0 C after |

Against the bar: 8.6 min is under 30 min on this phone and size. Gaps, stated plainly: the phase ring `__risuImportPhases` was undefined for the whole run (it records only with localStorage `risu-measure-import` = `on`, which the runner may not set), so there is no per-phase table and the times above are screenshot/eval resolution, not ring values; the 5-minute PSS samples were not captured (runner parse defect). The issue's own claim ("final step past 30 minutes on a low-end phone") has no recorded phone or size; this run does not reproduce it on a Note 9 at 1.27 GB. Owed if the maintainer wants the phase table: one more import with the measure key on (an app-state write needing a ruling).

## #195 DQ-R5-C: Back-to-quit latency (record only, no bar; baseline 1.018 s large vs 16-30 ms small)

Page-side recorders did not reach logcat (WebView console is not forwarded in this build), so there are no page-side timings and no `visibilitychange`/`pagehide` entries. Host-side values only: key calls (host UTC), logcat `handleBack` lines (phone clock) and the launcher relayout line as the "launcher is in front" marker. Times from the second `handleBack` to the launcher relayout:

| Profile | Cycle | key1 to key2 | 2nd handleBack to launcher relayout |
|---|---|---|---|
| large (485 chars) | 1 | 3.9 s (screenshot between; superseded, no quit seen outside the 1 s window) | n/a |
| large | 2 (CDP profiler on, profile file saved, not read) | 1.31 s | 61 ms |
| large | 3 | 1.26 s | 54 ms |
| small (3 chars) | 1 | 1.30 s | 74 ms |
| small | 2 | 1.34 s | 53 ms |
| small | 3 | 1.45 s | 62 ms |

The app window visibility line follows the second Back by 638-677 ms (large) and 395-550 ms (small); its meaning is not verified. Also not measured as asked: toast timing from screenshots beyond cycle 1 (toast "Press Back again to quit" seen in cycle 1), and no `visibilitychange`. Observation: with these builds a second Back 1.26-1.45 s after the first led to the launcher within about 53-74 ms on both profiles, and no 1.018 s host-timeout quit was seen on the large profile. The October failure mode (first Back toast, no page response, second Back only quits by the 1 s timeout) was not reproduced; the cycles pressed the second Back after the 1 s window the old note describes (1.26+ s), so they say little about a second Back inside the window. Cycle 1 (3.9 s) was discarded for that reason.

## #282 DQ-R5-B: five cold starts on `m2-mix18k.bin` (baseline October: 5.9 s timer gap during `encoder.init`; first interactive 12.2 s tier B)

| Start | am total | ready (host) | settled PSS | page fcp / dcl / load | probe (40 s, attached at page time) | long tasks (n, max, sum) | largest rAF gap |
|---|---|---|---|---|---|---|---|
| B1 | 346 ms | 3056 ms | 386,959 KB | 608 / 1116 / 1129 ms | 41.2 s | 3, 155 ms, 312 ms | 134 ms |
| B2 | 286 ms | 3321 ms | 389,108 KB | 656 / 1147 / 1160 ms | 30.7 s | 6, 190 ms, 676 ms | 168 ms |
| B3 | 257 ms | 2298 ms | 378,899 KB | 600 / 1077 / 1090 ms | 31.4 s | 5, 208 ms, 607 ms | 200 ms |
| B4 | 294 ms | 5210 ms | 381,575 KB | 624 / 1073 / 1086 ms | 32.6 s | 5, 166 ms, 574 ms | 167 ms |
| B5 | 267 ms | 3369 ms | 385,733 KB | 656 / 1100 / 1113 ms | 33.0 s | 5, 146 ms, 542 ms | 134 ms |

Not comparable to the October numbers, and not a closing measurement: the probe was attached after the 25 s settle, so the boot window (launch to about 30 s) has no long-task or gap data, and first Home paint, first interactive (tap probe), launch-to-socket and the boot-ready windows were not measured. `performance.getEntriesByType('measure')` was empty at attach every time. What the data does show: after 30 s no start had a long task over 208 ms or an rAF gap over 200 ms (October: 21-26 long tasks of 1.8-2.4 s after the old save sequence). Owed: a re-run that injects the probe at launch (needs a CDP route that attaches before app scripts; the current runner forms cannot).

## #301 D-301-SAVE: not measured

No cold run exists. Row E stopped before its first tap: the permission classifier refused the restore tap (the same tap had passed during row A), and the keystroke itself ("2" into the key field) cannot be sent with the allowed forms (no CDP `Input`, no digit key events). Two fixture facts to carry forward: `c301.bin` is a 0.55 MB single-entry database, not the huge-character profile; the right fixture is `%TEMP%\risu-363-301\fixture\s3d4-fixture.bin` (641,978 B, one character about 1.5M characters, 20 modules, 300 lore entries). The PC profile on the issue (108-118 ms task against the 200 ms target) stands as the only number; the Note 9 timing leg stays owed and is blocked on the fix ticket the maintainer queued on 2026-11-27 (the timing leg is the after-fix check). It needs a driver with CDP `Input` and a maintainer-attended or classifier-cleared picker step.

## What to do with the four issues (lane A decides)

- #166: the measured import (8.6 min, 1.27 GB, Note 9) is under the 30 min bar. Close or keep for the phase table: lane A's call.
- #195: numbers recorded, no bar; the old failure was not reproduced but the second-Back-inside-1-s case was not exercised. Lane A may close as recorded or ask for one inside-window cycle.
- #282: keep open; the boot window was not measured.
- #301: keep open; no phone number.

Issue-body edits made this session: the stale "after CHORE-846 ... merge" wording in #195 and #282 now says both are merged on main and the measurement is owed, not blocked.
