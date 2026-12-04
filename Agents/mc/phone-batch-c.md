### MC-7360 — #1234 Expand all misses the Note 9 bar on a MEASUREMENT build; per-body mount cost is the follow-up, 2026-12-04

- Tag: finding (device session phone-batch-c; no maintainer decision). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#1234`, `MC-7120`, `MC-7122`, `MC-7123`, `Agents/Findings-2026-12-04-phone-batch-c.md`.

**What was observed.** On phone 1 (Note 9) with the 112-card fixture, three Expand all runs gave a largest rAF gap of 160.6-249.4 ms and a second gap of 130.3-148.0 ms (bar: 120 ms and 100 ms), against 1487.2 ms before #1285. A CPU profile shows about 46 ms per body in the first task and 50-91 ms for each staged body, so the 6 ms frame budget never limits a frame and tuning `SYNC_BODIES` cannot reach the bar. MC-7123 (label on one line at 411 and 360 px) held; Collapse all gap 180.4 ms (record only, MC-7122). A follow-up plan must lower the per-body mount cost or stage inside a body; that is the maintainer's scope choice.
