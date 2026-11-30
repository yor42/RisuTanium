# Device run DQ-R2 (theme packs): K3 Scratch White font and texture, #969 HypaV3 press look, K5 Aqua Halo and Elemental Ivory, K2 Banana Cocoa D1/D2 and selected-state revisit, K4 #1013 markers

Queue plan: `Agents/Device-Queue-2026-11-30.md`, run DQ-R2. Result dir `%TEMP%\risu-dqr2dev\`, result file `dqr2-result.md`. Expected wall time 2.5 to 3 h. No hands needed. Pack runs also carry the control row: a plain launch applies the installed pack (otherwise a pack that never applies passes every safety row).

Rows owed (sources; the runner records, never judges):

- K3 (PR #1004, merge d84bc5963): Scratch White rebuilt as a bundled pack; message text uses Nanum Pen Script (3,201,664 B TTF, `pack-nanumpen`); a grain `::before` overlay adds one textured layer (about 9.6 MB at FHD+, 17 MB at WQHD+, one extra quad per frame while scrolling). Owed: Note 9 font load and render (Latin and Hangul), scroll jank and GPU layer memory with and without the pack (design report `%TEMP%\risu-k3-scratch\design\result.md` lines 187-189, 264, 270; the fallback if costly is to drop the `::before` rule).
- #969 (PR #1038, merge 28f903d4b): a hover-media-gated `.risu-hover-on-borderc:hover` rule sets `on-borderc` text on hover fills (HypaV3 modal buttons, summary items, 4 send/abort buttons in the chat screen, 2 sidebar buttons). Owed: the look of hover/press under Scratch White on Android. On a touch phone `(hover: hover)` should be false; record it.
- K5 (PR #1006, merge 0b04c6fb7; brief draft `%TEMP%\risu-k5\device-brief.md`): Aqua Halo (SUIT) and Elemental Ivory (Philosopher headings, Hangul falls back to system): fonts, ornament scroll cost, reduced motion, turn-off recovery, load failure (MC-4708: none expected).
- K2 (PR #997, merge c564a0ba1; brief `%TEMP%\risu-k2-scratch\k2-device-brief.md` is the fullest reference for steps, its APK pin is stale): D1 pack font (MC-5120), D2 reduced effects, and the selected-state revisit after V-4 #973.
- K4 #1013 (PR #1013, merge 07dab5bcb): Terran Eclipse Holo Cyan top line on the active Tasks tab / Display segment (`[data-selected]`) and start bar on the current item (`[data-current]`); shape only; not drawn under forced-colors. The main K4 rows D0-D6 already ran on 2026-11-29 (`%TEMP%\risu-654-k4\device\k4-note9-verdict.md`).

## Build and fixtures

| Name | Source |
|---|---|
| `<apk>` | NORMAL release build of `origin/main` at or after `28f903d4b` ("APK-N", the pinned APK of DQ-R1 if built the same day). The device session records the Banana Cocoa archive hash the build bundles or installs: PR #997 rebuilt it to 176,371 B, sha256 `d3e1b0b7602d3a2e74474ac1c153340383c28b9a6d75149dd553fde17e1f8b14` (the K2 brief's older 175,437 B pin is stale). |
| `<fx-seed>` | `%TEMP%\risu-654-k4\device\rows\seed\k4-seed.bin` (2,590 B, 2 characters, 60 messages; generator `%TEMP%\risu-654-k4\device\rows\k4-seed-bin.mjs`). |
| 200-message chat | built in the page by CDP on a synthetic character (the K5 row needs 200 synthetic messages, 40 percent Hangul), no file; record the method and the message count. |
| Packs | bundled packs from the app's own picker (Scratch White built in; Aqua Halo, Elemental Ivory as shipped), and the Banana Cocoa archive as the K2 brief installs it (file push + picker, adb touch allowed). |

Row forms added: `shell settings get global window_animation_scale`, `transition_animation_scale`, `animator_duration_scale` and the matching `shell settings put global <name> <value>` (record the three originals first, restore at the end; DQ-R2-F only), `shell dumpsys gfxinfo io.github.yor42.risutanium` and `shell dumpsys gfxinfo io.github.yor42.risutanium reset`, `shell dumpsys meminfo io.github.yor42.risutanium`, `shell input keyevent KEYCODE_HOME` (never anywhere else), the PSS sampler `Agents/Tools/device/pss-sampler.ps1` with an explicit package.

## Set-up common to every row

Lease, helper `start`, `net-status`, `reverse --list`, devtools reverse, WebView version, install `<apk>` and read the `base.apk` hash back, `pm clear` (own call), import `<fx-seed>`, build the 200-message chat, record battery temperature. For every timed comparison alternate pack/default in the order A B A B A B (three each), wait until the battery temperature is within 1.0 C of the first reading before a window, and record every temperature.

## Rows

### DQ-R2-A: control row

Apply Scratch White, force-stop and relaunch: record whether the pack is applied by plain launch (computed `--` theme variables or a body class, values only). Repeat after each pack below at its first apply.

### DQ-R2-B: K3 font load and render

With Scratch White applied record `document.fonts` entries for `pack-nanumpen` (status), the time from apply to status `loaded`, the computed `font-family` and `CSS.getPlatformFontsForNode` for a message text node (one Latin message, one Hangul message), the font-face source scheme, and screenshots of both messages. Record where the grain overlay sits (its element/pseudo selector and stacking in a screenshot).

### DQ-R2-C: K3 scroll cost with and without the pack

On the 200-message chat run a fixed scroll script (the same CDP touch swipes, 10 swipes down and 10 up, same speed, record the script) with the pack applied and with the Default theme, three windows each (order A B A B A B): `gfxinfo reset` before, `gfxinfo` after: total frames, janky frames and percent, percentiles; `meminfo` Graphics and Total PSS before and after each window; CDP long tasks during the window if available. Record the temperatures.

### DQ-R2-D: #969 hover/press under Scratch White

With Scratch White applied: `matchMedia('(hover: hover)').matches` and `matchMedia('(any-hover: hover)').matches`; open the HypaV3 memory modal on a character whose chat has HypaV3 enabled and a few synthetic summaries (build them in the page; record the method). For the modal buttons, a summary item, a chat send/abort button and a sidebar button record screenshots idle and while a CDP `touchStart` is held (no release until the screenshot is taken), the computed `color` and `background-color` idle and held, and whether the `.risu-hover-on-borderc` rule matches (`element.matches(':hover')`). Release the touch outside the button (cancel) so no action fires.

### DQ-R2-E: K5 fonts and ornaments (Aqua Halo, then Elemental Ivory)

For each pack: `document.fonts` status for the pack's fonts, computed font on chat text, Home and Settings headings, one Hangul line (record whether it uses the pack font or the fallback via `CSS.getPlatformFontsForNode`), screenshots of chat, Home and Settings. Scroll cost on the 200-message chat as DQ-R2-C (three windows pack, three default; Home starfield/halo paint idle `gfxinfo` over 10 s).

### DQ-R2-F: reduced motion and K2 D2 reduced effects

Read the three animation scales and record them. For the pack under test (Aqua Halo, Elemental Ivory, Banana Cocoa in turn): with scales at the original values record `document.getAnimations().length` on Home, in the chat, and with the header menu open and closed; set the three scales to 0, force-stop and relaunch, record `matchMedia('(prefers-reduced-motion: reduce)').matches` and the same animation counts and screenshots; restore the scales and read them back.

### DQ-R2-G: K2 D1 pack font (Banana Cocoa)

Follow the K2 brief's steps: archive push and install through the picker; create the character "Mina (test)" and 3 synthetic messages including Hangul and U+B620 (outside the KS X 1001 subset); record `document.fonts` for `pack-gowun`, the FontFace source (`blob:` expected per MC-5120), computed and rendered font (`CSS.getPlatformFontsForNode`) for the chat-message-name, header title, a styled button and message text, whether U+B620 draws by a fallback font (screenshot; tofu or not), and the archive's size and sha256 as installed.

### DQ-R2-H: K2 selected-state revisit (after V-4 #973)

Under Banana Cocoa open the lists and menus that show a selected item (character list, settings lists, tabs, a menu); screenshot each selected state and record the computed `background-color`, `color` and `box-shadow`/border of the selected element and of an unselected neighbour (values only).

### DQ-R2-I: K4 #1013 markers (Terran Eclipse)

Apply Terran Eclipse. Screenshots of the Tasks panel with an active tab, the Display segment, and a list with a current item; record `[data-selected]` and `[data-current]` computed `border-top`/`box-shadow` and pseudo-element content/size (values only). Also `forced-colors` matchMedia value.

### DQ-R2-J: pack off recovery and end

For each pack turn it off through the app: record whether every area (chat, Home, Settings, Studio) returns to the default look without a restart (screenshots, computed font on one node per area). Restore animation scales, remove forwards, reverses and fixtures by exact name, read `net-status`, run the helper `end`.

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
