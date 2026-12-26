STATUS: PLAN READY

# Plan: system notices and hidden start (#2985, #2934, #2667), revision 3, 2026-12-26

Base 3f5211ebe, branch `claude/notices`, Tier 2. Read from source, pinned crates, the run files and the registry. Nothing was built, started or written outside this folder.

## Summary

- **Clicks (C1).** Every Windows notice carries a link of the app's own scheme. A click, on screen or in the notification list, starts the app a second time and single-instance hands the link to the running one. The native code listens to no toast event, so one click has one effect.
- **Quit hang (C7).** The hang came from a toast object destroyed while the process was ending. The new code keeps no toast object at all, and the one kind it does keep (WebView2 notices) has no destructor that can run at that point.
- **Exit clean-up** runs from Tauri's own cleanup step. That step also runs for an update install; the exit event does not.
- **After Quit (C2)** waiting notices are removed as one group; every other kind stays.
- **Notifications off (C3)** is one small native question the page asks just before a due reminder. A reminder shown in the app counts as delivered; one shown nowhere is missed.
- **E1 has run and passed** (stage 0). The link, the click in the list, the removal and the Windows switch work as planned. No measurement is left before the native code.
- **No open product question.** The temporary link type is approved for this batch.

## Changed in revision 3

- O1 answered: a reminder shown in the app is recorded as delivered (1d, A10, T-P8, MP10, W6, one known limitation).
- O2 answered: the test link type is approved (PC rows).
- E1 passed: stage 0 is a record; its premises and risk are updated; W6 uses the real Windows switch.
- O3 settled: W7 says how its control uses the kept build 2; W1 names the same copy.

## Requirements and scope

In: R1 to R9 of the first brief, MC-16820, MC-16822, MC-16824 to MC-16826. Out: #2580; notices while the app is closed; ledger states and the saved reminder format; Android behaviour; new strings (none needed); opening the chat of a reply notice (MC-16827, a scope cut, follow-up issue to be filed with the PR).

- Blocked-tools notices never occur in the Windows app today: `reportRecord` is called only from `nodeIntakeHost.ts`. Their click is Node work.
- `WINDOWS_PC4_PASSED` gates reminders only. Waiting and reply notices start to appear on Windows with stage 2 (MC-16820).

## Approach and stages

### Stage 0. Experiment E1 (done, 2026-12-26)

All parts passed on scratch build 2 with the test shortcut and the test link type. The result is the row "E1 link route" of `Agents/stages/2934/SIZING.md`; its files are `run/e1` and `run/e1cold`. The labels E1a to E1f below are those of that row.

### Stage 1. Page code

**1a. `utilityWaitingNotice.ts` (R1).**
- `openWaitingNotice` continues on the desktop app, or on a Node page with `isSecureContext` true. On the Node page only `granted` posts, and nothing is ever requested.
- Read the Node flag from `globalThis.__NODE__`, as `utilityAvailable.ts` does; `platform.ts` reads `window` at load.
- Posting, closing and the click stay. The tag prefix `utility-waiting-` is now also read by native code; say so in the comment.

**1b. The shared opener (R2, C6).** Two new files in `schedules/`:

| File | Content |
|---|---|
| `conversationOpen.ts` | `openConversationTarget`, moved unchanged from `launchTarget.ts`, now also taking `null`; `noticeOpenBlocked()`, the restore, import and backup-load check moved from `resolveLaunchTarget`; `openNoticeConversation(id)`, which joins them and never rejects |
| `conversationNotice.ts` | `postConversationNotice(title, options, conversationId)`: creates the `Notification`; its click does `window.focus()`, then loads `conversationOpen.ts`. No static import, so the timer's graph stays light. A constructor that throws still throws to the caller |

`launchTarget.ts` imports the first two and keeps its launch order, its answer check, its warning text and its chat branch. Android behaviour does not change; its existing tests are the guard.

| Situation at the click | What the user sees |
|---|---|
| Conversation exists | It opens on the Utility screen, after the ordinary leave question when one is due |
| Deleted, declined, a send being prepared, no ID, no Utility, or an error | Settings > Reminders |
| A restore or an import is running | The app comes forward, nothing opens |

**1c. Callers.** `ReminderTimerDeps.post` gets the conversation ID as a third argument and defaults to `postConversationNotice`. `reportRecord` passes `blob.conversationId` through `notifyOnce`.

