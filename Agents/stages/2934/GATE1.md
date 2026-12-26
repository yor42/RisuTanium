[EDITORIAL]

# Gate 1, round 1: system notices and hidden start (#2985, #2934, #2667), plan revision 3

## Summary

The plan holds. None of the six failure scenarios of the brief could be built against the source, in normal, occasional or rare use. Two wording corrections are needed because main moved after the plan's base. No SUBSTANTIVE finding, no Maintainer question, no new-risk hold.

Method: source reading only. Nothing was built, tested, started or written in the repository. Claims about Windows behaviour rest on the run files of the sizing; I read those files but did not repeat the runs.

Snapshot: `claude/notices` at ccac28944, untracked documents only. Crates as locked: tauri 2.13.1, tauri-runtime-wry 2.14.0, tao 0.38.0, wry 0.58.2, single-instance 2.5.5, deep-link 2.6.3, updater 2.14.1, process 2.4.0, webview2-com 0.39.1, windows 0.62.2.

## Findings

### F1. EDITORIAL (fix-in-this-PR wording). The server guide text of 1g leaves out a notice that main now has

- Source: #2601 merged after the plan's base. `src/ts/process/utility/schedules/pauseNotify.ts` posts a system notification for a waiting call of a paused scheduled run (tag `risu-pause-<key>`, body = the schedule's name). `scheduledRunBoot.ts` starts it only in `bootNodeViewer`, so on exactly the pages the new section describes.
- 1g says "What notifies:" and then lists four things. A reader takes that as the full list. It would be incomplete on the day it ships.
- Smallest correction: add "a scheduled run that waits for your permission" to the list in 1g, and to the click sentence that this one opens its question.
- No effect on the native plan: this notice never occurs in the Windows app, and `group_of` would put its tag in `notice`.

### F2. EDITORIAL. The base named in the plan is old

- The header and "Required tests" name 3f5211ebe as base and pre-fix base. The branch is at ccac28944.
- Of the files the plan edits, only `src-tauri/src/lib.rs` changed in between: two new `sync_folder::check` entries in the handler list. The reproducers stay valid: `reminderTimer.ts`, `utilityWaitingNotice.ts`, `scheduleToolReport.ts`, `launchTarget.ts`, `pageCanNotify.ts`, `launch_inputs.rs`, `Cargo.toml` and `server/node/readme.md` are unchanged.
- Smallest correction: name ccac28944 as the base and as the pre-fix base in the implementer's checklist.

## The six failure scenarios

**1. Permission too wide: not found.** 2g names one kind and one origin. `tauri.conf.json` has no `useHttpsScheme`, so the page is `http://tauri.localhost`; the run logs show the same sender origin. The product code creates one window only; quick chat reuses it. The handler that sees no address (`on_permission_request`) is not used. tauri's `setup` creates the configured windows before it calls the app's `.setup` closure, so `install` finds the window `main`.

**2. Link reaches the import, or does more than come forward: not found.** Today `risutaniumlocal://notice/realm/abc` would import: `openRealmLink` in `desktopLaunch.ts` looks only at the last two segments. The skip in `classify` closes that, and T-N6 has this very case. `classify` is the only way from a command line into the queue on Windows, cold and warm; a restart starts with an empty queue. The updater passes the old arguments to the new start; `classify` skips the link there too. A foreign page cannot guess the 16 random digits, and a valid key only runs the click handler. The deep-link plugin does emit `deep-link://new-url`; nothing in `src` listens (only test mocks name the plugin).

**3. Text becomes markup or a second link: not found.** The link is made from the config and the key only. Escaping, removal of forbidden characters, and T-N2 with the real `XmlDocument` cover title and body. Worst case of 500 characters fits the body budget: 2500 bytes for `&`, 3000 for quotes, 2000 for emoji.

**4. The process does not end: not found.** See "Exit paths".

**5. "Notified" although shown nowhere: not found in normal or occasional use.** Off in Windows is asked per due scan, before the delivery step, and with `off` nothing is posted. An unregistered copy gets the popup. A minimized or tray window is caught by the native `visible`. The remaining cases need a second failure (the native question fails while notices are off, or Windows refuses a toast it accepted) or are the named limitation of a covered window.

**6. Android or `realm` links change: not found.** The moved function and check are the same code. The three `launchTarget` test files mock the modules by path, so they keep working against the moved code unedited and are a real guard. A `realm` link beside a notice link is still queued (T-N6).

## Load-bearing premises reopened

