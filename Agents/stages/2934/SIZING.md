# Sizing: system notices and hidden pages (#2934, #2985, #2667, #2580)

Base: origin/main 6397702fd. Tier 2 for the batch: #2934 changes what the native host permits (a permission grant), and #2667 changes how the app starts at login.

The first section is read from this tree and from the pinned crates of `src-tauri/Cargo.lock`; the second is measured.

## Mechanism, from source

**#2934.** The December check failed on tauri-runtime-wry 2.12.5, which passed no permission handler. The lock now holds tauri 2.13.1, tauri-runtime-wry 2.14.0 and wry 0.58.2. `tauri::Builder::on_permission_request` gets the webview and the permission kind; `Allow` calls WebView2 `SetState(ALLOW)`, `Default` leaves the request alone. So neither a wry patch nor a native toast crate is needed to grant the permission. The handler gets no origin, only the webview label and the kind.

What the page needs: `WINDOWS_PC4_PASSED` in `schedules/pageCanNotify.ts` gates the tool, the timer and the listed-only state on Windows. `reminderTimer.ts` posts through `deps.post(title, options)`, with no click handler.

**#2985.** `utilityWaitingNotice.ts` returns at once when the page is not the desktop app. On a Node page it must post only when the permission reads `granted`, and never call `requestNotifications`. `reminderTimer.ts` and `scheduleToolReport.ts` post without a click handler. The Android tap already opens a saved conversation (`openConversationTarget` in `android/launchTarget.ts`): the ordinary leave question, then Settings > Reminders when it cannot be opened. That function is private to a file that belongs to #2996. `RemindFields.conversationId` names the target of a reminder; a blocked-tools record carries `conversationId`, which may be null.

**#2667.** One literal in `login_launch.rs` and its guard test T-L7. Everything else is a measurement.

**#2580.** Rust hides the window in `AppEffects::hide` and shows it in `reveal_main_window`. Quit also hides the window. Two events and one page reader would follow the pattern of `TRAY_NAVIGATE_EVENT`.

## Measurements

2026-12-26, Windows 11 Pro 10.0.26300, WebView2 159.0.4402.78. Two debug builds of a scratch copy of 6397702fd with their own identifier `io.github.yor42.notices`, both gates on, the permission handler switched by an environment variable, and a page probe that writes to a file. No debugging port, no flags against background throttling. Build 1 (sha256 `de1218b3...`) has the permission handler only. Build 2 (sha256 `28d92985...`) also has the native notice route below. Notices were found by window class and activated through UI Automation or a window message to the popup's own window, with no mouse or keyboard input. Files: `%TEMP%\risu-b715\notices\run\{m2,m1,n1,n2,n3}`, tools beside it.