**1d. Notifications off in Windows (C3).** New dep `hostNotices(): Promise<{ off: boolean, visible: boolean } | null>`.
- Off Windows it answers `null` without a call. On Windows it calls the command of 2f. A failed call or an odd answer is `null`.
- `scanReminders` asks once per scan, and only when something is due, just before the deliveries. So a change made while the app runs counts at the next reminder.
- `deliver` with `off`: nothing is posted; it takes the branch that a page without permission takes today. When the page and the native answer both say visible, the in-app toast shows, the record is `notified` and the reminder is marked as posted. Otherwise nothing shows and the record is `missed` with "notifications off".
- With an answer that is not `off`, delivery is as today, except that "visible" also needs the native answer. With `null` nothing changes.
- The listed state before the due time does not change, and Settings gets no new note.

**1e. Text length (C4).** `cutText` and its 500 limit move from `reminderNative.ts` to `remindDue.ts`, which both callers already import. `deliver` cuts the reminder text before it adds the due time. **This applies to every page, Node included**: it is simpler than a Windows branch. Settings > Reminders keeps the full text.

**1f. Reply notice (C5).** No change.

**1g. `server/node/readme.md` (R9).** New section `## Notifications` between "Assistant workspaces" and "Schedule runner pairing":
- The page must be open, in a browser on a computer, over `https` or on `localhost`.
- Allow notifications in the browser's site settings for this address; Settings > Reminders also offers it while the browser has not decided.
- What notifies: a due reminder, a scheduled run whose tools were blocked (when its schedule is set to notify), a chat that waits for an answer, and finished replies when that setting is on. The waiting notice never asks for permission.
- A click opens the conversation or the waiting question; a click on a finished-reply notice only brings the page forward. A reminder due while no page is open shows as missed.

### Stage 2. Native code

**2a. Dependencies.** For Windows only: `webview2-com = "=0.39.1"` and `windows = "=0.62.2"` with `Data_Xml_Dom`, `Foundation`, `UI_Notifications`, `Win32_System_Com`, `Win32_UI_Shell`. The lock gains two lines in the `risuai` dependency list and no package.

**2b. Showing a notice: new `src-tauri/src/win_notice.rs`.** Plain decisions compile for `any(windows, test)`; everything that names WebView2 or WinRT sits in `#[cfg(windows)] mod imp`.

| Part | Content |
|---|---|
| `route(registered, scheme, setting)` | ID not registered or no scheme: `Popup`. Setting 1, 2 or 3: `Nothing`. Setting 0 or a read error: `Toast`. Anything else: `Popup` |
| `notice_key(run, n)` | `<16 hex digits>-<n>`. `run` is random and new at each start |
| `toast_xml(title, body, silent, link)` | Escapes markup, drops characters XML forbids, cuts to a byte budget counted after escaping (title 400, body 3500), sets `activationType="protocol"` and `launch` |
| `group_of(page tag)` | `waiting` for tags that begin with `utility-waiting-`, otherwise `notice` |
| `scheme_of(config)` | The first entry of `plugins.deep-link.desktop.schemes` |

On `NotificationReceived`: route, build the toast with **tag = key** and its group, `Show`, `SetHandled(true)`, `ReportShown`, and keep only the WebView2 notice under its number.
- The toast and its notifier are local variables and are gone when the function returns. No toast event is registered.
- The key is also the tag, because Windows replaces an older toast that has the same tag. A plain counter would let today's notice delete a reminder kept from an earlier run.
- The page's `close()` removes the toast by tag and group.
- Every error before `Show` leaves the web view's popup in place.
- `Nothing` calls `SetHandled(true)` and shows nothing: waiting-chat and reply notices do not appear while the user has them off in Windows.
- **Registration (R5):** `SHCreateItemFromParsingName("shell:AppsFolder\<id>")`, asked for each notice. No registry value or file is written, so uninstall leaves nothing new.

**2c. The click (C1).** Link: `risutaniumlocal://notice/<key>`.

1. Windows starts `RisuTanium.exe "<link>"`. Single-instance hands the arguments to the running app and lets it come to the front. The callback already reveals the window.
2. A new `launch_inputs::notice_key_of(arg)` recognises `<any scheme>://notice/<rest>`. `classify` skips such an argument, so a notice link never enters the queue that character import reads: not on a warm start, a cold start or a restart.
3. After the reveal, the callback gives the key to `win_notice::on_launch`. If it belongs to this run and is still held: `ReportClicked`, `ReportClosed`, forget. The page's own click handler then runs.
4. **Step 3 must not run inside the callback.** That code handles a message sent by another process, where Windows can refuse outgoing COM calls. Hop through `tauri::async_runtime::spawn` and then `run_on_main_thread`; the second alone runs at once on the main thread.

