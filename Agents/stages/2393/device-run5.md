# #2393 run 5 result (device-tester)
Phone 2ac80128013f7ece, lease ss-phone-6. Helper wrapper: run5\g.ps1 (renews lease, then calls adbg with the brief's exact form; token never printed).

## Pre / install
- net-status: wifi_enabled=off associated=no validated=no
- reverse --list: (empty output, exit 0)
- install -r pinned APK (first): exit 1, `Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package io.github.yor42.risutanium signatures do not match previously installed version; ignoring!]` (apk path was passed as run5\..\schedswitch-fec895518-debug.apk, same file)
- Pinned APK SHA-256 (Get-FileHash): 737A6E8077ADD4E60EED5EEFC6802F0C097F973C7F05E17DF990AC88C884B52A (apksigner not checked)
- uninstall io.github.yor42.risutanium (approved MC-3874): Success, exit 0
- install -r pinned APK (second): Success, exit 0
- helper start --apk ...: status ok, resetDone true, removedHelpers [], stranded [] (census-start.txt)

## Phase 1 (Wi-Fi off). Commands go through g.ps1 (lease renew + guard form from the brief); every guard call is in adb-commands.log. Screenshots in this folder.

### S0 setup (ran)
- Launch: `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0. Screen was dim/AOD (s0-01.png); `KEYCODE_WAKEUP` brought the app up (s0-02.png "Reading your save 2/7"); first-run dialog "No saved data was found..." (s0-03.png), OK tapped.
- Observer install: pidof 10471 (one pid). `forward --list` showed a pre-existing line `tcp:6311 localabstract:webview_devtools_remote_3197` (not created by this run, left untouched, not used); no tcp:6310 line. `forward --no-rebind tcp:6310 localabstract:webview_devtools_remote_10471` exit 0, cdp obs-install prints "installed". First read (date 02:45:57 KST and 02:42:50): installed true, only the "installed" entry.
- Welcome -> swipe up -> "Skip setup" (s0-05, s0-06).
- Connection "Sched https" (Custom endpoint, URL https://sched.invalid/v1, key synthetic-key-0000 typed, shown masked "...0000") saved (s0-15). Card tapped open, "Add model" tapped: it shows a Custom models entry with empty Model name and empty Model ID, Tokenizer Unknown, Format OpenAICompatible, default additional parameters (s0-17, s0-18). Card then says "Used by 1 custom model".
- Preset "Synthetic Preset": Model picker (s0-25) lists "Custom models" > "Custom  Sched https"; after choosing it the preset's Model button reads "None" (s0-26, s0-28). The presets list card for the preset then shows the model line `xcustom:::0c0bdc46-109d-420f-9a86-92f30b558894` (s0-30). Task preset dropdown in a conversation lists Synthetic Preset.
- Conversation: one back-press from the conversation left it (s0-33; run-1 lesson repeated), re-entered via New Utility conversation; "Synthetic seed one" sent; reply shows red "Failed: Error: error in request:... dns error: failed to lookup address information: No address associated with hostname" (s0-37); Schedule button enabled. Home list then shows one conversation "Synthetic seed one" (v1-01).
- Scheduled runs page (Settings > "Reminders and scheduled runs"): box unchecked, text "No scheduled runs. To add one, open a Utility conversation and choose Schedule." (s0-38). Box tapped: confirm dialog text exactly "Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." NO / YES (s0-39). YES tapped (date 02:47:28). At once (s0-40) and after 10 s (s0-41): box checked, no status line, no "Scheduled runs can be set up, but they won't run until a later update." note seen anywhere. Observer read after: installed true, no new entries. (Page also shows the Reminders block with text "Notifications arrive in a later update. Reminders are listed only.")

### V1 outcome in front, offline (ran)
- net-status before row: wifi_enabled=off associated=no validated=no. `shell date` 02:47:33 KST.
- Schedule form (v1-04): default Time shown 3:47 AM (phone clock was 2:47), default Repeats "Every day". Set message "Synthetic run P", Time via clock dialog to 2:52 AM (v1-07), Repeats Once, Date shown 12/21/2026 (today, no change needed) (v1-08). Save at 02:48:39: toast "Scheduled run saved" (observer log 2026-12-20T17:48:38.294Z, on screenshot v1-10).
- Scheduled runs page card: "2:52 AM / Synthetic run P / Synthetic seed one / Runs with Synthetic Preset / Dec 21, 2026 / Next: Dec 21, 2026, 2:52 AM" (v1-11).
- Reads below (date of read is the `date:` line; page times are UTC, KST = UTC+9). Screenshots: v1-pre, v1-p30, v1-p60, v1-p120, v1-p180, v1-p240, v1-p330 (.png).
  - v1-pre 02:51:34: no new toast. Card not screenshotted at this read beyond observer (screenshot v1-pre.png exists).
  - v1-p30 02:52:32: card "Last: started Dec 21, 2026, 2:52 AM" (status bar shows a navigation-arrow-like icon); no new toast.
  - v1-p60 02:53:03: card "Last: started Dec 21, 2026, 2:52 AM"; no new toast.
  - v1-p120 02:54:01: card "Last: failed Dec 21, 2026, 2:53 AM"; toast entry in log at 2026-12-20T17:53:21.117Z (= 02:53:21 KST), text "Scheduled run failed Synthetic run P" (observer joins first and second line with a space: first line "Scheduled run failed", second line "Synthetic run P").
  - v1-p180 02:55:03, v1-p240 02:56:04, v1-p330 02:57:31: card "Last: failed Dec 21, 2026, 2:53 AM" each time; no further toasts.
- Observer reads verbatim (file v1-reads.txt):
```
=== v1-pre target 02:51:30 ===
date: Mon Dec 21 02:51:34 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}"
=== v1-p30 target 02:52:30 ===
date: Mon Dec 21 02:52:32 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}"
=== v1-p60 target 02:53:00 ===
date: Mon Dec 21 02:53:03 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}"
=== v1-p120 target 02:54:00 ===
date: Mon Dec 21 02:54:01 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"]],\"onScreen\":[]}"
=== v1-p180 target 02:55:00 ===
date: Mon Dec 21 02:55:03 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"]],\"onScreen\":[]}"
=== v1-p240 target 02:56:00 ===
date: Mon Dec 21 02:56:04 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"]],\"onScreen\":[]}"
=== v1-p330 target 02:57:30 ===
date: Mon Dec 21 02:57:31 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"]],\"onScreen\":[]}"

