STATUS: partial (B1 ran; B2 NOT run, 30-minute limit)

# Run B1 result. Phone 2 (2ac80128013f7ece), synthetic data. Observations and times only.

## Summary
- B1 ran. B2 did not run (B1 wait used the window to 13:01; B2 needs 3 min lead plus up to 12 min poll, past the 13:14 limit). No deviceidle command sent.
- Clocks: phone `shell date` is about 4-5 s ahead of the PC clock (12:46:17 phone vs ~12:46:12 PC).
- adb log runB\b1-adb.log; wrapper runB\b1-h.ps1 (lease-renew before every call); poll script runB\poll.ps1, output runB\b1-poll.txt (every 10 s, lease-renew each iteration, all renew=0); screenshots runB\b1-01..b1-24.png (b1-18.png is a recents screenshot taken after the swipe-away, not read; it may show other apps).
- net-status start 12:44 and end 13:02: `wifi_enabled=off associated=no validated=no`.
- Start state: pidof 27952; forward --list: tcp:6311 (older run, untouched), tcp:6312 -> webview_devtools_remote_27952, tcp:6271 -> 27706 (phone 1, untouched); reverse --list `UsbFfs tcp:6320 tcp:6320`. Mock log 17 lines before my seed send.

## Setup
- Settings closed (b1-01..03), New Utility conversation, message "Synthetic seed four" sent 12:44:57 phone; "Synthetic reply one" appeared (b1-06.png); mock line `04:... 2026-12-21T03:45:01.535Z stream=false` (log = 18 lines = baseline).
- Schedule form: message "Synthetic run B1", Repeats Once, Time keyboard mode hour 12 minute 49 (PM), form showed 12:49 PM (b1-14/15.png); Save tapped 12:46:17 phone; toast "Scheduled run saved" in recents screenshot (b1-17.png).

## B1 DV-7 swipe-away
- HOME then `shell input keyevent KEYCODE_APP_SWITCH` (b1-17.png: app card in recents), `shell input swipe 540 900 540 100 200` (exit 0, 12:46:32 phone), then `shell pidof io.github.yor42.risutanium`: no output, exit 1 (process gone). HOME again (b1-19.png launcher).
- Slot 12:49:00 phone (about 12:48:55 PC). Poll every 10 s from 12:46:46 to 13:01:00 PC (= slot + 12 min 05 s): mock log stayed at 18 lines for the whole window; no new request. App not reopened until the window ended.
- 13:01:10 phone: `shell am start -n io.github.yor42.risutanium/.MainActivity`, exit 0; new pid 14987 (b1-21.png showed the dark always-on/lock-clock face since the screen had timed out; KEYCODE_WAKEUP at about 13:01:31 gave the Home page, b1-22.png, status-bar in-flight icon shown, conversation "Synthetic seed four" Updated 12/21/2026 1:01:35 PM).
- Mock log after reopen: `2026-12-21T04:01:39.173Z /v1 stream=true status=200` (19 lines; PC 13:01:39 about 29 s after the am start; slot-to-request delay = about 12 min 44 s, only after reopening the app; none arrived while the app process was gone).
- Page: conversation shows "You Synthetic run B1" followed by one "Assistant Synthetic reply one" (b1-23.png, b1-24.png); no second B1 turn seen. Mock log has exactly one line for the slot (the 04:01:39Z line; no line between 03:45:01Z and it). No notification inspected (no shade opened; dumpsys notification not used). No toast observed in the screenshots.

## B2 DV-9: NOT RUN (time limit). B3-B6 not in this dispatch.

## Final state (left in place)
- App running pid 14987 on the "Synthetic seed four" conversation (b1-24.png), screen on.
- `forward --list` at 13:02: tcp:6311 -> 3197 (older run, untouched), tcp:6312 -> webview_devtools_remote_14987 (re-forwarded by me with `forward --remove tcp:6312` then `forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_14987`, both ok). tcp:6271 (phone 1) is no longer in the list at 13:02 (it was present at 12:44); I did not touch it.
- `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (left in place). Mock log 19 lines, last 04:01:39.173Z.
- No incidents: no helper start/end, no pm clear, no lease release, connection untouched, no unlisted adb form, no blind taps.
