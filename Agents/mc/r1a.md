# MC entries from r1a (Hybrid v2 reminders R-1a, #2314)

Block MC-13530..MC-13539 (lane A). Lane A folds these into Maintainer-Context. Plan: `Agents/stages/2192/PLAN.md` with `Agents/stages/2314/PLAN-DELTA.md` and `PLAN-ERRATA.md`.

### MC-13530 - PC-4 is run now with the maintainer present; the Windows desktop toast row FAILED, Windows desktop stays Listed only, 2026-12-19

**Maintainer ruling (the run) and measured result.** Asked whether to defer PC-4 or run it now, the maintainer chose "Run PC-4 now, I'm present". The run (`Agents/stages/2314/pc4-leg1.md`): a release desktop build of this tree with the Windows gate flipped in a disposable detached worktree, launched on the synthetic profile with CDP. On Save the WebView's `Notification.permission` went from `default` straight to `denied` with no prompt (the wry permission handler allows only clipboard, PLAN 13), so the reminder was recorded `missed: notifications off` at due plus 335 ms and no toast could be posted. The toast the maintainer saw during the row could not have come from this app (permission denied); they were unsure whether it was another Claude session. Result per PLAN RK8: `WINDOWS_PC4_PASSED` stays `false`, Windows desktop reads Listed only ("this app can't show notifications here"), no timer, tool hidden in R-1b. Leg 2 (behind another window) was not run: it cannot pass while the permission is denied. The path to Windows notifications is a native toast (N3 tray, MC-13205) or a wry permission change, both follow-ups.

### MC-13531 - Orchestrator arbitration: Gate 1 closed on the reviewer's own prescriptions, 2026-12-19

**Orchestrator decision.** Gate 1 delta review of PLAN rev 5 on main after R-1a1: [REJECT] (C1 stale scope, C2 no shared way to write the ledger and switch). The designer's PLAN-DELTA: round 2 [REJECT] (S1: the new state step wrote a whole object back). The orchestrator adopted the round 2 reviewer's prescription (a patch-shaped `updateScheduleState`, errata E1..E6) without a third Gate 1 round, because the errata are the reviewer's own wording; Gate 2 (opus-reviewer, two rounds: [REJECT] S1 tests, then [APPROVE]) checked the code against them.

### MC-13532 - Orchestrator decisions inside R-1a (design choices for Gate 2, accepted at Gate 2), 2026-12-19

- `canNotify()` reads the transport kind synchronously (the store kind lookup is async). A Node page whose store2 baseline is unknown treats the arm store as missing and creates the item unarmed.
- E7: one fixed sentence (reminders and scheduled runs were turned off first and stay off until turned on again in Settings) goes into the five restore clear-failure texts. Residual L-R13: any other refusal text after the disarm that says nothing changed (`restoreNotHappenedNotice`, `internalBackupWriteFailed`, `internalBackupUnreadable`, `store2ImportReadFailed`, `store2RestoreListChanged`, `store2RestoreBulkMarker`, the `.bin` commit, `.rtb` staging and installPick refusals) is inexact once arms exist.
- Known limitations accepted at Gate 2: an orphan arm after a failed create or Edit re-check stays (random id, harmless; an Edit torn there reads Needs confirmation); Node-store strings say "this device" where the store is the browser's; a closed-miss record is not re-checked against the arm inside its step (toast inaccuracy only); permission is asked at creation even where this build never posts (Windows).
- Android "Open notification settings" link omitted (bridge absent, R-2).
