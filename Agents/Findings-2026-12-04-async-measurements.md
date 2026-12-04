# Findings 2026-12-04: #931 leftover Note 9 rows (png/jpeg encode cross-check done; D-301-SAVE repeat and second export NOT RUN)

Follow-up to `Findings-2026-11-28-async-measurements.md` (PR #947) and `Findings-2026-11-28-owed-rows-note9.md` (PR #955). Measurement only: no application code changed, no product decision made (no MC entry). Refs #931; nothing is closed by this document.

The maintainer chose "run the leftover rows" for this session. The leftover set was: D-301-SAVE with n of 2 to 5 cold runs, a second ExportWriteCall export, a png/jpeg `toBlob` cross-check on current main, and the optional sub-step marks in `checkNewFormat`/`previousOfTree` and the rtb longtask observer. Only the png/jpeg cross-check produced data.

## Method and build identity

- Device: Note 9 phone 2 (SM-N960N, serial 2ac80128013f7ece), Android 10, WebView Chrome/156.0.8078.47, synthetic data only, Wi-Fi off (`net-status` read `wifi_enabled=off associated=no validated=no` at the start of every run and at the end of runs 1 to 3; run 4 made no device call after its start read).
- Build: MEASURE release APK (`-Measure`, a measurement build, never the release key) of origin/main `215978d8f6988371c3fb3a2f102b87515a07322c`, built in a scratch worktree with `dirty=false`. Unsigned APK SHA-256 721108077CEBBF88EE4A71032A20CD43F7D6D791F8229BB4328F3108E9684969; signed with the persistent test key (certificate SHA-256 69c387cd...29aaf), signed APK SHA-256 104902B9E2B6E8A19E3ACF14986EC3894021E4B51E59220D7FA49DCBDA449BDB, installed in place by `sign-install.ps1` and again by the reset helper's `install -r`. The install step's own result.json records its head as dirty (the main checkout), the build's `dirty=false` is the build's. The origin/main commit contains the #1173 fix (`e2fe44da2`, merged via PR #1177: png/jpeg canvases encode with `toDataURL`).
- Dispatch: four device-runner dispatches in sequence (orchestrator-reported dispatch ids `t931-dev1` to `t931-dev4`, lease requests `t931-phone`, `-phone2`, `-phone4`, `-phone5`), one at a time under a phone lease; a fifth lease request was withdrawn while waiting (orchestrator-reported; the controller lease log is not kept in the run files). Raw files are under `%TEMP%\risu-931\run-1` to `run-4` (not in the repository).
- Battery 29.6 to 30.9 C throughout; CPU thermal zones are unreadable without root, so only the battery half of the thermal gate could be read (a gap). No timing window of D-301-SAVE ran, so the gate was never needed.

## Row C: png / jpeg / webp encode on synthetic canvases (run-3, n=5 per cell, ms per call)

Probe over CDP in the running app page, app in front and no picker open. Canvases hold seeded noise (LCG seed 931). Each async call carried a 20 s timeout; none timed out. Call order in each list is call 1 (first) to call 5.

Synchronous `canvas.toDataURL` (the path `src/ts/media/avatarThumb.ts` uses since #1173 (PR #1177); the source calls `toDataURL('image/webp', 0.85)` with a `toDataURL('image/png')` fallback):

| Size | Format | Calls (ms) |
|---|---|---|
| 64 | png | 4.9, 12.7, 3.0, 3.3, 2.5 |
| 64 | jpeg 0.85 | 2.3, 1.1, 0.7, 0.8, 0.6 |
| 64 | webp 0.85 | 13.9, 11.0, 9.4, 7.5, 7.8 |
| 512 | png | 176.7, 45.9, 38.5, 29.7, 27.8 |
| 512 | jpeg 0.85 | 36.2, 22.5, 22.1, 22.5, 18.7 |
| 512 | webp 0.85 | 160.6, 107.0, 108.1, 108.5, 108.4 |

Asynchronous `canvas.toBlob` and `OffscreenCanvas.convertToBlob`:

| Size | API | Format | Calls (ms) |
|---|---|---|---|
| 64 | toBlob | png | 181.9, 40.0, 4012.6, 4026.0, 4014.0 |
| 64 | convertToBlob | png | 4049.8, 4041.7, 4043.7, 4040.7, 4055.1 |
| 64 | toBlob | jpeg | 4011.6, 4010.8, 4010.3, 4011.3, 4011.0 |
| 64 | convertToBlob | jpeg | 4037.3, 4038.8, 4036.4, 4037.4, 4039.0 |
| 64 | toBlob | webp | 42.5, 33.4, 27.8, 24.7, 23.3 |
| 64 | convertToBlob | webp | 40.4, 42.9, 44.0, 43.9, 52.7 |
| 512 | toBlob | png | 4102.8, 4156.6, 4190.4, 4154.1, 4172.4 |
| 512 | convertToBlob | png | 4177.8, 4185.5, 4179.2, 4169.4, 4185.3 |
| 512 | toBlob | jpeg | 4110.3, 4101.5, 4112.5, 4105.0, 4094.5 |
| 512 | convertToBlob | jpeg | 4087.4, 4106.2, 4102.9, 4104.9, 4100.5 |
| 512 | toBlob | webp | 278.0, 131.2, 125.7, 136.0, 122.0 |
| 512 | convertToBlob | webp | 117.5, 123.7, 123.9, 113.6, 155.0 |

Observations (not interpretation):

- Every async png and jpeg call from the third `toBlob` png call on, and every `convertToBlob` png and jpeg call, took about 4.0 s at 64 px and about 4.1 to 4.2 s at 512 px. The time barely depends on the pixel count (64 px against 512 px differ by about 2 percent), and the first two `toBlob` png calls at 64 px (181.9 and 40.0 ms) did not show it.
- webp is fast on both async APIs (23 to 53 ms at 64 px, 113 to 278 ms at 512 px), and every sync `toDataURL` call is fast (at most 177 ms, at 512 px png on the first call).
- This reproduces the 4.0 s png/jpeg `convertToBlob` figure of run F on a different build (tree cdf3c3824 then, origin/main 215978d8f now) and extends it to `toBlob`. The cause is not isolated: whether it is a fixed per-call delay in the WebView's async encoder queue or something else was not tested.

- Run 2 attempted the full probe (async included) while the DocumentsUI chooser covered the app: the async calls did not return within about 400 s and were killed. Its synchronous-only rerun with the chooser open read 512 px webp about 400 ms and png about 74 ms, against about 108 ms and 28 to 46 ms in run 3 (app in front). Foreground state therefore changes sync timings by 2 to 4x, so the sync figures above are for the app in front. Everything here is one phone, one build, one probe session (n=5, one seed).

## Rows not run

| Row | Result | Reason |
|---|---|---|
| D-301-SAVE cold runs r2..r5 | NOT RUN | The import of `s301-fixture.bin` through the app's restore flow was never completed. Attempt 1: a DOM `el.click()` on "Restore a backup" ended on the first-boot "No saved data was found" notice with no file input. Attempt 2 (real CDP input): the Samsung chooser opened on "Recent" and the single permitted tap could not reach the fixture. Attempt 3 (navigation taps allowed): the chooser opened on Downloads but the fixture row was not visible; no push step ran in that run, so its absence is the likely but unconfirmed cause (presence on Downloads was not checked). Attempt 4 (push first): the reset helper refused `--stranded` for packages that the grant lists as both stranded and standing (exit 1, "Cannot mark ... stranded") and the run stopped before any device change. A fifth lease request waited behind two other sessions (phone 1 held, a request queued ahead) and was withdrawn. |
| Second ExportWriteCall export | NOT RUN | Needs the S3d4 fixture library from the D-301-SAVE import. |
| Sub-step marks in `checkNewFormat` / `previousOfTree` | NOT RUN | Needs a build with extra measure marks (a code edit in a scratch tree); not attempted. |
| rtb export and restore longtask observer | NOT RUN | Optional; not attempted. |

Existing D-301-SAVE data stays the n=1 pass of run F (longest tasks 130.4, 207, 192.5 and 207 ms; the Undo-all window missed the 200 ms target by 7 ms on that one run), so the 200 ms question for Undo all is still inconclusive.

## Per-candidate verdicts (cumulative with the two earlier findings)

- png/jpeg async encoding on a worker or via `toBlob`/`convertToBlob`: drop as a speed path on this WebView. Each call costs about 4 s regardless of size, while sync `toDataURL` is 1 to 177 ms; the #1173 `toDataURL` route is the measured fast one. The 4 s cause stays open as a diagnostic, worth a ticket only if a later feature must use the async API.
- webp async encoding in a worker (`convertToBlob`/`toBlob`): feasible, 23 to 278 ms in the cells measured.
- D-301-SAVE for #301: no verdict change; still n=1 and the Undo-all window inconclusive. One cold-run set of n of 2 to 5 is still owed.
- Second ExportWriteCall export, the `checkNewFormat` sub-step marks and the rtb longtask observer: no data; no verdict.
- All other candidates keep the verdicts in `Findings-2026-11-28-async-measurements.md` and `Findings-2026-11-28-owed-rows-note9.md`.

## Owed rows

- D-301-SAVE n of 2 to 5, then the second export, both need the fixture import. A future run should push the fixture before `pm clear`, reach the chooser with real CDP taps, navigate to Downloads inside the chooser (it opened on Recent once and on Downloads once) and tap the one fixture row, and start the reset helper without `--stranded` when the census only shows packages the grant already lists.

## Incidents

- Phone 2 is flagged `needsReset` (released-unchecked after the run-4 stop, no device change in that run); the next holder's reset helper clears it. Orchestrator-reported: phone 1 was granted briefly to this session's third lease request, released unused, and flagged `needsReset` by that release.
- After the reset helper `end` released the lease in run-2, the runner ran one read-only `net-status` through the guard. It printed Wi-Fi off and not associated.
- Run-3 left the DocumentsUI chooser open on Downloads and the app in the onboarding Welcome step with no library; run-2 left the chooser open on Recent. The reset helper `end` ran each time.
- The guard refused `--out` placed after `--` for `screencap` (exit 2, no file); the working form puts `--out` before the `--`. A first `Restore a backup` click at CSS y 846 landed outside the 773 px viewport and hit nothing.
- In run 1 fixture-push reported the main checkout's head (6462bc12e, dirty) rather than the pinned build's commit; in run 2 it reported 215978d8f clean. The build identity above comes from the build `result.json`.
- A hung background shell started by this session was stopped by its task id; it held no device resource.
