### MC-16670 — Voices on Node pages: fix speech servers and missing device voices in one ticket, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2621 sizing, group A (`Agents/stages/2621/SIZING.md`). Offered "Build it (Recommended)", "Not now, keep it as an issue" and "Never / not wanted", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: one ticket, #2984, fixes both gaps of a browser page served by the Node server: a speech server the browser cannot call directly, and a device voice chosen on one device that another device does not have. The question named sending speech through the RisuTanium server as an example; how and when the server is used is asked in #2984.
- Takes up the follow-up named in `MC-13850` item 5 (a redirect-refusing proxy mode). Item 5's exclusion of `/proxy2` and item 2 (no silent fallback for a missing voice) stand.
- Related: `MC-13850`, #2373.

### MC-16671 — Notices on Node pages: a system notice for a waiting chat, and a click that opens the chat, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2621 sizing, group B. Offered "Build it (Recommended)", "Not now, keep it as an issue" and "Never / not wanted", the maintainer chose the first. Date: 2026-12-26. Sweep ref: none.
- Decided: one small ticket, #2985: a computer browser page served by the Node server shows a system notice when a hidden chat waits for an answer; clicking a reminder or a blocked-tools notice opens its chat; the server guide says that notifications need https or localhost. As stated in the chosen option, the notice uses only permission already given and never asks by itself.
- Extends `MC-13417` (which names the desktop app and Android) to browser pages of the Node server.
- Related: `MC-13417`, `MC-13418`, `MC-12892`, #2934.

### MC-16672 — Reminders from the Node server by web push, built after #2459, 2026-12-26

Kind: product ruling

- Tag: decisions. Maintainer ruling (AskUserQuestion, not the recommended option), #2621 sizing, group C. Offered "Not now, keep it as an issue (Recommended)", "Build it after #2459" and "Never / not wanted", the maintainer chose "Build it after #2459". Date: 2026-12-26. Sweep ref: none.
- Decided: the Node server sends due reminders as push messages, also to phones and with no page open. Follow-up issue: #2986; it starts once #2459 is done.
- Replaces, for pages of the Node server and once #2986 is built, the Node part of the amendment of `MC-13294` (a browser notification only while the page is open, otherwise list-only) and the "web push was not chosen" part of `MC-13201`. Until then the present behavior stays.
- Correction to the question as asked: it said the maintainer had chosen on 2026-12-18 that phone browsers get no reminders. The ruling covers only the page-open and secure-page limits; leaving phone browsers out came from the #2192 design.
- Related: `MC-13201`, `MC-13294`, `MC-14858`, #2192.
