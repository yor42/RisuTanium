# A1 result (rowsweep2, Note 9 phone 2, serial 2ac80128013f7ece)

Status: rows 1, 2, 3, 4 all ran. No guard refusal, no stop condition hit. Observations are kept apart from interpretation; no acceptance judgement.

Command convention: every adb call below went through adbg with `--serial 2ac80128013f7ece --log <run>\adb-commands.log --own-ports 6320,6321 --own-package io.github.yor42.risutanium -- <args>` (via my wrapper g.ps1, which only adds those flags; screenshots via shot.ps1 which adds `--out <run>\<name>.png -- exec-out screencap -p`). Lease renew was run before every step group (all exit 0, output suppressed so the token is never printed). The full guard log is `<run>\adb-commands.log`. Screenshots a1-01 .. a1-48 in `<run>`.

## Row 1 start state
- `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0)
- `reverse --list` -> empty (exit 0)
- `forward --list` -> `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` (exit 0). NOT created by this run; left untouched (port 6311 is in phone 2's range 6310-6329, not in my own ports).
- `shell pidof io.github.yor42.risutanium` -> `9310` (app already running)
- `shell am start -n io.github.yor42.risutanium/.MainActivity` -> exit 0. Screenshot a1-01: screen was off/always-on display (clock 9:07 "Fully charged"). `shell input keyevent KEYCODE_WAKEUP` (exit 0); a1-02: app in front, onboarding "Step 1 of 6 Welcome" with a dialog "No saved data was found, so RisuTanium created a new empty profile...". Observation: fresh empty profile.

## Row 2 WA6 Wi-Fi window smoke (all via `node adbg.mjs <verb> --serial ... --log ...`)
1. `wifi-window status` -> `wifi-window none serial=2ac80128013f7ece` (exit 0)
2. `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0)
3. `wifi-window open ... --lease rowsweep2-p1 --token <redacted> --minutes 3` -> `wifi-window open serial=2ac80128013f7ece prior=off endsAt=2026-12-21T12:10:37.276Z` (exit 0). Host time 21:07:38 local right after.
4. `net-status` immediately -> `wifi_enabled=on associated=no validated=no` (exit 0)
   Then at 21:07:55, 21:08:07, 21:08:18 (about 10-12 s apart): `wifi_enabled=on associated=yes validated=yes` each time (exit 0). Settled by the first read after about 17 s.
5. `wifi-window status` (while open, 3rd read time ~21:08:20) -> `wifi-window open serial=2ac80128013f7ece prior=off endsAt=2026-12-21T12:10:37.276Z` (exit 0)
6. `wifi-window close ... --lease rowsweep2-p1 --token <redacted>` -> `wifi-window closed serial=2ac80128013f7ece prior=off` (exit 0)
7. `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0)
8. `wifi-window status` -> `wifi-window none serial=2ac80128013f7ece` (exit 0)
Observation only: the expected values matched at every read (none, off/no/no, on/yes/yes while open, off/no/no and none after close).

## Row 3 Setup S (app UI, synthetic only)
- `reverse tcp:6320 tcp:6320` -> output `6320`, exit 0; `reverse --list` -> `UsbFfs tcp:6320 tcp:6320`.
- Onboarding (a1-03/04): dismissed the info dialog with OK (tap), then chose "Skip setup" (English, no restore). Brief did not cover onboarding; Skip setup was my choice. Home screen a1-05.
- Menu > Settings > Connections > Add connection > Custom endpoint (a1-06..a1-11). Left Name at its default "Custom endpoint". URL typed `https://127.0.0.1:6320/v1` (a1-12 shows it). Key typed `synthetic-key-0001` (shown masked as 18 dots; card later shows "0001"). Save (a1-14).
- Opened the connection card (a1-15) > Add model: Model name `Mock model`, Model ID `mock-model` (a1-17..a1-19). Format field was already "OpenAICompatible" (default; not changed). Tokenizer left "Unknown". No explicit Save for the model form; closed with X, reopened Connections and the card read "Custom endpoint / Custom model / Used by 1 custom model / ....0001" (a1-21). Observation: the connection card's second line reads "Custom model" (service label).
- Utility tab > Manage presets (a1-23/24): New task preset, Name `Synthetic Preset`, Model picker > Custom models > "Mock model" (a1-27..a1-30). Back arrow: list shows "Synthetic Preset" with subtitle `xcustom:::929cc7e7-f650-4ed9-a8fa-b52afa0b3e16` (a1-32).
- Second preset `Synthetic Preset B`, same model path (a1-33..a1-37). Observation: both presets show the identical xcustom:::929cc7e7-... id; the highlighted card was B after creating it.
- To make Synthetic Preset current: tapped its card, then Back (a1-38). Observation: highlight moved to "Synthetic Preset". There is no explicit "set current" control that I found; I read the highlight as the current marker (interpretation).
- Reminders and scheduled runs (a1-39): tapped the Scheduled runs checkbox (was off); Android-styled confirm "Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." (a1-40); tapped YES; checkbox now checked (a1-41). "Reminder notifications on this device" was already checked (not touched).
- Utility > New Utility conversation (a1-43): Task preset dropdown first showed the placeholder "Task preset" (nothing selected), so I selected "Synthetic Preset" in the system dropdown (a1-44/45). Typed `Synthetic seed one`, tapped Send (a1-46).
- Result (a1-47): You "Synthetic seed one", Assistant "Synthetic reply one", footer "8 / 500,000 tokens price unknown". Utility home afterwards (a1-48): Recent conversations lists "Synthetic seed one", token activity "8 tokens on 1 day".
- Mock log C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep2\mock\mock-6320.log: before Send it was 0 bytes / 0 lines (read at Send time). After Send, new lines exactly:
  - `2026-12-21T12:16:38.724Z /v1 stream=false ARRIVE tools=[] toolmsgs=0`
  - `2026-12-21T12:16:38.725Z /v1 stream=false status=200 DONE text`
  No other lines (so no request reached the mock during connection save, presets or the Wi-Fi window).

## Row 4 End state
- `wifi-window status` -> `wifi-window none` (exit 0); `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0).
- `reverse --list` -> `UsbFfs tcp:6320 tcp:6320` (kept in place as asked).
- `forward --list` -> `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` (pre-existing, not created by me, untouched). I created no forward 6321, so nothing to remove.
- `shell pidof io.github.yor42.risutanium` -> `9310` (same pid as at start; app in front on the Utility Home page, a1-48).
- Lease not released, reset helper start/end not run (per brief).

## Disclosures
1. Token file slip: I wrote a helper `renew.ps1` under the run dir that contained the lease token on its command line, then deleted it immediately (before any use; Test-Path confirmed it was gone). The token was never printed in any output or written to the result file. It may remain in a PowerShell/tool transcript of the Write call. Lease-renew was thereafter run inline.
2. No input landed outside the app. One tap on the "OK" of the app's info dialog and several swipes were all inside the app; KEYCODE_WAKEUP was sent once to wake the display.
3. Pre-existing forward tcp:6311 (not mine) was present from the start.
4. The app's default Name "Custom endpoint" was left as is (brief specified no name).
