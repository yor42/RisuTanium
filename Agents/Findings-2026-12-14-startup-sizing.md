# Findings 2026-12-14: startup sizing for 0.1.1 (#1761, #282, #1619)

Docs only. Sizing session `sizing1761`, source reading and merged findings only: no device run, no new measurement, no build. Base `origin/main` `da633acd3`. Refs #1761 #282 #1619; no closing keyword (closures are lane A's or the maintainer's). Perf bars are soft (MC-7895, MC-10715): only correctness, safety and data-integrity bars block 0.1.1. The user's floors are a Note 9 frontend and a Pi 3 server; PC (i9/3090, i9-13900KF) numbers are lower bounds. Labels: MEASURED = read from a merged findings file named next to it; SOURCE = read in the code at `da633acd3`; INFERENCE = reasoned, not measured. The maintainer's rulings on this file are MC-11820 onwards in `Agents/mc/sizing1761.md`.

## Verdict in one screen

| Item | Shipped on main | What is left | Tier of the smallest fix | Recommendation (confidence) |
|---|---|---|---|---|
| #1761 | Part 1 findings (PR #1779). Part 2 marks: the five `risu:boot:maintenance-*` marks (PR #1952). | One idle save-loop pass of about 120-155 ms at about 34 s, once per start (part 1); the marks have never been read on a device. | Marks read: measurement only. Fix: Tier 2 critical contract. | **Close for 0.1.1** as answered; the fix and the mark read go post-0.1.1 (high). |
| #282 | Every child ticket: A #1731, B #1733 (+#1750), C #1732, E #1734, F1 #1740, F1b #1804, F3 #1742, G1-G5 #1743/#1744/#1745/#1755/#1756, G5a #1768; G4a #1813 and G6e #1792 closed not planned. | Home first-mount task about 390 ms, entry-module task about 330 ms (parse/compile), first save-loop slice 190-260 ms, and on a 965-character library a 50-100 ms `netScan` task every 2.1 s in the first 60 s (by source, also while data keeps changing). | Closing: none. New netScan ticket: diagnostic, then Tier 2. | **Close for 0.1.1**; file one ticket for the `netScan` cadence on large libraries (medium-high). **Decided: for 0.1.1, new issue (MC-11820, MC-11823).** |
| #1619 | The whole staged plan: T0a-T11 (#1623-#1635) and X1 (#1720, #1727), all closed as completed. | MC-9721's owed restatement of the #1287 bar; the #1463 pass-2 boot A/B comment (PC, noisy, no isolated cause). | None (decisions only). | **Close for 0.1.1**; the #1287 bar is the maintainer's call (high for closing #1619). |

No item here is a correctness, safety or data-integrity defect, so under MC-10715 none blocks 0.1.1. Every remaining code change touches the store2 save loop or codec, which are critical contracts (durability and commit order, dirty-tracking dependencies). Those changes would need Tier 2 gates late in a release cycle for a soft perf gain. This is why no code item is recommended for 0.1.1.

## 1. #1761: the about 34 s tasks and the maintenance marks

**Current state on main.**
- Part 1 (MEASURED, `Findings-2026-12-11-1761-34s-tasks.md`; Note 9 phone 2, 965 characters, MEASURE build `7e0535e23`). The 93-154 ms group at 34.2-34.5 s is one save-loop pass, most probably the first module-scope idle-net tick. Its last continuation is 123-154 ms, of which `finishTree` is 77-96 ms: the shard loop 42-57 ms plus the fixed fields 25-45 ms.
- Part 2 was implemented by PR #1952, merged 2026-12-12 (`Findings-2026-12-12-coldbatch-audit.md` section "#1761 part 2"). It records five `if (MEASURE) bootMark(...)` marks in `runStep`: `maintenance-start`, `-deletion-end`, `-gc-end`, `-sweep-end` and `-end` (`src/ts/storage/store2/maintenance.ts:219,227,234,241,248`). It deliberately added no marks inside the save loop.
- **Record conflict.** `Findings-2026-12-14-devphone1.md` lines 22 and 28 say part 2 "remains a code-ticket proposal". That predates or missed #1952: the marks are on main (SOURCE, the lines above; `git log` shows commit `99ab64103`). No merged findings file reads them (SOURCE: the mark labels appear in no `Agents/**` file except the coldbatch audit).
- **Name correction.** Part 1 called the planning function `splitTree`, from the chunk name `split`. No function of that name exists in source. The caller of `finishTree` on the scoped path is `encodeScopedParts` (`src/ts/storage/store2/codec/scoped.ts:561`, call at `:739`); the whole-tree path is `encodeDatabase` (`codec/split.ts:1588`, call at `:1594`). INFERENCE: the minified `na` is `encodeScopedParts`, because the module-scope tick is a scoped pass.

