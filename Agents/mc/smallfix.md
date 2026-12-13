### MC-11410 — #1727: renderer-unresponsive events go in a fourth X1 ring capped at 20 events, 2026-12-12

- Tag: maintainer decision (AskUserQuestion in the smallfix session; answer "Fourth ring, 20 events (Recommended)"). Date: 2026-12-12. Related: `#1727`, MC-10275, MC-10279.

**Ruling.** MC-10275 capped three rings (200 marks, 50 loss events, 20 exit rows). The unresponsive/responsive-again events get a separate ring of 20 events beside them. The record grows by about 1.3 KB at the cap (MC-10275's "about 20 KB" becomes about 22 KB). Same device-local, content-free, no-clear-action rules as the other rings.

### MC-11411 — #1727: one hang is recorded as two lines, 2026-12-12

- Tag: maintainer product decision (AskUserQuestion in the smallfix session; answer "Two lines per hang (Recommended)"). Date: 2026-12-12. Related: MC-11410.

**Ruling.** One line at the first unresponsive report, one when the renderer is responsive again with the report count. A hang that never recovers leaves only the first line, so one long hang cannot flush the ring's history.

### MC-11412 — #1762: the bridge-mode field and recipe already shipped; this ticket is the D4 device row only, 2026-12-12

- Tag: maintainer scope decision (AskUserQuestion in the smallfix session; answer "D4 device row only (Recommended)"). Date: 2026-12-12. Related: `#1762`, MC-10680, PR #1822.

**Ruling.** No app code, no new scripted driver and no new on-screen indicator. A Note 9 runs the shipped recipe once with the forced-legacy launch (expects `bm=G`) and once plain (expects `bm=L`); `#1762` closes only if D4 passes. The `bm` field records the latched mode, not bridges installed after a listener-registration fallback; that limit stays accepted (MC-10680).

### MC-11413 — #1863: closed by hand after PR #1873 had fixed it, 2026-12-12

- Tag: maintainer approval (AskUserQuestion in the smallfix session; answer "Close it, link #1873 (Recommended)"). Date: 2026-12-12. Related: `#1863`, PR #1873.

**Ruling.** The header already sits outside the scrolling body with a left inset clearing the Sidebar arrow; the issue was closed with a link to the PR.

### MC-11414 — #1727: merged with the unresponsive half unverified on a device, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the smallfix session; answer "Mark ready and merge, limit stated (Recommended)"). Date: 2026-12-13. Related: MC-11410, MC-11411, `Agents/stages/smallfix/D1-DEVICE-RESULT.md`.

**Ruling.** Row D1 on a Note 9 (API 29) did not meet its criterion: the client installs, but the WebView called neither render-process callback in three busy-loop and swipe variations on the probe build, and the earlier build wrote only `k=1 n=0` lines. The PR merges with that limit stated; a hang the WebView reports in daily use will appear in the Crash record. Not claimed: that a real unresponsive episode is recorded as `k=0`.
