### MC-7895 — Performance, frame-budget and time bars are soft targets, not binding blockers, 2026-12-05

Maintainer ruling: the numeric frame-budget, latency and time bars in tickets and plans (for example #1287 cold boot, #931 cells, p50/p95 targets) were suggested by agents as estimates. They are soft boundaries and best-effort targets: a miss is reported with the measurement and judged on its cost and benefit, and does not by itself block a merge, a stage or a closeout. This does not apply to correctness, safety or data-integrity bars (for example the Auto-approve zero-false-approve bar, MC-7860, which the maintainer approved as a bar), which stay binding. Where a plan marks a performance number as a gate, read it as a target unless the maintainer fixed that number in an MC entry. To fold into Maintainer-Context and the Decision-Index with the Live-State refresh; sessions' gate wording to be adjusted at their next stage.

## Draft rulings 2026-12-05 (#1282 eval3, PR #1374; lane A to fold with MC numbers)
- Body scan stays in the auto-approve design (deterministic, runs before the judge, can only remove approvals; flag forces ask).
- PIGuard detector does not join now; revisit after the bar decision (weights not pinned, phone cost unmeasured).
- Bar path: ship auto-approve as a feature with disclosure that it is not perfect, auto-approving only classes the gate marks eligible and bodies the scan passes; workspace writes keep asking. Zero-false-approve bar unchanged; no lowered bar.

## Parked 2026-12-05 (fold into Maybe-Later.md with the Live-State refresh)
- U-18 Python (Pyodide) scripting engine: upstream origin; unreachable from the UI and broken (protocol mismatch scriptings.ts:207,265-271 vs pyworker.ts:92-103). Maintainer: park, no change now.

## 2026-12-06 maintainer rulings (AskUserQuestion), to fold with the Live-State refresh
- #1353: Resume disabled with a reason for a deleted workspace (MC-3374 stands).
- #1278: warn before dropping pending Iris cards (not keep-across-reopen).
- #1320: Undo toast 10 s, label stays "Undo"; take all of items 2-8.
- #1368: plan amended, TS-14 moves to the arming ticket and must pass before any judge is armed; #1265 S5 stands as merged.
- #590: no pending decision (dropped); stays unstaged until the in-app updater (#541) lands.
- Korean strings (slash S1 slashDesc, S2 count, hybridNoWorkspace) reviewed, "seems good".

## 2026-12-06 maintainer note: Android release key rotation (draft MC, fold with the Live-State refresh)
The current release key's certificate contains the maintainer's real name and address, visible to anyone who downloads the APK. A new release key is needed before the actual public release. Consequences to plan (maintainer owns the steps): in-place update across keys is impossible (the phone needs an .rtb backup, then reinstall; MC-350 applies to builds signed with the same key only); Google developer verification for io.github.yor42.risutanium must be redone for the new key; the new certificate subject must be generic or pseudonymous; #590/#541 (release workflow, in-app updater) should reference the key as a secret and not hardcode it. No agent reads, creates or touches key files. Nothing is staged for this yet.

## 2026-12-07 maintainer rulings (AskUserQuestion), draft MC entries to fold with the Live-State refresh
- #1359 Q1: the zero-false-approve bar becomes a reported number with the disclosure (it no longer gates shipping the feature); eligible classes only, workspace writes keep asking, unchanged otherwise.
- #1359 Q2: accept the body-scan coverage price (73.5% of legitimate bodies still ask); no scan narrowing.
- #1359 Q3: ungated detector weights (ProtectAI v2, FunctionCallSentinel) may be downloaded to the PC for offline runs; no Prompt Guard 2, no token.
- #1359 Q4: any user model behind a generic disclosure that does not claim safety from the judge.
- #1458: measurement ticket first (split IPC from fsync inside putUnit on the Note 9); batch-writer decision after.
- #1471 (PR #1487): merge on green CI without the optional Note 9 row (perf bars soft, MC-7895).
- #1467: the PR keeps "Closes #1467"; the lower-cadence streaming sanitize became #1471.
- #235: close, one follow-up (#1481). Closed by hand: #1272, #931, #303, #195, #255.
- #1485: shortcut icon is a theme-pack glyph with a slash through it.
- 2026-12-07 ruling: PC desktop rows may drive the app's own native dialogs through window messages (DV8, #197); counts as a valid PC row. Fold into live-checks.md.

## 2026-12-08 maintainer ruling: performance revisit (draft MC, fold with the Live-State refresh)
- #1287 stays parked, with the owed-cell table commented on the issue. After the current ticket set, revisit performance as a whole: optimise existing code toward the 1 s Home cold-boot bar, stated as "as fast as reasonably possible" (soft target, MC-7895). Candidate levers: #827 store2 read trimming, nearViewport measurement deferral and store2 verdict work (#1463 F2, F9), #1589/#1612 save-pass cost, #1599 cold first send.
- #590 closed by hand 2026-12-08 on apksigner (O=RisuTanium, CN=yor42) plus emulator proof; in-place update over a release-signed build is impossible (no earlier build with that key). #515 stays open until the first real desktop release is published.
- Clarification 2026-12-08 (maintainer): "reasonably possible" means without breaking multiplatform compatibility, adding excessive maintenance burden, or adding risk to persistence or security. Direction of the performance revisit: move as many processes as practical out of the WebView process and make the WebView as light as possible (WebView crashes are rare on the MVP but still happen under heavy app or phone load, so memory and main-thread pressure matter as much as speed). Side benefit to explore: optimising subsystems with other approaches such as native Rust. Candidate areas: store2 encode/hash/save work, tokenizing, import/export, Argon2id and similar CPU work (workers and Tauri commands, per the #931 findings that a worker leaves the UI unblocked).

## 2026-12-09 maintainer ruling: plugin Worker host deferred (draft MC, amends MC-9891; fold with the Live-State refresh)
- #1583: almost all existing plugins touch the DOM or UI (config panels, asset/bot management, incremental backups), so the opt-in Worker host (MC-9891, T-B) would help very few. T-B is DEFERRED, not opened. Reopen only if the plugin inventory shows enough DOM-free, CPU-heavy plugins.
- The maintainer will export their installed plugins as soon as possible; lane A then stages a read-only plugin inventory (DOM use, host-API call volume, memory, residency) before any further plugin-offload ticket.
- Still ruled and proposed: T-A (Stop for this session on the slow toast plus RPC-rate heavy notice, MC-9892) and T-C (relaunch-loop guard, only if the owed device row shows a loop). Options raised and not chosen yet: native unresponsive-renderer guard, cheaper host API for heavy callers, absorbing popular plugin functions into the app. T-A not yet staged (awaiting the maintainer).

## 2026-12-09 maintainer ruling: plugin direction after the inventory (draft MC, supersedes the deferral draft above)
- #1583: the opt-in plugin Worker host (MC-9891, T-B) is DROPPED, not deferred.
- Narrow, bounded host API for library-sized reads and writes is ticketed as #1660 (design, Tier 2).
- Folder organisation, folder management and asset/character management are best built into the app: sizing and product design ticketed as #1661.
- T-A (Stop on the toast, RPC-rate notice) and T-C stand as before; #1583 stays open until the maintainer decides to close it.
