# #2396 Note 9 probe pass P1 to P5: does a .rtb restore keep running when the app is in the background, 2026-12-20

Refs #2396, #2111. Docs-only. Probe plan: `Agents/stages/2396/SIZING.md` section 6. No application code changed; P6 to P8 not run.

## 1. Answer in five lines

1. **The keep-alive foreground service runs while the app is Home'd or the screen is off** (MEASURED, 2 arms, 450k restore): `KeepAliveService` `isForeground=true` in every one of 7 snapshots per arm; the app process sits at `prcp F/S/FGS` (fg-service), the WebView renderer at `prcp F/ /FGS`.
2. **The restore still stops.** Disk writes (`df /data` every 16 s, independent of the page) run at about 52 MiB/s in front, slow to about 22 MiB/s for about 70 s after Home or screen-off, then stop completely until the app is in front again or the screen is on again (MEASURED, both arms, both builds).
3. **A partial wake lock does not help** (MEASURED P3/P4, scratch build B: `PARTIAL_WAKE_LOCK 'rtbprobe:scratch'` held by the app in every snapshot, `dumpsys power`): identical slow-then-stop curve in both the Home arm and the screen-off arm. Option C (wake lock) is not supported by this evidence.
4. **Renderer OOM state is not the cause** (MEASURED P5): the renderer is at foreground-service priority the whole time, not below the app process. M3 (OS deprioritises the renderer) is not indicated; M1 (CPU suspend) is not indicated either (the Home arm has the screen on and stalls too, and a held wake lock changes nothing). What remains is M2, hidden-page throttling or freezing in Chromium/WebView (INFERRED by elimination; the layer itself was not measured).
5. **Recommendation: none of C. Not D yet.** Staging B+G (restore-specific notice, 2 h gap, hidden-state line) stays right because the restore cannot be kept alive from the native side with what exists. D (audible page) is the only candidate left that targets M2 and needs P6 first; lane A decides whether to run P6.

## 2. Inputs

| Item | Value |
|---|---|
| Source | `origin/main` `f746ac27ea52e70493682c7d2e2da2f33ae7eca8` (contains #2145). Detached throwaway worktree, clean tree, `git diff --ignore-cr-at-eol` empty for build A; build B differs by exactly one added line in `KeepAliveService.onCreate` (`newWakeLock(PARTIAL_WAKE_LOCK, "rtbprobe:scratch")`, acquire 1 h, not reference counted); only that file plus eol churn in `AndroidManifest.xml` and `gradlew`. Scratch code never committed or pushed; the worktree was removed. |
| APKs | `-Kind release`, test-signed (`sign-install.ps1 -SignOnly`), not the release key. A sha256 `360CC15AC66334921241CDEAF58AA39D7F7EBB3F62C5F1C613A76645D495182C`; B sha256 `0FC62015C154511395D77237913E3A632398B1EA2EA0FC5B56BDC6F29D030C08`. Device `base.apk` read back equal to the pin for A (helper) and B (`apk-readback`, match=yes). Not MEASURE builds: the page-side `restore-timing` log was not available. |
| Device | Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N, Android 10, WebView Chrome/156.0.8078.47), leased (`rtbprobe-dev`), through adbg, Wi-Fi off read back by `net-status` at start and after the CDP attach, USB power, synthetic data only. The installed release-signed app had a different signer: uninstall plus install under MC-3874, recorded. |
| Fixtures | Synthetic `.rtb`: 50k assets (4,567,097,742 B) for the first run, 450k assets (41,110,218,419 B, 39,111.9 MiB to copy) for the probe runs; pushed to the app's external files folder (the route that works; `/sdcard/Download` does not). File chosen with the guard's `file-chooser` over CDP on the legacy panel (Settings > Backup & Files > load local backup); the new "Restore from a backup file" row is behind the settings-shell preview toggle and was not used. |
| Sampler | One script (`arm.js`, scratch) per arm: key events at fixed offsets from the first counter, CDP counter read and `df /data` every 16 s, `dumpsys` snapshots (activity services of the package, notification, power, activity processes, `ps -A`) at the marked points. |
| Timeline per arm | T0 first counter; HOME at about +31 to +33 s; `am start` MainActivity at +331 s; SLEEP at +452 s; WAKEUP at +752 s; stop at +900 s. |

## 3. Why the first run was not enough (50k)

Run A (50k, build A): the restore went from first counter to finished in about 100 s (about 50 MiB/s; the 0.1.1 measurement of 7.4 MiB/s is not this build). HOME at +33 s; the card was gone at +97 s with the app still Home'd and the app on its home screen with one character afterwards. KeepAliveService was foreground at +20 s after HOME and gone by +150 s (it stops when the restore ends). That fits section 4: about 70 s of slowed background running is enough to finish a short restore, so a restore under about 2 GiB of remaining work completes even when Home'd; the 450k arms below are the discriminating runs. Raw: `runA`.

## 4. P1 and P2 on build A (450k)

df is the independent write signal (the page counter froze at HOME while writes continued about 70 s more, so the card text is not a trustworthy progress signal while hidden; this matches the burst on return noted in `Findings-2026-12-16-restore-slow-450k.md` section 5).

