# #2430 WebView autoplay probe on a Note 9, 2026-12-21

Refs #2430, #2396, #2111. Docs only. Build under test: `probe-D.apk` (build D, `claude/rtbaudible` head `47476cb5109c72f8c50fcd7331d2273f12742165`, SHA-256 `41D81109F462CB7EC3DD054CDC2DDF51C2A0DEE534DFAEA737BE05BA3F628FAA`), leased Note 9 (note9 pool, request rt2-dev), one `device-runner` run, synthetic/empty app state, Fold 7 untouched.

## Answer

A fresh element built like `createKeepAliveAudio()` (10 s, 20 Hz, looping WAV blob) had `play()` **resolve in every state tried**: cold start with no touch (`userActivation.hasBeenActive` false), while hidden after Home with no touch, back in front without a touch, and hidden after one tap. This WebView did not refuse autoplay. A one-shot retry of `play()` on return to visible would never have run on this phone, so none was shipped (MC-14300).

## Not measured

- Whether a restore actually begun hidden, from boot or from an opened file keeps writing hidden: only `play()` was probed, not a restore or the audio focus it takes (the runner's `dumpsys audio` read was cut off, PARTIAL). Boot and opened-file entries add no autoplay case beyond cold-start-no-tap.
- The foreground-service start rule for a service started while the app is in the background is native and untouched here (#2462).
- One phone, one WebView version, one run per row.

## Runner report (verbatim)


    ## Summary
    Build probe-D.apk (pinned hash passed by helper start, status ok). Phone 29f3cde9193f7ece. All rows ran. Observations only.

    ## Rows (expression: probe-expr.js via cdp.mjs 6271 -f; cdp.mjs awaits promises, no wrapper needed; cdp.mjs does not support /json/version, it printed usage, so the CDP forward was confirmed by the expression answering)

    | Row | State | JSON printed |
    |---|---|---|
    | A | cold start, visible, no tap (pid 16430) | {"r":"resolved","vis":"visible","active":false,"paused":false} |
    | B1 | cold start (pid 16834), HOME, 3 s, no tap | {"r":"resolved","vis":"hidden","active":false,"paused":false} |
    | C | am start (task brought to front, same pid 16834), 3 s, no tap | {"r":"resolved","vis":"visible","active":false,"paused":false} |
    | B2a | one tap at (540,150), blank area above logo, then expression | {"r":"resolved","vis":"visible","active":true,"paused":false} |
    | B2b | then KEYCODE_HOME, 3 s | {"r":"resolved","vis":"hidden","active":true,"paused":false} |

    Screenshots: run\a.png (row A: welcome screen, "No saved data" notice at bottom, dimmed), run\c.png (row C: language-select welcome screen, nothing tapped).

    ## dumpsys audio (after B1, filtered by me for app/focus/player lines)
    Audio focus stack empty ("Audio Focus stack entries" with nothing after). Only app-related line: an old event log entry "12-20 23:29:56 requestAudioFocus() ... callingPack=io.github.yor42.risutanium" (the previous day, not this run). No player entry for the app's uid in the current run was seen in the lines I read (output was cut at the first 30 matching lines, so later event-log entries are not examined; PARTIAL).

    ## Commands
    Every adb call through adbg with --own-ports 6271,6272; forms used: reverse --list, shell am force-stop, shell am start -n, shell pidof, forward tcp:6271 localabstract:webview_devtools_remote_<pid>, forward --remove tcp:6271, shell input keyevent KEYCODE_HOME, shell input tap 540 150, shell dumpsys audio, exec-out screencap. All exit 0. Start net-status and end net-status: wifi_enabled=off associated=no validated=no. reverse --list at start and end: empty. Helper end: status ok, released, baseline equal, needsReset false (the lease was released by the helper, as the brief allowed).

    ## Incidents
    None. The tap at (540,150) was the only app input; the screenshot showed blank background there.
    Note: forward was not re-made between B2a and B2b; the same CDP session kept answering while hidden.
