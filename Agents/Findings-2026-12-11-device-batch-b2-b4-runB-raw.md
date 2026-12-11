# Run B result (ticket #1842, Note 9 phone 1, serial 29f3cde9193f7ece)

Run folder: C:\Users\yor42\AppData\Local\Temp\risu-1842\runB. All adb via adbg with the guard flags (log: adb-commands.log). Phone CDP touch (`Input.synthesizeScrollGesture`) shows page pointer logic, not OS touch delivery.

## Setup
- net-status at start, before each launch/open (every trial), and at end: `wifi_enabled=off associated=no validated=no`.
- `apk-readback --expect-sha256 4D97AC2A...1D5BA`: `base_apk_sha256=4d97ac2a4a4b579331273C7F... match=yes` (exit 0).
- `reverse --list` at start: empty. `forward --list` at start and end: one entry `tcp:6311 localabstract:webview_devtools_remote_11192` that I did not create and never used (still present at end).
- Created: `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_22875` (exit 0), `reverse tcp:6271 tcp:6271` (exit 0). Mock on 6271 (pid 61564, pids.txt), `/__ping` -> `{"ok":true,"mock":"openai"}`. No row used the mock (no sends). Removed at end: reverse and forward exit 0, mock killed by PID.
- Start state: Studio open on C664 N30 (s0.png). I left Studio via the back arrow (tap 78,120), reached the library, tapped C664 N600 (s1.png library). Between trials I pressed BACK (`input keyevent 4`, exit 0; returned to the home dashboard, s3.png) and tapped the "Continue your story" C664 N600 card (500,1460). Every open was verified by evaluate: title "C664 N600 chat", scrollTop 9085.7, scrollHeight 9775, clientHeight 689, 31 rows, indices 569..599.
- Scroller = `<main>` ancestor of `[data-part="chat-message-list"]`. Viewport 411x773 CSS, DPR 2.625. Sampler: single `Runtime.evaluate` returning [t, scrollTop, scrollHeight, mounted, firstIdx, anchorIdx, anchorTop, clientHeight], about 5-30 ms per sample (about 270-300 ms gap whenever a height-jump event capture or a load ran). Page never written (reads only; no installed observers). Files: lib.mjs, trial.mjs, an.mjs, log-<tag>.json (raw samples), out-<tag>.json, ev-<tag>-<n>.json (one per height-jump event), console-*.txt, batch.out.
- No screenshots were taken during trials (CDP sampling). Screenshots read: s0.png (Studio, C664 N30), s1.png (library list with 8 characters), s3.png (home dashboard, Continue your story card C664 N600), s4.png (home dashboard scrolled to Realm card / Community; see R-B3).

## R-B1 (D4), 5 trials on N600 (all fresh opens, except b1r2/b1r3 sequence noted)
Method deviations (all mine): approach used CDP gestures of 500 px at 900 px/s (the first attempt used 1800 px at 1600 px/s). The slow phase used 800 px gestures at 300 px/s (continuous, not 100-150 px steps; the 120 px steps delivered about 67 px/s effective in b1r2). Each speed number below is nominal, not measured; the sampler speed estimate is contaminated by anchoring compensation.
| trial | start of slow phase | result |
|---|---|---|
| b1r1 | approach at 1600 px/s | load already occurred in the approach at scrollTop 2251.8 (last sample before load; next sample 5381.3 with 46 rows). Not a slow trial. |
| b1r2 | slow from scrollTop 6392 (approach loop ended early by my guard) | 20.4 s of slow scrolling, no load; scrollTop reached 5044.6 (min). |
| b1r3 | slow from 2230.1 | load observed: last sample before load scrollTop 1316.2 (clientHeight 689, ratio 1.91), next sample (gap 272 ms) scrollTop 4820.6, 46 rows (firstIdx 569 -> 554). 8.57 s into the slow phase. Never reached scrollTop 0 or below 1316. |
| b1r4 | slow from 2178.3 | last pre-load sample 1317.7 (ratio 1.91), next 4835.0 (gap 304 ms), 11.4 s. min scrollTop 1317.7. |
| b1r5 | slow from 2177.5 | last pre-load sample 1319.6 (ratio 1.92), next 4834.3 (gap 300 ms), 11.4 s. min scrollTop 1319.6. |
Observation: in the three valid slow reps the load began at or just before scrollTop about 1316-1320 (the 270-300 ms sampler gap hides the exact start, scrollTop was already moving at about 300 px/s or more by then; true start between 1316 and about 1250). Criterion (0.5x to 2x clientHeight above top = 345..1378): 1316-1320 is inside by about 60 px at the upper edge. Never hit scrollTop 0 (stall at top: none observed) in any slow rep. b1r1/b1r2 do not count as reps for the criterion.

