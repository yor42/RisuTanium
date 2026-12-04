# Findings: phone batch B, owed Note 9 rows of #372, #303, #255 and #197 (plus the #349 tracker upkeep)

Date 2026-12-04. Session: phone-batch-b (orchestrator; four `sonnet-coder` device runners d0 to d3, one at a time on phone 2, observations only). Refs only: #255, #197, #349, #372, #303; lane A decides every closure. No application code changed.

Raw files stay in `%TEMP%\risu-phone-batch-b\` (not committed): runner results `d0-result.md` to `d3-result.md`, the briefs `common-phone.txt` and `brief-d0..d3.txt`, the guard log `run\adb-commands.log`, start and end census in `run\`, the fixtures and generators in `fx\`, `d0\` to `d3\` (scripts, raw traces, 9 CPU profiles in `d1\traces`), screenshots in `shots\`. Screenshots are not committed.

Judgement scale: PASS (the row's own clause was observed to hold), FAIL, NOT RUN, OWED, or OBSERVED (a measurement with no stated threshold). Runners recorded observations only; every judgement below is the orchestrator's.

## 1. Build, device, lease

| Item | Value |
|---|---|
| Source | origin/main `215978d8f6988371c3fb3a2f102b87515a07322c` (merge of #1277), built in a scratch detached worktree under `%TEMP%` (`node_modules` junction, the two gitignored generated Android items copied in) |
| Build | `build-apk.ps1 -Kind release` (NORMAL): `commit.head` as above, `dirty: false`, verdict pass. The sign step reports `dirty: true` for line endings only (`git diff --ignore-cr-at-eol --stat` printed no changed lines) |
| sha256 unsigned | `74F1196718AE5E6E62997CC0B7563A76866835BCA758B34E88884A84A31C9743` |
| sha256 signed (test key `69c387cd...a29aaf`, `sign-install.ps1`; a TEST build) | `38A8B2F0B54F75B6F2A36A0BABCBD060C31DBF9868A3EEABDACA2F663F585A36`; helper `start` read the installed hash back |
| Device | phone 2, SM-N960N (Exynos 9810), serial `2ac80128013f7ece`, Android 10, WebView 156.0.8078.47, viewport 411x773 CSS px, DPR 2.625 |
| Leases | `pbb-build` (android-build, queued behind phone-batch-a, released when the unsigned hash was recorded); `pbb-phone` (note9, ports 6310-6329; the grant was phone 2 with `resetRequired`, done by helper `start`; renewed in the background; helper `end`: census equal to the baseline, `needsReset false`, released) |
| Heavy-job slot | slot A for the APK build, removed after it |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at the start of every dispatch and at the end of the last one; `reverse --list` empty at the end |
| Thermal | battery 31.2 to 33.7 C across all runs; the 38 C wait and 40 C stop were never reached |

## 2. Deviations and incidents (named)

1. The runners were registered as `sonnet-coder` (the policy role for UI-reading device rows). One registration (d1) was left unfinished until d2 needed its resources; the `finish` ran then.
2. My first background lease renewer had a logging bug (a `Substring` exception after each renew call); the renew call itself ran every loop and the lease never lapsed (`renew` calls returned `granted`).
3. d2 took one screencap while the system picker was in front (`shots\d2-03-explore-60m.png`); not opened or described. d0 took one picker screenshot (`d0-02-picker.png`, Recent list); not described.
4. d2 ran `dumpsys diskstats` (not package-scoped); only the free-space line was kept. d3 ran a glob `ls` of `/sdcard/Download`, which printed ten older fixture names; none opened (playground phone, allowed, but the glob form is not the exact-name form).
5. d3 pressed Send to get a `<video>` element; the app attempted a provider request and showed a DNS-lookup error with Wi-Fi off, so nothing left the phone. The host the app tried was not read.
6. d3 added a `pm clear` before row F's attach (synthetic data only); d3 overwrote four of its own screenshots (name collisions).
7. d0 answered the app's two restore confirmations "yes" on every repetition, so each repetition really restored the synthetic `mock.bin` and reset the UI language to English; the language was set to Korean again before each of reps 2 to 5.
8. More incidents with no state effect, from the runners' own lists: d2 ran CDP evaluate while the app was hidden in its third D4 run (22 s) and its `diskstats` output also printed an installed-package list (not copied); d1 turned Studio (preview) on and back off (the stored key now reads the string "0" instead of null) and had two guard shape refusals; d3 ran a recursive host `*.mp4` search (names only), stopped early export and restore attempts (no file written, no data changed) and left one polling script running until its own timeout; d0's `tb.mjs tree` output contained other apps' notification text (not used).
9. d1 found no host copy of `s3d4-fixture.bin` and regenerated it; its sha256 matches the brief (`e039e8c9...dd35`).

## 3. Rows

### #372: TalkBack focus after the import file pick (DQ-R6-A, Stage 0 diagnostic), OBSERVED, symptom reproduced

Release APK above, phone 2, TalkBack on through tbdriver gestures only. Five repetitions (rep 1 on the first-run Welcome restore, reps 2 to 5 on Settings > Backup & Files > load a backup file). Both flows put two 예/아니오 confirmations in front of the picker; the 취소 button the issue names is part of the progress card that appears after the pick.

| Rep | Readings after the pick | (a) window | (b) DOM | (c) TalkBack focus |
|---|---|---|---|---|
| 1 | about 6.0 to 6.3 s (the `activate` call blocked 5.4 s; the restore had already finished) | app MainActivity | `BODY`; 취소 count 0 | null (input focus on the WebView) |
| 2 to 5 | 0.37 to 0.91 s on a stopwatch that started before the pick gesture (the gesture returned at 0.27 to 0.31 s) | app MainActivity (all four) | `H2` (name length 7); 취소 present and visible (all four) | `com.android.documentsui:id/item_root` (the picker's row, window 11992), a11y-focused (rep 2 raw file shows bounds; reps 3 to 5 same class lines) |

Reading: in the four repetitions where 취소 existed, window focus and the DOM were in the app but TalkBack's accessibility focus was still on the closed picker's row; it was never on 취소 in any of the five readings (null in rep 1, the picker row in reps 2 to 5). This matches the issue's report. Limits: readings stop at about 0.9 s (a later move was not looked for), one phone and one TalkBack build, the repetitions restored a profile each time, and the issue's done-when (focus lands on 취소 in two repetitions) is for the future fix, not this diagnostic. Settings `tts_default_synth`, `enabled_accessibility_services`, `accessibility_enabled` were read before (null, null, 0) and after (null, null, 0).

### #303: CPU profile of the D1a/D1b/D1c display-scan task, OBSERVED

Same recipe and metrics as the #292 phone leg (`Agents/Findings` evidence in `%TEMP%\risu-b715\b66\...\i292\device`), on phone 2 and the current main build, 3 profiled cold runs and 3 un-profiled control runs per window (in all three pairs the profiled D1b and D1c tasks were shorter than the controls, the opposite of what profiler overhead alone would give; D1a is mixed, so no overhead correction is applied). Longest task per window, ms:

| Window | profiled p1 / p2 / p3 | control c1 / c2 / c3 |
|---|---|---|
| D1a (mount) | 144.1 / 169.0 / 127.4 | 162.0 / 130.6 / 116.5 |
| D1b (run click) | 98.0 / 77.5 / 119.3 | 184.0 / 194.1 / 140.1 |
| D1c (undo refresh) | 111.3 / 93.4 / 126.4 | 195.6 / 187.8 / 168.6 |

No longest task passed 200 ms in this run (largest 195.59 ms, D1c c1). Phone 1 on the earlier build measured 177 to 212 ms (D1a), 137 to 205 ms (D1b) and 192 to 210 ms (D1c), so this is not a like-for-like pass: other phone, other build, three runs, margins of 4 to 83 ms on the control values.

Profile of the single longest task per window (9 `.cpuprofile` files, sample coverage 96 to 100 percent): `Te` in `StudioToggleUses.js` (minified, line 1) has the largest self time in all nine profiles, but it is not the whole task. Self time of `Te`: D1a 70.1, 78.2, 71.6 ms of 144, 169, 127 ms (about 49, 46 and 56 percent); D1b 35.1, 36.2, 51.1 ms of 98, 78, 119 ms (36, 47, 43 percent); D1c 36.5, 36.5, 46.4 ms of 111, 93, 126 ms (33, 39, 37 percent). The next largest self times are 5 to 25 ms (`Oe` 10.9, `remove` 25.2 for D1a p2, `yt` up to 14.2 for D1c p3, `get`, `(program)`), at most about 15 percent of a task. Which function is the deepest one holding more than half of the task by total time changes between runs: `Te` (D1a p1 and p3, 55 and 60 percent), `Oe` (D1a p2, D1b p2), `et` (D1b p1 and p3) and, for D1c, the Svelte runtime (`#h`, `Yr`, 51 to 55 percent); `Te`'s total share in D1c is 35 to 42 percent.

