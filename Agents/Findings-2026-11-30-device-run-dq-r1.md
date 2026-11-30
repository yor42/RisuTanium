# Device run DQ-R1 findings (2026-11-30)

Judgment of the DQ-R1 observations (brief `Agents/device-briefs/dq-r1-looks.md`) against each issue's own acceptance. Issues are not closed here; lane A closes with the maintainer's approval. Refs #998, refs #591, refs #221, refs #281.

## Evidence

- Build APK-N: a NORMAL release build (no measurement flag) of `origin/main` `2ee7e839ac623d7244ab932cd8a1b8dc5f6c5179` (contains #1027, #807, #896). Build result `commit.head` equals that, `dirty=false`. The scratch worktree showed tracked `AndroidManifest.xml` and `gradlew` as modified by line endings only; `git diff --ignore-cr-at-eol` was empty (`%TEMP%\risu-dq\apk-n\git-status.txt`, `git-diff.txt`). The two gitignored generated Android items (`generated/` and `proguard-tauri.pro`) were copied in from the main checkout, as the build script requires; no source file was copied.
- Unsigned sha256 `A2441AE67E12251EAD4962946E0BAAC8A4AAA07D1BD243A318E77EC154847000`; test-key signed (`sign-install.ps1`) sha256 `CA9C7697F512D564370A9515334CF8FA1E637055CF0DB78B594D9E32047F5E7A`, test certificate sha256 `69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf`. Device `base.apk` readback after install: `base_apk_sha256=ca9c7697...7a match=yes`. The pinned APK and its record stay under `%TEMP%\risu-dq\apk-n\` (`sign\signed.apk`, `APK-N-record.md`) for later runs.
- Phone: Note 9 phone 2 (serial `2ac80128013f7ece`, model `SM-N960N`, Exynos 9810, Android 10), WebView Chrome 156.0.8078.47, CSS viewport 411 x 773, devicePixelRatio 2.625. Wi-Fi off (`wifi_enabled=off associated=no`) at start, before each launch and at the end; `reverse --list` empty at start and end. Temperature 30.6 to 31.5 C throughout.
- Fixture sha256: home500.bin `6788538722138F2B80E5AAE1017A646E84CA73DC752CD80FDA2CBE243B029079`, c221.bin `144096EDFBC7A2AA511735AE0009B4B45409272E79335F4199C0A9DC68CC5CE8`, mock.bin `3BBF91CDB769D92DC2172C9AA3CEDDF1A7AB47817AB9E0384B32465C02AA9D52`.
- Raw observations: `%TEMP%\risu-dqr1dev\dqr1-result-2.md` (the first attempt `dqr1-result.md` stopped at set-up and is superseded), screenshots and per-state JSON in the same folder. The numbers below are copied from that file; the screenshots `a-fab-top.png`, `a-fab-end.png` and `b-after-Light.png` were viewed by this session.
- Process notes. (1) Attempt 1 (device-runner, routed to haiku by policy) stopped at set-up because it read the guard's allowlist too narrowly; no row ran. (2) Attempt 2 (the policy's `devicePrimary` sonnet route, with a written ruling that the Note 9 profile is full control through the guard) ran rows A to D. (3) The fixtures were pushed to the app's external files directory because the app could not read `/sdcard/Download` (the file-chooser read failed with `NotReadableError`, nothing imported); the CDP `file-chooser` verb then imported them. No native picker was touched by adb input. (4) The helper `end` was run by this session, not the runner; it released the lease clean (end census equal to the start baseline).

## #998 Home "+" look (row A)

Observed (Note 9, 411 CSS px, dpr 2.625, fixture home500, 485 entries). The "+" (aria-label "Add Character", 56 x 56) is in the Home "Simple" library list; the "List" tab has none. FAB rect (326.48, 570.95, 56 x 56) in all three list states. Overlaps with row buttons (the whole library row is a button):

| list state | overlap with row 1 | overlap with row 2 | Community rows |
|---|---|---|---|
| scroll top | 2058 px2 | 1078 px2 (row mostly below the list's visible bottom) | none |
| mid-list | 2328 px2 | 808 px2 | none |
| scroll end | none | none | none |

At scroll end the last row's bottom to the FAB top is 0.01 px (`a-fab-end.png` shows the last row clear above the "+"). No other tappable element (button, link, input) is overlapped. With the Home scroller at other positions the FAB lies outside the viewport.

Judgment against the acceptance ("never covers a row badge or a tappable row element; rows scroll clear of the FAB"):
- Rows scroll clear of the FAB at scroll end: met on this phone (no visible overlap; the 0.01 px figure is the same sub-pixel class the PR notes).
- "Never covers ... a tappable row element": not met literally at scroll top and mid-list, because the "+" sits over the right end of one or two row buttons (`a-fab-top.png`). The screenshots show it covering no row text, thumbnail or badge. The brief states that the "+" floats over one or two rows at scroll top by design (the PR text was not re-read). Whether that satisfies the acceptance is a maintainer reading; this session does not decide it.
- Not run: 360 and 1280 CSS px (brief: phone viewport only). The Discord and Website rows named in the issue sit lower in the Home scroller and the "+" never overlapped them in any state.
- Open: the maintainer's reading of the tappable-row overlap at scroll top.

## #591 Light theme "+" glyph (row B)

Computed values on the "+" button, its `svg` and path (Default restored afterwards):

| theme | button color | button background | svg stroke / path stroke |
|---|---|---|---|
| Default | rgb(238, 240, 255) | rgb(111, 127, 200) | rgb(238, 240, 255) |
| Light | rgb(15, 23, 42) | rgb(15, 23, 42) | rgb(15, 23, 42) |
| Dark | rgb(245, 245, 245) | rgb(82, 82, 82) | rgb(245, 245, 245) |

In Light the circle and the glyph have the same colour: `b-after-Light.png` shows a dark disc with no visible "+". Default and Dark show a visible glyph. The defect the 2026-11-28 run saw (dark circle, no glyph in Light) is therefore reproduced on current main. The issue's own acceptance (PR #805: Home text over a backdrop stays WCAG AA) concerns Home text, not this button, so it does not cover this row; the brief says observation only, no ticket owed. For lane A: this is a visible defect on main (Light theme, Home "+", icon invisible) and probably deserves a ticket. `--home-on-edge` read empty on the button and `:root` in all four states (cause not investigated).

## #221 3000-row asset list (row C)

Hardware: Note 9, Exynos 9810, Android 10, 31.5 C. Fixture c221.bin (3000 non-image assets), Studio (preview) on. Method: the 2026-11-28 D3-221 method with the in-page timer (`interaction-timer.mjs`) and a real `input tap` on the "Assets" segment. Deviation: one "open" is the tap on the Assets segment inside an already opened Studio (the Studio was closed with its Back control between opens), not the Home-to-Studio tap; the first series of opens 2 to 6 was void (Studio reopened with rows already mounted) and was rerun after selecting the Portrait segment first. Tap to second `requestAnimationFrame` (painted-rows proxy), ms:

| opens | values | median | min to max |
|---|---|---|---|
| 1 to 6 (fresh window after import, no relaunch) | 119.9, 119.2, 105.4, 89.0, 124.1, 119.2 | 119.2 | 89.0 to 124.1 |
| 7 to 12 (after force-stop and relaunch) | 85.6, 117.7, 105.5, 93.2, 125.9, 132.6 | 111.6 | 85.6 to 132.6 |
| all 12 | | 118.45 | 85.6 to 132.6 |

For comparison, 2026-11-28: median about 132.8 ms, all under 200 ms (figure taken from the brief, not re-read from the 11-28 findings). Here all 12 opens are under 200 ms (the DOM-presence time was 58.8 to 102.8 ms). Each open mounted 12 rows with a 282,011.8 px spacer; one scroll to the end mounted 15 rows, the last a hash-named asset (the fixture names assets by hash, not `asset-2999`). The page recorder (`pointercancel`, `visibilitychange`, `pagehide`) stayed empty.

Judgment: the acceptance "open at or under 200 ms with 3000 rows" is met by this re-read (12 of 12; median 118 ms against 133 ms before; the method differs slightly as stated). The anomaly "controls but 0 rows until the first swipe" was not reproduced: rows were present without a swipe in 12 of 12 opens (6 of 6 after the fresh import, 6 of 6 after relaunch). One difference from 2026-11-28 may matter: this run opened the Studio once before the first timed open, so a very first open with no earlier visit was not isolated; the anomaly is not ruled out, only not seen. Open: the thumbnail fill-in on an image-bearing list (no fixture exists; not run), and the maintainer's decision whether the unreproduced anomaly blocks closing.

## #281 Back-exit capture (row D)

Fixture mock.bin (3 characters); three cycles of `logcat -c`, Back from the Home root, quit pill, second Back within the toast window, screenshot 3.0 to 4.5 s later, `logcat -d` filtered for `FORTIFY|SIGABRT|Fatal signal|hwuiTask|ANR|has died|crash`.
- Quit pill: shown after the first Back in 3 of 3 cycles ("Press Back again to quit"); the second Back (1.92 to 2.04 s after the first call started) quit the app in 3 of 3.
- After the second Back: the launcher was in front (cycle 3 shows the app window fading out); no crash dialog in any screenshot; the package had no process afterwards and the DevTools port refused connections; every relaunch was a cold start.
- Logcat: 6 matching lines per cycle (buffers of 517, 586 and 527 lines). Cycles 1 and 3 show `RustStdoutStderr: FORTIFY: pthread_mutex_lock called on a destroyed mutex (0x...)`, `libc: FORTIFY: pthread_mutex_lock called on a destroyed mutex (0x...)` and (cycle 3) `ActivityManager: Process io.github.yor42.risutanium (pid 4909) has died: picked CRE`. Cycle 3 counts: FORTIFY 2, SIGABRT 0, Fatal signal 0, hwuiTask 0, ANR 0, "has died" 1. Cycle 2 also holds two FORTIFY mutex lines in `d-cycles.jsonl` (found by the verifier; raw lines are quoted here for cycles 1 and 3 only). The "crash" hits are logcat header text. The `hwuiTask1` thread named in the brief as seen in earlier runs (not re-verified) did not appear in the parsed cycles; the FORTIFY mutex line did.
- Data: the Home character count was 3 before every cycle and 3 after each relaunch. The last-saved marker is not readable from the page, so only the count was compared.

Judgment: the issue's open question is the user-visible effect. Seen: no crash dialog, no data loss by count, the process gone, the FORTIFY mutex line in every parsed cycle and the process death logged. The facts are reported; whether a silent post-exit native abort with no visible effect is a defect is the maintainer's decision (queue question 7) and is not made here. Not covered: the exit path on a large profile (#195 is a separate run).

## Summary

| Issue | Observation | Acceptance |
|---|---|---|
| #998 | "+" clear of the last row at scroll end; overlaps the right end of one or two row buttons at top and mid (2058 and 2328 px2); no Community row or badge covered | Scroll-clear met; "never covers a tappable row element" needs a maintainer reading; 360 and 1280 not run |
| #591 | Light: disc and glyph both rgb(15, 23, 42), no visible "+" | Reproduced on main; a ticket is probably owed |
| #221 | 12 of 12 under 200 ms, median 118.45 ms (11-28: about 132.8, from the brief); no zero-row first window | 200 ms met; thumbnail fill-in not run; anomaly not reproduced |
| #281 | no dialog, count intact; FORTIFY mutex lines in 3 of 3 cycles | Facts only; defect question left to the maintainer |
Doc-verifier pass (30 claims: 25 confirmed, 3 corrected and applied, 2 unverified sources now attributed to the brief): `%TEMP%\risu-dq1dev\verify-result.md`.
