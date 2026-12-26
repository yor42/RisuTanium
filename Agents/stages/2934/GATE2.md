[REJECT]

# Gate 2, round 1: notices batch (#2934, #2985, #2667), PR #3037

## Summary
- Reviewed HEAD: `3da8ef10e41a36977214a72cbd1625fe6bec5015`, whole diff against origin/main `85fe02e51` (34 files). Work tree clean at start and end.
- One SUBSTANTIVE finding (F1): with the hidden login start switched on, the only message that a reminder was missed while the PC was off plays in a window nobody sees, and is then gone. Small fix in `reminderTimer.ts`.
- The changed security boundary (A, B, C of the brief) holds. No data loss, no stuck app and no security danger found.
- Three EDITORIAL items (PR body, one line in `ROWS.md`, limitations to list).
- CI on this HEAD was still running at my last look; it must be green before the merge.

## Findings

### F1. At a hidden login start the "missed while the app was closed" toast is shown to nobody (SUBSTANTIVE)
- Classification: `defect`. Follow-up class: fix-in-this-PR. Plan-level: no (the mechanism stays; `PLAN.md` 1d "asks once per scan, and only when something is due" gets one more case).
- **Steps:** "Start automatically when you sign in" on and the tray on (the only setup in which this PR hides the start). A reminder falls due while the PC is off. The user signs in; the app starts in the tray. Later the user opens it.
- **How likely:** occasional. It happens every time for that setup and a reminder due while the PC is off, for example overnight.
- **What is lost:** the only active message about the missed reminder. The entry stays under Missed in Settings > Reminders, but nothing leads the user there. No saved data is lost.
- **Governing contract:** #2192 acceptance row AS-R2 (`Agents/stages/2192/PLAN.md`): "desktop closed at 09:00, opened 10:00: Missed, one toast". MC-16825 applies the same idea to due reminders in this PR: an in-app message counts only when the window is visible.
- **Expected:** the toast is seen once when the user first has the window. **Predicted:** it is posted seconds after the hidden boot, runs 5 s and is gone. The ledger record is already written, so it never comes again.
- **Evidence (source reading plus the saved run logs; not executed as a scenario):**
  - `reminderTimer.ts` `scanReminders`: after `recordClosedMisses`, `deps.toast(missedToast(...))` runs with no visibility check. `hostNotices` is asked only afterwards and only when `due.length > 0`.
  - `alertToast` posts kind `info`; `toastHost.svelte.ts` gives it `infoMs: 5000`. Nothing there pauses the timer for a hidden native window.
  - The page cannot know: `run/p7-r-h1/page.log` right after a hidden boot holds `"vis":"visible"` and `"host":{"off":false,"visible":false}`. The native answer that would decide it is already there.
  - `bootstrap.ts` calls `startReminders()` at every boot.
  - New with this diff: `HIDDEN_START_ENABLED` was false (a login start always had a window), and Windows had no reminder timer (`WINDOWS_PC4_PASSED` was false).
  - Neither `PLAN.md`, `PLAN-4B.md`, the Gate 1 reports, `ROWS.md` nor `H1.md` names the case.
- **Affected scope:** Windows, hidden login start. macOS and Linux have the same gap but no native answer; there it is a known limitation until #2580.
- **Closure condition:** a test in `reminderTimer.test.ts` with a reminder due before the page life and `hostNotices` answering `visible: false`. It shows no toast on the first scan, and exactly one toast, with the full count, on a later scan after the answer turns to `visible: true`. It fails on the present code. The miss is still recorded on the first scan, and a page whose host answers `null` toasts at once as today.
- **Smallest correction (advisory):** keep the recorded count in a module variable. While it is above zero, ask `hostNotices` in the scan and toast only when `isVisible()` and (`host === null || host.visible`), then clear it. The scan already repeats at least every 60 s. The test "not at all otherwise" stays true for a scan with nothing due and nothing untold.
- A recorded maintainer acceptance as a known limitation would close it too.

### E1. The PR body is out of date (EDITORIAL)
It says the hidden start is "still off here", that Windows rows are still to come, and "MC-16820 to MC-16827". The code has the switch on, the rows are recorded, and MC-16828 exists. It also lacks the known limitations that both plans promise for the body. Correct it before the merge, with one closing keyword per issue: `Closes #2934, closes #2985, closes #2667`, and `Refs #2580`.

### E2. `ROWS.md` W8 says "500 characters shown" (EDITORIAL)
`run/w2/toast-long.png` shows the title and four lines of the text; Windows cuts the rest on screen. The notice carries 500 characters. Write "500 characters handed to Windows; the banner shows about four lines". This also limits what a user sees under MC-16826.

