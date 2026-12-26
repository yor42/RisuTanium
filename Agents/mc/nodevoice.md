### MC-16690 — Node pages: each speech connection chooses its route, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984. Offered "Choose per connection (Recommended)", "Always the server" and "Browser first, then the server", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: on a page served by the Node server, each speech connection has a choice: through the RisuTanium server, or directly from this browser. New connections start with the server. Saved connections keep going from the browser until the user changes them, and a failure notice points to the choice.
- Amends `MC-13850` item 5 (browser-direct fetch only). Its exclusion of `/proxy2` stands. No automatic second try over the other route.
- Related: `MC-13850`, `MC-16670`, #2373.

### MC-16691 — Node pages: 127.0.0.1 in a speech address follows the connection's route, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984. Offered "Follow the connection's route (Recommended)", "Always the browser's device" and "Always the server's machine", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: through the server, `127.0.0.1` and `localhost` mean the server's own machine; directly from the browser, the browser's device. The form says which machine is meant next to the address. Saved connections keep meaning the browser's device until their route is changed.
- Related: `MC-13854`, `MC-16690`, `Agents/Hybrid-Voice-Proposal.md` (no silent reinterpretation of loopback).

### MC-16692 — Node pages: a home-network speech server through the server uses RISU_PROXY_ALLOW_PRIVATE, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984. Offered "Yes, and name the setting (Recommended)" and "Add a separate setting for speech", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: the server's network rules do not change. Without `RISU_PROXY_ALLOW_PRIVATE=1` a private address is refused; the refusal says that the server doesn't allow local addresses and names the setting, and the server guide explains it.
- Related: `MC-13850` item 3 (the connection's own approval), `MC-16690`.

### MC-16693 — A shared device voice that this browser lacks: choose one for this browser, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984. Offered "Choose a voice for this browser (Recommended)", "Offer the default voice each time" and "Only a clearer notice", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: when the chosen device voice does not exist on this device, the notice lets the user pick one of this device's voices or its default voice. The choice is remembered in this browser only; the shared voice and other devices do not change. Nothing is replaced without that choice (`MC-13850` item 2 stands).
- Related: `MC-13850`, `MC-16670`.

### MC-16694 — A voice picked for this browser covers every saved voice that uses the missing device voice, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984 grilling, question 1. Offered "Every saved voice using it (Recommended)", "Each saved voice separately" and "Each assistant separately", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: one pick per missing device voice. It applies in this browser to every saved voice that names that device voice, and the picker says so.
- Related: `MC-16693`.

### MC-16695 — "Use this voice" in the notice saves the pick and reads that reply, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984 grilling, question 2. Offered "Save and read the reply (Recommended)", "Save only" and "Save and read, with its own label", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: in the notice under a reply, "Use this voice" remembers the pick and starts reading that reply. The same button in the Voice section only saves.
- Related: `MC-16693`.

### MC-16696 — Changing the route of a speech connection in use asks first, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984 grilling, question 3. Offered "Ask on every route change (Recommended)", "Ask only for 127.0.0.1" and "Don't ask", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: when a saved voice uses the connection, a route change in either direction is confirmed before it is saved. The confirm names the machine that will send the reply text and, for a loopback address, what the address then means.
- Extends `MC-13850` item 4 to a change of the sending machine. Related: `MC-16690`, `MC-16691`.

### MC-16697 — The message for a refused redirect also changes in the desktop and Android apps, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984 grilling, question 4. Offered "Yes, in the apps too (Recommended)" and "Only on server pages", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: a speech server that redirects to another address gets its own message everywhere, with a button to the voice settings instead of "Try again". This is an agreed exception to "the desktop and Android apps behave as before" in #2984; the refusal itself does not change.
- Related: `MC-16690`.

### MC-16698 — Node pages leave online voices out of device speech, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2984, after the browser check showed Chrome's online voices in the new picker. Offered "Leave them out (Recommended)", "Offer, but marked", "Not in this ticket, later" and "Never, keep as is", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: on a page served by the Node server, a browser voice that needs the browser's online voice service is not offered as a device voice, and a saved one counts as missing, so the picker asks for an installed voice. The apps stay as they are. A computer with no installed voices then needs a speech server.
- Carries `MC-14434` (reply text never leaves the phone through device voice) to Node pages. Derived, not asked: "the device's default voice" there also speaks only with an installed voice.
- Related: `MC-16693`, `MC-16694`.
