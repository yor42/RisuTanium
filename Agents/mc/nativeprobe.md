# MC entries from nativeprobe (#2462, probes F-P1 and F0)

Block MC-14290..MC-14299 (named in the ticket brief, 2026-12-21). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-21. Evidence: `Agents/Findings-2026-12-21-2396-f-probes.md`. The maintainer's words are the first sentence of each ruling; the constraints after it are designer constraints taken from packet sections 4 and 9, not new rulings.

### MC-14290 — Build the native restore copy loop (F) as its own ticket, 2026-12-21

Kind: product ruling. After F-P1 (a text-reply put does not keep a hidden restore writing) and F0 (a native copy keeps writing about 42 MiB/s hidden and screen off), the maintainer chose to build F: the asset copy of an `.rtb` restore runs as a native job on Android, the JS loop stays for desktop, Node, web and as the fallback, and plan, verification, clears and the commit stay in the page (packet `Agents/stages/2396/SIZING-native-restore.md` sections 4 and 9 Q4, Q8, Q9). It is its own Tier 2 ticket; the audible tone (D, #2431) stays until F ships.

### MC-14291 — The native restore job may hold a wake lock, 2026-12-21

Kind: product ruling. A native restore copy job may hold the partial wake lock while it runs, under the rule of the native `.bin` import (MC-5419): the job's own byte counter takes it, no page input does, and it is released when the copy ends or stalls. This amends MC-1501's decline for this job only.

### MC-14292 — Sealed restores hand the unwrapped content key to the native job, 2026-12-21

Kind: product ruling. For a sealed (encrypted) `.rtb` the page may hand the unwrapped content key to the native job so sealed restores also run hidden (stage F4 of the packet). Constraints the designer must keep: in memory only, bound to one job slot, zeroized, never logged, never persisted. A security choice; F4 gets the designer, advisor challenge and `opus-reviewer`.

### MC-14293 — Hidden progress is a notification line from the native counter, 2026-12-21

Kind: product ruling. While the app is hidden during a native restore the notification shows a progress line driven by the native counter (a percent if cheap); the card refreshes on return and the commit waits for the page. Wording goes through the `ui-copy` skill and the maintainer.
