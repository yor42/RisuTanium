# MC entries from resume-design (#2463, feasibility of an `.rtb` restore resume after a process kill)

Block MC-14750..MC-14759 (named in the ticket brief, 2026-12-22). Lane A folds these into Maintainer-Context. Rulings are the maintainer's answers through AskUserQuestion on 2026-12-22. Packet: `Agents/stages/2463/DESIGN.md` (questions Q1..Q6 and E3b there).

### MC-14750 — Build the interrupted-restore notice (E1) after the F5 kill-and-rerun row, 2026-12-22

Kind: product ruling. A process kill during an `.rtb` restore gets a page-owned marker and a one-time notice at the next launch (design option E1). The build ticket waits for the F5 (#2507) kill-and-rerun device row (P7) to show that the rerun after a kill completes correctly (committed, no missing asset). A correct but slow rerun does not stop E1; making the rerun faster is its own ticket (maintainer, 2026-12-22, after the advisor challenge). Build ticket: #2595.

### MC-14751 — No persisted restore cursor and no persisted picker grant, 2026-12-22

Kind: product ruling. Option E2 (switch the `.rtb` pick to ACTION_OPEN_DOCUMENT, persist the link and a progress cursor, offer "Continue") is not wanted. The directory listing stays the only authority for what is already copied.

### MC-14752 — Swiping the app away from Recents still stops a restore copy, 2026-12-22

Kind: product ruling. Option E3a (keep the service and process alive after a task swipe while a native copy runs) is not wanted. `stopWithTask` stays as it is; the swipe remains the way to stop a restore.

### MC-14753 — No "if the app closes" line on the large-backup confirm in this ticket, 2026-12-22

Kind: scope cut. Decided only to bound #2463. The E1 notice covers the case when built. Deferred part: a confirm-dialog line (option E3b), to revisit if E1 is dropped. Follow-up: #2596.

### MC-14754 — The E1 notice reuses the existing interrupted-restore string, 2026-12-22

Kind: product ruling. The notice text is the existing `nativeImportReattachDone` string ("The backup restore was interrupted. Restore the same backup file again to finish."); no new string and no locale work.

### MC-14755 — E1 covers `.rtb` restores only; the native `.bin` import is deferred, 2026-12-22

Kind: scope cut. Decided only to bound the E1 build. Deferred part: the same marker and notice for an interrupted native `.bin` import. Follow-up: #2597.

### MC-14756 — An unreadable E1 marker shows the generic notice and is removed, 2026-12-22

Kind: product ruling. The E1 marker is a transient flag, not user data: MC-350's "data a build cannot read is kept" does not apply to it. A build that finds a marker it cannot read (unknown version or bad bytes) shows the generic interrupted notice once and deletes the marker. MC-350 still applies as a forward contract: from the E1 build on, the presence of the marker key means 'show the interrupted notice once, then delete the key', whatever its bytes; later builds keep that meaning and add no fields.

### MC-14757 — A failed E1 marker write does not stop the restore, 2026-12-22

Kind: product ruling. If setting the marker fails before the first write, the restore proceeds without it and the failure is logged; a later kill then shows no notice, as before E1.

### MC-14758 — The E1 notice runs in the Android and desktop app only, 2026-12-22

Kind: product ruling. E1's marker and notice exist only where the page store is the app's own (Tauri, Android and desktop). The self-hosted Node server, whose store every device shares, gets no interrupted notice, as MC-9542 scoped the sibling #1588 record.