## R-B2 D6 record (observation only)
Could not reach the stated start (short window with scrollTop 300-600 stationary): a position below about clientHeight (689) plus the speed term triggers a load immediately, and my slow "position" loop (trial.mjs b2 mode, target 700/1100/500) ended at scrollTop 2480-3380 instead (preFling in out-b2r*.json), after one load had made a 46-row window. Flings were thus started at scrollTop 2479.6 (b2r1), 3381.7 (b2r2), 2481.5 (b2r3), 46 mounted rows (firstIdx 554), `Input.synthesizeScrollGesture` yDistance 6000 at speed 9000, touch, from y=150, fling not prevented. The gesture call returned after about 735 ms.
- b2r1: scrollTop min during fling 1891; load (firstIdx 554 -> 539, 61 rows) first visible 561 ms after fling start at scrollTop 4709 (after prepend); end scrollTop 3288.8. scrollTop 0 never reached (0 samples at <=0.5).
- b2r2: min 2615.6; load at 539 ms; end 3166.5; scrollTop 0 never reached.
- b2r3: min 2139.4; load at 525 ms; end 2911.6; scrollTop 0 never reached.
Observation: in these three runs the top was never reached and no hold at the top occurred; momentum ended near scrollTop 2900-3300 in a 61-row window. The accepted-limitation scenario (fast fling starting within a few hundred px of the top of a short window) was NOT exercised because that start was not reached. Fling start position differed from the brief's.

## D2 attribution (#1838), all trials (reads only)
Events: 12 (b1r1), 6, 8, 13, 13 (b1r2..r5), 1 each in fr1..fr3, 25/21/23 (b2r1..r3); each in ev-*.json. Totals scrollHeight jumps +1088..+1252 px with the mounted count unchanged (n=31 or 46 or 61) in nearly all events, one at a time as the reader scrolled past rows.
- Mechanism seen in every event with details: each event shows two adjacent rows (indices i, i-1) whose wrapper (`.chat-message-container.older`) offsetHeight changed from 240 to 117 and from 240 to about 1451-1491 (one row short, one tall; sum of change = dSH). Computed on those wrappers: `content-visibility: auto`, `contain-intrinsic-size: auto 240px`, `contain: none`; the `article` has `content-visibility: visible`, `contain-intrinsic-size: none`. Rows contain 0 `<img>`, 0 `<details>`, 0 `<style>`, 3 `<svg>`, htmlLen 2852..6275, textLen 99..2899, parts name-row/meta/avatar/name/actions/stage/body; no placeholder element. Interpretation (mine, labeled): rows below the viewport are held at the 240 px estimate and realize their real height when they approach the viewport.
- Anchor: in a typical event the anchor row moved by +15..+90 px (e.g. event b1r1-1: dST +1187, dSH +1231, anchorTop -1005 -> -960); scrollTop rose by about the same amount as scrollHeight (scroll anchoring), so the anchor row stayed within about 100 px.
- Load within 300 ms before a jump: events with a prior mount change within 300 ms: b1r1 1 of 12, b1r3 1 of 8, b2r1 2 of 25, b2r2 1 of 21, b2r3 1 of 23, b1r4/b1r5/fr1-3 0. All the others (the overwhelming majority) had no load within 300 ms.
- Larger events during flings: b2r2-18: dSH +3346, dST +2982, 8 rows changed (sum +4452), anchor 558 at -101 -> 558 at -988 (about -887 px anchor shift), load 44 ms before; b2r3-20: dSH +4434, dST +4259, 4 rows (sum +2216), anchor 553 at -69 -> 554 at -763 (about -694 px), load 53 ms before.
- Fresh-open trials (fr1..fr3: open, 3 s idle, slow scroll 300 px/s for about 9.4 s): one event each (+1231 px, same 240 -> 117/1471 pattern); no load in 9.4 s; minimum scrollTop 7443-7446 (from 9085.7), end 8274. Anchor shifts per event not separately tabulated here; see ev-fr*-1.json.
- Row-height table was taken every ~1 s (age at event 167-935 ms) and rebuilt after each event.

## R-B3 W5 (#186): NOT RUN
Reason: time budget used (about 22+ min), and navigation to C664 N10000 failed: after BACK, my tap at (220,657) on the home dashboard "Characters (8)" did not navigate, and two swipes scrolled the home dashboard to the RisuRealm "Agree and show" card (s4.png); I did not tap anything further (no Realm consent). Script w5.mjs (screencast cadence plus getAnimations, 5 drags) was written but not executed. State left: home dashboard scrolled to the bottom.

## End
reverse --remove tcp:6271 exit 0, forward --remove tcp:6272 exit 0, `reverse --list` empty, `forward --list` only the foreign tcp:6311 entry, mock pid 61564 killed, net-status `wifi_enabled=off associated=no validated=no`. No pm clear, no pushed fixtures, app data untouched.

## Rows ran / not run
Ran: R-B1 (3 valid reps + 2 invalid attempts), R-B2 part 1 (3 flings from a different start than specified) and part 2 attribution (all trials, 3 fresh). Not run: R-B3.
