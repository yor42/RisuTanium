# MC entries from nativerestore3 (#2505, stage F3 of the native .rtb restore copy loop)

Block MC-14520..MC-14529 (named in the ticket brief, 2026-12-21). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-21 (MC-778 grilling before Gate 1). Packets: `Agents/stages/2396/SIZING-native-restore.md`, `Agents/stages/2505/PLAN.md`.

### MC-14520 — F3 covers the Settings and opened-file restores; first-run and recovery restores keep the in-page copy, 2026-12-21

Kind: scope cut. Decided only to bound #2505. The boot picker arms no link to the file, so the first-run and recovery `.rtb` restore stays on the in-page copy (as the native `.bin` import excludes boot). Arming the picker link and routing the boot restore through the native copy is deferred to a follow-up issue (#2545).

### MC-14521 — While a native restore copy runs, a new chat reply or utility run is refused, 2026-12-21

Kind: product ruling. A new chat reply, utility or speech run cannot start while the native restore copy runs; it gets the existing "something is still running" refusal. A reply already generating keeps running (MC-14444 unchanged).

### MC-14522 — A reload mid-copy shows the existing .bin reattach card and wording, 2026-12-21

Kind: product ruling. If the page reloads while the native restore copy runs, the new page shows the existing reattach card (no Stop) until the copy ends, then the existing "restore the same backup file again" text; copied files are kept and the rerun skips them. No new strings.

### MC-14523 — No settings switch for the native restore copy, 2026-12-21

Kind: product ruling. Like the native `.bin` import, the native restore copy has no user setting. It runs on Android when every check passes; any refusal falls back to the in-page copy.

### MC-14524 — The refusal during a native restore copy reads "A restore is running. Try again when it has finished.", 2026-12-21

Kind: product ruling. A refused new chat send, utility run or read-aloud press shows the existing string "A restore is running. Try again when it has finished." (already in all locales; ui-copy picks the existing key). No new string.

### MC-14525 — Auto read-aloud of a reply already generating is not refused, 2026-12-21

Kind: product ruling. Only new user-started sends, utility runs and read-aloud presses are refused during the copy. A reply that began before the restore finishes, including its automatic read-aloud.

### MC-14526 — An unreadable native job status refuses the start as busy, 2026-12-21

Kind: product ruling. If the page cannot read `native_rtb_restore_status` or `native_import_status` when a restore or import starts (any error other than the command being unavailable), the start is refused with the existing work-in-progress text (fail closed).

### MC-14527 — Refusing new sends during the native restore copy is split out of #2505, 2026-12-21

Kind: scope cut. Decided only to bound #2505. The page route, reload follower and status checks ship in #2505; the refusal of new chat sends, utility runs and read-aloud presses (MC-14521, MC-14524, MC-14525) is deferred to https://github.com/yor42/RisuTanium/issues/2546. Constraint recorded for that ticket: if the reload follower gives up after its close retries, sends are allowed again (the refusal exists to avoid the notification overlap, not for data safety).

### MC-14528 — The unreadable-status refusal (MC-14526) applies to every restore start including the first-run and recovery restore, 2026-12-21

Kind: product ruling. The status read is required and lenient (it reads only the state field), so only a real IPC fault can refuse a restore.

### MC-14529 — A same-page handover to the follower shows nothing new, 2026-12-21

Kind: product ruling. When the page loses track of a started native restore job (status error, a close that does not answer closed), the restore ends failed with its existing message and a background follower closes the job quietly. It holds the busy state, so other restores and exports get the existing work-in-progress text; no reattach card or extra text appears. (A reload still shows the reattach card, MC-14522.)
