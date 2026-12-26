# Implementation checklist to plan revision 8 (#2192 R-2, R-3)

Gate 1 round 2 passed the plan with editorial findings. These corrections are binding and take precedence over the plan text.

| Id | Correction | Stage |
|---|---|---|
| E4 | Pass step 4 sets `from` = the earliest due time among the items to be posted and the earliest future item. Never "now" while such an item exists. N5 also covers: cut before the claim, item 3 hours late through its own alarm, the retry posts it once. New mutant M56: step 4 uses now as `from`; N5 must fail | A |
| E5 | L12 and the exception of I-A1 cover any state file that was set aside (corrupt, or during a restore also unreadable or newer): it loses the outcomes the page had not taken in. In the simulation, restored profiles had new keys; the reviewer's runs with the same keys gave 3 second posts in 400,000 runs, all after a set-aside file plus a moved due time | text |
| E6 | L14 also covers a restore's clear: a file reported absent gives `ok` with the old file in place, and a boot pass before the next sync could arm the old profile's reminder once | text |
| E7 | The page call after a delivery belongs to a stage A port, `RemindPageHook.changed()`. The core calls it once per pass, after step 7, when the pass recorded at least one outcome; a throw is contained. BOOT and PACKAGE_REPLACED never call it. Stage B implements it with `window.__risuTaniumRemindChanged?.()`. N3 asserts it. New mutant M57: the call is removed; N3 must fail | A, B |
| E8 | L3 reads: a reminder whose process died before its sync, or whose rounds all failed until it was due, reads Missed at the next open once its time has passed and never posts, also under 60 minutes late | text |
| O1 | When a file is set aside, one fixed log code says so, without content | A |
| O2 | A malformed item in an otherwise good file is skipped by every pass and its bytes are kept by every write except a clear; the other items keep working. One N1 case. A malformed outcome is treated the same way and is not reported to the page | A |
