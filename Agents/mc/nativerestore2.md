# MC entries from nativerestore2 (#2504, stage F2 of the native .rtb restore copy loop)

Block MC-14440..MC-14449 (named in the ticket brief, 2026-12-21). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-21 (MC-778 grilling before Gate 1). They refine MC-14291 and MC-14293 (`Agents/mc/nativeprobe.md`). Packet: `Agents/stages/2396/SIZING-native-restore.md`.

### MC-14440 — The restore notification shows a percent in text and a progress bar, 2026-12-21

Kind: product ruling. While the native restore job copies, the notification shows a line from the native counter with the percent in the text and a determinate progress bar (copied bytes over planned bytes).

### MC-14441 — The native line replaces the page text for the whole native copy, 2026-12-21

Kind: product ruling. The native-counter line is shown whenever the native restore job is copying, in front or hidden, and the page-mirrored text returns when the job ends.

### MC-14442 — No Stop action while the native restore copy runs, 2026-12-21

Kind: product ruling. The notification offers no Stop while the native copy runs, matching the locked Cancel (MC-14401). The page's own stop stays deferred until the copy ends, as for a native import.

### MC-14443 — Notification wording is "Restoring backup: 42%", 2026-12-21

Kind: product ruling. English line `Restoring backup: 42%`; before a percent is known it reads `Restoring backup`. Korean follows through the `ui-copy` skill.

### MC-14444 — A running restore card hides a concurrent reply card, 2026-12-21

Kind: product ruling. While the native restore copy runs, its card wins over a generating reply's card and Stop; the reply can still be stopped inside the app. (Gate 1 advisor question; rule of MC-14441 and MC-14442 stated for the overlap.)

### MC-14445 — A stalled native copy keeps the frozen percent for now, 2026-12-21

Kind: scope cut. Decided only to bound #2504. When the native counter stops for the lock timeout the lock is released but the card keeps its last percent with no Stop until the activity ends. A not-progressing line is deferred to follow-up #2528 (related: bounded detach #2522).

### MC-14446 — The restore line ships in all eight locale folders, 2026-12-21

Kind: product ruling. The two notification strings exist in `res/values` and the seven other locale folders (ko, de, es, ja, vi, zh-rCN, zh-rTW), written by the translator role (MC-058). Android resolves them from the phone's language, not the app's language setting; matching the app language is not part of this ticket.
