STATUS: blocked (Setup S: the connection card has no URL field, so the URL could not be edited; seed, R1 and R2 NOT RUN)

# A1d result - phone 2 (2ac80128013f7ece), 2026-12-21 KST, request rowsweep-n9b

## Summary
- Task step 1 (edit the connection URL to https://127.0.0.1:6320/v1/chat/completions and Save) could not be done: the connection card in this build shows no URL field. I stopped there and did not improvise (no delete/re-add of the connection, because the "Mock model" and "Synthetic Preset" depend on it).
- Seed message, Scheduled runs switch, grace, R1, R2: NOT RUN. Mock requests.log unchanged by this run (last line `2026-12-21T02:21:00.811Z /v1 stream=false status=404`).

## Observations (adb through adbg, wrapper runA\a1d.ps1 and td.ps1, log runA\a1d-adb.log, lease-renew before every call, all succeeded)
- `net-status` start: `wifi_enabled=off associated=no validated=no`, exit 0. `shell date`: Mon Dec 21 11:23:08 KST 2026. `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (mine). helper start NOT run.
- d001.png: Utility conversation showing the previous error `Failed: Error: error in request:{"error":"not found"}`.
- d002..d004: a first tap on the top-left arrow opened a bot sidebar ("Welcome to RisuTanium! Select a bot..."); closed with X and Back.
- d005/d006: in-app menu > Settings. d007.png: Connections list holds one card named "Custom endpoint" (not "Mock https"), "Used by 1 custom model", key chip 0001.
- d008.png (card opened, top): fields are Name ("Custom endpoint"), Key chip with Replace key / Remove key buttons, "Used here: Mock model", a Test button ("Not tested"), Custom models list. No URL field.
- d009.png / d013.png (scrolled): Model name, Model ID, Tokenizer, Format (OpenAICompatible), Additional Parameters, Flags, Remove Mock model, Add model, Fetch models from server, Delete connection. No URL field.
- d011.png: Replace key opens a key box only (Save/Cancel); tapped Cancel. d014.png: Flags expands to hasImageInput, hasImageOutput, hasAudioInput, hasAudioOutput, hasPrefill ... (no URL). Nothing was saved or changed on the card.
- d015/d016: closed card and Settings; one extra tap at (1027,116) on the home page landed on blank header area (screen unchanged, d016.png).
- d017..d019: menu > Settings > Reminders and scheduled runs. d019.png: page shows "Reminder notifications on this device" checked, "No reminders.", Scheduled runs switch OFF, Limits collapsed, "No scheduled runs."

## Rows
- R1: NOT RUN. R2: NOT RUN.

## End state
- App in front on Settings > Reminders and scheduled runs (d019.png, 11:24). Helper end not run, lease not released, data not cleared.
- Left in place: `reverse tcp:6320 tcp:6320`. No forward tcp:6312 created (CDP not attached). `forward --list` (11:24:57): `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` (older run, untouched).
- `net-status` after (11:24:57): `wifi_enabled=off associated=no validated=no`, exit 0.
- No exit 89, 92, 93, 95 or 97 in this run.

## Needed to proceed (observation, no judgement)
- The URL in the existing connection is not editable in the UI. Possible routes (not taken): delete the connection and re-add it with the full URL, then re-pick the model in "Synthetic Preset"; or have a build whose mock accepts path /v1.