| Case | Result |
|---|---|
| Click on screen | Only the link acts: nobody listens to `Activated` |
| The same link twice | The second time only the window comes forward |
| A web page opens `risutaniumlocal://notice/...` | The window comes forward, as with any link of this scheme today. It cannot guess the key; with a valid one it could only do what the click does |
| Notice from an older run, or after Quit | The app opens or comes forward; no conversation opens (MC-16824) |
| Page reloaded since | The window comes forward. An error from the old notice is ignored; no dialog |
| App is quitting | The click is dropped, as every second start is today |
| The scheme points to another RisuTanium install | It works: single-instance goes by the app ID, not by the path. After Quit, that other install starts |
| The scheme is missing but the shortcut exists | Windows shows its own message about the link; the app does nothing. The reminder is still in Settings > Reminders |
| A copy with neither | The web view's popup, as MC-16822 allows |

The deep-link plugin also announces the link to the page as `deep-link://new-url`. Nothing in `src` listens to that.

**Rejected:** an activator class registered with Windows (it needs a new registry entry and an installer change); keeping toast objects and `Activated` beside the link (two ways for one click, and the cause of the hang).

**2d. Exit (C7).** Established cause (sizing row "M3e cause"): `process::exit` ran the destructor of a `thread_local` map, which released a `ToastNotifier` when no other thread was left to answer.

Three rules:
1. **No toast or notifier outlives the function that made it.** They are released while the app is running normally.
2. **The map of WebView2 notices is `ManuallyDrop`**, so no destructor is registered for it. A compile-time `needs_drop` check holds this.
3. **`ExitGuard`** is a Tauri resource added in `.setup`. Tauri drops all resources in `cleanup_before_exit`. Its drop runs `release` on the main thread: set `CLOSED`, take the map out, release its entries, remove the group `waiting`, print one line. While `CLOSED`, a new notice is not taken over and is not stored.

| Exit path | What runs | Covered by |
|---|---|---|
| Quit, close, the page's confirm, the watchdog | Exit event, cleanup, `process::exit` on the main thread | Rules 1 to 3 |
| Restart after a restore or from the update flow | The same, then the new process starts | Rules 1 to 3 |
| **Update install** | Cleanup, installer starts, `process::exit` on a worker thread. **No exit event** | Rules 1 to 3; this is why the guard is a resource |
| Windows shutdown, or an installer closing the app | tao runs the exit event and cleanup, then `process::exit` | Rules 1 to 3. Removing the waiting group may be refused there; the result is ignored |
| `exit` when the event loop is gone | Cleanup, `process::exit` | Rules 1 and 2; rule 3 if the main thread still answers |
| Second start; the login helper process | Ends before `.setup` | Nothing was created |
| Panic | Destructors of the main thread | Rules 1 and 2 |
| Crash or a killed process | Nothing | Nothing can hang; waiting notices stay |

If the installer cannot be started, the app keeps running after its cleanup; notices are then the web view's popup.

**2e. What stays after Quit (C2, MC-16824).** Only the group `waiting` is removed. Reminders stay as ruled; reply and blocked-tools notices stay too, because their text is still true, and one removal call is enough. A crash leaves waiting notices behind; a click on one starts the app, and the next Quit removes them, because the group is removed whatever run it came from.

**2f. `win_notice_state` (C3).** A synchronous command, registered under `cfg(windows)`: `{ off, visible }`.
- `off`: `Setting` of the app's own notifier is 1, 2 or 3. An error, as on first use, is not off.
- `visible`: the main window is visible and not minimized. The page cannot know this (M4).
- Rejected: setting the web view permission to denied, which would need polling to follow a change.

**2g. Permission (R4).** `install` runs in `.setup` for the window `main` and calls `SetPermissionState(NOTIFICATIONS, "http://tauri.localhost", ALLOW)` at every start. It names the address and the kind, so no other permission can change, and it clears a stored refusal (M2). `on_permission_request` is not used: it gets no address. `tauri dev` uses another address and is not covered.

**2h. Old web view (R7).** The permission call and the notice route attach independently; a failure of either is logged once. Without `ICoreWebView2_24` every notice is the popup. Without `ICoreWebView2Profile4` the permission stays as today.