- **Possibly stale size.** Part 1 measured build `7e0535e23`. PR #1991 (#1959, commit `02f8dc52e`, merged 2026-12-13) came later: "An idle tick whose only full reason is modules-due no longer names a resident." That can shrink the module-tick pass. It does not touch the `putShard` trust rule (SOURCE: `noteShardDigest` is still called only at `codec/split.ts:2200` and `codec/scoped.ts:858`). TODO(evidence): the pass's size on current main. The optional mark read (MC-11822), or a re-measure, settles it.

**Remaining mechanism (SOURCE).**
- Trigger: `lastModuleNetAt` starts at the loop start (`src/ts/storage/store2/saveLoop.ts:836`). `modulesDueNow` is true once `now - lastModuleNetAt >= moduleIntervalNow()` (`:1637-1638`), and `IDLE_NET_MODULE_INTERVAL_MS` is 30,000 (`:178`). So the first module-scope tick falls about 30 s after the loop starts.
- Why the shards are hashed again on that pass. `putShard` (`codec/split.ts:1836`) reuses a previous shard only when `shardDigestOf(previousShard)` is known. That memo is a `WeakMap` filled only by `noteShardDigest` after an encode (`codec/shard.ts:116-123`). The doc comment states the rule: "a body parsed at boot is not trusted, and the pass encodes it" (`codec/split.ts:1828-1834`). This answers part 1's open question: the first plan after a boot re-frames and hashes every shard **by design**, and later plans reuse them.
- `finishTree` is synchronous (`codec/split.ts:2183`). The shard `map` is at `:2197`, and the fixed-field stretch after it carries the invariant "Sample, read, put and record of the statics memo are one synchronous stretch: no `await` may enter it" (`:2208`).

**Smallest coherent change, if wanted later.** Pick one of these:
- (a) Yield inside the shard `map`. This reaches only the 42-57 ms shard share, needs `finishTree` to become async on both callers, and must keep the `:2208` stretch whole.
- (b) Trust a boot-parsed shard body when its framed digest equals the manifest's unit digest. This replaces a stated trust rule with a verified one, and it moves the cost into boot unless the digest is taken from the read itself.

Both are **Tier 2 critical contracts**: (a) changes the codec's synchronous stretches and snapshot consistency, and (b) changes the persisted read and reuse rule (integrity). Both need `opus-reviewer`. The gain is one task of about 120-155 ms, once per start, about 34 s in, when the page is idle by trigger. A third option is simply to read the marks first (measurement only).

**What a device row would have to prove.**
- Mark read: on a MEASURE APK, Note 9, 965 characters, one cold-start batch. Read `performance.getEntriesByType('mark')` for the five `risu:boot:maintenance-*` labels, which gives the step's wall time.
- Fix, if built: the module-tick continuation falls below the 50 ms long-task line with the same tick timing, and a save after the first module tick still writes byte-identical units for unchanged shards.

**Recommendation.** Close #1761 for 0.1.1: part 1 is answered and part 2 shipped. The pass may already be smaller after #1991; that changes the size of the leftover, not this recommendation. Fold the mark read into the next MEASURE device batch as an optional row, not a ticket. Leave the codec change post-0.1.1, filed only if the maintainer wants that one task gone (confidence high: soft bar, one idle-time task, Tier 2 cost).

## 2. #282: Android startup timers stall and the main thread is blocked

