STATUS: A7 W5 RAN (soft numbers, MC-7895)

# R3b result (phone 2, 2ac80128013f7ece, release APK; apk-readback match=yes for f732a2cb...)

## Setup
- net-status start/end: wifi_enabled=off associated=no validated=no. reverse --list start: empty; forward --list start: empty. Own forward 6318 to webview_devtools_remote_22866 (pid 22866 already running, no relaunch); removed at end (forward --list and reverse --list empty after). No mock, no pm clear, no lease verbs.
- Thermal gate (read, met so skipped cooldown): before N30 window battery 31.5 C, CPU zone 32.7 C; before N10000 window battery 31.3 C, CPU 32.8 C (thresholds 34.0 / 36.0). After N10000 window: battery 31.3 C, CPU 34.1 C.
- Added page script (reads only): rAF delta logger (window.__d) via Runtime.evaluate, removed by setting window.__on=false. Tools: R3b\h.mjs, w.mjs (N30), w2.mjs (N10000).
- Drag: CDP Input.dispatchTouchEvent (page pointer logic, NOT OS touch delivery). touchStart at body, 15 moves of 10 px left (150 px) at 16 ms steps, hold 600 ms, 6 moves back to 90 px, touchEnd, 500 ms gap; 10 drags per window. Start was at 150 css px y on the body. gfxinfo: `shell dumpsys gfxinfo io.github.yor42.risutanium reset` before, summary grep after (files gfx-n30.txt, gfx-n10000.txt).

## Window 1: control C664 N30 (app was already open in it)
- N30 has no message with alternates (newest reply pager shows 1 / 1; screenshots p1.png, mid-n30.png). Per brief, drag used any message body: message index 47 (a user message "go" body, x 204, y 166 css, width 373). Peek element [data-part=chat-swipe-peek] seen in 0 of 10 drags; mid-n30.png (read) shows no movement/peek. So this control window exercised the touch events on a no-alternates body, not a peek.
- rAF deltas: 1370 frames, median 16.7 ms, p90 16.8, p99 33.4, max 281.4; >20 ms: 22, >33 ms: 20.
- gfxinfo: Total frames rendered 23, Janky 23 (100.00%), p50 36 ms, p90 53, p95 53, p99 65, High input latency 1, Slow UI thread 1, Slow issue draw commands 22, Missed Vsync 0. Observation: only 23 frames counted vs 1370 rAF callbacks, so the gfxinfo window sampled few frames in this control (static content, drags did not move anything).

## Window 2: C664 N10000 (opened via UI, history not scrolled; 31 rows mounted 9969..9999)
- Message 9998 (pager 1 / 51), body rect top -1139 / bottom 418 css, width 374; touch at x 203, y 150 (a list region, not the horizontally scrolling table). Peek seen in 10 of 10 drags. mid-n10000.png (read): body content slid left about 150 px showing a peek; post-n10000.png (read): back to the resting layout, pager still 1 / 51 (nothing committed).
- rAF deltas: 1349 frames, median 16.7 ms, p90 16.8, p99 50.2, max 266.7; >20 ms: 40, >33 ms: 40.
- gfxinfo: Total frames rendered 394, Janky 340 (86.29%), p50 25 ms, p90 38, p95 42, p99 57, High input latency 173, Slow UI thread 10, Slow issue draw commands 219, Missed Vsync 0.

## Other observations
- Two stale "C664 N30's reply failed" toasts (from earlier runs) stayed on screen over the lower part of every screen, including evidence frames; tapping their X by coordinates did not dismiss them. They covered the N10000 list row, so I filtered the list by typing "N10000" into the character search (synthetic text) and opened the chat via the UI.
- Interpretation kept separate: the janky % from gfxinfo vs the 16.7 ms rAF median differ; both are soft numbers; I make no pass/fail claim.

## Evidence files (all in R3b)
p1.png, mid-n30.png, pre-n30.png, post-n30.png (read p1, mid-n30), n1.png, n2.png, n3.png, n5.png, n7.png, mid-n10000.png, pre-n10000.png, post-n10000.png (read n1, n2, n3, n5, n7, mid/post-n10000); raf-n30.json, raf-n10000.json, gfx-*.txt, adb-commands.log.
Rows run: A7 W5 both windows. Not run: nothing else in this row.
