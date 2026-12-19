STATUS: PARTIAL (all steps run; the row does NOT show a toast: notification permission went to "denied" with no ask, reminder ended Missed "Notifications were off")

## Summary
- Reminder "PC-4 leg 1" (conversation "pc8 utility seed") was created, due 2026-12-19 13:39:00 +09:00 (Asia/Seoul). The window was minimized from 13:36:14 to after 13:40:33. At the due time the page recorded it as Missed, reason "notifications off"; no toast could be shown because `Notification.permission` was "denied".
- Contradiction with the plan: no permission ask appeared. Permission read "default" before Save and "denied" right after Save (13:36:04), with no visible prompt and no input from me. I did not grant it by CDP (not an ask) and did not improvise. So the toast-delivery path (permission granted, window minimized) was NOT exercised. Leg 2 needs a decision on how permission becomes "granted" in this WebView2 (maintainer action in the real window, or an explicit approval of Browser.grantPermissions).
- The app is still running (PID 27812, CDP port 9961), window back to its original maximized state, visible.

## Build facts
- Worktree C:\Projects\RisuAI\.claude\worktrees\r1a-pc4, HEAD 2e3d68948190285816c287380089d37ebbc86076, only local change pageCanNotify.ts (WINDOWS_PC4_PASSED=true) as stated. No pnpm run.
- Frontend: `node node_modules/vite/bin/vite.js build` (= package.json "tauribuild"), exit 0, 28 s.
- Tauri: `node node_modules/@tauri-apps/cli/tauri.js build --no-bundle --config {"build":{"beforeBuildCommand":""}}`, CARGO_TARGET_DIR=C:\Users\yor42\AppData\Local\Temp\r1a-pc4\target, exit 0, wall 391 s (cargo "Finished release in 6m 28s").
- Exe: C:\Users\yor42\AppData\Local\Temp\r1a-pc4\target\release\RisuTanium.exe, 84,736,000 B, sha256 DE4976B84A6B00EC4FC8FF7CD172BA14DF2EF34155DEFF30F9AC3E13FC946DFC. App version string on home: 0.1.3-up2026.10.295.
- Free RAM before build: 31.6 GB.

## Profile check
- %APPDATA% and %LOCALAPPDATA% `io.github.yor42.risutanium` both exist; CreationTime 2026-12-14 07:39 (after 2026-11-16). Exact-path Test-Path only, no listing. Content seen through the app only: Synthetic N characters, Synthetic Group 0/1, Folder 0/1, a "Custom-mock" model, a saved synthetic Utility conversation "pc8 utility seed" (from an earlier PC run). Nothing community-looking. Note: the creation date is 12-14, not the 11-16 date a previous report gave; I read it as the sandbox having been recreated; flag if that is unexpected.

## Launch readback (launch-readback.txt in C:\Users\yor42\AppData\Local\Temp\r1a-pc4)
- Node spawn, shell:false, detached, stdio ignore, cwd scratch, port 9961 free and no RisuTanium.exe running beforehand; PID 27812.
- WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=9961 --host-resolver-rules=MAP *.risuai.xyz ~NOTFOUND, MAP risuai.xyz ~NOTFOUND, MAP risuai.net ~NOTFOUND, MAP *.risuai.net ~NOTFOUND, MAP discord.com ~NOTFOUND, MAP *.discord.com ~NOTFOUND, MAP discord.gg ~NOTFOUND, MAP *.discordapp.com ~NOTFOUND --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<-loopback>;localhost;127.0.0.1;tauri.localhost;*.tauri.localhost`.
- CDP attached through chatshell-cdp lib `connect()` (beforeunload handler on), page http://tauri.localhost/.

## Page states
- Route to a saved Utility conversation: no model call needed. Menu > Home > Utility mode > "Recent conversations" > "pc8 utility seed" (already saved, 15 tokens, "ok-4"). Nothing sent.
- Settings > Reminders before the reminder: switch "Reminder notifications on this device" checked (true); text only "No reminders."; no canNotify reason text, no "Allow notifications" button, no "Notifications are off" note (permission then "default").
- Remind me editor: defaults date 2026-12-19, time 14:35; set text "PC-4 leg 1", date 2026-12-19, time 13:39 via native value setter + input/change events. Save -> "Reminder saved".
- Zone: Asia/Seoul, UTC+9 (getTimezoneOffset -540). Created at 13:35:57 to 13:36:04 local; due 13:39:00 (3 min 3 s ahead, minute resolution of the time field).
- Due file written to C:\Users\yor42\AppData\Local\Temp\r1a-scratch\pc4-due.txt at 13:36:04 local (due_epoch_ms=1797655140000).

## Minimize and throttling
- Browser.setWindowBounds {windowState:minimized} on windowId 377749817 read back windowState minimized (bounds 0x0); page visibilityState "hidden".
- Poll every 10 s from 13:36:12 to 13:40:23 (26 polls, poll.log in the r1a-pc4 scratch): every evaluate answered within the 10 s cadence (no timeout, no throttling visible: timestamps advance 10.0 s each, one 10.2 s gap at 13:39:42); visibilityState stayed "hidden"; Notification.permission "denied" throughout. Hidden page timers were therefore not throttled in a way that stopped CDP evaluate; whether the app's own due timer fired on time is shown by the ledger `at` below.
- Console messages / exceptions captured via Runtime.consoleAPICalled and exceptionThrown during the poll: none.

## Result
- Restore: setWindowBounds {normal} read back windowState "maximized" (the pre-minimize state), top 23, 2560x1369; visibility "visible".
- Settings > Reminders DOM after due: switch row, "Notifications are off for this app." (reminders-notifications-off), section Missed with "Dismiss all", item "PC-4 leg 1", conversation "pc8 utility seed", due "2026. 12. 19., 오후 1:39", "Made in Asia/Seoul", note "Notifications were off", buttons Edit and Dismiss.
- Ledger (consent/schedule-state.json under %APPDATA%\io.github.yor42.risutanium, allowlisted fields only; the file's top-level keys are v, arms, ledger and the ledger holds exactly one entry, id 4dbe4056-e189-4be4-9c88-6e92c7ebda23): state "missed", reason "notifications off", at 1797655140335 (due + 335 ms). Entry field names: slot, slotAt, state, reason, at, rev. I did not read any other field. The entry id was not matched to the DOM item (the DOM exposes no id attribute); it is the only ledger entry and the only reminder listed.
- So with permission "denied" the due path ran on time (335 ms) while the page was hidden and recorded a miss, as the design says for a hidden page with notifications off.

## Not observed / what the maintainer must still observe
- No toast was shown (permission denied), so the OS toast delivery, its appearance with the app minimized, and the "a notification the OS swallows must never read as delivered" case are NOT tested.
- Unknown why the permission became "denied" without an ask: untested whether WebView2 on this profile never prompts (Tauri/WebView2 may auto-deny the Notification permission request) or a stored denial exists. The Settings page showed no "Allow notifications" control to accept at that time.
- Leg 2 needs the permission question settled first (decision for the Orchestrator/maintainer; I took no OS input and no CDP permission grant).

## Leftovers
- App left running: PID 27812, CDP port 9961, window maximized/visible. Launcher node exited after spawn (detached). Scratch tools in C:\Users\yor42\AppData\Local\Temp\r1a-pc4: launch.mjs, ev.mjs, poll.mjs, ev1.js, shots\ (01-launch.png, 02-menu.png), poll.log, vite.log, tauri.log, target\. No repository file written; worktree dist\ was produced by the vite build (check it is ignored before any cleanup).