Reading for the issue's rule ("if one long task dominates, split the display scan"): the profile does not show a single stable dominant function. `Te` is the biggest single contributor (a third to a half of each task by self time, more in D1a) and the work around it is spread over the toggle-uses code and the Svelte flush, so the data neither clearly supports nor rules out a split. Whether to split when this build already sits under 200 ms on this phone is the maintainer's and lane A's call; no code was changed or split here. Limits: one phone, three runs per cell, CDP mouse clicks (not touch), minified names with no source line below line 1, and the D1a profile also covers the typing phase before the click.
### #255: D2 native avatar preview on the phone, D3 memory, D4 background, C2 CharX round trip (DQ-R4-A to D)

Fixtures: valid 4x4 PNGs padded to 104,857,600 B (100 MiB) and 62,914,560 B (60 MiB control) with a private ancillary chunk; a CharX with a 100 MiB video asset (`d2-bigasset.charx`). Hashes are in `d2-result.md`. Reference values recorded, not applied: the native preview cap of 10 s per file and the 128 MiB budget (MC-2088, amended 2026-11-17); the D1 scan of 1.499 s per 400 MP image (phone 2).

- **D2 time, OBSERVED.** From the pick tap to the new avatar decoded in the rail: 100 MiB first import 7.39 s; 60 MiB control first import 6.69 s (exploratory run); repeats of the same file (cache hits) 1.54, 1.55 s (100 MiB) and 1.05, 1.42, 1.05 s (60 MiB). The new `img` appeared in the same 250 ms poll as the "Imported 1 item" notice except in two runs (60 MiB row B: notice 5.49 s, image 6.78 s; the row D import: 9.45 s against 9.71 s), so no separate first-paint time exists. Times are ms after the tap call returned, about 0.5 s after the tap started. Logcat had 0 lines naming `avatar_preview` in all 13 captures, so the run cannot show from logs that the native module ran; the first-import thumbnail was a 795-character `data:image/webp` URL for the 100 MiB file and an asset URL for the 60 MiB file.
- **D3 memory, OBSERVED.** App process TOTAL PSS peak 397,228 KiB (100 MiB, baseline about 227,000 to 243,000 KiB) and 485,031 KiB (60 MiB control); app Native Heap peak 105,500 KiB (100 MiB) and 166,672 KiB (60 MiB); WebView sandbox TOTAL peak 667,241 KiB (100 MiB) and 499,374 KiB (60 MiB). The 100 MiB sampler had one 6.5 s gap in its samples (+7.99 to +14.49 s). The sampler's own adb load (about 0.8 s per call) ran during the import and may have shifted the timing. The 60 MiB control (the JS path) peaked higher in the app process than the 100 MiB file.
- **D4 background, OBSERVED (a possible defect for lane A).** HOME pressed at the "Save assets" step, hidden for about 24, 61 and 22 s: the package pid never changed (16541), the import finished while hidden ("Imported 1 item" on return), the CDP socket answered after return. After return the new character's rail avatar had `naturalWidth` 0 (a broken-image box with alt text "avatar") in all three runs; after a page reload all three decoded (data:image/webp, naturalWidth 4; first poll 1.0 s after the load, all images by 2.1 s). The logcat filter was `avatar_preview`, `FORTIFY`, `Fatal signal`, `lowmemorykiller` and `Inspector` only (0 lines each); no other tag was searched for a freezer or kill message.
- **C2 CharX export and re-import, PASS on the hash compare (asset hashes only).** The first export attempt used the character imported from a 100 MiB PNG avatar; its CharX was 4,261 B, so that padding does not travel with the avatar-only export and that card is not a C2 fixture. With the separately built CharX, the exported file (104,862,286 B) holds `assets/other/video/big.mp4` of 104,857,600 B whose sha256 equals the source asset's (`aad777ad...75f6`); the re-imported character re-exported with the same asset hash; presence after re-import was read from that second export, not from the UI.

