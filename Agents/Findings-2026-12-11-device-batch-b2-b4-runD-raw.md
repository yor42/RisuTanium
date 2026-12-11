# Run D result (ticket #1842, Note 9 phone 1, 29f3cde9193f7ece)

Run folder C:\Users\yor42\AppData\Local\Temp\risu-1842\runD. All adb via adbg with guard flags (adb-commands.log). CDP touch shows page pointer logic, not OS touch delivery. Reads only (sampler = run B SAMPLE expression, ~5-30 ms; no page writes). No screenshots taken (CDP sampling only). No mock, no pm clear.

## Setup
- net-status at start, before each trial, and at end: `wifi_enabled=off associated=no validated=no`.
- `reverse --list` at start: empty (exit 0). `forward --list` at start: empty (the foreign tcp:6311 of run B was absent). `shell pidof` -> 3788. Created `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_3788` (exit 0). No reverse made.
- Start state: chat "New Chat 2" of C664 N30. Left via BACK (`input keyevent 4`, exit 0) to the home dashboard, then opened chat by DOM `.click()` on the library row button whose text started "C664 N600" (read in the same call: "C664 N600\n33 minutes ago"); no coordinate taps. Each open verified by evaluate: title "C664 N600 chat", scrollTop 9085.7, scrollHeight 9775, 31 rows (569..599).
- Helpers copied from runA/runB: cx.mjs, lib.mjs; own: open.mjs, d6.mjs (approach: gestures 1800 px at 1600 px/s until first load; settle 1.2 s; slow phase: 150 px at 300 px/s steps, switched to 500 px at 900 px/s steps while scrollTop > 2600 to save time; stop at STOP; fling 6000 px at 9000 px/s, touch, from y=150, preventFling false, then 3 s sampling). Logs log-*.json, outputs out-*.json.
- End: `forward --remove tcp:6272` exit 0; `reverse --list` empty; `forward --list` empty; net-status off/no/no. No pushed fixtures; app data untouched. State left: home dashboard.

## R-D1 (D6): RAN, start window not reachable; fallback start used
Attempts to hold position in 250-800 by slow approach (superseded for the criterion, files kept):
- d1probe (STOP 650, slow only, 40 s): first load at approach (scrollTop 6286, scrollHeight 26717, 46 rows); slow phase reached only 3168.8 in 40 s (about 75 px/s effective), no load yet.
- d1probe2 (continuation of the same page, STOP 650): last pre-load sample scrollTop 737.9 (clientHeight 689, ratio 1.07), next sample (gap 293 ms) scrollTop 5453.3, 61 rows (firstIdx 554 -> 539), scrollHeight 36754 -> 41482. Slow phase never stopped inside 250-800.
- d1r1 (fresh open, STOP 900): load 2 started before the stop; min scrollTop sampled in slow phase 773; end 5495.6 with 61 rows. No fling done. (Rep d1r2/d1r3 attempts in the same loop failed: sampler returned null because the app was on the home dashboard; no data.)
Observation: in this build the second load began at about 738-773 px (about 1.1x clientHeight), not 1300 as in run B (scrollHeight differs because content-visibility rows realize their real height; run B had 1316-1320 at scrollHeight 9775 start). With 150 px steps the slow approach crossed the trigger without stopping in 250-800 (steps of 150 px plus the ~300 ms sampler lag over the load). So the described stationary start in 250-800 was NOT reached; I did not drive the fling from there.
Fallback per brief (fling from the lowest post-load point, about 2400): 3 fresh opens, approach to first load, slow to scrollTop <= 2500, 800 ms hold, fling 6000 px at 9000 px/s. Gesture call returned in 745/754/735 ms.
| rep | start scrollTop (rows, firstIdx) | min scrollTop during fling | reached top (<=0.5) | load before top | load at (ms after fling start; first sample) | end scrollTop (rows) |
|---|---|---|---|---|---|---|
| d1f1 | 2416.8 (46, 554) | 1729.1 | no (0 samples; 0 ms) | yes: firstIdx 554 -> 539 | 431 | 2493.0 (61) |
| d1f2 | 2400.0 (46, 554) | 2123.0 | no (0; 0 ms) | yes: 554 -> 539 -> 524 | 406 | 5312.8 (76) |
| d1f3 | 2417.5 (46, 554) | 2226.3 | no (0; 0 ms) | yes: 554 -> 539 -> 524 | 393 | 5113.1 (76) |
Observation: scrollTop 0 was never reached in any fling and no hold at the top occurred; start was 2400 not 200-600, so the accepted-limitation scenario (fast fling starting within a few hundred px of the top) was not exercised. Sample counts 365/381/402 over fling+3 s. Raw: log-d1f1..3.json, out-d1f1..3.json.

## R-D2 (W5): NOT RUN
Reason: time budget (about 28 min wall, over the 20 min budget) consumed by the R-D1 start-position attempts; the row is optional. Nothing was navigated to C664 N10000.

## Rows ran / not run
Ran: R-D1 (stated start NOT REACHED; 3 fallback flings from about 2400). Not run: R-D2.