### E3. Known limitations to add to the plans' lists (EDITORIAL, one line each)
- Any other timed toast at a hidden login start (for example the "repaired entries" toast of `bootstrap.ts`) is also gone before the window opens. Rare; belongs to #2580.
- After a page reload, a waiting notice of the old page can stay in Windows until Quit; a click only brings the window forward.
- A copy without a shortcut, with all Windows notices off, records a reminder as missed although the popup could have shown it (from `GATE1.md`; not in the plan's list).

## The brief's scenarios

**A. Forged, old or repeated link: sound.**
- `classify` drops `<scheme>://notice/...`, so it never reaches the import queue on a cold start or a second start.
- `take_key` accepts only the exact key of this run, once. The run part is 64 random bits, new at each start.
- A valid key can only do what the click does. Any other link brings the window forward, as each link of this scheme does today.
- `single-instance` 2.5.5 also passes a lone link to the deep-link plugin, which emits `deep-link://new-url`. No product code in `src` listens.

**B. Notice text: sound.** Title, body and link pass `escape_within`, which escapes all five characters, drops those XML forbids and counts bytes after escaping. The Windows test loads the result with the real `XmlDocument`. The saved W8 picture shows `<action content="x"/>` as text with no button.

**C. Permission: sound.** `SetPermissionState` names one kind and one address, `http://tauri.localhost`. wry's own handler still allows only the clipboard. W1 records camera, microphone and location unchanged.

**1. Click target: sound.** The conversation ID travels in the page's own closure. A deleted conversation gives `unavailable`, then Settings > Reminders. A restore or import opens nothing. After a reload or from another run, only the window comes forward.

**2. Reminder records: sound apart from F1.** With notices off nothing is posted; the in-app toast counts only when the page and the native side both say visible. Delivery still re-reads arm, item and ledger in one store step. Off Windows `hostNotices` is `null` and delivery is as before, except for the 500-character cut and the click. Android returns before any of this.

**3. Exit: sound.**
- No toast or notifier outlives `take_over`; the map is `ManuallyDrop` with a compile-time check.
- tauri 2.13.1 `cleanup_before_exit` takes the resources out of the table first, drops them after the lock is released, then waits for one main-thread task. So the guard cannot deadlock on that lock, and its task runs first when cleanup runs on a worker (update install, updater 2.14.1).
- tao 0.38.0 `WM_ENDSESSION` runs the exit event before `process::exit`.
- `run/w7final.log`: 16 ends logged between 129 and 270 ms, 14 of them with the "notices released" line printed beside them (not printed for the restart run and the Quit after it).
- No store borrow is held across a WebView2 or Windows call. The click hops through the async runtime out of the `WM_COPYDATA` handler.

**4. #2985: sound.** The Node branch posts only on `granted`, never requests, posts once per question, and closes when the entry leaves. The click runs `openWaitingQuestions`.

**5. Login start: sound apart from F1.**
- `settle_start` is the last statement of `desktop_shell::setup`, outside every branch. Windows are created from `app.config()` before `.setup` runs.
- tray-icon 0.27.0 swallows a refused icon, and its `set_tooltip` returns an error when Windows does not know the icon, so the check means what its comment says.
- An ordinary start changes nothing in the configuration.
- Saved `flash.txt` files: no `[Tauri Window]` line in the three tray starts and the full-screen start; one line each for tray off, broken file, failed build and removed icon.

**6. Closing keywords.** #2934 and #2985: acceptance met. #2667: probe, rows and flip are done; close it once F1 is fixed or accepted. #2580 is not built and stays open. The follow-up of MC-16827 exists (#3040, open).

**7. Tests and records.**
- The required tests exist and assert the planned facts. The coder logs show the reproducers red before the change (T-P1, T-P4, T-P5, T-P8, T-P9, T-N6) and the listed mutants killed. I read these; I did not run them again.
- The source-reading tests are meaningful wiring guards. They do not prove Windows behavior; the rows do.
- `win_notice.rs`, `desktop_shell.rs`, `login_launch.rs`, `launch_inputs.rs`, `Cargo.toml` and `Cargo.lock` equal the copy behind the last test build; `lib.rs` differs only by the probe. `src-tauri` has no change between f680c5c84 and HEAD.
- The first rows (973ab3728) still apply: the notice code has not changed since, only the two switches and the login start.
- The hashes of both test builds match `ROWS.md`. The H1 (i) log holds 367 ticks, longest gap 1015 ms, none above 1.5 s.

**8. Server guide: true.** Checked against `canNotifyFrom`, `RemindersSettings.svelte` (`canAllowNotifications`), `pauseNotify.ts`, `replyNotice.ts` and `scheduleToolReport.ts`.

## Accepted limitations checked
MC-16824 (a click after Quit opens no conversation), MC-16827 (reply click; scope cut of this ticket), and the lists in `PLAN.md` and `PLAN-4B.md`: they match the code.

## Maintainer questions
None. F1 needs one only if the session prefers acceptance to the fix.

## Non-blocking improvements
None.

## Not checked
- No build, test, type check or app start by me (brief). Test results come from the coder logs and saved run files.
- CI on this HEAD: Android JVM tests and the Node smoke test passed; unit shards, the Linux cargo job, `pnpm check` and the build were pending. PR CI does not compile the Windows code; the local `cargo test` log (503 passed) is the evidence for it.
- F1 was not run on a PC.
- An update install, Windows 10, Windows on ARM, an old WebView2, macOS and Linux desktops, a release build.
- Of the saved pictures I opened only the W8 one.

## Artifacts
This file only.
