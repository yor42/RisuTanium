# Run B result (phone 2, 2ac80128013f7ece), build origin/main 8ca3aeb8b

Rows run: R-B1 (partly valid, see below), R-B2 part 1 (6 attempts), R-B2 D2 attribution (during B1/B2 trials only).
NOT RUN: R-B2 3 extra fresh-open D2 trials (re-opening the chat by switching character tiles did not remount: same 91-row state came back, so no fresh window obtainable without more taps/time), R-B3 (30 min budget exhausted). Mock on 6315 was never started (not needed for scroll rows); reverse tcp:6315 created and removed.

## Setup (exact)
- adbg = node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs, log run\adb-commands.log, guard options before `--`.
- net-status start: `wifi_enabled=off associated=no validated=no`. apk-readback --expect-sha256 F732A2CB... : `match=yes` (verb form: `adbg apk-readback --serial .. --log .. --own-package .. --expect-sha256 <sha>`).
- `reverse --list` at start: empty (no foreign reverse). Created reverse tcp:6315, forward tcp:6316 -> localabstract:webview_devtools_remote_25347 (pid 25347).
- End: reverse --remove tcp:6315, forward --remove tcp:6316 done (exit 0), reverse --list empty, net-status off/no/no.
- App: UI English; started on chat "C664 N300"; back arrow (CDP touch tap css 30,24) opened the sidebar; character tile 3 (css 126,64) opened "C664 N600 chat" (screenshots s0..s3.png in run folder; s3.png shows the N600 chat, last message "harbor reply 599", persona "Long persona name aa...").
- Navigation taps and all gestures were CDP touch (Input.dispatchTouchEvent / Input.synthesizeScrollGesture, touch source): page pointer logic, not OS touch delivery. WebView offset: screenshot y 63 px status bar, DPR 2.625, innerWidth 411, innerHeight 773, clientHeight of host 687 css px. Tap css y = (screenshot y - 63)/2.625 (used for the 3 nav taps; they landed on the intended targets per screenshots).
- Scroll host = `main[data-part=chat-transcript]` (nearest scrollable ancestor of `[data-part=chat-message-list]`); scrollTop 0 = oldest end; rows are `article[data-chat-index]` in `[data-part=chat-message-container]`.
- Sampler (read-only, scripts in run folder: cdp.mjs, trial.mjs, b1.mjs, b2.mjs): back-to-back single `Runtime.evaluate` returning [t, scrollTop, scrollHeight, mountedCount, firstMountedIndex, anchor [index,top] (topmost visible article), clientHeight]; mean sample gap about 9 ms (rateMs 9-12), 0 evaluate errors. Row-height table (container offsetHeight per mounted article) refreshed about every 1 s and on each event. Nothing written to the page. Files: B1-repN-{samples,events,summary}.json, B2-d6-{10000,12000}-{samples,attempts,events}.json.
- Scroll gesture detail: slow phase = repeated synthesizeScrollGesture yDistance 130, speed 300, preventFling true, back-to-back (each call ends in a touch lift). Effective measured speed was lower than 300 (see per-rep speed).

## R-B1 D4 (chat C664 N600; clientHeight 687)
Descent method: 700 px/s no-fling gestures to about 2150-2350 above top, then slow phase. Rep 1 used 1500 px/s descent and a load fired at scrollTop 2282 during the descent (faster flings raise the trigger distance), so rep 1 slow phase is INVALID (started 7219 from top, window already loaded); kept only as superseded raw data.

| rep | valid start | slow-phase start scrollTop | load? | scrollTop at sample before load | elapsed in slow phase | speed over 300 ms before load (excl. jump) | expected = max(100,687)+speed*600 ms | ratio scrollTop/clientHeight | hit scrollTop 0 first? | rows |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | no (load in descent at 2282, 1500 px/s) | 7219.8 | no load in 20 s, min 4808 | - | 20 s | - | - | - | no | 46 |
| 2 | yes | 2320.4 | NO load within 20 s; slow phase ended at scrollTop 747.8 (min 747.8; gesture ended at the 20 s cap, then no input) | - | 20.3 s | about 233 px/s between 981 and 747.8 | at 233 px/s: 827; at 300: 867 | 747.8/687=1.09 not loaded | no | 46 |
| 3 | continuation of rep 2 from 747.8 (not a fresh start) | 747.8 | yes, 165 ms after new gesture start | 722.7 | 0.165 s | 83 px/s (gesture just restarted) | 737 | 1.05 | no | 46 -> 61 (first 554 -> 539) |
| 4 | yes | 2342.5 | yes | 743.2 | 13.76 s | 138 px/s | 770 | 1.08 | no | 61 -> 76 (539 -> 524) |
| 5 | yes | 2342.5 | yes | 741.3 | 20.70 s | 168 px/s | 788 | 1.08 | no | 76 -> 91 (524 -> 509) |

