### MC-5240 — #150: the active preset's slot follows the working settings once per save pass, 2026-11-29

- Tag: decision (maintainer rulings relayed by lane A). Date: 2026-11-29. Exact times: UNKNOWN. Related: `#150`, `#148`, `MC-2075`, `MC-350`, `MC-697`, `MC-774`, `MC-4864`, `#149`.

**What was decided.** Presets save as you type without a separate save step. The working settings stay live (the "no separate working copy" wording was read as: the slot follows every edit automatically; a literal rewrite would break plugin reads of `db.*`, the `#149` preset locks and the upstream lock flags, which need working != slot). The slot follows by one sync run once per save pass, just before the pass takes its snapshot, not in an effect on every keystroke: an effect-time sync measured about 24 ms per keystroke at 0.9 MB on the real DBState against 0.5 ms today. The 500 ms debounce stays; it is revisited only after the Note 9 row. A write copies only the fields whose working value changed since the baseline (per-field diff); unlocking or relocking a `#149` group alone never changes the slot, and locked groups are never touched. Unknown keys on the active preset drop at its first edit, as they already do on a switch. Autosave creates no Studio history entries (MC-4864). Reorder and delete use the same save path; a switch, a boot, a db replacement or a delete of the active preset only re-baselines. The Settings preset pages (BotSettings, PromptSettings) show the existing Studio status chip with the existing strings; a preset chip clears itself on a later stored covering commit and keeps Retry. If one preset in the list is unreadable, the save carries the previous list, the existing notice names it and the chip shows "not confirmed"; edits to other presets made during the carry are lost on reload (recorded, not fixed here; a fix needs id-identity units, a format change).

**Why.** The deep preset effect and the 500 ms scheduler already persist any slot write, so the missing piece was only the write into the slot. A once-per-pass sync removes the per-keystroke cost and keeps every throw inside the save path.

**Format.** None. No migration (MC-350: the loaded active preset is not rewritten at boot). `.bin` round trips unchanged (MC-175, MC-223). `#148` (restore points) stays parked until this lands; its storage home, `.bin` and migration questions go to the maintainer then.

### MC-5241 — #150: the sync-cost gate K is read per save pass, 2026-11-29

- Tag: decision (maintainer ruling relayed by lane A, after the first Note 9 run). Date: 2026-11-29. Exact times: UNKNOWN. Related: `#150`, `MC-5240`, `MC-2308`.

**What was decided.** Gate K reads per save pass, not per keystroke. On the Note 9 at a 1 MB preset list, the sync cost of one save pass (`presetSyncMs`) is at most 15 ms at the 95th percentile and at most 10% of that pass's wall time (`ms`). Text in the plan, the PR body and the device brief that says "per keystroke" is read as "per save pass".

**Why.** The sync runs once per pass and a pass follows a 500 ms debounce, so a keystroke burst pays it once. The first Note 9 run measured 12.6 ms p95 over 73 passes (about 7% of a 110 ms pass), about 11 times the PC figure (0.73 ms p50), and its cost is two whole-record clones per pass, independent of the list size. The earlier 4 ms bound could not be reached without per-field change information the hook does not have. Gate P (one post-write task of at most 100 ms) stays open: the phone run could not decide it, and a main-base comparison is measured first; its outcome decides whether the whole-list dirtying becomes its own ticket.

### MC-5242 — Note 9 test runs: Wi-Fi off is enough, 2026-11-29

- Tag: maintainer ruling (relayed by lane A). Date: 2026-11-29. Exact times: UNKNOWN. Related: `MC-5241`, `MC-1666`, `#150`.

The maintainer ruled, in their own words, "wifi off is enough for the test runs" (Note 9, synthetic data). It applies to the Gate P run of #150 and to later Note 9 rows; a CDP network block is not required (the allowed CDP route has no Network tool). The device session's earlier statement in `findings-150-v2.md` that the maintainer ruled Wi-Fi off only is consistent with this ruling from today on.