### Stage 3. Windows rows
Build the final code with both constants on in scratch, plus the probe. Then run W1 to W9, P7 and H1.

### Stage 4. The two constants
1. `WINDOWS_PC4_PASSED = true` with its test and comments, after W1 to W7 pass.
2. Last: `HIDDEN_START_ENABLED = true` with T-L7, after H1 and P7 pass. If either fails, it stays `false` and the rest ships.

The committed source must equal the built source except for the probe and the two constants; show that with a diff.

**Probe (R8): the scratch one.** It adds nothing to a normal build. Reduce `patch.mjs` to the probe page, its two commands and the two constants. Build with the `measure` feature.

## Expected files

| File | Change |
|---|---|
| `src/ts/process/utility/utilityWaitingNotice.ts` | 1a |
| `.../schedules/conversationOpen.ts`, `conversationNotice.ts` | new, 1b |
| `src/ts/android/launchTarget.ts` | uses the moved opener |
| `.../schedules/reminderTimer.ts`, `scheduleToolReport.ts` | 1c to 1e |
| `.../schedules/remindDue.ts`, `reminderNative.ts` | the shared cut |
| `.../schedules/pageCanNotify.ts` | constant and comments (stage 4) |
| `src-tauri/src/win_notice.rs` | new |
| `src-tauri/src/launch_inputs.rs` | `notice_key_of`, skip in `classify` |
| `src-tauri/src/lib.rs` | module, install and guard in `.setup`, single-instance callback, command |
| `src-tauri/Cargo.toml`, `Cargo.lock` | 2a |
| `src-tauri/src/login_launch.rs` | constant and T-L7 (stage 4) |
| `server/node/readme.md` | 1g |
| Tests | `utilityWaitingNotice`, `reminderTimer`, `scheduleToolReport`, `pageCanNotify` (edited); `conversationOpen.test.ts` (new); tests in `win_notice.rs` and `launch_inputs.rs` |

`desktop_shell.rs` and `tauri.conf.json` do not change.

## Invariants and compatibility

- The page keeps using the web `Notification`. One read-only command is added, and no capability.
- Android: same launch behaviour and same 500-character cut. macOS and Linux: a reminder click opens its conversation, and the text is cut.
- `risutaniumlocal://realm/...` and `risuailocal://realm/...` links work as before (MC-175).
- Node: the waiting notice never requests a permission (MC-16671).
- Text from a reminder, a chat name or a model never becomes toast markup.
- Nothing saved changes, so `.bin`, `.rtb` and in-place reading (MC-175, MC-223, MC-350) are untouched. The stored web view permission is the only new persisted value; an older build reads it as granted.

## Acceptance scenarios

| Id | Scenario | Proof |
|---|---|---|
| A1 | Secure Node page, permission granted: one silent notice per question; it closes with the question; a click opens the questions | T-P1 |
| A2 | Any other permission, or an insecure page: nothing posted or requested | T-P2 |
| A3 | Desktop and Android waiting notices as before | T-P3 |
| A4 | A reminder click opens its conversation | T-P4, W2 to W5 |
| A5 | A blocked-tools click opens its conversation | T-P5 |
| A6 | Deleted conversation and the other cases of 1b; Android taps unchanged | T-P6, T-P11 |
| A7 | Real toast with name and icon, seen minimized, covered and in the tray; the click brings the window forward | W2 to W4 |
| A8 | Permission granted without a question; old refusal cleared; other kinds unchanged | W1, T-N4 |
| A9 | Unregistered ID: popup. Off in Windows: nothing for waiting and reply notices | T-N1, T-N5, W6 |
| A10 | Off in Windows, reminder due: with the window visible an in-app toast, recorded as delivered; otherwise nothing shows, recorded as missed | T-P8, T-P10, W6 |
| A11 | A click in the notification list works like a click on screen, once | E1b, W5, T-N7 |
| A12 | A notice link never reaches the import code | T-N6, W9 |
| A13 | After Quit reminders are listed and waiting notices are not; a click starts the app | T-N3, W9 |
| A14 | Quit always ends the process | T-N8, W7 |
| A15 | Reminder text up to 500 characters, shown literally | T-P9, T-N2, W8 |
| A16 | Hidden login start works | P7, H1, T-L7 |

## Required tests

Reproducers are DESIGNED, NOT DEMONSTRATED. Their pre-fix base is 3f5211ebe. Each must fail on the named assertion, so none may import a new file statically.

