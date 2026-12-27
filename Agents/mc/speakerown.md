Block MC-16970..16979. Raised in #2924 (HV-TTS-08) with #2580.

### MC-16970 — Automatic reading in Quick Chat is off until it is chosen (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Stays off", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: the Quick Chat choice in an assistant's Voice settings keeps "On demand" as its default and gains "After each reply" and "As the reply is written". Nothing changes for current users.
- Rejected: new voice setups follow Read replies.
- Related: `MC-13912`, `MC-14180`, `MC-16460`.

### MC-16971 — Closing Quick Chat stops the sound (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Sound stops", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: Esc or X in Quick Chat ends the reading at once, and that reply is not read later by itself, also when it was not finished yet. The reply is still written and saved.
- Rejected: reading goes on while the window is minimized.
- Related: `MC-14182`, `MC-16465`, `MC-13111`.

### MC-16972 — Replies are read automatically only where their chat shows (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Only where chat shows", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: a reply is read by itself only while the Hybrid screen or Quick Chat shows its conversation. This answers the part MC-14182 had deferred.
- Rejected: reading anywhere in the app; the same with a follow-up issue.
- Related: `MC-14182`.

### MC-16973 — Notices treat a window in the tray as not visible (#2924, #2580)

Kind: product ruling for Hybrid and Utility questions, finished replies and reminders. Kind: scope cut for questions in roleplay chats.

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Include in this PR", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: finished replies, waiting questions and due reminders post a system notice while the window is in the tray. Saving and scheduled runs keep working as they do today.
- Rejected: a follow-up issue; not wanted.
- Related: `MC-14725`, `MC-13417`, `MC-16825`.
- Deferred part (second answer via AskUserQuestion, 2026-12-27: "Not in this ticket, build later", recommended): a system notice for a waiting tool approval or trigger question in a roleplay chat, which posts none today. Follow-up issue: #3050.

### MC-16974 — Quick Chat replies get the Read aloud button and its notice row (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Include in this PR", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: each finished reply in Quick Chat has the full screen's Read aloud button and notice row. With "Off" for Quick Chat, a tap says that reading is off.
- Rejected: a follow-up issue; no button.
- Related: `MC-14181`, `MC-13912`.

### MC-16975 — A running reading goes on when Quick Chat opens or expands (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Reading goes on", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: opening Quick Chat over the full Hybrid screen does not end a reading that has started, also when Quick Chat may not read by itself, and no text is requested a second time. Quick Chat shows the Stop bar. Later replies follow the Quick Chat choice. From Quick Chat to the full chat, reading goes on as well.
- Rejected: the Quick Chat choice stops the voice at once.
- Related: `MC-16971`.

### MC-16976 — Behind Settings, Studio and the manager a running reading goes on, and a new one waits (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Current reading goes on", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: a reading that can already be heard is read to its end while one of these screens covers the chat. A reply that finishes there is not started there; it is read once when the user comes back. There is no Stop button behind these screens, as today.
- Corrects the question behind MC-16972, which said that a reply finishing outside the Hybrid screen is not read today. Behind these three screens it is.
- Rejected: the sound stops; these screens as an exception to MC-16972.
- Related: `MC-16972`, `MC-16465`.

### MC-16977 — A reply that was being written when the window went to the tray stays silent (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Stays silent", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: going to the tray means quiet for that reply, also when the window is opened again before the reply is finished. Read aloud works and the next reply is read as usual.
- Rejected: reading it once when nothing of it was heard.
- Related: `MC-16971`, `MC-14182`.

### MC-16978 — Voice settings opened from Quick Chat lie over the full Hybrid chat (#2924)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "The full Hybrid chat", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: a notice's settings button in Quick Chat first opens the full chat, then the settings over it. Closing them returns to the reply. A roleplay chat that was open underneath is left and stays saved.
- Rejected: the settings over the screen that was underneath.
- Related: `MC-16974`, `MC-16975`.

### MC-16979 — How the Quick Chat choice applies and how the settings explain it (#2924)

Kind: product ruling

- Tag: decisions (two maintainer answers via AskUserQuestion, 2026-12-27: "The view you look at" and "Show a short line", both recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: the setting of the view that is open when reading would start decides, not the view the message was sent from. The Quick Chat choice offers all four levels; when it is higher than Read replies, one line below it says that Read replies must be raised too.
- Rejected: the view of the send; offering only the levels that work; raising Read replies as well; the existing help text alone.
- Related: `MC-16970`, `MC-16975`.
