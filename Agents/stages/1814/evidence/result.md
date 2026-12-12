STATUS: all rows ran, no incidents

All adb calls via adbg with --serial 2ac80128013f7ece --own-ports 6311,6312 --own-package io.github.yor42.risutanium; log: run1\adb-commands.log. Run folder: C:\Users\yor42\AppData\Local\Temp\risu-1814\run1

UA (from D.json): Mozilla/5.0 (Linux; Android 10; SM-N960N Build/QP1A.190711.020; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/156.0.8078.47 Mobile Safari/537.36

## R1 (ran)
- workflow-device-reset.mjs start: exit 0, status ok, removedHelpers [], stranded [].
- net-status: wifi_enabled=off associated=no validated=no (exit 0).
- reverse --list: empty, exit 0.

## R2 (ran)
- shell am start -n io.github.yor42.risutanium/.MainActivity: exit 0.
- wait 12 s; shell pidof: 12447, exit 0.
- forward tcp:6311 localabstract:webview_devtools_remote_12447: exit 0.
- net-status: off/no/no, exit 0.

## R3 (ran; cwd Agents\Tools\device; node cdp.mjs 6311 --timeout 400000 -f <script> > X.json 2> X.err)
Scripts from C:\Projects\RisuAI\.claude\worktrees\1814\Agents\stages\1814\evidence\
- D bench-D-small.js: exit 0, D.json 2502 bytes, D.err 0 bytes
- A bench-A-chat.js: exit 0, A.json 1730 bytes, A.err 0
- B bench-B-pdf.js: exit 0, B.json 2100 bytes, B.err 0
- C bench-C-camera.js: exit 0, C.json 3657 bytes, C.err 0 (single attempt, no crash or cdp error)
Outputs are verbatim in the JSON files (not interpreted here).

## R4 (ran)
- forward --remove tcp:6311: exit 0
- shell am force-stop io.github.yor42.risutanium: exit 0
- net-status: off/no/no, exit 0
- reverse --list: empty, exit 0
- reset-helper end: exit 0, status ok, released, needsReset false, baseline equal.

## Files in run1
A.json 1730, B.json 2100, C.json 3657, D.json 2502, A/B/C/D.err 0 each, adb-commands.log 5835, census-start/pre/end.txt 1079 each, reset-start-evidence.md, reset-end-evidence.md, reset-state.json.
