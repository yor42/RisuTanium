# #2471 / PR #2716 device rows: PC production row and Note 9 row, findings (2026-12-22)

Refs #2471, PR #2716 (branch `claude/svelte`), MC-15203. Findings only; docs only, no application code. Nothing on `claude/svelte` was edited.

## Verdict

**Both rows PASS.** On the PR head `504c80f98d36d0c404119ef8a28753a5d81813ab` (base `52792c0ec`), a production build on the PC and a debug APK on a Note 9 each loaded the patched runtime (`risu-proxy-patch svelte@5.61.1 r1`), recorded no `dbWriteHook` caught error, and kept a character edit across a full restart.

## What "write hook live" means here, and its limit

`isDbWriteHookLive()` is not exposed to a production page. The observable used is the one the code defines: a dead hook records `dbWriteHook.selfCheck` (or another `dbWriteHook*` site) in `window.__risuTaniumErrors`, and a dead hook marks nothing, so an edit would not be saved and would be lost on restart. Evidence is therefore (a) the patch marker in the loaded bundle, (b) no `dbWriteHook*` site in the caught-error list before and after the edits, (c) the edit saved incrementally, (d) the edit present after a full restart. This is an inference from (a) to (d), not a direct read of `hookLive`.

## Row 1: PC production build (measured)

- Build: `node node_modules/vite/bin/vite.js build --sourcemap` in a detached worktree of the head (node_modules junction), exit 0. Marker `risu-proxy-patch svelte@5.61.1 r1` found in `dist/assets/shared-CFv7R8jI.js` (SHA-256 `D016F604E9D7DE8DFDCA8535EEBE190D5EB86468456B1B51BEFB55ACD1EC8715`); `dist/index.html` SHA-256 `CEE17DBE376709D76FD8A45EEC6E974B98A164C638DD764C7AEE9D0770BA4074`. This is a production `dist`, not the dev server.
- Serving: `server/node/server.cjs` from a scratch cwd (own `srv/dist` copy, empty `srv/save`), own port 6035, synthetic profile, throwaway password.
- Driving: CDP only, in a Chrome started through `Agents/Tools/chatshell-cdp/launch-chrome.mjs` (own port 9475, scratch profile, read-back showed `--proxy-server` and `--host-resolver-rules`); no OS input. The proxy refusal log held no `risuai`, `discord` or realm entries.
- Steps: password and first-run skip; "Create character" made a new synthetic character; typed `SvelteRowEditPC1` into the name and `second edit desc` into the description.
- Observed: `__risuTaniumErrors` was `[]` before and after the edits. The store directory went from 64 keys to a handful of new units per edit (one each of the `m-`, `s-` and `u-` kinds plus an updated `store2-commit` and root key), so the writes were incremental, not a whole-save.
- Restart: Chrome and the server process were both stopped by recorded PID and started again on the same scratch profile and save folder. Observed after: name `SvelteRowEditPC1`, description `second edit desc`, `__risuTaniumErrors` `[]`.

## Row 2: Note 9 phone 2 (measured)

- Build: debug APK of the head, SHA-256 `784BF63684D9E12FA4DA59154585C5986E3D07980CCF70EB042D96A98E4EC892`, from `Agents/Tools/device/build-apk.ps1 -Kind debug` in a detached worktree (`android-build` lease and a heavy-job slot held, released after the hash was recorded). `git diff --ignore-cr-at-eol --stat` empty; `git status` only eol churn on `AndroidManifest.xml` and `gradlew`. The two gitignored generated items (`.../risutanium/generated/`, `proguard-tauri.pro`) were copied from the main checkout; no source was copied.
- Device: Samsung Galaxy Note 9 SM-N960N, phone 2 (`2ac80128013f7ece`), playground, lease `note9`; Wi-Fi off and not associated at start and end (`net-status`), `reverse --list` empty at both ends, own forward 6311 removed. A forward line for the other phone (6270) belonged to another session and was not used.
- Install: `install -r` failed with `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (signatures differ from the earlier install). Per MC-3874 the lease holder uninstalled the app on this synthetic playground phone and installed the pinned APK. The device `base.apk` SHA-256 read back equal to the pinned hash.
- Marker: the loaded JS (`shared-Bz8V5Kv_.js`) held `risu-proxy-patch svelte@5.61.1 r1` before and after the restart (read over CDP).
- Steps: first-run skip, "Create character", typed `SvelteRowN9Edit1` into the name and `n9-second-edit` into the description, waited 10 s; `__risuTaniumErrors` `[]`.
- Restart: `am force-stop`, no pid, `am start`, new pid (24974 to 32027). Observed after: the chat header and the Character tab read `SvelteRowN9Edit1` and exactly `n9-second-edit`; no first-run screen or "no saved data" notice; `__risuTaniumErrors` `[]`. Screenshot `b1.png`.
- Data: the character was created in the app (synthetic); `fixture-push.ps1` was not needed.
- End: end helper `ok`, app data cleared, census equal to baseline, lease released clean.

## Incidents and deviations

- After launch the phone screen had gone dark and the runner (no OS input allowed) stopped. The orchestrator sent one `shell input keyevent KEYCODE_WAKEUP` through the guard (a navigation key the Note 9 profile allows), then the same runner resumed. No other OS input was sent; all taps and typing went through the app's WebView over CDP.
- The runner's own driver had a regex escape bug in its `marker` command; the same search was run through `ev` and gave one hit. One malformed guard call (`exec-out screencap -p` without a valid `--out`) exited 2 with no device effect.
- The "Skip setup" button sat below the viewport; it was scrolled into view with `scrollIntoView` in the page, not by OS input.

## Not covered

- A release-signed build; a debug APK was used (the web bundle is a production-mode build in both rows).
- Direct inspection of `hookLive`; see the limit above.
- Larger libraries, many characters or chat-message edits; one character with a name and a description edit per row.

## Evidence kept (scratch, not in the repository)

`%TEMP%\risu-b715\svelterows\`: `build-web.log`, `apk\result.json`, `apk\git-status.txt`, `apk\git-diff-stat.txt`, `apk\pinned-debug.apk`, `pc\*.png` and `pc\snap-*.json`, `pc\chrome-out\launch-readback.json`, `n9run\result.md`, `n9run\adb-commands.log`, `n9run\signer-mismatch.txt`, `n9run\b1.png`.
