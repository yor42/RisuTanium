# Stage handoff: notices batch (#2934, #2985, #2667), PR #3037

One PR, Tier 2. #2580 is not built here and stays open for #2924. Lane A merges.

## Built
- **Windows notices (#2934):** `src-tauri/src/win_notice.rs` turns the web view's notifications into Windows notifications and allows them for the app's own page only. A click comes back as a link `<scheme>://notice/<run>-<n>`; `launch_inputs.rs` drops it from the import queue. The page side is `schedules/conversationOpen.ts`, `conversationNotice.ts` and `reminderTimer.ts`. `WINDOWS_PC4_PASSED` is true.
- **Node pages (#2985):** `utilityWaitingNotice.ts` posts one silent notice where permission is already granted, and never asks. `server/node/readme.md` says when notifications work.
- **Login start (#2667):** `login_launch.rs` creates the main window hidden at a login start. `desktop_shell::setup` ends with `settle_start`, which shows it unless the tray icon really exists. `HIDDEN_START_ENABLED` is true.
- **Missed reminders:** the toast about reminders missed while the app was closed waits until the Windows window is visible.

## Decisions
MC-16820 to MC-16828 in `Agents/mc/notices.md`. MC-16829 is unused. Architecture:
- A notice object must not outlive the exit: Windows can hang the process when a `ToastNotifier` is dropped at process end. `ExitGuard` releases them first.
- A link carries only a run number and a counter, never a conversation ID. The page keeps the target.
- The window is configured before the app is built, so no code has to hide it later.

## Evidence
| What | Where |
|---|---|
| Plans and Gate 1 | `PLAN.md`, `GATE1.md`, `PLAN-4B.md`, `GATE1B.md` |
| Coder stages | `STAGE1.md`, `STAGE2.md` |
| Windows rows, all pass | `ROWS.md`, `../2667/H1.md` |
| Gate 2 | `GATE2.md` (round 1, one finding), `GATE2B.md` (re-check) |

The Rust code of the last Windows rows is commit f680c5c84. The fix after round 1 is TypeScript only and was tested with unit tests, not on a PC.

## Open
- #3040: a click on a reply notice opens its chat (MC-16827).
- #2580: the page cannot tell that its window is hidden. Measurements are in a comment there.
- Not measured: a real Windows login, a release build, macOS, Linux, hours in the tray.
- Known limitations: in the PR body.

## For the next stage
- Turn no test row into a rule about Windows' queue: one notice shows at a time, and another program's notices can delay ours by minutes.
- A test build needs its own identifier, Start menu shortcut and link type. Never use the installed app's `risutaniumlocal`.
- The handler list in `lib.rs` is read by source scans up to the first `]`: a command under a `cfg` attribute stands last.