| Row | Result |
|---|---|
| M1 permission | Without the handler: `default` to `denied`, no prompt. With it: `granted`, no prompt |
| M2 old refusal | **Kept.** A profile refused once stays `denied` with the handler on, and the handler is not asked again. `ICoreWebView2Profile4::SetPermissionState` for `http://tauri.localhost` at start clears it: the page's first read was `granted` |
| M3a popup | `new Notification` draws the web view's own popup, labelled "tauri.localhost". It was seen minimized and covered, not tried in the tray. A click reaches `onclick`; `window.focus()` leaves a minimized window minimized |
| M3b native route | `ICoreWebView2_24` `NotificationReceived`, a toast from the `windows` crate, `SetHandled`, `ReportShown`, `ReportClicked`. Seen and activated with the window minimized, covered and in the tray. The page's own `onclick` ran each time, and the native reveal brought the window to the front each time |
| M3c close | The page's `close()` raises `CloseRequested`; `Hide` removed the toast and the page got `onclose` |
| M3d unknown ID | With no registration of the AppUserModelID, `Show` succeeded and `Setting` read enabled, `onshow` fired, and **no toast was seen and no dismissal or failure came**. One run. The first `Setting` read of a registered but never used ID answered an error (0x80070490), and that notice was shown |
| M3e exit | After runs that had shown notices, Quit had not ended the process after 15 s; it was thought to end by itself later, which was wrong for n2 and n3 (see M3e cause). Build 2 without a notice ended within 15 s. Cause not established; the test code kept every toast object until exit |
| M4 hidden in the tray | 390 s: 390 one-second ticks, longest gap 1015 ms; 385 of 385 stream chunks, longest gap 1135 ms; 23,419 animation frames; no `visibilitychange`; `visibilityState` stayed `visible` and `hasFocus()` true. A minimized window also stayed `visible` |
| W5 notification list | Build 2, test ID registered through a Start menu shortcut. A timed-out notice (`Dismissed`, reason 2) is kept by Windows and listed. **A click on the listed entry removes it and the running app gets nothing**: no `Activated`, no page event, the window stays where it was. Seen twice: once through UI Automation on a timed-out notice with the window minimized, once with a real mouse click on a notice that had gone straight to the list. Files: `run\w5` |
| M3e cause | **Established for these two runs.** The processes of n2 and n3 did not end by themselves: both were still there 35 minutes after Quit, each with only its main thread left. Both stacks are the same: `process::exit`, `LdrShutdownProcess`, the destructor of the test code's `thread_local` map, the release of a `ToastNotifier`, then a COM call that waits. The other threads are already gone at that point, so the wait does not end. The W5 run kept notices in the same map and ended within 2 s, so the hang does not come every time. Consequence: every toast object must be released before `process::exit`, and nothing may put one back. Stacks: `run\exit-stacks.txt`. A process in this state is found by name, not by `Get-Process -Id` |
| E1 link route | **All parts pass** (build 2, test shortcut, test link type, toasts posted by a separate process that had already ended). E1a, visible toast clicked with the mouse, window minimized: a second process started and ended after about 0.4 s, and the window came to the front; a logging command received exactly the posted link. E1b, the same from the notification list: the same, and the entry left the list. E1c: removal by group took a toast off the screen and out of the list, removal by tag took a listed one out, another group stayed. E1d: the poster had ended each time. E1e, app not running: the listed entry started the app with the link as its only argument. E1f: one running process saw the Windows Settings switch within the same second, off and on, also through a notifier it already had. Writing the registry value alone is seen only when Windows next handles a notice, so rows use the real switch (`tools\toggle.ps1`). Files: `run\e1`, `run\e1cold` |

M4 is not row H1: H1 also needs a hidden boot, a real reply that is saved, and a tray Quit after a save.

The installed app's Start menu shortcut carries the AppUserModelID `io.github.yor42.risutanium` (read on this PC, 0.1.5 NSIS install). A copy that was not installed, or whose shortcut was removed, has none.

## Is there a real consumer of #2580 in this batch?

No, so it is not built here and stays open for #2924.

The one candidate is `deliver` of `reminderTimer.ts`: without a granted permission it shows an in-app toast when `visibilityState` is `visible` and records the reminder as notified. M4 shows that a window in the tray reads `visible`, so that toast would go unseen. On Windows this batch sets the permission at every start, so normal use does not reach it there. The waiting notice posts whatever the window state is, and the pages of #2985 have no tray.

M4 is the evidence #2924 needs: the page gets no signal of its own when the window hides or is minimized, and it keeps running and drawing at full rate.

## Does it fit one PR?

Yes: #2934, #2985 and #2667 in one PR, Tier 2. The native route leaves the page's `Notification` calls as they are, so the click handlers of #2985 serve browsers and Windows alike. #2667 is one constant and one test after its rows pass.

## Overlaps

- #2601 (pauseb2) changes `runNotices.ts`, `runCopy.ts` and `UtilityScreen.svelte`, none of the three notice modules.
- #2824, #2984 and #2996 are merged and are in this branch since the merge of `origin/main` 3f5211ebe. `server/node/readme.md` and `android/launchTarget.ts` have no other owner now.
