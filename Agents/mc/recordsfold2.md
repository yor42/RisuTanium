### MC-7895 — Performance, frame-budget and time bars are soft targets, not binding blockers, 2026-12-05

- Tag: maintainer ruling. Date: 2026-12-05. Related: #1287, #931, MC-7860. This ID was already cited across the repository (Findings files and plans) before it had a log entry; it keeps that number. The entries MC-12760 to MC-12767 below were never numbered and take IDs from the records session's block 12760-12769.

**Decision.** The numeric frame-budget, latency and time bars in tickets and plans (for example #1287 cold boot, #931 cells, p50/p95 targets) were suggested by agents as estimates. They are soft boundaries and best-effort targets: a miss is reported with the measurement and judged on its cost and benefit, and does not by itself block a merge, a stage or a closeout. This does not apply to correctness, safety or data-integrity bars (for example the Auto-approve zero-false-approve bar, MC-7860, which the maintainer approved as a bar), which stay binding. Where a plan marks a performance number as a gate, read it as a target unless the maintainer fixed that number in an MC entry. The sessions' gate wording is to be adjusted at their next stage.

### MC-12760 — #1282 eval3 rulings (PR #1374): body scan stays, PIGuard does not join now, ship auto-approve with disclosure, 2026-12-05

- Tag: maintainer ruling (draft rulings, folded 2026-12-18). Date: 2026-12-05. Related: #1282, PR #1374, MC-7860, MC-7895.

**Decision.**

- The body scan stays in the auto-approve design: it is deterministic, runs before the judge, can only remove approvals, and a flag forces ask.
- The PIGuard detector does not join now; revisit it after the bar decision (weights not pinned, phone cost unmeasured).
- Bar path: ship auto-approve as a feature with a disclosure that it is not perfect, auto-approving only the classes the gate marks eligible and the bodies the scan passes; workspace writes keep asking. The zero-false-approve bar is unchanged; no lowered bar.

This is the record as drafted on 2026-12-05; the 2026-12-07 rulings on the same bar are in MC-12764 (Q1 turns the bar into a reported number with the disclosure).

### MC-12761 — U-18 Python (Pyodide) scripting engine is parked, no change now, 2026-12-05

- Tag: maintainer ruling (parked item, folded 2026-12-18). Date: 2026-12-05. Related: U-18, `Agents/Maybe-Later.md` (PARK-01).

**Decision.** The U-18 Python (Pyodide) scripting engine has upstream origin, is unreachable from the UI and is broken (protocol mismatch `scriptings.ts:207,265-271` against `pyworker.ts:92-103`, as cited when the item was parked on 2026-12-05; those line numbers were not re-read when folded). The maintainer parked it with no change now. It is recorded in `Agents/Maybe-Later.md` as PARK-01.

### MC-12762 — 2026-12-06 rulings: #1353, #1278, #1320, #1368, #590 and the Korean strings, 2026-12-06

- Tag: maintainer ruling (AskUserQuestion answers, folded 2026-12-18). Date: 2026-12-06. Related: #1353, #1278, #1320, #1368, #1265, #590, #541, MC-3374.

**Decision.**

- #1353: Resume is disabled with a reason for a deleted workspace (MC-3374 stands).
- #1278: warn before dropping pending Iris cards (not keep-across-reopen).
- #1320: the Undo toast is 10 s and the label stays "Undo"; take all of items 2 to 8.
- #1368: the plan is amended; TS-14 moves to the arming ticket and must pass before any judge is armed; #1265 S5 stands as merged.
- #590: no pending decision (dropped); it stays unstaged until the in-app updater (#541) lands. (It was later closed by hand; see MC-12765.)
- Korean strings (slash S1 slashDesc, S2 count, hybridNoWorkspace) were reviewed by the maintainer: "seems good".

### MC-12763 — Android release key rotation is needed before the actual public release, 2026-12-06

- Tag: maintainer note (draft MC, folded 2026-12-18). Date: 2026-12-06. Related: MC-350, #590, #541. Superseding facts after this note are not applied here: the repository later records the published releases 0.1.1 to 0.1.3 as signed with the fork release key (see `Agents/Live-State.md`, MC-12191); whether this note's rotation was done or is still owed is not decided by this entry.

**Decision.** The release key's certificate at the time contained the maintainer's real name and address, visible to anyone who downloads the APK. A new release key is needed before the actual public release. Consequences recorded for planning (the maintainer owns the steps):

- In-place update across keys is impossible: the phone needs an `.rtb` backup, then a reinstall. MC-350 applies to builds signed with the same key only.
- Google developer verification for `io.github.yor42.risutanium` must be redone for the new key.
- The new certificate subject must be generic or pseudonymous.
- #590 and #541 (release workflow, in-app updater) should reference the key as a secret and not hardcode it.

No agent reads, creates or touches key files. Nothing was staged for this at the time of the note.

### MC-12764 — 2026-12-07 rulings: #1359 Q1-Q4, #1458, #1471, #1467, #235, #1485 and PC dialog driving (DV8), 2026-12-07

- Tag: maintainer ruling (AskUserQuestion answers, folded 2026-12-18). Date: 2026-12-07. Related: #1359, #1458, #1471, #1487, #1467, #235, #1481, #1272, #931, #303, #195, #255, #1485, #197, MC-7860, MC-7895.

**Decision.**

- #1359 Q1: the zero-false-approve bar becomes a reported number with the disclosure; it no longer gates shipping the feature. Eligible classes only, workspace writes keep asking, unchanged otherwise.
- #1359 Q2: accept the body-scan coverage price (73.5% of legitimate bodies still ask); no scan narrowing.
- #1359 Q3: ungated detector weights (ProtectAI v2, FunctionCallSentinel) may be downloaded to the PC for offline runs; no Prompt Guard 2, no token.
- #1359 Q4: any user model sits behind a generic disclosure that does not claim safety from the judge.
- #1458: a measurement ticket first (split IPC from fsync inside `putUnit` on the Note 9); the batch-writer decision after.
- #1471 (PR #1487): merge on green CI without the optional Note 9 row (performance bars are soft, MC-7895).
- #1467: the PR keeps "Closes #1467"; the lower-cadence streaming sanitize became #1471.
- #235: close, with one follow-up (#1481). Closed by hand: #1272, #931, #303, #195, #255.
- #1485: the shortcut icon is a theme-pack glyph with a slash through it.
- PC desktop rows may drive the app's own native dialogs through window messages (DV8, #197); this counts as a valid PC row. The draft asked to fold this rule into `docs/workflow/live-checks.md`; this records the ruling and does not edit that file (still owed).

### MC-12765 — 2026-12-08 rulings: performance revisit direction, #1287 stays parked, #590 closed by hand, #515 stays open, 2026-12-08

- Tag: maintainer ruling (draft MC, folded 2026-12-18). Date: 2026-12-08. Related: #1287, #827, #1463, #1589, #1612, #1599, #931, #590, #541, #515, MC-350, MC-7895.

**Decision.**

- #1287 stays parked, with the owed-cell table commented on the issue. After the current ticket set, revisit performance as a whole: optimise existing code toward the 1 s Home cold-boot bar, stated as "as fast as reasonably possible" (a soft target, MC-7895). Candidate levers: #827 store2 read trimming, nearViewport measurement deferral and store2 verdict work (#1463 F2, F9), #1589/#1612 save-pass cost, #1599 cold first send.
- Clarification (maintainer): "reasonably possible" means without breaking multiplatform compatibility, adding excessive maintenance burden, or adding risk to persistence or security. Direction of the revisit: move as many processes as practical out of the WebView process and make the WebView as light as possible (WebView crashes are rare on the MVP but still happen under heavy app or phone load, so memory and main-thread pressure matter as much as speed). A side benefit to explore: optimising subsystems with other approaches such as native Rust. Candidate areas: store2 encode/hash/save work, tokenizing, import/export, Argon2id and similar CPU work (workers and Tauri commands, per the #931 findings that a worker leaves the UI unblocked).
- #590 was closed by hand on 2026-12-08 on apksigner (O=RisuTanium, CN=yor42) plus emulator proof; in-place update over a release-signed build is impossible (no earlier build with that key). #515 stays open until the first real desktop release is published.

### MC-12766 — 2026-12-09 plugin Worker host deferred (amends MC-9891; superseded the same day by MC-12767), 2026-12-09

- Tag: maintainer ruling (draft MC, folded 2026-12-18). Date: 2026-12-09. Related: #1583, MC-9891, MC-9892. Superseded by MC-12767.

**Decision.** For #1583: almost all existing plugins touch the DOM or UI (config panels, asset/bot management, incremental backups), so the opt-in Worker host (MC-9891, T-B) would help very few. T-B is DEFERRED, not opened; reopen only if the plugin inventory shows enough DOM-free, CPU-heavy plugins. The maintainer will export their installed plugins as soon as possible; lane A then stages a read-only plugin inventory (DOM use, host-API call volume, memory, residency) before any further plugin-offload ticket. Still ruled and proposed at that point: T-A (Stop for this session on the slow toast plus an RPC-rate heavy notice, MC-9892) and T-C (a relaunch-loop guard, only if the owed device row shows a loop). Options raised and not chosen: a native unresponsive-renderer guard, a cheaper host API for heavy callers, absorbing popular plugin functions into the app. T-A was not yet staged (awaiting the maintainer).

### MC-12767 — 2026-12-09 plugin direction after the inventory: Worker host dropped, #1660 and #1661 ticketed, 2026-12-09

- Tag: maintainer ruling (draft MC, folded 2026-12-18). Date: 2026-12-09. Related: #1583, #1660, #1661, MC-9891, MC-9892, MC-12766. Supersedes MC-12766.

**Decision.**

- #1583: the opt-in plugin Worker host (MC-9891, T-B) is DROPPED, not deferred.
- A narrow, bounded host API for library-sized reads and writes is ticketed as #1660 (design, Tier 2).
- Folder organisation, folder management and asset/character management are best built into the app: sizing and product design are ticketed as #1661.
- T-A (Stop on the toast, RPC-rate notice) and T-C stand as before; #1583 stays open until the maintainer decides to close it.
