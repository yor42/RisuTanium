# #2396 probe P6: does an audible page keep the .rtb restore writing in the background on the Note 9, 2026-12-20

Refs #2396, #2111. Docs only. Follows `Findings-2026-12-20-2396-restore-background-probes.md` (P1 to P5, PR #2420) and `Agents/stages/2396/SIZING.md` (probe row P6, option D). No application code changed in this PR; P7 and P8 not run.

## 1. Answer in five lines

1. **MEASURED: with the keep-alive tone playing during the restore, disk writes did not stop in either arm.** Home arm: writes held at about 21 MiB/s for the whole 240 s hold (13 consecutive 16 s steps of 331 to 372 MiB), where the P1 runs dropped to 0 about 70 s after Home. Screen-off arm: about 18 MiB/s for 220 s (275 to 340 MiB per step), where P2 dropped to 0.
2. **The page is still slowed while hidden.** About 21 and 18 MiB/s against about 50 MiB/s in front (48 MiB/s on return, 43 MiB/s after wake). The restore advanced but at 35 to 40 percent of front speed. The card's MiB counter text stayed frozen at 3,249.4 MiB (Home) and 10,705.5 MiB (screen off) while `df /data` rose by several GiB, so the counter is not a progress signal while hidden (as in P1/P2).
3. **The page JS kept running.** The tone element stayed `paused=false`, `currentTime` advancing, `document.visibilityState` `hidden` in 30 of 43 samples; CDP answered every sample, including with the screen off (`mWakefulness=Dozing`, display OFF).
4. **The keep-alive foreground service was also running** (`isForeground=true`, app at fg-service priority), as in P1/P2, so this is "service plus tone", not tone alone (see section 6). Audio side effect measured: the app holds **permanent audio focus (`gain: GAIN`)** via Chromium's `AudioFocusDelegate` while the tone plays.
5. **Recommendation to lane A: D works on this phone and removes the stop; it does not restore front speed and it costs an audio-focus grab.** Build D (audible page during restore) is a viable Tier 1 to 2 option, after a decision on the audio-focus side effect and on a second device/OS. If the speed loss matters (a 450k restore would take roughly 25 minutes hidden against 13 in front), the move to a native or resume design (F, E) remains the only route to front speed. Section 7 lists what is not measured.

## 2. Inputs

