# Device run DQ-R3 (#992 emotion decision method on Android)

Queue plan: `Agents/Device-Queue-2026-11-30.md`, run DQ-R3. Result dir `%TEMP%\risu-dqr3dev\`, result file `dqr3-result.md`. Expected wall time 45 to 60 min. No hands needed.

Source: PR #1007 (merge e4cbfc8fa; issue #992 closed 2026-11-29). With `emotionProcesser = decision`, after a reply the end of it goes to the OpenRouter Decisions API with the key of the first OpenRouter connection; the key read and the request share one 8 s bound plus 2 s grace and honour Stop; any failure, timeout or no pick leaves the image unchanged with no second paid call; one notice per failure kind per session; `console.warn` each time; timeout and refusal show no notice, a failed request or a missing/unreadable key shows one notice. Owed (PR body and `Agents/stages/992/STAGE_HANDOFF.md`): the Android native request abort, offline behaviour, timeout, background/foreground during the call, the keyless connection. The "unreviewed key-notice behaviour change from #1007" named in the lane A handoff is not located in the PR text: the device session reads `src/ts/process/emotionDecision.ts` (or the file the diff `e4cbfc8fa^1..e4cbfc8fa` names) before dispatch and puts the expected notice per failure kind into the dispatch; the runner records what it observes.

## Build and fixtures

| Name | Source |
|---|---|
| `<apk>` | NORMAL release build of `origin/main` at or after `28f903d4b` (APK-N). |
| Profile | a synthetic character with a small emotion image set (3 to 4 tiny PNGs named for the emotions) and an OpenRouter connection holding a throwaway key (a made-up string; never a real key; never write it to the result file). Built in the page through CDP; no file. No generator exists (none under `Agents/Tools/save-gen`); record the method. |
| Chat reply | a local stub on an own port (from the lease range) via `adb reverse`, answering the chat endpoint with a canned reply; `Agents/Tools/device/mock-openai.mjs` is the repo's mock. The decision request goes to the OpenRouter host the app is built for: it is NOT served by the stub. The key host allow-list (e86d4ec6f) may refuse a non-OpenRouter host, so the decision leg is intercepted in the page with CDP `Fetch.enable`/`Fetch.requestPaused` on the decision URL pattern (hold, fulfil with a synthetic body, or fail); with Wi-Fi off the real host is unreachable anyway. Never let a request reach a real host: confirm the interceptor is attached by a read-back first; an unconfirmed interceptor is a stop. |

Row forms added: `shell input keyevent KEYCODE_HOME` (row C only), `shell am start` of the launcher activity is NOT used: bring the app back by the device session's launch form.

## Set-up common to every row

Lease, helper `start`, `net-status`, `reverse --list`, devtools reverse and the stub reverse, WebView version, install `<apk>`, `pm clear` (own call). Set up the profile, set the emotion method to decision, attach the CDP `Network.requestWillBeSent` and `Runtime.consoleAPICalled`/`Log.entryAdded` listeners (record counts and levels of `warn` entries and their call time; message text only if it contains no key-like value, otherwise the count only), and the page recorder from DQ-R1 (`visibilitychange`, `pagehide`).

## Rows

### DQ-R3-A: success path (control)

Interceptor fulfils the decision request with a synthetic pick. Send one message; record: the number of decision requests, the request start and end times, whether the displayed image changed (screenshot before and after, the image id), notices shown (screenshot), `console.warn` count.

### DQ-R3-B: offline

No interceptor fulfilment: the request is allowed to fail with the network down (Wi-Fi off, interceptor set to `Fetch.failRequest` with `InternetDisconnected`). Send 2 messages in one session. Record per message: decision request count (no second call), image unchanged (yes/no), notices (screenshot; count and whether one per kind per session), `console.warn` count and time.

### DQ-R3-C: timeout and Stop

Interceptor holds the request and never answers. Message 1: record the time from reply end to the abort (expected bound 8 s + 2 s grace), the notice, image unchanged. Message 2: press Stop (the app's own control) 3 s after the reply ends: record the time from Stop to the abort.

### DQ-R3-D: background during the call

Interceptor holds the request. Send a message; as soon as the reply ends press `shell input keyevent KEYCODE_HOME`, wait 12 s, bring the app back by the device session's launch form. Record: `visibilitychange` timestamps, whether the request was aborted or still pending, how long after the reply end it ended, the notice, image unchanged, whether the CDP session survived (if not, re-attach and record).

### DQ-R3-E: keyless connection

Edit the connection so its key is empty (through the app's own settings), send a message: record decision request count (expected none), notice (screenshot), `console.warn`. Send a second message in the same session: record whether a second notice appeared. Restore a throwaway key.

### DQ-R3-F: end

Remove the interceptors, forwards and reverses; read `net-status`; run the helper `end`.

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
