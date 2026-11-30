# Device run DQ-R4 (large files): #255 native avatar preview D2-D4 and C2, #197 video DV-A and DV-R

Queue plan: `Agents/Device-Queue-2026-11-30.md`, run DQ-R4. Result dir `%TEMP%\risu-dqr4dev\`, result file `dqr4-result.md`. Expected wall time 3 to 4 h (two fixtures of about 1 GiB each; pushes and restores are slow). No hands needed except none; picker taps by adb touch (MC-5572). Run DQ-R4 only after the maintainer answers the questions in the queue plan for #255 and #197 (the D2 time budget and what closes each issue).

Rows owed:

- #255 (CHORE-375; D2 = PR #119 merge 5034e05ff, native bounded-read preview for avatars over 64 MiB, `avatar_preview` Rust module, `THUMB_VERSION` 3; D1 already ran: one 400 MP scan 1.499 s on phone 2, `%TEMP%\risu-b715\c375d\d1-device-result.md`). PR #119 body: "row D1 ... a single scan over 4 s sends D2 back to the maintainer. It and rows D2 to D4 (time, memory, background and app freezer) are NOT RUN. They need the release APK of this commit." Also owed from older stages: C2 (export a CharX holding an asset over 64 MiB and re-import, byte compare). The D2 time budget number is not in the issue (plan in `%TEMP%\risu-b715\c375d\`); the device session reads it and puts it into the dispatch as a recorded reference value, not a verdict.
- #197 (CHORE-219 umbrella; video cap 1 GiB from PR #142 merge 02827a3e8, `ANDROID_VIDEO_INLAY_LIMIT_BYTES = 1024 * MIB`): PR #142 body rows DV-R (Note 9, restore a `.bin` and a `.rtb` each holding one synthetic video inlay of about 900 MiB: expect success, no renderer crash, playback) and DV-A (Note 9 attach of a video of about 1 GiB: chip shows "Attaching name: X / Y MiB" progress from the start, the draft chip follows, the video plays from the file). DV-D is a PC row and is not here.

## Build and fixtures

| Name | Source |
|---|---|
| `<apk>` | NORMAL release build of `origin/main` at or after `28f903d4b` (APK-N; the release APK of the commit, as PR #119 requires). |
| `<fx-avatar>` | a card (PNG or CharX) whose avatar is a valid image over 64 MiB and under the 128 MiB budget (about 100 MiB): a tiny valid image with the size made up by a PNG ancillary chunk, so it still decodes as a tiny image (the technique of `Agents/Tools/save-gen/synth-bin-gen.mjs` line 92; the device session writes a one-off script under `%TEMP%`, outside the repo) plus a control avatar of about 60 MiB (below the threshold). Name them and record their sha256. |
| `<fx-video>` | a playable MP4 of about 1 GiB: a small real MP4 whose size is made up with a `free` box before `mdat` (the file stays a valid, playable container; random bytes do not play). A second one of about 900 MiB for DV-R. If no way to make a playable file exists on the host, the playback leg of DV-A and DV-R is NOT RUN and the size, progress and restore legs still run. Record how each was made and its sha256. |
| Storage | check free storage through the app's own storage reading or `dumpsys` of the package only; the run needs about 5 GiB free; stop if short. |

Row forms added: `shell input keyevent KEYCODE_HOME` (rows D3, D4 only), `shell dumpsys meminfo io.github.yor42.risutanium`, `Agents/Tools/device/pss-sampler.ps1` with an explicit package, `logcat -c` and `logcat -d -v threadtime` (filter locally for the package pid, `avatar_preview`, `FORTIFY`, `Fatal signal`, `lowmemorykiller`, `Inspector`; counts and tag/level/time lines only), `pull` of one exact file named in the row (only if the guard allows it; a refusal is a stop for that leg).

## Set-up common to every row

Lease, helper `start`, `net-status`, `reverse --list`, devtools reverse, WebView version, install `<apk>`, `base.apk` hash read-back, `pm clear` (own call), launch, Studio/preview as the fixtures need. Record battery temperature before each timed row.

## Rows

### DQ-R4-A: #255 D2 time

Import `<fx-avatar>` through the card import (CDP file-chooser intercept, else adb touch on the picker). Record: the time from the import confirm to the list thumbnail being present (CDP poll every 250 ms for the avatar element's decoded state and `naturalWidth`; also the time to the first paint of the card in the list), screenshot at 1 s, 5 s and when it appears, logcat lines naming `avatar_preview`, and the same for the 60 MiB control avatar (JS path). Three repetitions each, with `pm clear` of the thumbnail cache only if the app offers it (otherwise record that the cache hit the second time).

### DQ-R4-B: #255 D3 memory

Sampler running at 1 s from 10 s before the import to 30 s after the thumbnail appears; record peak and baseline PSS (Total and Native) for the 100 MiB avatar and the 60 MiB control.

### DQ-R4-C: #255 D4 background and app freezer

Start a 100 MiB avatar import; as soon as the preview work has started (logcat or CDP) press `KEYCODE_HOME`, wait 20 s, then bring the app back. Record whether the preview finished while hidden, was cancelled, or resumed on return; logcat lines; the thumbnail state afterwards; whether the app was killed (CDP socket state, process present via the guard's own read). Repeat with a 60 s hidden wait.

### DQ-R4-D: #255 C2 CharX export and re-import

Export the character that carries the over-64 MiB asset as CharX through the app's own export; record the export duration, the output name and size; `pull` the exact file if allowed and record its sha256 against the source asset's sha256 after unzipping on the host (the host unzip is the device session's step: record that it was or was not done). Re-import the CharX and record that the avatar/asset is present and its size. Byte-compare result is recorded as hashes only.

### DQ-R4-E: #197 DV-A attach about 1 GiB video

`pm clear`, push `<fx-video>` (1 GiB) with `fixture-push.ps1`. In a chat attach the file. Record: the chip text at 1 s intervals (the numeric X / Y MiB values only, via CDP DOM read), the time to the draft chip, the PSS peak, and then play it: `video.readyState`, `video.duration`, `video.currentTime` after 3 s of play, seek to 50 percent and record `currentTime` and `readyState`, and any `error` event code. Screenshot per state. Remove the pushed file by exact name afterwards.

### DQ-R4-F: #197 DV-R restore with a 900 MiB video inlay

Attach `<fx-video>` (900 MiB) to a message of a synthetic character, export the profile as `.bin` and as `.rtb` through the app's own exports (record durations and sizes), `pm clear`, restore the `.bin` through the app's load-backup UI (picker by adb touch) and record: duration, success or the app's error, any renderer crash (CDP `Inspector.targetCrashed` or loss of the socket; logcat `Fatal signal`/`lowmemorykiller`), peak PSS, then play the restored video as in E. Repeat with the `.rtb` (`pm clear` first).

### DQ-R4-G: end

Remove fixtures and exports by exact name, forwards and reverses, read `net-status`, run the helper `end`.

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
