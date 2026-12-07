### MC-8990 — Upstream sync 7be086964: port the Add Character dialog's picker-in-the-click, 2026-12-07

- Tag: maintainer decision (AskUserQuestion in the upstream-7be086964 session). Date: 2026-12-07. Related: `Agents/Upstream-Merges.md` entry for `7be086964`, upstream commits `759675248`, `a04636090`.

**Ruling.** Port upstream's change: the Import Character row of the Add Character dialog opens the file chooser inside the user's press (WebKit and iOS open a chooser only from the press itself), the dialog stays open while picking, and a cancelled or empty pick returns to the dialog. The fork's flow had closed the dialog first and then opened the picker; that works on Android and Chromium, but on WebKit the chooser probably never opened (not measured). The recommended option was to skip; the maintainer chose to port.

### MC-8991 — Upstream sync 7be086964: a press inside the dialog's answer guard still opens the chooser, 2026-12-07

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-07. Related: MC-8990.

**Ruling.** A press on Import Character inside the dialog's 400 ms answer guard opens the chooser, as upstream does. A stray press opens a chooser that cancels back to the dialog; nothing is answered until a file is picked.

### MC-8992 — Upstream sync 7be086964: the Home screen import gesture gap is a follow-up ticket, 2026-12-07

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-07. Related: MC-8990.

**Ruling.** The empty-library Home screen's Import button opens the picker after an awaited step, so on WebKit it probably loses the press the same way. Upstream's change does not cover it. It becomes a separate follow-up issue, not part of the upstream-sync PR.