| Id | Scenario | Class | Pre-fix result | Fixture |
|---|---|---|---|---|
| T-P1 | A1 | reproducer | `posted` has length 0, expected 1 | Existing `utilityWaitingNotice.test.ts`; `__NODE__` and `isSecureContext` true, transport not desktop |
| T-P2 | A2: `default`, `denied`, and `granted` on an insecure page | guard for the new branch | passes | As T-P1 |
| T-P3 | Existing desktop cases; "off the desktop app" now covers Android and a plain page (rename). Add: the tags begin with `utility-waiting-`, and `win_notice.rs` holds the same literal | compatibility guard; the literal check is new | existing cases pass | Existing |
| T-P4 | A due reminder's notice is clicked: focus, `openHomeConversation` with its conversation, then `openWaitingQuestions` | reproducer | not called (no `onclick`) | Real timer and list of `reminderTimer.test.ts`; the fake `Notification` keeps its instances; entry functions mocked |
| T-P5 | `notify` record clicked: opens its conversation | reproducer | same | `scheduleToolReport.test.ts`, same change |
| T-P6 | Table of 1b, including `null`, a throw, restore, import and backup load | guard for new code | file absent | Mocks as in `launchTarget.test.ts` |
| T-P7 | Windows desktop follows the permission status | edited with the flip | `{ok:false, reason:'app'}` | Existing `pageCanNotify.test.ts` |
| T-P8 | Permission granted, `hostNotices` off. (a) Not visible: no post, no toast, ledger `missed`, "notifications off". (b) Visible: no post, one toast, ledger `notified`. (c) Page visible but native not visible: as (a). All also after a second scan | reproducer | In each case `posts()` has length 1, expected 0. Assert this first: in (b) the ledger reads `notified` before the fix too | `reminderTimer.test.ts` with the new dep |
| T-P9 | 4000 characters with emoji, delivered late: 500 code points, then the due line | reproducer | body holds 4000 | Same |
| T-P10 | Default `hostNotices`: no call off Windows; the command on Windows; `null` for a rejection and for a wrong shape; with `null` the reminder is posted | guard for new code | absent | Mocked `invoke` and OS type |
| T-P11 | All of `launchTarget.test.ts`, `launchTarget.changeChar`, `launchTarget.resume`, and the 500 cut in `reminderNative.test.ts`, **unedited** | compatibility guard, before and after | passes | Existing |
| T-N1 | `route`: every row, including a read error and no scheme | guard for new code | absent | plain |
| T-N2 | `toast_xml`: `<action>` escaped in title and body; silent on and off; control characters dropped; 500 `&` and 4000 Hangul stay in budget and end whole; the link is the `launch` value. On Windows the real `XmlDocument` loads it and returns the same text | guard for new code | absent | plain, plus Windows |
| T-N3 | `group_of`: waiting tag, reminder tag, empty tag | guard for new code | absent | Tags as the page writes them |
| T-N4 | Source scan: `install` and the guard inside `.setup` under `cfg(windows)`; the only permission kind named is notifications; `tauri.conf.json` has no `useHttpsScheme`; `win_notice.rs` registers no `Activated` | guard for new code | absent | `include_str!` |
| T-N5 | `is_registered`: false for a made-up ID, true for `Microsoft.Windows.Explorer` | guard, Windows only | absent | Real apps list |
| T-N6 | `classify` with the exe and `risutaniumlocal://notice/<key>`: empty. Also upper-case scheme, trailing slash, and `notice/realm/abc`. A `realm` link beside it is still queued | reproducer | `urls` has length 1, expected 0 | A command line as Windows builds it from `"<exe>" "%1"` |
| T-N7 | Key lookup: this run's key found once; second use, other run, malformed and empty give nothing | guard for new code | absent | plain |
| T-N8 | `ExitGuard`: `cleanup_before_exit` runs `release` once, with no exit event; after it nothing is stored. Compile-time check that the map needs no drop | guard for new code | absent | Tauri mock app |
| T-N9 | `scheme_of` the real `tauri.conf.json` is `risutaniumlocal` and `is_deep_link` knows it; missing plugin section gives none | guard for new code | absent | The real file |
| T-L7 | The constant is the literal `true`, read once | edited with the flip | fails before the flip | Existing |

**Where they run.** PR CI compiles Rust on Linux only, so it never compiles `imp`, the Windows part of T-N2, or T-N5. Required on this PC: `cargo test --lib --locked` for `win_notice`, `launch_inputs`, `login_launch`, `desktop_shell`, `restart_marker`. Recommended once: the manual `desktop-test-build` workflow, the only Windows ARM build before a release.