### #197: DV-A attach about 1 GiB and DV-R restore with a 900 MiB inlay (DQ-R4-E, F)

PASS below means the clauses of the owed rows as PR #142 and the DQ-R4 brief state them (attach: progress chip from the start, draft chip follows, the video plays; restore: success, no renderer crash, playback), read by the orchestrator from the brief; the runner files carry observations only.

Fixtures: a real 10 s 320x240 H.264/AAC MP4 (host `ffmpeg` check printed 0 errors) padded with a `free` box before `mdat` (chunk offsets shifted), 1020 MiB (1,069,547,520 B) and 900 MiB (943,718,400 B). Both played on the phone.

- **DV-A, PASS on those clauses.** The chip text `Attaching d3-video-1020m.mp4: X / 1020.0 MiB` was present from the first poll with no gap (256 distinct values, 4 MiB steps), reached 1020.0 / 1020.0 at 146.0 s, the draft chip followed at 146.5 s, and the video played: after sending, `readyState` 4, `duration` 10, `currentTime` 2.98 after 3 s, 6.78 s two seconds after a seek to 50 percent, no `error` event, no `targetCrashed`. App PSS peak 265,523 KiB (baseline about 138,000 KiB), sandbox peak 312,827 KiB; the app pid never changed. Playback needed Send (see deviation 5).
- **DV-R, PASS on those clauses.** `.bin` export of the 900 MiB message: 943,731,213 B in 94.4 s; `.rtb`: 943,738,502 B in 110.4 s. `.bin` restore after `pm clear`: copy 900.0 / 900.0 MiB at 92.4 s, library shown at 95.9 s, no error card, no renderer crash (pids unchanged, no `FORTIFY`, `Fatal signal`, `lowmemorykiller` or `Inspector` lines), app PSS peak 293,334 KiB. `.rtb` restore: library shown at 209.9 s, no error, PSS peak 339,564 KiB. The restored videos played in both cases (`readyState` 4, `currentTime` about 2.98 after 3 s, seek ok, no error event). Not checked: the restored asset's byte size in the UI and a hash compare (a release build gives no storage access); the restored character reads as "Unnamed" with one character in the library.