```

### V2 a person's stop in flight (ran; end step differs from the brief)
- net-status before: wifi_enabled=off associated=no validated=no. `shell date` 02:57:48. Schedule form defaults 3:57 AM, Every day. Message "Synthetic run Q", Time 3:02 AM (v2-02, v2-03), Once, Date 12/21/2026. Save at 02:58:30: toast "Scheduled run saved" (log 2026-12-20T17:58:30.326Z). Scheduled runs page shows P and Q cards (v2-04).
- OFF tap: `shell input tap 68 965` at 03:02:09 (slot 3:02 +9 s). Screenshot v2-off.png taken at 03:02:10: box unchecked, no dialog. Observer read at 03:02:10: no new entries.
- Reads (v2-reads.txt), screenshots v2-p30, v2-p90, v2-p150: run Q row "Last: failed Dec 21, 2026, 3:02 AM" already at the first read (03:02:41, 32 s after the tap) and unchanged at 03:03:41 and 03:04:43; run P row unchanged ("Last: failed ... 2:53 AM"). No new toast in the observer log at any of the three reads (last entry is still the 17:58:30Z "Scheduled run saved"). Box stayed unchecked.
```
=== v2-p30 target 03:02:39 ===
date: Mon Dec 21 03:02:41 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"],[\"2026-12-20T17:58:30.326Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}"
=== v2-p90 target 03:03:39 ===
date: Mon Dec 21 03:03:41 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"],[\"2026-12-20T17:58:30.326Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}"
=== v2-p150 target 03:04:39 ===
date: Mon Dec 21 03:04:43 KST 2026
"{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"],[\"2026-12-20T17:58:30.326Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}"

```
- Box ON, attempt 1 at 03:04:5x: box tap -> confirm dialog with the same text (v2-on1.png; the box shows checked behind the dialog); YES tapped (794,1993). Screenshots 2 s and 8 s later (v2-on2, v2-on3): box UNCHECKED, no dialog, no status line seen.
- Box ON, attempt 2 at 03:05:1x (same taps, repeated once): dialog shown (v2-on4), YES tapped; screenshots 1 s and 7 s later (v2-on5, v2-on6): box UNCHECKED. Scrolled to top (v2-top.png, 03:05:30): box unchecked, no status line between the box and "Limits". Observer read 03:05:30: no new entries.
- The brief expected "box checked" after YES; observed: unchecked after two attempts. Not worked around.

### End of phase 1 state
- Observer read (03:05:30): installed true; log entries: installed (17:42:42Z), "Scheduled run saved" (17:48:38Z), "Scheduled run failed Synthetic run P" (17:53:21Z), "Scheduled run saved" (17:58:30Z). No toast for run Q's failure, none for any refusal.
- net-status: wifi_enabled=off associated=no validated=no. `forward --list`: tcp:6311 (pre-existing, pid 3197) and tcp:6310 -> pid 10471 (own, kept in place). App in front on the Reminders and scheduled runs page. End helper NOT run, lease NOT released.

### Rows
- Ran: install paragraph, S0, V1, V2 (V2 final ON step observed unchecked).
- Not run in phase 1: W0, V3 (phase 2). DV-2, DV-5, DV-6, D3, D4 not in this brief.
- Incidents: none by the brief's definition (no guard refusal, no stray input outside the app). One in-app back press left the conversation (s0-33) and was redone; one pre-existing forward tcp:6311 noted.

## D1 diagnostic (coordinator request, Wi-Fi off, same lease/forward)
- Files: diag-install.js (wraps console.error/warn/log, window error and unhandledrejection into window.__diag; install printed {"installed":true}), diag-read.js (reads window.__diag, first checkbox after the "Scheduled runs" heading: checked/disabled, [data-testid="scheduled-runs-action-error"] text or null, observer log). Both only read the DOM apart from the console wrappers.
- Sequence: install; WAKEUP; D1-pre read; box tap (68,965); d1-1.png (confirm dialog, same text); YES tap (794,1993); reads at about 1 s, 5 s (d1-2.png at 5 s) and 15 s after the YES tap.
- Screenshot observations: d1-1 dialog shown with the box checked behind it; d1-2 (5 s after YES) box visibly unchecked, no dialog, no status line; d1-3.png taken after the 15 s read (see note below).
- Reads verbatim (phone date next to each):
```
=== D1-pre (phone date: Mon Dec 21 03:08:22 KST 2026) ===
"{\"diag\":[],\"box\":{\"checked\":false,\"disabled\":false},\"actionError\":null,\"observer\":{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"],[\"2026-12-20T17:58:30.326Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}}"
=== D1-a (about 1 s) (phone date: Mon Dec 21 03:08:26 KST 2026) ===
"{\"diag\":[],\"box\":{\"checked\":false,\"disabled\":false},\"actionError\":null,\"observer\":{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"],[\"2026-12-20T17:58:30.326Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}}"
=== D1-b (about 5 s) (phone date: Mon Dec 21 03:08:31 KST 2026) ===
"{\"diag\":[],\"box\":{\"checked\":false,\"disabled\":false},\"actionError\":null,\"observer\":{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"],[\"2026-12-20T17:58:30.326Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}}"
=== D1-c (about 15 s) (phone date: Mon Dec 21 03:08:41 KST 2026) ===
"{\"diag\":[],\"box\":{\"checked\":true,\"disabled\":false},\"actionError\":null,\"observer\":{\"installed\":true,\"log\":[[\"2026-12-20T17:42:42.562Z\",\"visible\",\"installed\",\"toasts on screen at install: []\"],[\"2026-12-20T17:48:38.294Z\",\"visible\",\"toast\",\"Scheduled run saved\"],[\"2026-12-20T17:53:21.117Z\",\"visible\",\"toast\",\"Scheduled run failed Synthetic run P\"],[\"2026-12-20T17:58:30.326Z\",\"visible\",\"toast\",\"Scheduled run saved\"]],\"onScreen\":[]}}"

```
- Observation: at D1-pre, a, b the DOM box was checked=false, disabled=false; at D1-c (about 15 s after YES, phone 03:08:41) checked=true. window.__diag stayed [] at all four reads (no console or error entries); actionError null at all four; observer log had no new entries.
D1 note: d1-3.png (taken just after the 15 s read, about 03:08:45) shows the Scheduled runs box visibly checked. Box state at about 5 s unchecked (d1-2), at about 15 s checked (DOM and d1-3). Earlier attempts (v2-on3, v2-on6 at 7-8 s) showed unchecked; none was taken later than about 10 s.
