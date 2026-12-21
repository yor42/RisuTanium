# #2396 option D device rows on a Note 9 (phone 2), build D = PR #2431 head, 2026-12-21

Refs #2396, #2111. Docs only. Build D is `claude/rtbaudible` head `47476cb5109c72f8c50fcd7331d2273f12742165` (clean tree, `git diff` empty), `-Kind release`, test-signed, sha256 `41D81109F462CB7EC3DD054CDC2DDF51C2A0DEE534DFAEA737BE05BA3F628FAA`, device `base.apk` read back equal.

## 1. Answer

1. **MEASURED: with the tone, writes never stopped while hidden.** The 450k `.rtb` restore (39,111.9 MiB to copy) was started in front, Home for 250 s, front for 50 s, screen off for 250 s, then awake and in front. `df /data` rose in every 16 s step of the run. Lowest step rates: Home 4.0 MiB/s, screen off 2.3 MiB/s. The P1/P2 builds without the tone fell to 0 about 70 s after hide. This is the stop-rule row: it did not fire.
2. **Caveat, not hidden:** this phone is much slower than the P6 phone. In front it wrote about 5 to 7 MiB/s (18 MiB/s in the first 30 s), not about 50. So the rates are not comparable with P6, and no no-tone control ran on this phone. What the run shows is the absence of the stall, on a phone where the page was still slowed (hidden steps were 60 to 80 percent of the in-front step before sleep and about 45 percent screen off).
3. **The page counter is not a progress signal while hidden** (as in P1/P2/P6): it stayed at 2,326.5 MiB for the whole Home and the first part of the screen-off arm and jumped on return, while `df` rose.
4. **B+G notification text read on the screen** (row N, 50k restore, Home, shade screenshot): title "Restoring backup…" and second line "Progress may pause until you return to the app."; back in the app the notice shows the title only. One `NotificationRecord` for the app (keepalive channel, id 7421), no second (media) card. The unchanged hidden line is true: progress was slowed, not paused, and the line says "may".
5. **Audio focus is released at the end of the restore** (row F): 0 focus-stack entries and an `abandonAudioFocus()` event at the end of the 50k restore, 0 notification records, same 21 s later. During the restore the app held `gain: GAIN` (permanent), as in P6.
6. **A `.bin` restore also plays the tone** (row BIN, 7 MB synthetic `.bin`, three back-to-back `dumpsys audio`): app focus entry present in all three, released about 15 s later with `abandonAudioFocus()`. Expected from MC-14141 (the hook is on the busy kind).

## 2. Rows and evidence

| Row | Run | Observation |
|---|---|---|
| P1 Home (450k) | `runD`, T+30 s HOME to T+280 s | writes continued, 4.0 to 8.3 MiB/s per step (falling through the arm); foreground service and audio focus present in snapshots |
| P2 screen off (450k) | `runD`, T+330 s SLEEP to T+580 s WAKEUP | writes continued, 2.3 to 3.5 MiB/s per step; focus entry present at sleep120 |
| front rate | `runD` | about 7 MiB/s after the Home arm, about 5.5 to 6 after wake, 3.7 to 2.5 later (the phone slowed down over the run; battery 31.7 to 37.3 C) |
| B+G text | `runE` n1.png, n2.png | see section 1 item 4; looked at by the orchestrator |
| audio focus release | `runE` end0/end30 | see item 5 |
| BIN tone | `runE` audio-bin1..3, audio-binend | see item 6 |
| media notification card | `runD` notif snapshots, `runE` | no second record for the app; the media_session line for the app stays after the restore ends (a registered session, no card) |

The 450k restore was still running at the end of the sampler (8,336 of 39,112 MiB by the page counter at T+1,512 s), so focus release was read on the 50k restore instead, which finished.

## 3. Not measured, and disclosures

- No no-tone control and no front-only baseline on phone 2; one run per arm; Android version of phone 2 not recorded (the `sdk:36` in the focus dump is the app's target SDK).
- The shade screenshots inside the sampler failed (screencap exit 2); the notification text came from `runE`, taken by the device-tester.
- Two-phone thermal rule not run (phone 1 was held by another session); this run does not time a comparison.
- Fold 7 not touched. Restores started hidden or from boot: #2430.
- Install hit `INSTALL_FAILED_UPDATE_INCOMPATIBLE`; one `uninstall` under MC-3874 (synthetic data only). One mistaken `shell forward` call (exit 127, no effect). End helper census clean, `needsReset` false, lease released, build worktree removed.

## 4. For lane A

Recommendation: the tone does what D set out to do on this phone and has the side effects the maintainer accepted (permanent focus for the load, released at the end). For `.bin` and store restores the tone is on too; it helps long loads for the same reason, and costs a brief focus grab on short ones (a 7 MB `.bin` took about 15 s). If a shorter-load exception is wanted, the cut is a size or duration threshold on the `.bin` path; that is a product choice, not made here.

Evidence, scratch (not committed): `%TEMP%\risu-rtbaudible\dev\runD` (`series.csv`, `df.csv`, `events.csv`, `snap/`), `runE` (`result.md`, screenshots, dumps), `probe-D.apk`.
