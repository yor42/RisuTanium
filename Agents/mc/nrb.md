# nrb batch decisions (#2690, #2523 MC-15045 part)

MC block MC-15220..MC-15229. Asked 2026-12-22 by the nrb ticket session; lane A folds these entries.

### MC-15220 — Both native followers are checked before the first-run/recovery screen, 2026-12-22

Kind: product ruling. #2690 runs the reattach check for the native `.bin` copy as well as the native `.rtb` copy before the first-run or recovery screen, so a reload mid either copy shows the reattach card and its end text instead of the bare screen.

### MC-15221 — The early reattach card and text use the boot screen's language, 2026-12-22

Kind: product ruling. A reattach card or end text shown before the profile installs uses the same language as the first-run/recovery screen (browser or system language, English fallback), not the saved UI language. Boot order is not changed to load the saved language earlier.

### MC-15222 — A follower that ends on a stop screen shows its text and deletes the marker, 2026-12-22

Kind: product ruling. When the early follower ends on a page that then stops (backup from a newer version, read-only legacy data), it shows the interrupted text there and deletes the presence-only marker, as a read-only page already did; the next launch shows nothing. No mode check is added at the early point.

### MC-15223 — A stalled copy may block a boot-screen restore until the process ends, 2026-12-22

Kind: scope cut. Decided only to bound the nrb batch (#2690). The reattach card keeps no Stop (MC-14444), so while it shows over the first-run/recovery screen a restore there is refused with the busy message until the copy ends, and a stalled copy blocks it until the app process ends. Known limitation in the PR body. Deferred part: a way out of a stalled copy. Follow-up: #2522, #2528.
