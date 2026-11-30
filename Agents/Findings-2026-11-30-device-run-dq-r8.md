# Device run DQ-R8 findings (2026-11-30)

Observations of the DQ-R8 device rows: DV-718-R0..R5 (regex list entry from a phone Regex kind row and the touch drag handle, PRs #1020 and #1024, issues #942 and #1023) and DV-1062-R1 (Elemental Ivory Home headings, PR #1064, issue #1062). Brief: `%TEMP%\risu-718\device-brief-718-regex.md` with its "Addendum 2026-11-30". Nothing is closed here; lane A closes with the maintainer. Refs #942, refs #1023, refs #1062.

## Evidence

- Build: NORMAL release build of `origin/main` `5c02818683857a295f5cfd98cf9d2a1331cc138e` (contains #1020, #1024, #1064). Build result `commit.head` equals that and `dirty=false` (`%TEMP%\risu-dq\apk-r8\build\result.json`). The scratch worktree `.claude/worktrees/dq-r8-build` showed tracked `AndroidManifest.xml` and `gradlew` as modified by line endings only; `git diff --ignore-cr-at-eol` was empty (`%TEMP%\risu-dq\apk-r8\git-status.txt`, `git-diff.txt`). The gitignored generated Android files (`generated/`, `proguard-tauri.pro`) were copied in from the main checkout; no source file was copied. Built under the `android-build` lease, released before the phone lease was taken.
- Unsigned sha256 `8248959C94BBBB9910149FF92AF9D11F34E726A2F77564BFC58650D764FED20D`; test-key signed (`sign-install.ps1`) sha256 `44793CE1BB79249506AD1F69616930D1A50FF4C1BF89B7A226CC6828C7E83269`, test certificate `69c387cd...29aaf`. The helper `start` read the device `base.apk` back: `base_apk_sha256=44793ce1...3269 match=yes` (guard log line `apk-readback`, `adb-commands.log`). The signing step's own `result.json` records `head` of the main checkout and `dirty=true` for that checkout; the build result and the empty `git diff --ignore-cr-at-eol` are the source-state evidence.
- Phone: Note 9 phone 2, serial `2ac80128013f7ece`, model `SM-N960N`, Android 10, WebView Chrome 156.0.8078.47, CSS viewport 411 x 773, dpr 2.625. Lease request `dq-r8-device`. `net-status` `wifi_enabled=off associated=no validated=no` at the start, at the end of the runner's work and after it (this session's reading); `reverse --list` empty at start and end; the own devtools forward `tcp:6310` was removed; both fixture copies removed by exact name; Studio switch restored; theme pack restored to None. Helper `end` printed `released`; this session's own `lease-release` afterwards returned `released` (idempotent).
- Routing: one device-runner dispatch on the `devicePrimary` sonnet route (`dq-r8-run1`, registered with workflow-control) with the written ruling "Note 9 guard is full control for this run". The 30 minute dispatch maximum applied; the runner renewed the lease itself.
- Fixture `drag718.bin` sha256 `c148879dcf922179be0adc2efb72b870b868b6f4b9ee969d1480dc8d5dfd5c7c` (verified before dispatch); one character, regex scripts `r0..r59`, character index 0.
- Raw observations: `%TEMP%\risu-dqr8dev\dq-r8-result.md`; screenshots `r0-*.png`, `r1-*.png`, `r2-c-history.png`, `r3-c-history.png`, `r4-c-history.png`, `r5-a-before.png`, `r5-b-mid-drag.png`, `r5-c-after-release.png`, `r5-d-history.png`, `v-a-home.png`, `v-b-drawer.png`, `v-c-restored.png`; raw drivers `r1-run.json`, `r2-run.json`, `r3-run.json`, `r5-run.json`, `v-fonts-home.json`, `v-fonts-drawer.json`; guard log `adb-commands.log`. Numbers below are copied from the result file. Hardware class for every number: Note 9, Exynos 9810, Android 10.
- Input: row taps and drags were CDP touch events (`Input.dispatchTouchEvent`); Back was the Android key `KEYCODE_BACK` through the guard. No real finger was used (R1 and R3 real-finger repeats are not run; lane A may ask).

## Deviations from the brief

1. Picker: the CDP file-chooser was used, no adb touch on the native picker. A chooser set to `/sdcard/Download/drag718.bin` made the app answer "The file could not be read. Nothing was imported." twice; the same file pushed by the guard to the app's external files directory (`/sdcard/Android/data/io.github.yor42.risutanium/files/drag718.bin`, sha256 read back equal) was read and imported. The cause of the Download-path refusal was not traced.
2. Devtools used a guard `forward tcp:6310 localabstract:webview_devtools_remote_<pid>`, not a `reverse`.
3. `DBState` is not a page global in the release build: the order list was read through a dynamic import of the loaded `database.svelte-*.js` chunk (reads only), the same method as Device run 10.
4. R1's release spot was chosen by the script once `r40` was mounted. R3's touch started at the top edge of the handle rect (y 262, rect centre y 284), and the list was scrolled to the top by a script `scrollTop = 0` first. R3 got one extra Undo to return to the starting order.
5. Screenshots are CDP page captures except two guard screencaps.
6. One stray page global (`DBS_IDX = 0`) was created by a mistyped test eval; harmless.

## DV-718-R0 phone entry to the regex list (#1023, MC-5350)

Observed (Studio on the phone layout, fixture character):
- Tapping the Regex kind row (aria-expanded and aria-selected both false before): the tree was replaced by the detail pane showing the regex list view (`studio-regex-pane`, `studio-regex-list-root`, `studio-regex-list`), 27 drag handles mounted (windowed list; `r0..` handles visible). One `selectstart` in the recorder, no `pointercancel` or `contextmenu`.
- Tapping item `r3`: the item form opened (`studio-regex-form`, name field `r3`); the list parts were gone.
- One `KEYCODE_BACK` (Android key, not an in-app control): the regex list view returned (27 handles, detail scrollTop 0), not the tree. Reopening the tree through the title chevron showed the Regex row `aria-selected=true`, `aria-expanded=false`.
- Tapping the Regex kind row again with the list the current view: the list shown again, unchanged (27 handles), no crash, one `selectstart`.
- Screenshots `r0-b-after-kindtap.png`, `r0-c-item-r3.png`, `r0-d-after-back.png`, `r0-e-tree-reopened.png`, `r0-f-kind-tap-again.png`.

## DV-718-R1 slow drag with autoscroll

Observed (starting order `r0..r59`, History "No edits yet"; handle of `r0` computed `touch-action: none`; scroll container `studio-detail`, scrollHeight 3144, client height 729):
- 30 px touchMove steps every 60 ms from the `r0` handle down to y 712: the page did not pan (`window.scrollY` 0, `studio-detail` scrollTop 0 while inside the viewport); the drop line (`studio-regex-drop-line`) was visible and followed the finger.
- scrollTop 0 at the y 712 sample. Finger held at y 764 (bottom edge): scrollTop 109, 267, 426, 604, 763, 921, 1090, 1258, 1416, 1575 at samples about 270 ms apart (263 to 295 ms in `r1-run.json`; the runner's result file says 200 ms, which is the script's sleep, not the spacing), about 160 px per sample, drop line present at every sample.
- Finger moved to the `r40` row centre (y 597.6) once `r40` was mounted, held 400 ms, released; scrollTop 1624 at hold, 1646 after release; the drop line gone after release.
- `__pc` entries during the drag: 0.
- Final order from the database: `r0` at index 40 (`[..., r39, r40, r0, r41, ...]`), length 60. History: 1 edit `Moved "r0"`, Undo enabled, Redo disabled.
- One Undo (History panel): order equal to the starting order item by item; History list still 1 item (`Undone Moved "r0"`), Undo disabled, Redo enabled.
- Screenshot of the History control after the drop and after the Undo: `r1-c-history-after-drop.png`, `r1-d-history-after-undo.png`.

## DV-718-R2 swipe on a row body

Observed (swipe x 200, y 600 to 300, 12 moves of 25 px, scrollTop 1646 before): `studio-detail` scrollTop 1646, 1739, 1838, 1939; no drop line at any sample, no drag, `window.scrollY` 0, no side panel. One `pointercancel` in the recorder during the swipe. Order after equal to the starting order; History unchanged from after the R1 Undo (1 item, `Undone Moved "r0"`; no new step). Screenshot `r2-c-history.png`.

## DV-718-R3 handle drag with a sideways component

Observed (list at scrollTop 0; touch from (38, 262) to (298, 342) in 12 moves of about +21.7 px x and +6.7 px y every 40 ms, 0.6 s hold, release): the drop line appeared at the 12th move; scrollTop 0 and `scrollY` 0 throughout; no tree, History panel, dialog or aside appeared; location unchanged; the regex list stayed. `__pc` 0. Resulting order: `r0` at index 1 (`r1` before `r0`). History: 1 edit `Moved "r0"` (the earlier undone step was replaced), Undo enabled, Redo disabled. One extra Undo restored the starting order. Screenshot `r3-c-history.png`.

## DV-718-R4 tap on the handle

Observed (touchStart, 60 ms, touchEnd at the `r0` handle centre (38, 284)): live regions before and after the same (`studio-regex-announce` still carried the earlier `Moved to position 2 of 60`; toast live regions empty, 0 toast nodes); no refusal text; order equal to the starting order; History unchanged (1 item, `Undone Moved "r0"`); `__pc` empty. Screenshot `r4-c-history.png`.

## DV-718-R5 Back mid-drag

Observed (touchStart at (38, 284), 8 moves of +16 px, 0.4 s hold: drop line 1, dragging marker 1, list shown; one `KEYCODE_BACK`, then 1.5 s later the finger still down, one more move, then touchEnd): after Back the regex list was gone and the Studio tree was shown (tree 1, list 0), drop line 0, dragging marker 0, the Studio itself still shown; the regex row `aria-selected=true`; the later move and release changed nothing. Order equal to the starting order; History unchanged (1 item, `Undone Moved "r0"`, no new step); `__pc` empty; the `studio-regex-announce` node went with the list. Screenshots `r5-a-before.png`, `r5-b-mid-drag.png`, `r5-c-after-release.png`, `r5-d-history.png`.

## DV-1062-R1 Elemental Ivory Home headings (PR #1064)

Applied through the app's own UI (Settings > Display and Audio > Theme pack > Elemental Ivory, radio read back checked), Home opened on the phone layout (`data-layout=phone`, viewport 411 CSS px). Observed:
- Fonts: `document.fonts` entries for Philosopher are `pack-philosopher` weight 400 status `unloaded` and weight 700 status `loaded`. `document.fonts.check('16px Philosopher')` is true even though no face is registered under the name "Philosopher" (the family is `pack-philosopher`); `check('700 16px pack-philosopher')` true, `check('16px pack-philosopher')` false (400 face unloaded).
- Computed `font-family` of the greeting H1 (`home-greeting-title`, "Good afternoon"), the stories shelf H2 ("Continue your story") and the library H2 ("Characters") are identical: `pack-philosopher, system-ui, -apple-system, "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif`, font-weight 700. Empty-hero heading: not reachable (the library holds one character).
- Other Home headings: H3 "RisuRealm ..." `Arial, sans-serif` weight 700; H3 "Community and source" `Arial, sans-serif` weight 400 (context, not named by the brief).
- Home drawer h2 ("Menu"), **drawer, not covered**: `Arial, sans-serif`, weight 600.
- This session viewed `v-a-home.png`: the three headings render in a serif face with the starfield and gold rule; the top header band appears compressed at the top of the frame with a large blank band below it. The runner saw the same compression under the default theme (deviation list item 6 of its result file; the default-theme frame was not opened by this session).
- Default theme restored: Theme pack radio None checked, body font-family `Arial, sans-serif` (`v-c-restored.png`).

## Open points for lane A and the maintainer

- R1 and R3 ran through CDP touch only; whether Android's own touch-action pan arbitration agrees is the real-finger repeat the brief reserves for lane A's decision.
- R5: Back during a drag closed the regex list to the Studio tree rather than only ending the drag. The brief records what closes and does not state an expectation; MC-5332's text for Back is for lane A to compare.
- R0: after Back from an item, the reopened tree showed the Regex row as selected and not expanded.
- The chooser's refusal of a `/sdcard/Download` path (deviation 1) was not traced; the import route that worked was the app's external files directory.
- The `document.fonts.check('16px Philosopher')` true result does not show that the Philosopher face is the one drawing the headings; the computed `font-family` names `pack-philosopher` first, and the weight 400 face is `unloaded` while the weight 700 face is `loaded`.
