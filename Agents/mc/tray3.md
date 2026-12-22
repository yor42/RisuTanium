# MC entries from tray3 (#2578 launch at login, with #2579 tray Quick chat)

Block MC-14790..MC-14799 (lane A). Lane A folds this file into Maintainer-Context. MC-14792..14799 are unused.

### MC-14790 — No automatic refresh of the login entry's path; re-toggle repairs a moved app, 2026-12-22

Kind: scope cut

**Orchestrator delta, from the Gate 1 round 1 finding F1.** The planned launch-time rewrite of the login entry would re-point the user's entry to whichever release or measure copy ran last (and on Linux undo a desktop-level disable, because the crate's `is_enabled` only checks that the file exists). S3 does not rewrite the entry at launch. A moved app (portable folder, AppImage, macOS bundle) keeps a stale entry until the person turns the setting off and on. Deferred part: an automatic stale-path repair that rewrites only when the registered target no longer exists. Follow-up issue: #2668. Related: MC-14720, #2578.

### MC-14791 — The hidden start gate is a literal false in this PR; the flip is a separate change, 2026-12-22

Kind: scope cut

**Orchestrator delta implementing MC-14722.** `HIDDEN_START_ENABLED` is a literal `false` and `hidden_start` is the only reader. The login trampoline runs on every `--autostart` start, so no running instance carries the flag, but the window is shown (MC-13305) until the unattached PC row (H1) passes and a change flips the const. Deferred part: running H1 with a build whose const is true and a measure-only page probe, then flipping the const. Follow-up issue: #2667. Related: MC-14722, #2194, #2580.