## Mutants to kill

All DESIGNED, NOT DEMONSTRATED. Scratch copies only.

| Mutant | Must fail |
|---|---|
| MP1 Node branch removed | T-P1 |
| MP2 Node page requests permission when undecided | T-P2 |
| MP3 the secure check removed | T-P2 |
| MP4 no `onclick` in `postConversationNotice` | T-P4, T-P5 |
| MP5 the reminder passes its own ID instead of the conversation's | T-P4 |
| MP6 no Settings fallback when nothing opened | T-P6, T-P11 |
| MP7 the restore check removed | T-P6, T-P11 |
| MP8 `off` ignored in `deliver` | T-P8 |
| MP9 only the page's visibility is used | T-P8 |
| MP10 the in-app case records `missed` | T-P8 |
| MP11 the timer does not cut the text | T-P9 |
| MN1 unregistered gives `Toast` | T-N1 |
| MN2 off in Windows gives `Popup` | T-N1 |
| MN3 a read error gives `Popup` | T-N1 |
| MN4 no escaping | T-N2 |
| MN5 no cut, or a cut counted before escaping | T-N2 |
| MN6 every tag goes to the group `waiting` | T-N3 |
| MN7 `classify` queues the notice link | T-N6 |
| MN8 the run part of the key is not compared | T-N7 |
| MN9 a used key stays valid | T-N7 |
| MN10 the guard is not added in `.setup` | T-N4 |
| MN11 `CLOSED` is not set by `release` | T-N8 |
| MN12 `is_registered` always true | T-N5 |
| MF1, MF2 each constant back to `false` | T-P7, T-L7 |

## PC rows

**Common setup**
- Test identifier `io.github.yor42.notices` with its own data. The installed app's profile is never opened.
- `launch.mjs` starts the build: no debugging port, no throttling flags, community hosts blocked.
- **Shortcut:** `shortcut.ps1 -Do add`, the form the real installer produces (MC-329). Remove it afterwards and check.
- **Test scheme `risutaniumnoticestest`** (approved for this batch, MC-16823). `conf.json` gains `"plugins":{"deep-link":{"desktop":{"schemes":["risutaniumnoticestest"]}}}`. The code reads the scheme from the config, so the product source does not change.
- **`scheme.ps1 -Do add|remove|check`** creates `HKCU\Software\Classes\risutaniumnoticestest` in the form the installer uses, read today from the installed app: default `URL:<id> protocol`, an empty `URL Protocol`, and `shell\open\command` = `"<exe>" "%1"`. `remove` deletes only that key and prints that it is gone; run it after each test session.
- **Never `risutaniumlocal`.** Before the first click, read the toast's XML from the history and stop unless `launch` begins with the test scheme. Read the installed app's `risutaniumlocal` command before and after: unchanged.
- **Clicks that start the app cold** (W9) have none of `launch.mjs`' network blocks. For those steps use `scheme.ps1 -Do add -To launch`: the test command then points to `launch.mjs`, which passes the link on.
- **Notifications off and on:** `toggle.ps1 -To off|on`, the real switch in Windows Settings. A registry write alone is seen only when Windows next handles a notice. The script brings Settings to the front and closes it again, so put the app window in the wanted state after it has ended. Leave the switch on at the end.
- **W5 and W9 open the notification list.** Ask the maintainer for the time before each run that contains one of them (MC-16823).
- SEEN means: the notice's own window was found by class and text, and its pixels were saved as a PNG. Other programs' notices are never recorded.
- Record the build's sha256, its diff against the commit, and the Windows and WebView2 versions.

