# Device run DQ-R6 (Android system behaviour): #372 TalkBack focus after the import picker, #950 plugin file export

Queue plan: `Agents/Device-Queue-2026-11-30.md`, run DQ-R6. Result dir `%TEMP%\risu-dqr6dev\`, result file `dqr6-result.md`. Expected wall time 2 h. The picker is tapped by adb touch (MC-5572); no real finger. Run DQ-R6 only after the maintainer answers the #950 question in the queue plan (does the sandboxed-plugin export still apply after the retirement of V2.1 plugin execution, MC-349).

Rows owed:

- #372: "after a pick TalkBack accessibility focus does not move to 취소". Done-when in the issue: "on a Note 9 with TalkBack, after a pick, a11y focus lands on 취소 in at least 2 repetitions (tbdriver automation)". Maintainer ruling 2026-11-28: an agent may run the Stage 0 diagnostic (window focus vs DOM focus vs accessibility focus after the picker returns) on a Note 9 release APK with synthetic data; if the miss does not reproduce the issue is parked. The fix is not merged; this run only reproduces and records.
- #950: plugin file exports on Android. The issue's plan: "Device row first (Note 9, synthetic data, one subagent): run the export on a release APK and record where the file lands (path, name, size, reachable via Files app or not), and what a plain iframe blob anchor does." Unknown until the device check: what the WebView does with an iframe blob download (the Tauri/wry Android build has no `DownloadListener`/`on_download`). AssetGod comes from the protected community-code folder and is never used, quoted or shipped (MC-027): use a synthetic stand-in plugin.

## Build and fixtures

| Name | Source |
|---|---|
| `<apk>` | NORMAL release build of `origin/main` at or after `28f903d4b` (APK-N, release as both issues state). |
| `<fx-small>` | `%TEMP%\risu-dev-2026-11-27\fx\mock.bin` (189,129 B) for #372 (any small `.bin`). |
| Stand-in plugin | the device session writes a minimal plugin file under `%TEMP%\risu-dqr6dev\` (outside the repo) whose button builds a `Blob` of 64 KiB of synthetic text and clicks an `<a download="dq-export.txt" href="blob:...">` inside the plugin's sandboxed iframe; a second variant exports through the app's own plugin export API if one exists (the device session names it from the current plugin docs, or says there is none). Record each file's sha256. |
| Tools | `Agents/Tools/tbdriver` (TalkBack driver; the device session names its entry point in the dispatch; it is a repo tool, not an adb call). |

Row forms added: `shell settings get secure tts_default_synth`, `enabled_accessibility_services`, `accessibility_enabled` and their `put` forms (record the originals first; restore at the end), `shell input keyevent KEYCODE_HOME` is NOT used, `shell ls -l <exact path>` for the exact paths listed in row D only (Note 9 playground; the app's own external files directory `/sdcard/Android/data/io.github.yor42.risutanium/files/` may be listed).

TalkBack rules: never run `uiautomator dump` with TalkBack on, with the notification shade open or while a system picker is open. Record `tts_default_synth`, `enabled_accessibility_services` and `accessibility_enabled` before and restore them after, also on every exit path.

## Set-up common to every row

Lease, helper `start`, `net-status`, `reverse --list`, devtools reverse, WebView version, install `<apk>`, `base.apk` hash read-back, `pm clear` (own call).

## Rows

### DQ-R6-A: #372 TalkBack Stage 0 (Korean UI)

Set the app UI language to Korean (so the 취소 label exists), record the three accessibility settings, turn TalkBack on through the `settings put` forms (the device session's tbdriver notes say how), import `<fx-small>` via the load-backup flow. Five repetitions of: open the picker, pick the file, wait for the app to return. After each return record three focus readings taken in the same second: (1) the Android window/input focus (the guard's foreground read or `dumpsys window` of the package only if allowed), (2) CDP `document.activeElement` (tag, accessible name length only) and whether the 취소 button exists and is visible, (3) the TalkBack accessibility focus as tbdriver reports it (node text class and whether it is the 취소 button). Record `tbdriver`'s raw output file names. Turn TalkBack off and restore the three settings; read them back.

### DQ-R6-B: #950 stand-in plugin install

Install the stand-in plugin through the app's plugin install flow (file push, picker by adb touch). Record that it installed and where its button is (screenshot).

### DQ-R6-C: #950 blob anchor export

Press the stand-in plugin's export button. Record immediately: a screenshot (toast, dialog, download manager notification), the CDP console messages (counts and levels), whether a navigation or new target appeared (CDP `Target` events), the time of the press, and a `logcat -d -v threadtime` extract filtered for `download|Download|blob|DownloadListener|wry` (counts and tag/level/time lines only).

### DQ-R6-D: #950 where the file landed

With exact names only: `shell ls -l /sdcard/Download/dq-export.txt`, `shell ls -l /sdcard/Android/data/io.github.yor42.risutanium/files/dq-export.txt`, and a listing of `/sdcard/Android/data/io.github.yor42.risutanium/files/` (our own package directory). Record match or no match, the size (expect 65,536 B) and, if found, `pull` of that exact file if the guard allows it and its sha256 against the source. Whether the Files app can reach the file is NOT tested (opening another app is out of bounds); record only the path and visibility class.

### DQ-R6-E: end

Restore the accessibility settings, remove forwards, reverses, the stand-in plugin file and any exported file by exact name, read `net-status`, run the helper `end`.

## Rules (carried in full; a pointer to live-checks is not enough)

You (the device-runner) record observations only. You never write repository files and never judge PASS or FAIL; the device session and lane A judge. Numbers, counts, order lists, timestamps and screenshots only in the result file. Record no app text beyond the synthetic fixture names, no settings fields, no key-like fields, no secrets.

- ONE phone, ONE lease, ONE device-runner subagent for the whole brief. Note 9 only (Fold 7 never; Tab S9 only if the maintainer asks). Identify the phone by MODEL through the lease helper, never by an unidentified adb serial. Record the model, the serial named in the grant and the lease id. Phone 2 (`2ac80128013f7ece`) is clean; phone 1 (`29f3cde9193f7ece`) needs a reset first (`needsReset`); the device session says which phone the grant names.
- **Lease rule: a device-runner subagent never releases, stops or renews the lease beyond what the helper section lists (renew before steps, helper `end` at the very end). It never calls `lease-release` and never starts a second lease. If a step needs another lease action, stop and hand back.** The device session (orchestrator) releases the lease once after the end `net-status` reading. Never print or write the token.
- Every adb call goes through `node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial <serial> --log <run>\adb-commands.log --own-ports <ports> --own-package io.github.yor42.risutanium -- <args>`. Direct `adb.exe` is a breach. One adb call per action, no chaining (`;`, `&&`, `||`, `|`, `&`, backticks). `dumpsys` and `cmd` always name a service (our package where one applies); never `dumpsys wifi` or `cmd wifi` (exit 89). Allowed `<args>`: the forms in `Agents/Tools/device/BRIEF-TEMPLATE.md` section 2 plus the row forms this brief lists; anything else is not sent: stop and hand back.
- Wi-Fi off is the network block (MC-5143; synthetic data). Read `net-status` at the start, before every launch and at the end (`wifi_enabled=off associated=no`). If it ever shows Wi-Fi on or associated: `svc wifi disable`, stop and report. Never tap the Wi-Fi, data or Bluetooth tiles. Network only through `adb reverse` to own ports (from the lease range) serving a declared local stub. No request to RisuAI or Realm services; no real provider; throwaway keys only.
- Note 9 is a playground (MC-1666, MC-5242): screenshots, CDP touch and adb input are allowed through the guard. A real finger is needed only where a row says HAND; stop there, report "waiting for the maintainer", and continue when told. The native file picker may be tapped by adb touch on Note 9 rows (MC-5572), after the CDP file-chooser route (MC-5414) was tried first; tap only an element identified by a screenshot or UI read in the same step, never by blind coordinates, and never on the home or landing page (Discord card).
- **STOP rules.** Exit 89 means stop that line of work, never retry a variant. Exit 97 for a globbed or misshapen command: spell it out once in an allowed form, otherwise stop. Exit 95, 92, 93 or PICK-LOCK, or a picker in an unexpected state: press Back once, confirm the app is in front, stop the whole run and hand back. After a failed locate send no input until a fresh screenshot identifies the target. Exit 99 (usage): complete the same call once with no flag, port, target or verb changed. Input that lands in another app is an incident: stop, report, the row is rerun. Never open Settings > Accounts, Security, Reset, Wi-Fi, Developer options, Connections or the lock screen; never place a call or send a message; `monkey` and `app_process` tools are not used.
- `reverse --list` at the start: report every reverse the run did not create and never use it. A reversed port never serves a relaying or proxying server. At the end `reverse --remove tcp:<p>` for every own port, then `reverse --list` and `net-status` again.
- Never hand-edit app state to repair a bad run; stop and report. `pm clear io.github.yor42.risutanium` is allowed only where a row says so, as its own call. `wm density` override on both Note 9s is 560 after a reset: restore with `wm density 420` if the run changed it.
- Never delete raw run files; mark a bad attempt superseded. Remove pushed fixtures by exact name only; never list `/sdcard` or `/sdcard/Download` beyond exact file names (helper prints match or no match).
- A performance number names its hardware class (Note 9, Exynos 9810, Android 10). When a row compares timings, record the device temperature (`dumpsys battery`, package-scoped services only) and wait for the phone to cool when a previous row heated it.
- Before relaunching device work check no earlier driver PID is alive; record every PID you spawn in `<run>\pids.txt` and kill only those.
- Verify before use: a path or name in this brief that no longer exists (a scratch fixture under `%TEMP%`) is a stop, not an improvisation; report which one.

## Build and lease handling (the device session fills the placeholders)

- `<apk>`: built by the device session with the lane recipe (`docs/workflow/live-checks.md` Builds; `android-build` lease taken before any phone lease; isolated worktree, detached HEAD, `node_modules` junction, no `pnpm install`, never copy source files in). Record `commit.head`, `dirty=false`, sha256 and the `base.apk` hash read back after install. Install with `Agents/Tools/device/sign-install.ps1` (test key). A signer mismatch (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`) follows BRIEF-TEMPLATE section 5 (MC-3874): log the mismatch output and the APK sha256, then `uninstall io.github.yor42.risutanium`, then install; synthetic data only.
- Placeholders filled by the device session: `<serial>`, `<ports>`, `<run>` (`%TEMP%\risu-<run>dev\`), `<request>`, `<token>`, `<apk>`, `<result>`.
- At the start: `node C:\Projects\RisuAI\.claude\scripts\workflow-device-reset.mjs start --request <request> --token <token> --run <run> --apk <apk> --apk-sha256 <sha>`; no row counts until it prints `"status": "ok"`; exit 3 is a STOP. Before every step and at least every `heartbeatSeconds`: `node C:\Projects\RisuAI\.claude\scripts\workflow-control.mjs lease-renew --request <request> --token <token>`; a refusal means stop every adb call and hand back. On every exit path end with `node C:\Projects\RisuAI\.claude\scripts\workflow-device-reset.mjs end --request <request> --token <token> --run <run>`.
- Fixtures are pushed with `Agents/Tools/device/fixture-push.ps1 -Serial <serial>` (explicit serial; adbg inside). A release APK has no `run-as`, so `import-bin.ps1` is not used; the import runs through the app's own load-backup UI via CDP (file-chooser intercept first, then adb touch on the picker, MC-5572, amending MC-5414), then the CDP client re-attaches after the reload. Remove each pushed fixture by exact name at the end.
- CDP: reverse the devtools socket to an own port through the guard; before connecting check the port is free and the endpoint identity; record the WebView version (`Browser.getVersion`).

## Result file and hand-back

`<result>` is under `%TEMP%\risu-<run>dev\` and named `<run>-result.md` (never REPORT, SUMMARY, FINDINGS or ANALYSIS). Per row: what was done, the exact command or CDP call, its output or exit status, the raw observations the row lists, screenshot file names, timestamps, and any deviation with its reason. State which rows ran and which did not. NO PASS or FAIL wording. Hand back exactly three lines: the absolute path of the result file; `STATUS:` and the status; `BLOCKERS/INCIDENTS:` followed by `none` or the list.