- Last-load-time term: the first load is assumed 600 ms by the source (reps 2-5 are second or later loads in one session; I did not measure the app's recorded load time, so 600 ms is used for the "expected" column only as the brief asked).
- At the load: anchor article index unchanged, scrollTop jumped from about 740 to 5550-5650 (scrollHeight +4900..+5000 for 15 added rows), anchor top moved by about +80..+95 px (rep 3 -675 -> -581; rep 4 -523 -> -435; rep 5 -693 -> -615).
- Observation: loads began at scrollTop 723-743 (1.05-1.08 clientHeight, about 0.7 screen units of 687 plus 36-56 px), never at scrollTop 0..100, never 3+ screens early. The reader never reached scrollTop 0 before a load in any rep. Counts: 2 loads from valid fresh starts (reps 4, 5), 1 continuation load (rep 3), 1 valid fresh start without a load in 20 s (rep 2, stopped at 747.8). Requested 5 valid reps NOT reached (2 valid loads + 1 valid no-load + 1 continuation + 1 invalid), time budget.
- Observation: in rep 2 the reader passed scrollTop 867 (the formula's 300 px/s distance) and 827 at about 233 px/s without a load and stopped at 747.8; loads in reps 3-5 occurred at 723-743. Interpretation left to the orchestrator: consistent with the app's measured speed being lower than the commanded 300 px/s (sampler speeds 83-168 px/s).
- Another observation (D2 below): the slow phase is repeatedly interrupted by scrollHeight/scrollTop jumps of about +1440 each, so 20 s of 300 px/s travel is needed to cover the 1500-1600 px from 2300 to 740.

## R-B2 D6 (record only; no pass/fail)
Conditions: NOT a fresh 46-row window: window was 91-100 mounted rows (the chat could not be remounted, see top). Each attempt: slow no-fling descent to scrollTop 1189-1250 (inside 800-1400 band, after a load had just finished, settle 800 ms), then `Input.synthesizeScrollGesture` yDistance 2500, touch, preventFling false (momentum allowed), observed 2.5 s. Speeds commanded 10000 (3 attempts) and 12000 (3 attempts); no hand-set scrollTop.

| attempt | cmd speed | start scrollTop / rows / first | min scrollTop | reached 0? | load (ms after fling start) | scrollTop before -> after load | momentum end before load | peak sampled speed |
|---|---|---|---|---|---|---|---|---|
| 1 | 10000 | 1159.6 / 91 / 509 | 788.6 | no | 158 | 788.6 -> 7777.9 (100 rows, first 494) | 788.6 at 76 ms | 8833 px/s |
| 2 | 10000 | 1249.9 / 100 / 494 | 1249.9 | no | 99 | 1249.9 -> 4902.1 (first 479) | no scroll movement before load | 0 |
| 3 | 10000 | 1189.7 / 100 / 479 | 830.5 | no | 139 | 830.5 -> 7756.6 (first 464) | 830.5 at 101 ms | 5794 |
| 4 | 12000 | 1249.9 / 100 / 464 | 997.3 | no | 86 | 997.3 -> 6340.6 (first 449) | 997.3 at 52 ms | 15788 |
| 5 | 12000 | 1190.1 / 100 / 449 | 776.0 | no | 511 | 776 -> 7732.2 (first 434) | 776 at 37 ms | 0 (movement before the first sample after start) |
| 6 | 12000 | 1249.9 / 100 / 434 | 995.0 | no | 58 | 995 -> 4970.3 (first 419) | 995 at 41 ms | 25700 |

Observation: scrollTop 0 was never reached in 6 attempts (min 776); each load began 58-511 ms after fling start with scrollTop still at 776-1250, then the scroll position jumped to 4900-7800 (older rows mounted, mount window held at 100 rows, first index dropped by 15 per load). Top hold time: n/a (never at 0). Momentum did not carry to the top after the load in any attempt within the 2.5 s window. Caveat: window was 100 rows, not the "short window", and CDP touch is not OS touch.

## D2 attribution (#1838), observation only
All sampler events across the trials (files *-events.json, one JSON per trial with the per-event record: prev/cur sample, dSH, dST, load-within-300ms flag, changed rows with features, row table after):
- 67 events with |scrollHeight delta| > 400 and unchanged mountedCount and firstMountedIndex (rep1 15, rep2 7, rep3 0, rep4 6, rep5 7, D6 10000 17, D6 12000 15). scrollHeight delta +1416..+1461 (all positive); scrollTop delta +1366..+1460 in the same sample gap (about 9-12 ms).
- Typical event: scrollHeight +1438, scrollTop +1413; anchor (topmost visible article) moved from [596, top -1389] to [598, top -950] (example rep1 first event); the same pattern recurred about every 1.9-5 s of scrolling, each time 2 rows in the realised-height table changed: one row 240 -> 172 (textLen about 157, 31 descendants) and the adjacent older row 240 -> 1656..1700 (textLen about 2800-2900, 88 descendants); occasionally a single row 240 -> 1678 or 1700.
- Row features at the changed rows: container class `chat-message-container ... older`, tag DIV, computed `content-visibility: auto`, `contain-intrinsic-size: auto 240px`; images 0 (imgs incomplete 0), `<details>` 0, no placeholder elements found; the rows had rich markdown text (lists, tables per the screenshots). Changed rows were consecutive indices at the oldest end of the mounted window as the viewport approached them (example indices 595/594, 593/592, 591/590 in successive events, then 566, 565/564, 562, 561/560, 559/558, 556, 554).
- Load within 300 ms before a jump: 1 of 67 events (flag in the JSON); 66 had none. 1 event had no changed rows listed (first event of rep1, no earlier row table existed yet).
- Aggregation script output: tot 67, loadWithin300 1, nochg 1; features list only the two combos above (small and big rows, cv auto, cis auto 240px).
- NOT RUN: 3 extra fresh-open D2 trials (open, wait 3 s, scroll slowly).

## R-B3 W5
NOT RUN (budget).

## Incidents
none. No guard refusals except my own mis-ordered flag attempts at the start (exit 2 usage messages for `--expect-sha256` after `--` and `--out` after `--`, and `apk-readback` is a guard subcommand not an adb arg), corrected, no device input affected. Wi-Fi stayed off throughout.