| Item | Value |
|---|---|
| Source | `origin/main` `5f3da106ba6c373bb6536aac242831e82b2fc476` (contains #2145 and #2401). Detached scratch worktree outside this branch, `git status` before the patch clean, never committed or pushed, removed after the build. |
| Scratch patch | One file, `src/ts/process/memory/busyActions.ts`: import of `createKeepAliveAudio` (`src/ts/keepAliveAudio.ts`, 20 Hz, about -57 dBFS, 10 s loop, played at full volume); in `beginBusy`, for kind `backupLoad` only, `play()` right after `holdKeepScreenOn()`; in the handle's release, `pause()` (any kind). It writes `window.__pas` (`playing` or `err:<name>`) so the sampler could read state. Pre-patch and post-patch `git status` and `git diff --ignore-cr-at-eol` are saved in the scratch folder; the post-patch diff is exactly the three insertions above. |
| APK | `-Kind release`, test-signed, sha256 `F990BF705EAA6F2D14D484A6E6F15351BC207BE34B050443ED5E56C79918134D`; device `base.apk` read back equal (`apk-readback` match=yes). Not a MEASURE build (no `restore-timing` log). |
| Device | Note 9 phone 1 (`29f3cde9193f7ece`, Android 10, WebView 156), leased (`rtbprobe6-dev`), through adbg, Wi-Fi off read back by `net-status` at start and end, USB power, synthetic data only. Phone 2 was leased by another session. |
| Fixture | Same synthetic 450k `.rtb` as the P1 to P5 pass (41,110,218,419 B, 39,111.9 MiB to copy), pushed to the app's external files folder (1,134 s), size verified. Chosen with the guard `file-chooser` over CDP on the **legacy** "load local backup" row (the "Restore from a backup file" row is behind the settings-shell preview toggle, off on a fresh profile; same route as the earlier probe pass). |
| Sampler | `arm-p6.js` (scratch copy of the P1 to P5 sampler): CDP counter text and tone state plus `df /data` every 16 s; `dumpsys` of the package's services, notification, power, activity processes, audio, media_session, battery and thermalservice at marked points. |
| Timeline | T0 first sample; HOME at +31 s; `am start` MainActivity at +281 s; SLEEP at +331 s; WAKEUP at +581 s; stop at +720 s. **Holds are 240 to 250 s, shorter than the 300 s of P1/P2**, chosen so a working restore would not finish before the screen-off arm; the earlier stop occurred by about +117 s, so 240 s discriminates. The restore had started about 30 s before T0 (counter 1,700 MiB at the first sample). |

## 3. Writes (`df /data`, per 16 s step), build C

| Phase | Offset (s from T0) | Writes | Rate (mean of steps) | Page counter text |
|---|---|---|---|---|
| In front | 0 to 30 | +891 MiB | about 54 MiB/s (one step) | advancing |
| Home (screen on) | 50 to 270 | +331 to +435 MiB per step, 13 steps, never below 331 | 20.9 MiB/s | flat at 3,249.4 MiB from +36 s |
| Front again | 290 to 330 | +597, +795, +783, +601 | 48.3 MiB/s | 9,507 then 10,705 MiB |
| Screen off | 350 to 570 | +333 down to +275, then +337 | 18.3 MiB/s | flat at 10,705.5 MiB |
| After WAKEUP | 600 to 720 | +728, +824, +786, +767, +690, +629, +612, +624 | 43.0 MiB/s | advancing to 20,625.7 MiB |

Compare P1/P2 (build A, no tone): about 22 MiB/s for about 70 s after Home or sleep, then 0 until the app is in front or the screen on. Same slowed rate here, but **without the drop to 0**. Total written in the run about 18.6 GiB, restore still running at the end (20.6 of 39.1 GiB by the page counter after wake).

## 4. Page and process state

- Tone state from CDP every sample: `pas=playing`, `paused=false`, `currentTime` advancing (it resets at the 10 s loop); `vis=hidden` for the 30 samples between HOME and the return and between SLEEP and wake.
- `dumpsys activity services`: `KeepAliveService` `isForeground=true` in the Home and screen-off snapshots. `dumpsys activity processes`: app `prcp F/S/FGS`, WebView renderer `prcp F/ /FGS` (same as P5).
- `dumpsys power` in the screen-off snapshot: `mWakefulness=Dozing`, `Display Power: state=OFF`.
- CDP answered every sample (the JS thread and CDP were reachable throughout, including with the screen off).

## 5. Side effects measured

| Item | Result |
|---|---|
| Audio focus | `dumpsys audio`: the app's `AudioFocusDelegate` holds focus with `gain: GAIN` (permanent, not transient or may-duck) from the first play (request logged 23:29:56) and in both the Home and screen-off snapshots; its release at restore end was not read. Any other app's playback would lose focus for the whole restore. Not tested with another app playing (none was installed in use). |
| Media session | `dumpsys media_session` lists the package's session; `state=null` in both snapshots. The media notification card itself was not read (the notification dump redacts titles); whether Chromium posts a media notification for this element was not observed. |
| Autoplay policy | `play()` from the scratch code ran with no error (`playing`), started in the restore flow after confirm dialogs and a CDP file chooser, i.e. not directly in a tap handler. The page had earlier received real taps (sticky user activation); whether a boot restore or opened-file restore with no prior tap is allowed is NOT measured. |
| Thermal and battery | Battery temperature 32.5 C at start, 36.8 C at the end; `thermalservice` CPU 46.0 C to 52.5 C with thermal status 0 then 1 at the final snapshot; charge 100 percent on USB throughout. P1/P2 runs of the same length ended at 34.0 C and (wake-lock build) 35.3 C to 36.2 C, so C ran no hotter in a way this probe can distinguish. Two-phone thermal A/B rule (cool-down caps) was not run: this is a presence/absence probe, not a timing comparison, and phone 2 was unavailable. One sample per snapshot; no battery-drain measurement. |

## 6. What this does and does not establish

- MEASURED, one phone (Android 10), one run, one build lineage: an audible page (the existing 20 Hz keep-alive tone) with the foreground service running keeps the restore writing while hidden and while the screen is off, at about 35 to 40 percent of front speed, and does not stop.
- INFERRED: the page is not frozen but throttled while hidden; the 20 MiB/s rate equals the slowed phase seen for 70 s in P1/P2, so the audible exemption removes the later freeze but not the throttle. The mechanism layer (Chromium page lifecycle or timer throttling) was not measured.
- NOT MEASURED: the tone alone without the foreground service (the service ran in every arm; its effect cannot be separated), a different Android version (Fold 7, Android 17) or WebView, a restore beginning while hidden (boot restore, opened file: the foreground-service start rule and the autoplay rule may both refuse), a run past the 2 h token expiry or the API 35 dataSync cap, the audio-focus effect on another app playing, battery drain over a full restore, whether the media notification appears, and a second replicate (one run per arm).
- Fixture size: 450k is the largest tier; smaller restores finish within the 70 s that already works without D (P1 first run).

## 7. For lane A

Recommendation (not a decision): D is the cheapest working fix on the evidence. Before building it, decide (a) whether holding permanent audio focus for the length of a restore is acceptable product behaviour, (b) whether the restore must also work when started hidden, and (c) whether the roughly 2.5x slower hidden restore is acceptable; a Fold 7 check (maintainer-run, observation only) of "tone plus service keeps progress" is the missing second data point. If (a) or (c) fails, the remaining route is F (native loop) or E (resume cursor), as in SIZING section 4. B+G (guard, merged in #2401) stays right either way.

## 8. Disclosures

- Phone 1 install hit `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (a differently signed app); under MC-3874 the runner ran one `uninstall` and installed build C; the helper `start` census was not run (the runner ended with the helper `end`, baseline absent; end census clean by class, `needsReset` false).
- The runner sent one mis-formed `shell forward --remove` (exit 127, no effect) and four refused calls (a `--out` after `--`, two stale locates exit 99, one off-screen locate exit 6); no input landed in another app.
- The `pm clear` ended the restore and took over 120 s; the lease record read `lease-expired` meanwhile and a renew was granted afterwards.
- The first dispatch of step 6 stopped because the new settings row was not visible (preview off); the legacy row was used on the orchestrator's instruction.
- Final state: fixture removed by exact name (verified absent), forward removed, `reverse --list` empty, Wi-Fi off, `pm clear`, helper `end`, lease released. The android-build lease and heavy slot were released after the build. The scratch build worktree was removed.
- No MC entry recorded (no ruling occurred); no `Agents/mc/rtbprobe6.md`.

## 9. Evidence

Scratch, not committed (`%TEMP%\risu-b715\rtbprobe\p6\`): `runC` (`series.csv`, `df.csv`, `events.csv`, `snap/*.txt`, `result.md`, `adb-commands.log`, `census-end.txt`), `probe-C.apk` and `probe-C.sha256`, `C-git-status-pre.txt`, `C-git-diff-pre.txt`, `C-git-status.txt`, `C-git-diff-ignore-eol.diff`, `build-driver.log`, `patch.mjs`, `arm-p6.js`. Raw `dumpsys` dumps contain other apps' lines and stay outside the repository.