## 4. #349 tracker upkeep (issue body edited 2026-12-04)

Ticked from the issue's own comments: #213 (web large asset, PC), #259 (preset import, PC), #256 T13b on the PC and on a Note 9 (the maintainer closed it, MC-2813), #276 DV12 (router restore) and DV9 (large chat); T38 and #204 were already ticked. The stale "unblocks #165" sentence is struck. Rows left unticked but annotated with what the comments show: #276 PC DV7/DV10/DV13 (PASS) with DV8 NOT RUN; S11 DV1 and DV2 (PASS) with DV6 still owed; S14a D1, D2, D3 leg 2 (PASS) with D3 leg 1 and D5 NOT RUN; S14b D4, D6 to D9 (PASS), D10 partial, D11 NOT RUN.

Note for lane A: the #254 row "Android video inlays: DV-R and DV-A on a test phone" and the #197 umbrella rows are now answered by section 3 (DV-A and DV-R above); #254's DV-D (a PC row) is still owed. I left the #349 tick for DV-R and DV-A to lane A, since the issue wording ties it to #254/#165.

## 5. Not run in this batch (named, with the reason)

The remaining phone rows of #349 were not run: the phone-chat UI rows (#185, #186, #187, #208, #158, #201, #271, #205, #210, #176, #262), the storage and performance rows (#214/#261 multi-boot with a 25-hour wait, #191, #192, #196, #217, #209, #264), the import rows (#258, #260, #274), and the #276 phone rows DV11, DV3, S13, DV-S9-3 and the DV-S8 rows. Reasons: each needs its own fixture, brief and runner (about 1 to 4 h of phone time each, the multi-boot row needs 25 h of wall time between boots), phone 2 was the only phone free to me for the whole batch, and three more sessions were queued for a Note 9. Skipped as the brief says: #246 D7, #681 DV-C1/C2, #450 rows, the Tab S9. Lane A can offer the rest as further batches.

## 6. Closing suggestions for lane A (not decisions)

- #372: the Stage 0 reproduction exists (TalkBack focus was never on 취소 in 5 of 5 readings: on the closed picker's row in the 4 readings where 취소 was present, null in rep 1). The issue's post-pick refocus fix still needs its own plan after #247 S5 and #346.
- #303: `Te` is the largest single contributor (a third to a half of each longest task) but no one function dominates every window; every window was under 200 ms on this build and phone. Close-or-split is the maintainer's call.
- #255 and #197: the rows D2 time, D3, D4, C2, DV-A and DV-R are answered above; the open product question is whether the D4 broken rail avatars after return (fixed by a reload) need a ticket.
