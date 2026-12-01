# Device run N8 (#1133, #885): the ChroMemory vector load split into invoke, JS copy and decode stages on a Note 9

Result dir `%TEMP%\risu-n8dev\`, result file `n8-result.md`. Expected wall time about 1 h. No hands needed. Ticket #1133 (row N8 of `Agents/Findings-2026-11-29-rust-migration-feasibility.md`), hypothesis context #885 (`Agents/Findings-2026-11-28-885-chromemory-vector-load.md`: PC JS stages about 32 ms; Note 9 1,598 to 1,644 ms idle; the split is the open item). This brief records numbers; it judges nothing and carries no threshold. Whether candidate 4 (a resident native index) is worth sizing is decided later by lane A and the maintainer from the result.

## What the build adds (measurement code only)

A MEASURE build (`VITE_RISU_MEASURE=1`) of the #1133 PR head or later notes each stage of one chat's vector load into the import phase ring, only when `localStorage['risu-measure-import']` is `'on'`. A NORMAL build records none of it. Notes, in order, each `vector-load <stage> <ms>ms [<detail>]`:

| Stage | What it spans | Detail |
|---|---|---|
| `store-ready` | from the start of `loadVectors` to `getAppStore()` resolving (first use includes the dynamic import and store selection) | none |
| `head-read` | one `store.read` of the tiny head file: the invoke round trip with almost no file work, plus the JS reply copy | none |
| `chunk-read` (one per chunk, sequential) | one `store.read` of a chunk: the `read_range` invoke (IPC plus the Rust file read, inseparable from JS) plus the JS reply copy `ownBytes` | bytes |
| `chunk-decode` | `decodeChunk`: data copy to a Float32Array, finite scan, row objects | rows |
| `merge` | the Map merge and array build in `loadPersisted` | rows |
| `import` | `importLoaded` into the `DenseStore` | none |
| `total` | `store-ready` through `import` (the `invokes` take is inside it) | none |
| `invokes` | from `takeRangeReadStats`, written after the load: `reads`, `invokeMs` (sum of the invokes' own time), `wallMs`, `maxInFlight` since the take made just after `store-ready` | |

Read: in the page console (CDP), `__risuImportPhases.snapshot()` (entries `{phase, t, heapMiB}`; `phase` carries the text above) and `performance.getEntriesByName('chromemory-vector-load')` (present in every build). The ring lives in page memory: read and save it BEFORE any force-stop or reload. `reset()` it before each start. The invoke window can include other `read_range` calls the page makes at the same time (the count `reads` shows it: head plus chunks is the load's own). Per chunk, `chunk-read` minus that chunk's share of `invokeMs` is the JS copy; `head-read` is the closest reading of the invoke floor. Record the raw notes; do not compute shares here.

## Build and fixtures

| Name | Source |
|---|---|
| `<apk>` | MEASURE release build of the #1133 PR head (lane A names the SHA): `pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -OutDir <scratch> -Kind release -Measure` in an isolated worktree, signed with the test key via `sign-install.ps1`; label "MEASUREMENT build: not for the release key" is recorded. Recipe and lease order: `docs/workflow/live-checks.md` Builds. Release-kind installs have no `run-as`; everything goes through CDP and the guard. |
| Stub and profile | exactly those of DQ-R7 (`Agents/device-briefs/dq-r7-chromemory.md`, Build and fixtures): the E5 stub and scripts under `%TEMP%\risu-dev-2026-11-28\E5\`, one synthetic character with a 5,000-message chat (about 4,802 indexed units at dim 1536), `ltmEngine`, `retrieval = 'hybrid'`. If a script is missing: stop and report which. The `chromem-bench` fixtures (`Agents/Tools/chromem-bench/`) build only PC text corpora and write no vector folder, so they are not used. |

## Rows

### N8-A: seed, index, confirm the stored size

Seed the chat and let the hybrid index complete (as DQ-R7-A). Record: units, dimension, number of chunk files and total vector bytes as the app exposes them (say how obtained), PSS at the end. Then set `localStorage['risu-measure-import']='on'` over CDP.

### N8-B: spaced loads, N = 5

For each of 5 starts: save the ring from the previous start if any, then `am force-stop`, wait 5 s, `net-status`, launch, open the chat with no send, wait until `chromemory-vector-load` exists, then save `__risuImportPhases.snapshot()`, the `chromemory-vector-load` entry (duration, start), `dumpsys battery` temperature before the start, and the load's unit count. The OS file cache state is not controlled: label every start with how long the phone idled before it, and do not call any of them cold in the OS sense. The first start after the index run is labelled "first after index".

### N8-C: back-to-back loads, N = 5

Five starts one after another with no wait beyond the 5 s (the phone is warmer, the file cache likely warm). Same records as N8-B, labelled "back to back".

### N8-D: one send racing the load, N = 3

Three starts where a message is sent in the first 1 s after the chat opens (the DQ-R7-C form): the same notes plus the send's `risu:chromemory` measure. Record the send start relative to the load start. Record, do not explain.

### N8-E: end

Stop only the stub PID you spawned, remove the reverses, read `net-status`, run the helper `end`. The device session releases the lease.

## Records and limits

Per start one table row: label, idle gap, battery temperature, every note in order with its ms and detail, the `invokes` note, the `chromemory-vector-load` duration, the unit count. Per group give the median, minimum and maximum of each stage as arithmetic, with N stated. Name the hardware class (Note 9, Exynos 9810, Android 10), the WebView version, the APK sha256 and the build head. Do not compare against the 1 s PC budget, do not name a dominant stage, do not recommend. A start whose ring has no `total` note is recorded as incomplete with the reason if visible.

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
