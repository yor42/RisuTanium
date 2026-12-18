# MC entries from the C2 Quick Chat session (#2239)

Block MC-13110..MC-13119, assigned by lane A. Lane A folds these into Maintainer-Context (MC-3044).

### MC-13110 — The Quick Chat shortcut opens the compact view of the current Hybrid chat, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Current Hybrid chat". Pressing the shortcut shows the compact view of the Hybrid conversation already open; if none is open, it starts a new chat with the default assistant, and the existing confirmation for a live or unsaved chat applies. No press opens the assistant-selection UI. A repeated press only focuses the compact view that is already open.

### MC-13111 — Dismissing the compact view restores the window, then minimizes it, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Restore, then minimize". Escape or the compact close button returns the window to its earlier size, position, maximized state and full layout, then minimizes it. A running reply keeps generating.

### MC-13112 — The compact window remembers its last bounds, about 420x640 the first time, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Remember last, ~420x640". The first compact view is about 420x640, centered on the window's current monitor. After that it uses the size and position the user last left it at, clamped to the screen.

### MC-13113 — Enter sends in the compact composer, Shift+Enter adds a newline, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Enter sends, Shift+Enter newline". This applies to the compact view only; the full Hybrid composer keeps sending with the Send button only. Enter does nothing while IME composition is active, so a Korean syllable that is still being composed is never sent.

### MC-13114 — A slash line in the compact composer is not sent; a note points to the full chat, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Don't send, show a note". Enter on a slash-command line in the compact view keeps the text and shows that commands work in the full chat.

### MC-13115 — With Hybrid hidden or Utility unavailable, the shortcut only reveals the window, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Only reveal the window". The C1 behavior applies (unminimize, show, focus the full window); no compact view opens.

### MC-13116 — With a blocking dialog open, the shortcut only reveals the window, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Only reveal the window". If a confirm or alert is open when the shortcut is pressed, the full window is shown with the dialog so it can be answered; no compact view opens.

### MC-13117 — Open full chat closes what was underneath and shows the Hybrid screen, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Close it, show Hybrid". Open full chat closes Settings, Studio or the character grid and leaves an RP chat (it stays saved), then shows the Hybrid screen with the same conversation and draft. The question stated that Studio's own unsaved-change checks still apply; the implementation must keep them.
### MC-13118 — During the welcome flow or the Custom GUI menu, the shortcut only reveals the window, 2026-12-18
2026-12-18, asked by the C2 session. Answer: "Only reveal the window". Both replace the whole screen, so they are treated like "Utility unavailable" (MC-13115): the full window is unminimized and focused, and no compact view opens.
### MC-13119 — The shortcut toggle label becomes "Open quick chat from any app", 2026-12-18
2026-12-18, asked by the C2 session after Gate 2 noted the C1 label no longer describes the behavior. Answer: "Yes: Open quick chat from any app". The existing `quickChatShortcutToggle` label changes in en.ts and all 7 locales in the C2 PR.