| Row | Setup | Action | Exact observation | Pass | Limit |
|---|---|---|---|---|---|
| **W1** permission | (a) Empty profile. (b) A profile refused by scratch build 2 (`build2/RisuTanium.exe`) started without its allow switch | Start the new build, wait 5 s | `Notification.permission`; camera and microphone state before and after | Both read `granted` with no prompt; the others unchanged | 60 s per start |
| **W2** minimized | Shortcut and scheme; a real reminder, due in 1 to 2 minutes; another conversation open | Minimize, wait, click the toast | PNG; window state before and after; open conversation; number of page clicks; ledger | SEEN with name, icon and text; window in front; its conversation open; **one** click event; ledger `notified` | 180 s |
| **W3** covered | As W2 | Cover with another window | As W2 | As W2 | 180 s |
| **W4** tray | As W2, tray on | Close to the tray | As W2, window not visible before | As W2 | 180 s |
| **W4b** waiting and reply | Loopback model server; low token limit; reply notices on | (a) A hidden chat stops for the limit: click its toast. (b) Again, but answer in the app. (c) A hidden chat finishes a reply: click | PNG each; Windows' history for the test ID | (a) SEEN, the question is on screen. (b) Gone from screen and history within 3 s. (c) SEEN; the window comes forward, no chat opens | 300 s |
| **W5** notification list | As W2, window minimized | Let the toast time out, open the list with `w5b.ps1`, click the entry with the mouse. Then: one more, reload the page first | As W2 | The conversation opens, one click event. After the reload: the window comes forward, no dialog | 180 s |
| **W6** fallback and off | (a) No shortcut. (b) Shortcut; notices turned off with `toggle.ps1` **while the app runs** | (a) One notice minimized, covered, in the tray. (b) A reminder due with the window in front, one minimized, one in the tray; then one waiting notice; then turn it on again and let one more fall due | PNG; history; ledger; in-app toast | (a) Popup SEEN three times, no toast in the history. (b) In front: in-app toast, `notified`. Minimized and tray: no toast, `missed`, "notifications off". No Windows notice. After turning it on: SEEN and `notified` | 600 s |
| **W7** quit | See below | | | | |
| **W8** long text | A reminder of 4000 Hangul characters that begins with `<action content="x"/>` | Let it fall due | PNG; length of the text in the history | SEEN; markup shown as text; no button; 500 characters | 180 s |
| **W9** after Quit | One reminder, one reply and one waiting notice in the history | Tray Quit; read the history; click the reminder; then click it from an older run while the app runs | History; what the app shows; console | Reminder and reply listed, waiting gone. The app starts and opens no conversation; no import question; no error | 300 s |
| **P7** login entry (MC-16821) | Read both startup lists. **Stop if a `RisuTanium` value exists** | Switch the entry on, run its stored command line, switch it off | `measure_desktop_shell("login")`; window visibility polled every 1 ms; both lists after | `atBoot` true, `tokenPresent` false, `flagInArgs` false. Tray on: hidden (record any flash). Tray off: shown (MC-13305). Forced tray failure: shown. Saved full-screen setting: stays hidden. Lists as before | 10 min |
| **H1** hidden start (MC-14722) | Tray on, login start, loopback model server, nothing attached | (i) Hidden boot. (ii) Close to the tray during a streaming reply; hidden at least 6 minutes. (iii) From a hidden boot never shown, a reminder falls due and is clicked. (iv) Tray Quit after a save, then start again | `pageReady`; tick and chunk gaps; `visibilityState`; the saved reply; PNG for (iii) | (i) `pageReady` true. (ii) The reply is there after the restart. (iii) SEEN; the conversation opens. (iv) Ends within W7's limit. Gaps are only recorded, for #2194 and #2580 | 15 min |

**W7, an intermittent hang.** The old code hung in 2 of 3 runs with notices, so one good run proves nothing.
- **Control first:** the same script on scratch build 2 until it catches one hang, at most 6 runs. If it catches none, the script or the setup does not reproduce the fault: stop and report.
- **How the control uses build 2.** It is kept as `build2/RisuTanium.exe` with `risuai.pdb` beside it (sha256 `28d92985...`), so the final build may overwrite `target/debug`. Give `launch.mjs`, `stack.ps1` and `watch.ps1` an optional exe path; today they find only `target/debug`. `stack.ps1` reads the symbols from the folder of that exe. Start build 2 with the allow argument `1`, and only while no other test build runs: both have the same identifier, so a second start would go to the running one. The shortcut stays as it is, and the test link type plays no part, because the toasts of build 2 carry no link. The control uses the Quit runs of the script, not the restart and `WM_ENDSESSION` runs; begin with the steps of the hung run `n3`: one notice, no click, Quit about 10 s later.
- **15 runs of the final build:** 12 with notices and 3 without. Of the 12: 4 Quits with a toast on screen, 3 with one timed out and one waiting, 3 after a click, 1 restart (`plugin:process|restart`), 1 `WM_ENDSESSION` (wParam 1) sent to the test process's own window of class `Tao Thread Event Target`.
- **Watch by name and path** every 100 ms: `Get-Process RisuTanium` filtered on the test exe. `Get-Process -Id` does not find a process in this state. Watch its web view processes too.
- **Pass:** every run gone within 5 s and at most 2 s slower than the slowest run without notices; the app starts again at once. For the restart run, the old process.
- **At 15 s without an end, before stopping it,** save: the output of `stack.ps1` and `threads.ps1`, the run's steps and exit path, `app.log` (is the release line there?), and the toast history. One failing run then names the object and the caller. Then stop only that test process and return to the designer; do not try variants.
- With a hang rate of one in three, 12 clean runs would happen by chance less than once in 100.

