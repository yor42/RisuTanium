STATUS: blocked (Setup S failed at the seed message; R1 and R2 NOT RUN)

# A1 result (Setup S, R1, R2) - phone 2 (2ac80128013f7ece), 2026-12-21 KST

## Summary
- Setup S reached the seed message. The seed send returned a red error in the Assistant bubble, no "Synthetic reply one". Per the brief the run STOPPED there. R1 and R2 did not run. No other endpoint was tried.
- Exact error text (screenshot s30.png, 11:06 KST): `Failed: Error: error in request:"Error: error sending request: client error (Connect): dns error: failed to lookup address information: No address associated with hostname"`
- Mock requests.log after the send: still 1 line (`2026-12-21T02:00:27.307Z /v1/chat/completions stream=false status=200`, an older entry). No new request reached the mock.
- Observation only: the native request failed at DNS resolution of the host name mock.test (no hosts mapping / test-trust hostname resolution seen on the device). Not interpreted further.

## Commands (all through adbg via a1.ps1 wrapper in runA; lease-renew before every call; log in adb-commands.log)
- net-status start: `wifi_enabled=off associated=no validated=no`, exit 0.
- `reverse --list` at start: first attempt exit 97 (my wrapper dropped the `--list` argument; the same call completed once with `reverse --list` gave exit 0, empty list). `forward --list`: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` (older run, not touched) and `29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_5246` (phone 1, not mine, not touched). The brief also names 6310 as older; it was not listed.
- helper start with --apk rowsweep-B-debug.apk --apk-sha256 AA4192B7...460732B: exit 0, `"status": "ok"`, resetDone false in print, removedHelpers [], stranded []. Files: census-start.txt, reset-start-evidence.md. Package list in evidence: all standing (includes io.github.yor42.risutanium, io.github.yor42.tbprobe, org.mozilla.firefox, Samsung/Google preinstalls). I did not read the device base.apk hash back myself (the helper did the install).
- `reverse tcp:6320 tcp:6320`: exit 0 (prints 6320). After the stop, `reverse --list` shows `UsbFfs tcp:6320 tcp:6320` (mine, left in place as instructed).
- KEYCODE_WAKEUP, `am start -n io.github.yor42.risutanium/.MainActivity` (11:01:57 KST): exit 0.

## Setup S steps (screenshots in runA)
- s1.png: loading screen with dialog "No saved data was found, so RisuTanium created a new empty profile..." Tapped OK (593,1992).
- s2/s3: Welcome step 1 of 6; scrolled; tapped "Skip setup" (533,1983). s4.png: home (Roleplay tab, empty).
- s5/s6: in-app menu > Settings (the app's own settings, not the phone Settings). s7: Connections, empty.
- s8/s9: Add connection > Choose a service > Custom endpoint. s10: form. Name left at default "Custom endpoint" (could not clear the field with the allowed key codes; brief wanted "Mock https"). URL typed https://mock.test:6320/v1; key typed (synthetic, 13 chars, shown masked). s11/s12: filled; Save tapped. s13: card "Custom endpoint", "Custom model", key chip "key1".
- s14/s15: opened card, Add model. Model name field ended as "Mock modelvmock-model" (my second typed text landed in the name field after a layout shift; stray text, not cleared); Model ID "mock-model" typed afterwards (s16/s17). Format OpenAICompatible (default), Additional Parameters default text includes max_tokens=2000.
- s18: back at Settings list. s19: Utility tab. s20: Presets screen. s21-s25: New task preset, name "Synthetic Preset", model chosen from "Custom models" list = "Mock modelvmock-model". s26: preset listed as "Synthetic Preset" (id xcustom:::3a285229-...).
- s27: New Utility conversation (Token cap field 500000). s28: Task preset dropdown showed "Synthetic Preset"; selected. s29: typed "Synthetic seed one". Send tapped at about 11:05:50.
- s30.png (11:06): You: "Synthetic seed one"; Assistant: the error above. Footer "0 / 500,000 tokens".

## Rows
- R1: NOT RUN (blocked by the Setup S stop rule).
- R2: NOT RUN.
- Scheduled runs switch, grace value: not reached (not set).

## End-state (per A1 overrides)
- Helper `end`: NOT run. Lease: not released, renewed up to the last step (all renews succeeded). App data not removed.
- App in front on the Utility conversation screen showing the error (not on Reminders page; the setup stopped before it).
- Left in place: `reverse tcp:6320 tcp:6320`. No forward tcp:6312 was created by this run (CDP not attached). Foreign forwards tcp:6311 (this phone, older) and tcp:6271 (phone 1) were not touched.
- net-status after: `wifi_enabled=off associated=no validated=no`, exit 0.
- No exit 89 or 95 or 92/93 refusals. One exit 97 (reverse --list wrapper arg drop), corrected once by the same call.
