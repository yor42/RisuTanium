# Decisions of the Back batch (#2945, #2958)

### MC-16700 — #2945: Back closes an open message editor on the classic chat screen, 2026-12-26

- Kind: product ruling
- Tag: maintainer answer (AskUserQuestion). Date: 2026-12-26. Related: MC-505 (Back does what the surface's own close does).

**Asked.** "Classic chat screen: while a message is being edited, Back leaves the chat for Home today (the text is kept as a draft and offered again later). In the new chat screen, Back does what the editor's own Discard button does: an unchanged message just closes, a changed one asks before discarding. Should the classic screen do the same?"

**Answer.** "Include in this PR (Recommended)": Back closes the editor and keeps the user in the chat, and asks first when the text was changed. It holds for the Android app and for phone browsers.

### MC-16701 — One press of Cancel in the "default browser" dialog on Note 9 phone 1, 2026-12-26

- Kind: scope cut (this one press on this phone; nothing is deferred, no follow-up issue)
- Tag: maintainer answer (AskUserQuestion). Date: 2026-12-26.

**Asked.** Whether the test agent may press Cancel in the system dialog "Set Chrome as default browser?", which appeared when a test page was opened in Chrome and blocked Chrome. **Answer.** "Yes, press Cancel (Recommended)". It permits no other press in a system dialog.