**Current state on main (MEASURED; the files named per line).**
- *Timers stalling while the save loader starts* (`Findings-2026-12-11-282-cold-start.md` section 4). The 400 ms timer gap at about 1.5 s was the Home first-mount flush, which #1731 found was not an IndexedDB read. F3 (#1742) yields before `loadedStore.set`. #1740 shipped the three fixes MC-11320 chose: the rail effect, the ActivityGrid forced read and the tooltip set-up, with no deferred mount.
- Re-measure after #1740 (`Findings-2026-12-13-devbatch-round3.md`, row "#1740 D1"): the task at `loadedStore-set` is 385-390 ms unprofiled, against a baseline of 443-453 ms.
- The entry-module task (330 ms) is 55-65 % `(program)` parse and compile, with no top-level work to move (#1732, coldbatch audit). The persisted code-cache probe G4a (#1813) was closed not planned.
- The 32 s maintenance group was sliced by #1733/#1750 into tasks of 54-66 ms (`Findings-2026-12-11-1761-34s-tasks.md`).

**Remaining mechanisms.**
1. **Home first mount, about 390 ms (MEASURED).** What remains is the rail plus shell plus the boot tail (`Findings-2026-12-12-1804-home-mount-profile.md`). The next lever is the deferred mount, which MC-11320 declined. Nothing further is sized.
2. **First save-loop slice, 190-260 ms at about 3.1 s (MEASURED, #282 section 2 and #1734 table).** This is half of proposed ticket D, which was never filed. Ticket D's other half, the 81 ms `previousOfTree` build, is a separate task at about 2.0 s, the `setTimeout` at `home-first-frame` (#282 section 2, marks 1968-2049). It already runs after the first frame since T6 (#1630; MC-9722) and is not part of the 3.1 s slice.
3. **Active-cadence `netScan` on large libraries (new for this ticket family; MEASURED in `Findings-2026-12-11-1734-cold-start-965.md` row "6-31.9 s").**
   - What it is: 10-12 tasks of 50-100 ms (68-81 ms where LoAF attributes them), 2.1 s apart, totalling 750-933 ms in the 6-32 s window, on 965 characters. At 485 characters there are only 0-2 stray tasks.
   - SOURCE: `netScanOver` (`src/ts/storage/store2/saveEncoder.ts:437`) walks every `db.characters` slot on each scan, so its cost grows with the library. The cadence is `IDLE_NET_INTERVAL_MS` = 2000 (`saveLoop.ts:163`), and only a visible, clean page with 60 s of no activity moves to the 30 s quiet scan interval (`:181-184`). "Activity" here is store activity, not UI input. The activity clock `lastActivityAt` moves on a new database object (`:2622`), the end of a park (`:980`), a reply streaming into a resident (`:1692`) and passes that write. So the 2 s scan continues while data changes (chatting, editing, replies) and for 60 s after the last change. Browsing with no data change drops to the 30 s scan after 60 s. The measured 6-32 s window lies inside the first 60 s after boot, so it shows the boot case only. The repeat during data-changing use is INFERENCE from the source, not measured.
   - The 1761 profile names `netScan` at 46 ms (profiled) for the cadence tasks at 34.6 s and 36.6 s (MEASURED). The MEASURE net-slot meter already records `scanMs` per slot (`savePassMeter.ts:375-408`), so a device row can read the cost without a profiler.
   - No issue covers it (SOURCE: `gh issue list` searches for `netScan`, `idle-net` and `cadence` find only closed #1504/#1545/#1471).

**Smallest coherent change for item 3.** First a diagnostic: read `scanMs` per slot on a MEASURE build at 965 characters while the page is active (Tier 1 diagnostic, no code). The likely fixes are an incremental scan keyed to the character-array identity and the marks, or a lower active cadence for the scan only (as the quiet cadence already does).
- Both change when an unheld or unmarked character is noticed, so they change **durability timing and dirty-tracking dependencies: Tier 2 critical contract**, `opus-reviewer`.
- Failure scenario to guard: a character added or replaced without a mark is not saved before the page closes.

**Recommendation.** Close #282 for 0.1.1: every proposed child ran, and both original symptoms are measured and addressed down to items a soft bar does not require. File one post-0.1.1 ticket for item 3, diagnostic first (confidence medium-high). It is the only remaining task that repeats during use rather than once per boot, and the maintainer's real library is 500+ characters. Leave items 1 and 2 unfiled unless a later profile shows a new lever (MC-11320 already ruled on item 1).

## 3. #1619: Home boot design and sizing

**Current state on main.** Every ticket of the staged plan (`Agents/stages/1619/STAGE_HANDOFF.md` table) is closed as completed: T0a #1623, T0b #1624, T1 #1625, T2 #1626, T3 #1627, T4 #1628, T5 #1629, T6 #1630, T7 #1631, T8 #1632, T9 #1633, T10 #1634, T11 #1635. The X1 renderer-exit record (#1720, follow-up #1727) is closed as well (VERIFIED with `gh issue view`, `stateReason` COMPLETED for each). #1619 was a design-and-sizing ticket, so its deliverable is done.

**Remaining.**
1. **MC-9721** said #1287's 1 s bar is restated from measured data after S0 and S1. Both have run and been measured (`Findings-2026-12-08-1619-boot-breakdown.md`, `Findings-2026-12-09-1619-s1-device.md`). The restatement is owed and is a maintainer decision.
   - Current Home data on Note 9 phone 1 (MEASURED, #1734 table): intent to `loadedStore-set` 1.95 s at 485 characters and 2.05 s at 965; `home-first-frame` at page time 1968 and 2164 ms.
   - These are best-case for a fresh synthetic profile on that phone, not a ceiling.
2. **The #1463 pass-2 boot A/B** (comment on #1619; `Findings-2026-12-12-1463-library-scale-bottlenecks.md` item 8).
   - PC numbers: Heavy Bench time to no-spinner 1.20x slower than the pass-1 build at 1x (n=6, noisy). A profiled 4x pair came out equal.
   - Its `unitDigest` share was answered by #1928 (closed, MC-11401: 1.5 ms for a normal edit).
   - No phone figure shows a boot regression. The Note 9 `loadedStore-set` task went down after #1740 (section 2).
   - INFERENCE: not actionable as filed. A bisect would need its own phone A/B first.

**Recommendation.** Close #1619 for 0.1.1 (confidence high). The #1287 bar has three options, which are the maintainer's: close #1287 as superseded by the soft-bar rule; restate it as a soft target from the data above; or keep it parked post-0.1.1. Do not file the boot A/B as a ticket unless a phone A/B shows it.

## Maintainer decisions (2026-12-14, AskUserQuestion; entries in `Agents/mc/sizing1761.md`)

- **MC-11820:** 0.1.1 takes one startup fix, the active-cadence `netScan` (#282 item 3), filed for 0.1.1. This overrides the recommendations above, which were "no code" and "post-0.1.1".
- **MC-11821:** #1287 closes as superseded by the soft-bar rule (answers MC-9721).
- **MC-11822:** the #1761 mark read is an optional row of the next MEASURE device batch; no codec ticket.
- **MC-11823:** the netScan fix gets a new issue (body below); #282 closes.
- **MC-11824:** lane A closes #1761, #1619, #282 and #1287 by hand after this PR merges.

## Proposed issue (paste-ready for lane A; labels `release:0.1.1`, `area:performance`, `area:storage`)

**Title:** store2 idle-net: `netScan` costs 68-81 ms every 2.1 s on a 965-character library while the page is active (#282 follow-up)

**Body:**

Source: `Agents/Findings-2026-12-14-startup-sizing.md` (section 2, item 3) and MC-11820; measured in `Agents/Findings-2026-12-11-1734-cold-start-965.md` (Note 9 phone 1, 965-character synthetic library: 10-12 tasks of 50-100 ms (68-81 ms LoAF-attributed), 2.1 s apart, 750-933 ms in the 6-32 s window; 0-2 stray tasks at 485 characters) and `Agents/Findings-2026-12-11-1761-34s-tasks.md` (profile names `netScan` in those tasks).

Mechanism: `netScanOver` (`src/ts/storage/store2/saveEncoder.ts`) walks every `db.characters` slot on each scan. The cadence is `IDLE_NET_INTERVAL_MS` (2 s, `saveLoop.ts`). Only a visible, clean page with no store activity for `IDLE_NET_QUIET_AFTER_MS` (60 s) moves the scan to `IDLE_NET_QUIET_INTERVAL_MS` (30 s). Store activity means data changes, a reply streaming or a new database object, not UI input. The measured window was the first 32 s after boot; the repeat during data-changing use is inferred from source, not measured.

Stage 1, diagnostic (no code): on a MEASURE APK, Note 9 through a lease, 965 characters, read the net-slot meter's `scanMs` per slot (`savePassMeter.ts`) for about 2 minutes while chatting or editing (store activity, not only taps). This confirms what share of the task is the scan and whether it repeats during data-changing use past the first 60 s.
Stage 2, fix (Tier 2, critical contract: durability timing and dirty-tracking dependencies; designer, grilling, Gate 1, `opus-reviewer`): the smallest of an incremental scan keyed to the character array and the marks, or a lower active scan cadence. The failure scenario to guard: a character added, replaced or un-stubbed without a mark is still noticed and saved before the page can close. Acceptance: the cadence task falls under 50 ms on the 965 fixture (soft, MC-7895), and the existing unheld and stub detection tests plus a new reproducer for an unmarked change all pass.

Perf bars are soft (MC-7895); correctness and durability bind. Note 9 only through a lease; never the Fold 7; synthetic data.

## What would change these recommendations

- A device run showing the 34 s pass or the `netScan` cadence causing a dropped input or a renderer loss would turn it from a soft perf item into a correctness item.
- The maintainer's real library sitting above about 900 characters makes item 3 of #282 more urgent.

## Limits

- No new measurement. Every number is copied from the merged findings named next to it: one or two Note 9 units and one fixture per library size, on builds `7e0535e23`, `340202b1d` and later.
- The claim that `netScan` repeats past the first 60 s while data changes is INFERENCE from source. No run measured beyond 45 s, and none measured with data-changing use.
- Sizes are tiers (MC-2746), not times. No token or wall-clock estimates are given.
