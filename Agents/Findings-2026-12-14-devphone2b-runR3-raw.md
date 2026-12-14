STATUS: A6 D6 RAN (record, deviation from the stated start band); A7 W5 NOT RUN (time)

# R3 result (phone 2, 2ac80128013f7ece, release APK sha f732a2cb... match=yes via apk-readback)

## Summary
- Start/end net-status: wifi_enabled=off associated=no validated=no. reverse --list at start: empty (none foreign). forward 6318 made by me, removed at end; no reverse made; no pm clear.
- A6: 7 OS flings recorded. In every fling a load began before scrollTop got near 0 (min scrollTop 1699..2111). The requested start band (scrollTop 200..600) could NOT be reached: see below.
- A7 W5 NOT RUN: A6 consumed the time limit (no thermal gate or gfxinfo window was taken).
- Added page script (reads only): rAF loggers via Runtime.evaluate (window.__a6, later window.__a7: t, scrollTop, scrollHeight, mounted count, min data-chat-index). Helper functions window.__pos (programmatic scrollTop write on the chat scroller, main.svelte-dnbozy, used to reposition between flings) and window.__an (analysis) were also injected. The programmatic scrollTop writes are my positioning, not app state edits. Tools in R3\tools.

## Commands (all via adbg with --log R3\adb-commands.log, own ports 6317,6318)
- `apk-readback --expect-sha256 F732A2CB...` -> match=yes
- `shell am force-stop io.github.yor42.risutanium`, `shell am start -n io.github.yor42.risutanium/.MainActivity`, pid 22866, `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_22866`
- Earlier first launch reopened in C664 N30 (pid 22524); I navigated via the UI (CDP taps) back/sidebar -> character grid -> C664 N600, then force-stop + relaunch: app reopened in C664 N600 (screenshot s6.png taken; first text "C664 N600 / C664 N600 chat / S Synthetic User 05:12 PM harbor reply 599...").
- Flings: `shell input swipe 540 300 540 1900 40` (exit 0 each; guard allowed it). Small swipes: `swipe 540 600 540 1500 500`, `400 -> 1900 400`.

## A6 observations
Fresh short window after relaunch (read before any scroll): scroller = MAIN.svelte-dnbozy (flex-col-reverse child), clientHeight 687 CSS px, scrollHeight 18274, scrollTop 17587 (bottom), mounted [data-chat-index] rows 31 (index 569..599). DPR 2.625, innerWidth 411.
- Entering the band: swipes moved ~430..1000 px each. scrollHeight kept growing as older rows rendered (18274 -> 26350 -> ... -> 91k), and scrollTop jumped up by thousands of px at each load (realign). Loads grew the window 31 -> 46 -> 61 -> 76 -> 91 -> 100 rows, then stayed at 100 (min index moved 569 -> 554 ... 314 while rows stayed 100, i.e. a load prepends 15 and trims newer rows).
- Stopped near the band: at scrollTop 774 (stopped, no load), a further 550 px swipe started a load at scrollTop ~750 (log: 143276:775 -> 143846:757 -> 143863:750 -> 144153:4342 rows 46->61). A stop at 200..600 was therefore not reachable; the load fired above the band. Not reachable by OS swipe: stated clearly.
- Rows by fling start, where I positioned with window.__pos(1000|1300) (the app re-aligned to ~5000 after each), all at window 100 rows. Flings ran from scrollTop 4983..5231, not from the band.

Per fling (second logger, load = min data-chat-index decreased; time from first scrollTop movement to that frame):
| # | start st | min st before load | min st overall | load began before reaching 0 | fling start to load (ms) | end st |
|1|5209|1774|1774|yes|712|5341|
|2|4983|2111|2111|yes|598|4903|
|3|5231|2048|2048|yes|619|3890|
|4|5049|1890|1890|yes|602|4940|
|5|5209|1873|1873|yes|663|3857|
|6|5005|1706|1706|yes|617|5028|
|7|5231|1699|1699|yes|681|5349|
First logger (superseded for load detection because it counted rows, which is capped at 100): 7 flings with min st 1366..2417 and, for the first three with row growth, load 578..672 ms after start; the rest could not show a load by row count. Kept in this record as raw observation only. Observed criterion: scrollTop never reached 0 in any fling (min 1366 across all runs). Per-fling frame logs were read from the page; frame count ~260 per 4 s window (about 16.7 ms frames).

## A7 W5
NOT RUN (A6 used the time). No thermal readings, no gfxinfo reset/readback, no touch drags.

## Evidence files
R3\s1.png (relaunch landing C664 N30), s2.png (sidebar), s4.png (character list, 6 characters), s6.png (N600 after relaunch), end.png (final screen: N600 content mid-chat, 9:59, battery 100%, scroll-down button visible), s3/s5 (intermediate). I read s1, s2, s3, s4, end; s5/s6 were not viewed (text confirmed via CDP).
Phone CDP note: no CDP touch used; flings were OS input through the guard.

## Cleanup
forward --remove tcp:6318 executed (forward --list empty afterwards); reverse --list empty; final net-status wifi_enabled=off associated=no validated=no. App left running in C664 N600.
