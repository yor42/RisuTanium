# Device run DQ-R1 (looks and quick re-reads): #998 Home "+" look, #591 Light "+" glyph, #221 3000-row asset list, #281 Back-exit crash

Queue plan: `Agents/Device-Queue-2026-11-30.md`, run DQ-R1. Result dir `%TEMP%\risu-dqr1dev\`, result file `dqr1-result.md`. Expected wall time 1.5 to 2 h. No hands needed.

What each row owes (acceptance as the issue or PR states it; you record, you do not judge):

- #998 (PR #1027, merge 08057faad): at 360 and 1280 CSS px the "+" never covers a row badge or a tappable row element; rows scroll clear of the FAB. PC screenshot pair exists; the Note 9 look is owed. By design the "+" floats over 1-2 rows at scroll top; PR notes a 0.5 px sub-pixel overlap at scroll end.
- #591 (closed; leftover from the 2026-11-28 run): in the Light theme the floating "+" rendered as a dark circle without a visible glyph. Observation only, no ticket owed.
- #221 (PR #807, merge 928173aef; #896 since landed): list opens at or under 200 ms with 3000 rows; 2026-11-28 median about 132.8 ms (n=12, all under 200 ms, `Agents/Findings-2026-11-28-device-rows-note9.md` line 35). Owed: re-read on current main, and isolate the anomaly "first window after a fresh import showed controls but 0 rows until the first swipe (6 of 6 opens), not after relaunch (12 of 12)".
- #281 (CHORE-147): "capture the crash" on Back exit; earlier runs saw a FORTIFY `pthread_mutex_lock called on a destroyed mutex` / SIGABRT in `hwuiTask1` after the activity finished, with persisted edits intact. Owed: whether the user sees a crash dialog or loses data.

## Build and fixtures

| Name | Source |
|---|---|
| `<apk>` | NORMAL release build (no measurement flag) of `origin/main` at or after `28f903d4b` (contains #1027, #807, #896), test-key signed (`sign-install.ps1`). The same pinned APK serves DQ-R2, DQ-R3, DQ-R4, DQ-R6, DQ-R7 ("APK-N"; built once, hash recorded). |
| `<fx-home>` | `%TEMP%\risu-dev-2026-11-27\fx\home500.bin` (26,727,577 B, 485 entries) |
| `<fx-221>` | `%TEMP%\risu-dev-2026-11-27\fx\c221.bin` (65,625 B, 3000 non-image assets; sidecar `c221.bin.c806.json`) |
| `<fx-small>` | `%TEMP%\risu-dev-2026-11-27\fx\mock.bin` (189,129 B) |

If a fixture path no longer exists, stop and report (regenerate with `Agents/Tools/save-gen/c806-bin-write.mjs` is a device-session decision, not yours). Studio (preview) must be switched on in the app for the #221 rows.

Row forms added to the allowed list: `shell input keyevent 4` (Back, one call per press, only in rows R1-D and only as written), `shell input keyevent KEYCODE_WAKEUP`, `logcat -c`, `logcat -d -v threadtime` (read, then filter locally for the listed patterns; write only counts and the matching tag/level lines, never app text), `shell am force-stop io.github.yor42.risutanium`, and the launch form the device session names (`Agents/Tools/device/cold-start.ps1`). `shell pm clear io.github.yor42.risutanium` only between fixtures where written.

## Set-up common to every row

1. Lease, helper `start`, `net-status`, `reverse --list`, devtools reverse on an own port, WebView version.
2. Install `<apk>`, read the `base.apk` hash back, launch.
3. Install a page recorder once per page load: `window.__pc=[];for (const t of ['pointercancel','visibilitychange','pagehide']) window.addEventListener(t,e=>window.__pc.push({t:e.type,at:Math.round(performance.now())}),true)`; read and clear it after each step.

## Rows

### DQ-R1-A: #998 Home list view "+" (fixture `<fx-home>`)

Import `<fx-home>` (CDP file-chooser intercept first, then adb touch on the picker). Put Home into the library list view. At the phone viewport record: viewport width (CSS px) and `devicePixelRatio`; screenshots at scroll top, mid-list and scroll end. Identify the "+" FAB by the element at its centre point (read in the same step). With one CDP evaluation per state record `getBoundingClientRect()` of the FAB and of every visible Community row badge and every other tappable element it overlaps (rect and the tag/role only), and the overlap area in px for each pair. At scroll end record the distance between the last row's bottom and the FAB's top. Repeat at the Note 9's second density (`wm density 560` is the post-reset override; change only if the device session says so) is NOT part of this row.

### DQ-R1-B: #591 Light theme "+" glyph (same profile)

Switch the theme to Light, then Dark, then back to Default (through the app's own settings). For each: screenshot of the Home "+" and CDP computed `color`, `background-color` and the glyph element's `fill`/`color` (values only). Restore Default.

### DQ-R1-C: #221 3000-row asset list (fixture `<fx-221>`)

`pm clear` (own call, allowed here), install state as set up, import `<fx-221>`. Open the Studio asset list for the fixture character 6 times from a fresh-import window (close and reopen the Studio between opens; no relaunch), then `am force-stop` + relaunch and open it 6 more times. For every open record: the tap timestamp, the time until the first row exists in the DOM, the time until two `requestAnimationFrame` after that (the painted-rows proxy), rows mounted, the spacer height, whether rows appeared without a swipe (yes/no, and the elapsed time if a swipe was needed), and at the end of the 12th open one scroll to the last asset (name and position). Method is the 2026-11-28 D3-221 method (`Agents/Findings-2026-11-28-device-rows-note9.md` line 35); record any deviation. A thumbnail fill-in row is NOT run: every fixture asset is a non-image tile and no image-bearing fixture exists.

### DQ-R1-D: #281 Back-exit capture (fixture `<fx-small>`)

`pm clear` (own call), import `<fx-small>`, land on Home. Three cycles: `logcat -c`; from the Home root press Back once (`shell input keyevent 4`, one call), screenshot and record whether the app's quit toast is visible; press Back a second time within the toast window; record timestamps; take a screenshot within 3 s (record what is in front: launcher, crash dialog, or the app). `logcat -d -v threadtime` and record the count and the tag/level/time lines (no message bodies other than the signal line) that match `FORTIFY|SIGABRT|Fatal signal|hwuiTask|ANR|has died|crash`; record whether any crash dialog ever appeared in a screenshot. Relaunch and via CDP read the character count and the last-saved marker to show whether data survived (counts only). Record the process state of the package after exit (`shell pidof io.github.yor42.risutanium` is NOT allowed; use the guard's own foreground/running read if it has one, otherwise the CDP socket state).

### DQ-R1-E: end

Restore any changed setting, remove forwards and reverses and the fixtures by exact name, read `net-status`, run the helper `end`. The lease release stays with the device session.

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