Not run: an update install (it needs a signed release; covered by T-N8 and the source reading in 2d), an old WebView2, Windows 10, Windows on ARM. After the next release, one look at a reminder on the installed app, clicked in the list, confirms the real shortcut and scheme.

## Risks and trade-offs

- **E1 did not cover the last step of a click:** its toasts came from a separate process, so no page click handler was involved. W2 to W5 prove that step.
- **Each click starts a short second process.** It ends before it opens a web view. In E1 it lived about 0.4 s (debug build).
- **Windows code is not compiled by PR CI.** The local test run is required evidence.
- **General Windows knowledge, not measured:** the 5 KB toast limit (W8 covers it) and that Windows drops listed notices by itself after a few days.
- **Known limitations, one line each in the PR body:**
  - A toast that Windows refuses after accepting it still reads as notified.
  - After a page reload or in a later run, a click on an older notice only brings the window forward.
  - A click while the app is quitting does nothing.
  - With notifications off in Windows, a window that is open but covered by another counts as visible: the in-app toast can go unseen and the reminder still reads as delivered.
  - A crash leaves waiting notices in the list until the next Quit.
  - A shortcut without the link type: Windows shows its own message on a click.
  - The popup of a copy without a shortcut leaves a minimized window minimized.
  - Two browser tabs of one server that both wait can replace each other's notice.

## Premises

| Premise | Status |
|---|---|
| A second start reaches the callback with its full arguments, on the main thread, and may bring the app forward | REOPENED (single-instance 2.5.5, `windows.rs`) |
| Single-instance goes by the identifier, not the path | REOPENED (same file) |
| The deep-link plugin announces a single link argument; no code in `src` listens | REOPENED (deep-link 2.6.3; search of `src`) |
| Today a `notice` link would enter the queue, and the page acts only on `realm` links | REOPENED (`launch_inputs.rs`, `desktopLaunch.ts`) |
| The installer's form of the scheme key | REOPENED: read from this PC's registry |
| The update install runs cleanup but no exit event, on the calling thread | REOPENED (updater 2.14.1 `install_inner`, tauri 2.13.1) |
| Cleanup drops app resources and waits for the main thread | REOPENED (tauri 2.13.1 `cleanup_before_exit`) |
| `run_on_main_thread` runs at once on the main thread | REOPENED (tauri-runtime-wry 2.14.0) |
| `WM_ENDSESSION` runs the exit event before `process::exit` | REOPENED (tao 0.38.0) |
| Cause of the hang | REOPENED: both stacks in `run/exit-stacks.txt` |
| The toast history has removal by group and by tag | REOPENED (windows 0.62.2); effect on screen and in the list: INHERITED FROM SIZING (E1c) |
| COM calls can be refused inside a message sent by another process | General Windows knowledge; the hop of 2c avoids the question |
| A click on a listed notice does not reach the running app without a link | INHERITED FROM SIZING (W5) |
| A click on a toast with a link reaches the running app from the screen and from the list, and starts the app when it is not running | INHERITED FROM SIZING (E1a, E1b, E1e) |
| `Setting` follows the user's switch within one running process | REOPENED: `run/e1/poll.log` (E1f) |
| `--config` replaces the scheme list | NOT ESTABLISHED here; the check before the first click proves it |
| A `notified` record, and a `missed` one with "notifications off", end a reminder's delivery | REOPENED (`settles`) |
| A visible page without permission shows the in-app toast and records `notified` today | REOPENED (`deliver`, `reminderTimer.test.ts`) |
| Waiting, reminder and blocked-tools notices as described; the opener; Settings page 21 | REOPENED (source) |
| Permission granted without the handler; unregistered ID shows no toast; M1 to M4 | INHERITED FROM SIZING |

## Open items

No product question is open. O1 to O3 of revision 2 are settled. Proposed decisions: none.

- **O4.** File the follow-up issue of MC-16827 with the PR.

Artifacts: this file only.