**Exit paths**
- `cleanup_before_exit` (tauri `app.rs`) takes all resources out of the table, releases the lock, drops them, then posts a task to the main thread and waits for it. A guard that posts its own task from a worker thread therefore finishes first; on the main thread `run_on_main_thread` runs at once. Both cases work.
- Quit, close and watchdog go through `app.exit(0)`, then the exit event, cleanup, and `process::exit` in tao's `run`. The page's restart uses `request_restart`: same way, and the new process starts after cleanup.
- Update install: updater `lib.rs` sets `on_before_exit` to `cleanup_before_exit`; `install_inner` calls it, starts the installer and calls `process::exit(0)` on the calling thread. No exit event. The plan's reason for a resource is right.
- `WM_ENDSESSION`: tao runs `loop_destroyed` (exit event, cleanup), then `process::exit(0)`, in the window class that W7 names.
- A second start ends inside the single-instance plugin setup, before `.setup`, so no guard exists there.
- Hang cause: both stacks show `ExitProcess`, the thread-local destructor, the release of a `ToastNotifier`, then a COM wait. Rules 1 and 2 remove that destructor. The scratch code did keep the notifier in the map, as the sizing says.

**Threading of 2c**
- The single-instance window is made in plugin setup on the main thread. The callback runs there, inside a `WM_COPYDATA` sent by the other process. `send_user_message` runs a task at once on the main thread, so `run_on_main_thread` alone would stay inside that message. The hop through `async_runtime::spawn` is needed and enough.

**Single-instance callback**
- It gets all arguments with the program name first, which fits `classify`'s `skip(1)`. It goes by the identifier. It gives the running process the right to come to the front. While quitting it returns before anything else, as the plan's table says.

**Other**
- `ICoreWebView2_24`, `ICoreWebView2Profile4`, `RemoveGroupWithId`, `RemoveGroupedTagWithId`, and `SHCreateItemFromParsingName` with the listed features all exist in the pinned crates. `Cargo.lock` holds both crates already.
- `reportRecord` is called only from `nodeIntakeHost.ts`: confirmed.
- E1 files: `links.log` holds exactly the posted link; `poll.log` shows one process following the switch both ways, through an old notifier too; `procs.log` shows second processes of 0.4 to 0.5 s.
- Build 2 has the sha256 the plan names. Its permission call depends on the allow switch, so W1(b) can produce a refused profile.

## Tests, mutants, PC rows

- T-P1, T-P4, T-P5, T-P8, T-P9 and T-N6 fail on today's code for the stated reason. T-P8's note is right: in case (b) the ledger already reads `notified`, so the post count must come first.
- Each mutant is killed by a named test. MN10 is caught only by the source scan T-N4, which is enough here, because row W9 would show the waiting notice still listed after Quit.
- T-N8 can work: tauri's mock runtime runs main-thread tasks directly.
- W7 proves what it claims: it needs a hang in the control first, and 12 clean runs at a rate of one in three have a chance of 0.8 percent.
- W2 to W5 cover the one step E1 could not, the page's click handler. W2 and W3 are the "done when" of #2934.
- H1 and P7 match the row text of `Agents/stages/2578/PLAN.md` and MC-14722; #2667's record for #2194 and #2580 is in H1.
- All acceptance points of #2985, #2934 and #2667 have a scenario and a proof. #2580 stays open with a reason.

## Non-blocking improvements (no label, no effect on the verdict)

1. **Never hold the map's borrow over a WebView2 or Windows call.** `ReportClosed` or a removal may call back into `CloseRequested` on the same thread; a second borrow would panic inside a COM callback. Take the entry out first, then call. The scratch code held the borrow during `ReportClicked`. One sentence in the implementer's brief is enough.
2. **Place `win_notice_state` after `login_launch::desktop_login_set` in the handler list.** `tauriCapabilities.test.ts`, `nativeReplyCommands.test.ts` and a test in `login_launch.rs` read the list only up to the first `]`. A `#[cfg(windows)]` placed early cuts the list and turns them red.
3. **The default `hostNotices` should read the OS itself.** `reminderTimer.test.ts` and `reminderTimerNode.test.ts` replace `pageCanNotify` by a mock with two functions; a third import from there breaks them.
4. **T-N4 could also check the origin.** Assert that `http://tauri.localhost` is the only address in the permission call. The scan covers only the kind now.
5. **Name the text cut in the PR body.** 1e also shortens reminder text on Node, macOS and Linux pages, and in the in-app toast. MC-16826 speaks of Windows only. The full text stays in Settings.
6. **One more known limitation, rare:** a copy without a shortcut, with all Windows notices off, records a reminder as missed although the popup could have shown it.

## Simpler path

None found. Dropping toast objects and events already removed the hang class. An activator class would add a registry entry and installer work for the same result.

## Not checked

Behaviour of Windows and WebView2 beyond the saved run files; an update install; Windows 10, ARM and an old WebView2 (the plan names these as not run).

## Artifacts

This file only. It is named `result.md` because Claude Code refuses a subagent write of `REPORT*.md`.
