Block MC-17200..17209. Raised in #3050.

### MC-17200 — Every waiting dialog posts a system notice while nobody can see the app (#3050)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Every waiting dialog", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: tool approvals, questions from triggers, Lua scripts and plugins, and tool sign-in, API key or program-start questions post one notice while the app cannot be seen. One notice stands for all open dialogs, and it goes when the question is answered or cancelled. Its text is the app's own.
- Also decided (second answer via AskUserQuestion, 2026-12-27: "Keep it", recommended): a parked Hybrid or Utility question keeps its own notice and does not silence a dialog, so in that rare case two notices stand, also when the dialog is the one of that same parked question.
- Rejected: only tool approvals and card scripts.
- Related: `MC-16973`, `MC-14725`.

### MC-17201 — A minimized desktop window counts for waiting questions (#3050)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Tray and minimized", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: a waiting question, Hybrid and Utility ones included, posts its notice when the window is in the tray or minimized. Finished-reply and reminder notices stay as they are.
- Rejected: tray only.
- Related: `MC-16973`.

### MC-17202 — Waiting questions are announced on desktop, Android and a Node server page (#3050)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "All three", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: the desktop app, Android in the background and a Node server page in a hidden tab (only where the browser already allows notifications) post the notice.
- Rejected: desktop only.
- Related: `MC-17200`.
