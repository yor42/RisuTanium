# Device run DQ-R7 (ChroMemory on a 5,000-message chat): #885 vector load and #688 hybrid retrieval latency and memory

Queue plan: `Agents/Device-Queue-2026-11-30.md`, run DQ-R7. Result dir `%TEMP%\risu-dqr7dev\`, result file `dqr7-result.md`. Expected wall time 1 to 1.5 h. No hands needed. Run DQ-R7 only after the maintainer answers the #885 and #688 questions in the queue plan; the per-stage split of the #885 load (IPC, file, JS) is NOT in this run because its marks are not on main (about 15 lines of measurement code not merged).

What the issues carry (rulings, not verdicts for you):

- #885: spec line "Vector store (S3): Load <= 1 s for 5,000 messages". MC-4761: the 1 s gates on the PC measurement only; Note 9 numbers are reported for information; MC-4762: PC about 32 ms median (dim 1536, 4,802 units, 8 chunks). Earlier phone numbers: 1644.3 ms and 1597.6 ms on phone 2 (idle, release APK 2f14903fa, `risu:chromemory` send 1407.9 ms, sandbox PSS +98.6 MiB), but 6.0 to 10.2 s when a stub-served send raced the load (MEASURE APK, run F); the spread is unreconciled. The load measure `chromemory-vector-load` is unconditional (`src/ts/process/memory/chroMemory/shadow.ts` line 172) so a NORMAL build records it. Since #930/#939 the load starts at chat open (prefetch).
- #688 (S3 hybrid retrieval, merged as PR #815 merge 494728bc7; persisted vectors PR #843; prefetch PR #939): owed device observations: query-embedding latency (`DenseStatus.queryMs`) over about 20 sends, RAM with a dense store, load and store size on the 5,000-message profile; the paraphrase-recall half is a PC benchmark. The two phone rows were skipped by order twice.

## Build and fixtures

| Name | Source |
|---|---|
| `<apk>` | NORMAL release build of `origin/main` at or after `28f903d4b` (APK-N). Whether `DenseStatus.queryMs` is readable in a non-measurement build is unknown: record availability; if it is not readable, say so and do not substitute. |
| Stub | the embedding and chat stub of the 2026-11-28 E5 run: `%TEMP%\risu-dev-2026-11-28\E5\stub.mjs` (answers `/v1/embeddings` with unit-length vectors seeded from the text hash at dim 1536 and a canned chat reply). The device session starts it on ONE own port from the lease range (not 6310: an earlier stub PID 49760 may still hold it), records its PID in `<run>\pids.txt` and the endpoint identity check; the phone reaches it over `adb reverse` only. The stub never relays or proxies. |
| Profile | built in the page by the E5 scripts in the same folder (`fillN.js`, `fill1.js`, `set1.js`, `loop8.ps1`, `send.ps1`): one synthetic character with a 5,000-message chat (40 percent Korean) via the app's own database object; settings `ltmEngine`, `ltmSettings.retrieval = 'hybrid'`, `hypaModel = 'custom'`, `hypaCustomSettings = { url: 'http://127.0.0.1:<port>/v1', model: 'stub' }`, `supaMemory = true`. Seeding takes about 100 s per chat. One chat is enough here. If any script is missing: stop and report. The earlier S3d4 character (1.5M-character description) cannot send: do not use it. |

Row forms added: `shell input keyevent KEYCODE_HOME` (row E only), `shell am force-stop io.github.yor42.risutanium`, `shell dumpsys meminfo io.github.yor42.risutanium`, `Agents/Tools/device/pss-sampler.ps1` with an explicit package, the launch form the device session names.

## Set-up common to every row

Lease, helper `start`, `net-status`, `reverse --list`, devtools reverse, the stub reverse and a curl-free identity check from the PC side, WebView version, install `<apk>`, `base.apk` hash read-back, `pm clear` (own call), launch. Record battery temperature before each timed window.

## Rows

### DQ-R7-A: seed and index

Build the 5,000-message chat and set hybrid retrieval. Record: message count, language mix, the time to the first complete hybrid index, units, dimension and bytes of the stored vectors (as the app exposes them; say how obtained), the number of stub embedding calls, PSS at start and end of indexing.

### DQ-R7-B: #885 vector load, idle

Five cold starts (`am force-stop`, wait 5 s, `net-status`, launch, open the chat, no send): per start read `performance.getEntriesByName('chromemory-vector-load')` (duration, start time relative to chat open), and the load's unit count. Record the entries as the page reports them, with no change to the app.

### DQ-R7-C: #885 vector load racing a send

Three cold starts where a message is sent as soon as the chat opens (first 1 s): the same entries, plus the send's `risu:chromemory` measure and index/rank/pack milliseconds as exposed; record the send start relative to the load start. The aim is to put the 1.6 s idle and 6 to 10 s racing readings side by side on one build; record, do not explain.

### DQ-R7-D: #688 hybrid sends

Twenty consecutive sends (alternate short and long queries; paraphrase-style queries in Korean and English from the E5 `send.ps1` list) on the warm chat: per send, `rebuildCause`, index/rank/pack ms, `DenseStatus.queryMs` if exposed (else "not exposed"), stub embedding calls made, total send-to-first-token time. PSS (`pss-sampler.ps1`, 1 s) across the 20 sends, plus `meminfo` before, after indexing and after the 20th send.

### DQ-R7-E: background pause (observation)

During a re-index (force a rebuild by the app's own control or by changing the embedding model name once), press `KEYCODE_HOME` for 15 s and return: record whether indexing stopped while hidden and resumed, with timestamps and unit counts. (The 2026-11-28 E5 run observed a pause; this is a re-read on current main.)

### DQ-R7-F: end

Stop only the stub PID you spawned (from `pids.txt`), remove the stub reverse and the others, read `net-status`, run the helper `end`.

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
