Block MC-16820..16829. Raised in the batch #2667, #2580, #2934 and #2985 (system notices and hidden pages).

### MC-16820 — The Windows desktop app allows notifications for its own main window without a question (#2934)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Allow, no question", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: the app itself allows the notification permission for its main window; no prompt appears. Every other permission request keeps today's behavior. Windows Settings and the app's own reminder switch turn notifications off.
- The question named the side effect: the desktop notice of a waiting chat (MC-13417) and the reply notices of a user who turned them on start to appear on Windows too, because the same block stops them today.
- Rejected: a question of our own at the first reminder.
- Related: `MC-13530`, `MC-13417`, `MC-13290`, `MC-16472`.

### MC-16821 — The login test of the hidden start may write one temporary startup entry (#2667)

Kind: scope cut

- Tag: approval (maintainer answer via AskUserQuestion, 2026-12-26: "Yes, add and remove it", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: row P7 may add one per-user startup entry named RisuTanium on the maintainer's PC for a few minutes. It points at a test build with its own separate data and is removed right after; the startup list is read before and after. It covers this batch's run only.
- Deferred part: none. A later run asks again.
- Related: `MC-14722`, `MC-14791`.

### MC-16822 — Notices of the Windows desktop app are real Windows notifications (#2934)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Real Windows notice", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: reminders, waiting-chat, blocked-tools and reply notices reach Windows as real notifications with the RisuTanium name and icon. No new library. When Windows cannot show one, the web view's own popup is the fallback. All of it is in this PR.
- Why asked: the web view draws its own popup, labelled "tauri.localhost", which Windows does not treat as a notification.
- Rejected: the popup alone; the popup now and the real notification later.
- Related: `MC-16820`, `MC-13530`.

### MC-16823 — The Windows rows may use a temporary shortcut and a temporary notification setting (#2934)

Kind: scope cut

- Tag: approval (maintainer answers via AskUserQuestion, 2026-12-26: "Yes, add and remove both" and "Now", both recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: the rows may add a Start menu shortcut "RisuTanium notices test" and a Windows setting that turns notices off for the test build only; both are removed and checked afterwards. "Now" let the first diagnostic row open the notification list on the maintainer's screen and click the test notice in it. This batch only.
- Added the same day ("Yes, for this batch" and "Now", both recommended): a temporary link type `risutaniumnoticestest` in the user's registry for the test build, removed and checked after each test session. The installed app's link type is not changed.
- Deferred part: none. The time of a later run that opens the list is asked again.
- Related: `MC-16821`.

### MC-16824 — After Quit, reminders stay in the Windows notification list (#2934)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Keep reminders", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: unread reminders stay in the list after the app is quit, and a click on one starts RisuTanium without opening the conversation. "A chat is waiting" notices are removed at Quit, because the question ends with the app.
- The question named the mechanism: a click in the list goes through the app's own link type `risutaniumlocal`, because a listed notice does not reach the running app otherwise.
- Rejected: removing all; keeping all.
- Related: `MC-16822`, `MC-13299`.

### MC-16825 — A reminder that falls due while Windows notifications are off is recorded as on Android (#2934)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Like Android", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: when RisuTanium's notifications are off in Windows settings, a due reminder shows inside the app if the window is visible, and is otherwise listed as missed because notifications were off. The work is in this PR.
- Reading: a reminder shown inside the app counts as delivered, as on every other page without permission today. "Missed" is only for one that was shown nowhere.
- Rejected: recording it as notified although nothing appeared.
- Related: `MC-16820`, `MC-13290`, `MC-13299`.

### MC-16826 — A Windows reminder notice shows up to 500 characters (#2934)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Up to 500 characters", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: the reminder text is shown up to 500 characters, as on Android. On the lock screen it can be readable unless the user's Windows settings hide it; the Android lock-screen rule of MC-13299 does not apply to Windows.
- Rejected: the word "Reminder" alone.
- Related: `MC-13299`.

### MC-16827 — A click on a reply notice does not open its chat in this batch (#2934, #2985)

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Not here, build later", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: on Windows and in Node pages a click on a "has replied" notice only brings the window forward, as today.
- Deferred part: opening the chat that replied, as an Android tap does. Follow-up issue: to be filed with the PR.
- Related: `MC-16671`, `MC-1374`, `MC-1385`.

### MC-16828 — A login start that stays in the tray shows no window first (#2667)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Include in this PR", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: at a login start with the tray on, the window is created hidden and is shown only when the tray icon is missing. The fix is part of this PR, and the hidden start is switched on with it.
- Measured before: the window was visible for 0.46 to 1.57 s at each hidden start (debug build).
- Related: `MC-13305`, `MC-14722`, `MC-14791`, `MC-16821`.
