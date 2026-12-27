Block MC-17000..17009. Raised in #3040 (a click on a reply notice opens the chat that replied).

### MC-17000 — A finished Hybrid or Utility reply posts a "has replied" notice on Windows and Node pages (#3040)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Build it in this ticket", not the recommended option). Date: 2026-12-27. Sweep ref: none.
- Decided: such a reply posts a notice when its chat is not on screen, and a click opens that conversation. It is part of #3040.
- Behaviour, second answer the same day ("Same as character chats", recommended): a short message inside the app and one chime, plus the system notice when the existing Notification setting is on. The notice names the assistant (or Hybrid / Utility) and the conversation title.
- Why asked: the issue lists a Hybrid chat and a Utility conversation, but only character and group chats posted this notice.
- Rejected: building it later; never; the system notice alone.
- Related: `MC-16827`, `MC-16671`.

### MC-17001 — The same notice on Android is built later (#3040)

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Not here, build later", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: this ticket changes nothing on Android. A finished Hybrid or Utility reply posts no notice there; a failed, stopped or waiting one is shown as before.
- Deferred part: the Android notice of a finished Hybrid or Utility reply and its tap. Follow-up issue: #3042.
- Related: `MC-17000`.

### MC-17002 — The Windows rows of #3040 may use a temporary shortcut and link type (#3040)

Kind: scope cut

- Tag: approval (maintainer answers via AskUserQuestion, 2026-12-27: "Yes, add and remove both" and "When the build is ready", both recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: the rows may add a Start menu shortcut "RisuTanium notices test" and a link type `risutaniumnoticestest` for the current user; both are removed and checked afterwards. The rows may use the screen, the mouse and the notification list without another question once the build is ready. This ticket only.
- Deferred part: none. A later ticket asks again.
- Related: `MC-16823`.