| Phase | Offset | Writes (`df /data`, per 16 s step) | Page counter text |
|---|---|---|---|
| In front | 0 to 33 s | +896, +852 MiB (about 52 MiB/s) | advancing |
| Home, screen on | 33 to 100 s | +382, +372, +368, +165 MiB (about 22 MiB/s, then dropping) | flat from +35 s at 3,551.0 MiB |
| Home, stopped | 117 to 330 s | +2 then 0 MiB every step | flat |
| In front again | 331 s on | resumes at once | 5,631 MiB at the first sample after the return, then about 50 MiB/s |
| Screen off (SLEEP) | 452 to 527 s | +586, +341, +332, +291, +21 MiB | flat at 11,047.1 MiB from +462 s |
| Screen off, stopped | 543 to 750 s | 0 MiB | flat |
| After WAKEUP | 752 s on | resumes (12,636 MiB at +760 s, about 50 MiB/s) | advancing |

P1 service state: `dumpsys activity services io.github.yor42.risutanium` shows `ServiceRecord .../.KeepAliveService`, `isForeground=true`, `foregroundId=7421`, channel `keepalive`, in the front0, home20, home150, home290, front-after, sleep20, sleep150 and wake50 snapshots. The notification record exists (the title text is redacted by the dump, so the card wording was not read).

## 5. P3 and P4 on build B, wake lock held (450k)

`dumpsys power` in every snapshot: `PARTIAL_WAKE_LOCK 'rtbprobe:scratch' ... uid=10493 pkg=io.github.yor42.risutanium` (held for the whole run, ACQ -1 m 30 s to -11 m 31 s in successive snapshots). Writes after HOME: +899, +808, +388, +371, +374, +102, +2, then 0 (stop at about +118 s). After SLEEP: +866, +573, +352, +345, +277, +54, then 0 (stop at about +540 s). The counter froze at 3,185.8 MiB (Home) and 10,784.7 MiB (sleep) and resumed after the front/wake events like build A. **Same curve as A: the wake lock changed nothing.** (`dumpsys power` also showed `mWakefulness=Dozing` and `Display Power: state=OFF` in the sleep arm of build A.)

## 6. P5 process state (build A, `dumpsys activity processes`, LRU lines)

| Moment | App process | WebView renderer (our sandboxed process) |
|---|---|---|
| In front (front0, front-after, wake50) | `fore T/A/TOP` (top-activity) | `fore T/ /BTOP` (service) |
| Home (home20, home150, home290) | `prcp F/S/FGS` (fg-service) | `prcp F/ /FGS` (service) |
| Screen off (sleep20, sleep150) | `prcp F/A/FGS` (fg-service) | `prcp F/ /FGS` (service) |

The other apps' renderer is `cch B/ /CACC`. Ours is never below the app process, and neither is cached. The `ps -A` rows show both processes in state `S` at every snapshot. No process was killed (same app pid throughout; the 450k restore was still running at the end of build B's run at 20,442.8 MiB).

## 7. What this does and does not establish

- MEASURED, one phone (Android 10), one build lineage, one run per arm (two builds, the second a replicate of the curve): the foreground service holds the process at FGS priority and the restore still stops about 70 s after the page is hidden or the screen goes off, and resumes at once on return. A partial wake lock, the only native lever in the repo's existing pieces, has no effect.
- INFERRED: the layer that stops the page is Chromium/WebView hidden-page behaviour (M2). The same shape appears on the Fold 7 E3 run (3 to 5 times slower for about a minute, then no progress, `Findings-2026-12-18-2111-e3-50k-fold7.md` section 3), so the stop is likely not Note 9 specific, but that is not measured here.
- NOT MEASURED: whether an audible page, a foreground-service-bound WebView setting or a Rust-side job keeps it going (P6, F). API 35 dataSync timeout (Android 10 cannot exercise it). The 2 h token expiry (P8). Swipe from recents (P7). Notification wording (the dump redacts the title).
- The first fixture finishing in 100 s shows the stop only matters for restores that need more than about 70 s of background time; a library near the 450k size needs about 13 minutes in front on this build.
- The file-chooser route hands the app a path-backed `File`, not a system-picker `content://` source (as in the 2026-12-16 findings, section 2).

## 8. Disclosures

- The first helper start failed on `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (release-signed app on the phone vs the test-signed probe). Under BRIEF-TEMPLATE section 5 (MC-3874) the runner uninstalled the app, which held only synthetic data, and installed build A; the helper's start census then differed from its own baseline because the baseline was taken without the app. The orchestrator accepted it; the final `end` ran with no baseline and judged the census by class (status ok, released, `needsReset` false).
- The runner for build B briefly wrote the lease token into a scratch script and deleted it; a recursive search of the run folder afterwards found no file containing it.
- `fixture-push.ps1` cannot target the app's external files folder; the guard `push` form was used. Pushes took 1,152 s (450k). The app's estimate dialog showed 63.8 GB free before the 450k restore.
- Final state: fixture removed by exact name, forward removed, `reverse --list` empty, Wi-Fi off, `pm clear` by the helper `end`, lease released. The android-build lease and heavy-job slot were released after the builds.

## 9. Evidence

Scratch, not committed (`%TEMP%\risu-b715\rtbprobe\`): `runA`, `runA3`, `runB3` (`series.csv`, `df.csv`, `events.csv`, `snap/*.txt`, `result.md`, `adb-commands.log`), `A-git-*`/`B-git-*` (pre-build status and ignore-eol diff), `build-driver.log`, `probe-A.apk`, `probe-B.apk` and their hashes. Raw `dumpsys` dumps contain other apps' notification and wake-lock lines and stay outside the repository.
