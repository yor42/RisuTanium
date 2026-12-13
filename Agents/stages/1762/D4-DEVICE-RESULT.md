# #1762 row D4: bridge mode on a Note 9 (2026-12-13)

Result: PASS. A plain cold start records `bm=L`, a `FORCE_LEGACY_BRIDGES` cold start records `bm=G`, with the real script tool driven end to end through `mock-openai.mjs --tool-call` (MC-11412).

## Evidence identity

- Device: Note 9 phone 2 (`2ac80128013f7ece`, API 29), synthetic data, Wi-Fi off at start and end, leased through `smallfix-n9f`. The phone needed the MC-3874 uninstall and reinstall (signer mismatch) before this run.
- APK: debug build of branch `claude/smallfix-1727` source `050ad6ee8`, plus three `Log.i` lines tagged `RendererStallProbe` (a probe for #1727 that does not touch the bridge-mode marks code); SHA-256 `8cedc49bf9dc30393b1133a1c0a07b84ef1b4f5047bec9eed7a1c925b7a8ae99`. The build worktree's only non-eol diff against `050ad6ee8` was those lines. The same `bm` code is on main since PR #1822.
- Run by one device-tester subagent; its result file is below, verbatim (run folder `%TEMP%\risu-b715\smallfix-d1`). The session read the marks lines itself.

## Runner result

STATUS: D4 PASS on the stated criteria (plain bm=L, forced-legacy bm=G, mock log toolCall:true then a tool-result request in both rows).

Lease smallfix-n9f, phone 2 (2ac80128013f7ece), ports 6315 (mock), 6316 (CDP), run folder run6. Pinned logging APK 8cedc49b..., helper `start` ok (no signer error this time). Wi-Fi off at start and end. Driver helpers: ..\smallfix-d1\run6-lib.ps1. Screens run6\*.png.

## Pre-send checks
- 6315 free before start (Get-NetTCPConnection empty). Mock started first: startup line `mock-openai listening 127.0.0.1:6315 pid 45192`; the only listener on 6315 was pid 45192 (the mock); host GET /__ping returned 200 and appeared in the mock log. Then `mock-reverse.ps1 -Port 6315` pass; `reverse --list`: `UsbFfs tcp:6315 tcp:6315` (list was empty before).

## UI setup (CDP DOM clicks and synthetic text, English UI, fresh profile)
Skip setup > Utility > New Utility conversation > New workspace ("Workspace") > Manage workspaces > row > Add script: name `rtprobe`, description `Probe script`, Lua source `return 'ok'` > Save > Approve > Approve (row "Approved on this device"). Sidebar Menu > Settings > Connections > Add connection > Reverse proxy, URL `http://127.0.0.1:6315/v1`, key field left empty (no key entered) > Save (card "127.0.0.1:6315", "Requests through this connection have no key"). Edit task presets > New task preset > model "Custom API" (`reverse_proxy`), name `probe`, instructions `Call the rtprobe tool once.` > selected > Done editing. Screenshot c1-ready.png: preset `probe`, workspace `Workspace`.

## Row 1 plain cold start (pid 7231, `am start -S`)
- Message `please run rtprobe` sent. Screenshot c2-sent.png: Confirm dialog `workspace script is trying to "rtprobe({})". Do you want to allow this?` with NO and YES; I clicked YES via CDP DOM.
- Mock log: `POST /v1/chat/completions ... messages:2 toolOffered:true toolCall:true status:200` at 02:08:23.695Z, then `POST ... messages:4 toolOffered:true status:200` at 02:08:35.426Z (the request carrying the tool result). Turn text after: `[mock-reply] The mock endpoint answers every message with fixed text...`.
- `cat no_backup/exit-record/marks.cur` (newest p=1):
  ```
  ed4977e0 t=1797127710016 e=3255475204 p=1 s=1 c=1 k=0 u=31200000 l=1530000000 bm=L
  d253895e t=1797127710364 e=3255475553 p=1 s=2 c=1 k=1 u=31200000 l=1530000000 bm=L
  ```
  Start mark (s=1, k=0) and end mark (s=2, k=1) for call c=1, bm=L.

## Row 2 forced-legacy cold start (pid 11075, `am start -S ... --ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true`)
- New Utility conversation, workspace `Workspace` selected, same message, same dialog, YES.
- Mock log: `POST ... messages:2 toolOffered:true toolCall:true` at 02:09:16.041Z, then `POST ... messages:4 toolOffered:true` at 02:09:26.740Z.
- marks.cur newest p=2:
  ```
  21dc8aba t=1797127761351 e=3255526540 p=2 s=1 c=1 k=0 u=26000000 l=1530000000 bm=G
  5f23ce3f t=1797127761668 e=3255526856 p=2 s=2 c=1 k=1 u=26000000 l=1530000000 bm=G
  ```
- logcat -d -s RendererStall:V RendererLoss:V after the rows: no lines. App pid 11075 running.

## End
`mock-reverse.ps1 -Remove` pass; `forward --remove tcp:6316` exit 0; `reverse --list` empty; mock stopped; net-status wifi_enabled=off associated=no validated=no; helper `end` ok, released, needsReset false, baseline equal. A copy of the mock log is at run6\mock-final-copy.jsonl. No `device --claim` recorded.
