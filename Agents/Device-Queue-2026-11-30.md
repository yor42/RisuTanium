# Device queue, 2026-11-30

> **Finished (2026-12-25):** all 18 issues in the candidate table are closed (#950 as not planned); history only.

Plan only (docs). Nothing here ran on a device. Maintainer request of 2026-11-30: queue the issues that wait on a device check on the next device runs so they can close. Basis: `origin/main` at `28f903d4b` (after PR #1038), issues and PRs read with `gh --repo yor42/RisuTanium`, prior device results in `Agents/Findings-2026-11-2*-*.md`, `Agents/mc/*.md` and the lane A handoff `Agents/Handoffs/laneA-2026-11-29.md`. Per-issue lookups came from four read-only investigators (reports under `%TEMP%\risu-devqueue\`, A.md, B.md, C-result.md, D.md); the consequential claims (merged or not, what the issue's acceptance says) were re-checked by an independent doc-verifier (44 of about 50 sub-claims confirmed; report `%TEMP%isu-devqueueV-result.md`; the corrections it required are applied). Closing-observation cells for #166, #194, #197 (DV rows), #255 (D2 to D4, C2) and #281 come from PR bodies, plans and the roadmap, not from the issue text (inference where the table says ASK); "not implemented" for #148 and "runs 12 and 13 done" for Slice 0 were not independently traced. Rules for every run: Note 9 only (Fold 7 never, Tab S9 only on request), synthetic data, Wi-Fi off, one phone and one lease and one device-runner subagent per run, picker taps by adb touch allowed on Note 9 rows (MC-5572, which amends MC-5414's CDP-first rule; both live only in the lane A handoff until folded), no probes of RisuAI or Realm services. Phone 2 (`2ac80128013f7ece`) is clean; phone 1 (`29f3cde9193f7ece`) needs a reset first. Briefs: `Agents/device-briefs/dq-r*.md` (each carries the rules in full; placeholders `<serial>`, `<ports>`, `<run>`, `<request>`, `<token>`, `<apk>`, `<result>` are filled by the device session).

## 1. Corrections to what the issue texts and the handoff say

| Claim in the issue or handoff | Source says |
|---|---|
| #197 "the next large-file part is in review" | Merged: CHORE-373 as PR #142 (merge `02827a3e8`), CHORE-375 D2 as PR #119 (`5034e05ff`). No open PR holds it. Only device rows are owed (DV-R, DV-A from PR #142). |
| #255 "the native shrinker is planned and being built" | Merged (PR #119). Owed: D2 time, D3 memory, D4 background, C2 CharX round trip. D1 passed (1.499 s per 400 MP scan, phone 2). |
| #221 "3000-row open time is unmeasured"; handoff "#221 3000-row open time owed" | Measured 2026-11-28, phone 1, n=12, median about 132.8 ms, all under 200 ms (`Agents/Findings-2026-11-28-device-rows-note9.md` line 35). Open: image-bearing thumbnail fill-in (no fixture) and the "0 rows until first swipe" anomaly (6 of 6 fresh-import opens). |
| #591, #598, #616 listed as owed older rows | Ran 2026-11-28 (same findings file). Only #616 leg C (8 s stream) was inconclusive and the keep-alive notification during a live reply was not captured. |
| #148 "run the save-cost check on a low-end phone" | That check ran as #150 (closed) on the Note 9 on 2026-11-28. #148's feature is not implemented on main; nothing device-side is left. |
| #885 "1 s budget on the Note 9" | MC-4761: the 1 s gates on the PC only; MC-4762: PC about 32 ms. The Note 9 number is information. The issue text's "about 18 MiB" disagrees with 4,802 x 1536 x 4 B = about 28 MiB. |
| #969 row waits on an open PR | PR #1038 merged `28f903d4b` (2026-11-30). Row runnable. |
| #282 and #195 wait for CHORE-846 and the legacy boot removal | Both merged (PR #85 `a58b9a9ec`; PRs #84 to #129, 2026-11-18/19). The re-measure is owed (MC-3618 queued it for lane B; no result found). |

## 2. Candidates

"Merged" cites the PR or commit. "Closing observation" is what the device (or PC) must record; only the maintainer or lane A judges. Readiness: READY (can run now), ASK (a maintainer answer in section 5 is needed first), NO ROW (nothing to run), PC (PC row settles it).

| Issue | Title | Code merged | Closing observation | Build | Fixture | Hands | Duration | Readiness | Run |
|---|---|---|---|---|---|---|---|---|---|
| #998 / PR #1027 | Home list view "+" look | PR #1027 `08057faad` (#998 closed) | "+" covers no row badge or tappable element; rows scroll clear of the FAB (rects and overlap px at top, mid, end) | NORMAL main | `home500.bin` (26.7 MB) | none | 20 min | READY | R1 |
| #591 leftover | Light theme "+" without a glyph | PR #805 `1eee192ef` (closed) | computed colours and screenshot of the "+" in Light, Dark, Default | NORMAL main | `home500.bin` | none | 10 min | READY (observation only) | R1 |
| #221 | Asset list thumbnails near the viewport | PR #807 `928173aef`, windowing PR #896 `62d9d86d5` | 3000-row open at or under 200 ms (re-read on current main, n=12); isolate the 0-rows-until-swipe anomaly. Thumbnail fill-in needs an image-bearing fixture that does not exist | NORMAL main | `c221.bin` (65,625 B, 3000 non-image assets) | none | 40 min | READY for the re-read; thumbnail row ASK (fixture) | R1 |
| #281 | CHORE-147: crash on exit with Back | pre-existing platform teardown; no fix PR | logcat of 3 Back-Back quits: FORTIFY or SIGABRT lines, any crash dialog, data intact after relaunch | NORMAL main | `mock.bin` (189 KB) | none | 30 min | READY; ASK whether "no dialog, no data loss" closes it | R1 |
| #969 / PR #1038 | HypaV3 modal hover and press look, Scratch White | PR #1038 `28f903d4b` | `(hover: hover)` value, held-touch screenshots and computed colours | NORMAL main | k4-seed.bin + in-page chat with HypaV3 summaries | none | 15 min | READY | R2 |
| K3 / PR #1004 | Scratch White font and grain texture | `d84bc5963` | font load and render (Latin, Hangul); janky % and PSS with and without the pack, ABABAB | NORMAL main | k4-seed.bin + in-page 200-message chat | none | 50 min | READY | R2 |
| K5 / PR #1006 | Aqua Halo and Elemental Ivory | `0b04c6fb7` | fonts, ornament scroll cost, reduced motion, turn-off recovery | NORMAL main (the old brief's "debug APK from the K5 head" is stale) | same | none | 60 min | READY | R2 |
| K2 / PR #997 | Banana Cocoa D1 font, D2 reduced effects, selected-state revisit | `c564a0ba1` | `pack-gowun` loaded from `blob:`, U+B620 fallback, animation counts under scale 0, selected-state values | NORMAL main; archive pin is `d3e1b0b7...8b86`, not the brief's older 175,437 B pin | in-app "Mina (test)" | none | 40 min | READY | R2 |
| K4 #1013 | Terran Eclipse active-tab and current-item markers | PR #1013 `07dab5bcb` | screenshots and computed values only (main K4 rows passed 2026-11-29) | NORMAL main | k4-seed.bin | none | 10 min | READY (optional, folded into R2) | R2 |
| #992 / PR #1007 | Emotion decision method on Android | `e4cbfc8fa` (#992 closed) | per failure kind: request count, abort time, notice count, image unchanged, console.warn count; offline, timeout/Stop, background, keyless | NORMAL main | in-page synthetic character; CDP fetch interception | none | 50 min | READY; ASK what the "key-notice change" is (not located in the PR text) | R3 |
| #255 | CHORE-375: export and avatar read whole | PR #119 `5034e05ff` and earlier stages | D2 thumbnail time for a 100 MiB avatar vs a stated budget (number not in the issue), D3 PSS peak, D4 behaviour hidden, C2 export/re-import byte compare | NORMAL release main | avatar about 100 MiB (and 60 MiB control) made by a one-off script | none | 90 min | ASK (D2 budget; which rows still needed) | R4 |
| #197 | CHORE-219: large files and chunked video | PR #142 `02827a3e8`, PR #119 | DV-A attach of about 1 GiB: chip text progression, plays and seeks; DV-R restore of a `.bin` and a `.rtb` with a 900 MiB inlay: success, no renderer crash, playback | NORMAL release main | playable MP4 of 1 GiB and 900 MiB (box padding), two exports | none | 2 h | ASK (what closes #197; playable-fixture approach) | R4 |
| #166 | CHORE-838: `.bin` import over 30 min | streamed import PR #43 `f42a7b7c9`, PR #116 | phase table (`read`, `tabs`, `files`, `load`) and wall time of the final step on the largest profile available | MEASUREMENT build (`-Measure`) | `m2-mix18k.bin` (1269.9 MB) if still on disk | none | 60 min | ASK (the issue has no size, build or phone; the 30 min claim is unrecorded) | R5 |
| #282 | CHORE-161: startup timers stall | prerequisites merged (PRs #85, #84 to #129) | max timer gap, long tasks, first interactive across 5 cold starts vs the October baseline (5.9 s gap, 12.2 s interactive) | MEASUREMENT build | `m2-mix18k.bin` (170.8 MiB decoded, the tier B/C class) | none | 90 min | ASK (no pass number; did lane B already run MC-3618?) | R5 |
| #195 | CHORE-354: Back over 1 s on a large profile | prerequisites merged | Back-to-quit latency, page reply latency, `visibilitychange` on the large profile vs the small control (1.018 s vs 16 to 30 ms before) | MEASUREMENT build (CDP profile) | `m2-mix18k.bin` + `mock.bin` | none | 40 min | ASK (pass bar; same MC-3618 question) | R5 |
| #885 | ChroMemory vector load 1.6 s on the Note 9 | PR #843, prefetch PR #939; measure unconditional | five idle cold loads and three racing a send, on one build (reconciles 1.6 s with 6 to 10 s). The per-stage split needs about 15 unmerged lines | NORMAL main | 5,000-message chat built by the E5 scripts + stub | none | 45 min | ASK (close as report-only per MC-4761/4762, or order the trace?) | R7 |
| #688 | ChroMemory S3 hybrid retrieval | PR #815 `494728bc7`, #843, #939 | 20 hybrid sends: index/rank/pack ms, `DenseStatus.queryMs` if exposed, PSS; background pause re-read | NORMAL main | same as #885 | none | 45 min | ASK (closed by #815 plus PC benchmarks, phone rows informational?) | R7 |
| #372 | TalkBack focus after the import picker | no fix merged | Stage 0 diagnostic: 5 repetitions of window, DOM and a11y focus after the picker returns; park if no miss | NORMAL release main | `mock.bin`, Korean UI | none (tbdriver, adb touch) | 60 min | READY | R6 |
| #950 | Plugin file exports on Android | no fix PR | where a blob anchor download from a plugin iframe lands (path, size, exact-name check) | NORMAL release main | synthetic stand-in plugin (never AssetGod, MC-027) | none | 40 min | ASK (does it still apply after V2.1 plugin retirement, MC-349?) | R6 |
| #194 | CHORE-212: Firefox on Android full backup fails | not code-gated (StreamSaver path unchanged) | debugger-off run on phone 2 Firefox, fork vs upstream control, answer within 1 s, file size equals export | no APK: web build of main + Node server over adb reverse | `synth-bin-gen.mjs --scale small` (about 137 MB class) | none (adb touch on a browser prompt: confirm) | 1.5 h | ASK (still wanted? the hosted build is private LAN/VPN) | not queued |
| #148 | CHORE-574: preset undo and restore points | NOT implemented | none (the save-cost gate ran as #150) | n/a | n/a | n/a | n/a | NO ROW | none |
| #237 | Home Realm card clipped at the right edge on a tablet | layout changed after the 2026-11-20 PC repro | `rect.right <= innerWidth` and `scrollWidth <= innerWidth` at 1280x800, 200% root, sidebar open | `pnpm dev` on main | synthetic profile, Realm card in offline placeholder state | none | 30 min | PC | PC row |

Dropped from the queue (read from source, nothing owed): #591 main row, #598, #616 legs A and B, #221 timing, Rust Slice 0 (#1011, runs 12 and 13 done), #1033 (spike rows done in PR #1044; no stage A PR yet), Studio real-finger repeat of R1 and R3 (#942/#1023; only if the maintainer asks), #1033/#1045. Open issues that mention a Note 9 but carry neither label (not queued, listed so they are not lost): #349 (tracker, last comment 2026-11-27), #508 (cold-boot half unmet), #931 (async measurement run), #303, #301, #363 (N9-D2 not measured), #816 (S3b N1 to N7 partial), #751.

## 3. Proposed order: device runs

One run = one pinned APK + one fixture set + one device-runner subagent + one lease. APK-N is built once from `origin/main` and reused by R1 to R4, R6, R7 (hash recorded; no second build slot use). APK-M (the `-Measure` build) is separate. Phone 2 first (clean); phone 1 only after its reset. Quick, high-count wins first.

| Order | Run | Rows | Issues touched | Build | Fixtures | Wall time | Readiness |
|---|---|---|---|---|---|---|---|
| 1 | DQ-R1 looks and re-reads (`dq-r1-looks.md`) | 5 (A #998, B #591, C #221 x12 opens, D #281 x3, end) | #998, #591, #221, #281 | APK-N | `home500.bin`, `c221.bin`, `mock.bin` | 1.5 to 2 h | READY now |
| 2 | DQ-R2 theme packs (`dq-r2-theme-packs.md`) | 10 (control, K3 font, K3 scroll, #969, K5, reduced motion, K2 D1, K2 selected, K4 #1013, off recovery) | #969, K3, K5, K2, K4 | APK-N | `k4-seed.bin`, 200-message chat in-page, packs | 2.5 to 3 h | READY now |
| 3 | DQ-R3 emotion decision (`dq-r3-emotion-992.md`) | 6 (success control, offline, timeout/Stop, background, keyless, end) | #992 | APK-N | in-page profile, CDP interception | 45 to 60 min | READY after the key-notice reading |
| 4 | DQ-R6 Android system (`dq-r6-android-system.md`) | 5 (#372 five repetitions, #950 install, export, landing check, end) | #372, #950 | APK-N release | `mock.bin`, stand-in plugin | 2 h | #372 READY; #950 ASK |
| 5 | DQ-R7 ChroMemory (`dq-r7-chromemory.md`) | 6 (seed, load idle x5, load racing x3, 20 hybrid sends, background, end) | #885, #688 | APK-N | E5 scripts + stub | 1 to 1.5 h | ASK |
| 6 | DQ-R5 boot and import measurement (`dq-r5-boot-measure.md`) | 4 (import phases, 5 cold boots, Back x6, end) | #166, #282, #195 | APK-M | `m2-mix18k.bin`, `mock.bin` | 3 to 4 h | ASK |
| 7 | DQ-R4 large files (`dq-r4-large-files.md`) | 7 (D2 time, D3 PSS, D4 background, C2, DV-A, DV-R .bin and .rtb, end) | #255, #197 | APK-N release | 100 MiB avatar, 1 GiB and 900 MiB MP4 | 3 to 4 h | ASK |

Why this order: R1 and R2 are the largest count of rows for the least wall time and need no answer; R3 is a short READY run; R6 to R7 are mid-size and wait on one answer each; R5 and R4 are the long runs (two fixtures about 1 GiB each, up to 60 min per import) and wait on pass numbers. Sum of the proposed wall time is about 14 to 19 h of phone time over seven runs; with the two phones in parallel (separate leases) R1 and R2 can run side by side once phone 1 is reset.

## 4. Rows better done on PC

- #237 Realm card clip (and the Trash tab 200% root break the maintainer folded in, MC around 34534): PC at 1280x800, 200% root font (html style), sidebar open, plus a tablet-portrait width (about 924 CSS px if the Tab S9 Ultra is the target; unmeasured). The maintainer already ruled a Tab S9 capture optional (UIL-P5). Residual only a device closes: Android system font scale versus the emulated html root.
- #998: the geometry already has a PC screenshot pair at 360 and 1280 (`%TEMP%\998-shots`); R1-A only adds the Note 9 look.
- #969: contrast is test covered; PC CDP can force `:hover` and read colours. R2-D adds only the touch state.
- #885 (PC half already done: 32 ms, PR #897), #688 (recall benchmarks PR #987, PC candidates PR #1005), K4 #1013 (static sheet probe done), K2/K3/K5 font loads and computed styles (PC settles; only GPU/jank and WebView fallback need the phone), #197 DV-D (Windows desktop, belongs to PC), #194 logic (not at all: Android Firefox specific).

## 5. Maintainer questions (for lane A to ask; none asked in chat)

1. #885: close as report-only (MC-4761, MC-4762: 1 s gates on the PC; PC 32 ms) or order a Note 9 per-stage trace (needs about 15 lines of measurement code on main plus a measurement build)? The issue's "about 18 MiB" looks wrong for dimension 1536 (about 28 MiB).
2. #688: closed by PR #815 plus the PC benchmarks, with the phone rows (R7-D) only informational? It was skipped by order twice.
3. #221: does the 2026-11-28 measurement (median about 132.8 ms, all under 200 ms) plus R1-C close it? Is an image-bearing fixture row wanted (no generator exists), and does the "0 rows until first swipe" anomaly block closing or become a new ticket?
4. #148: does the #150 save-cost data satisfy its gate so lane A can start the plan? (No device row.)
5. #166: what size and phone count as "the import" and what time is acceptable? The issue records no size, build or phone for the 30 minute claim; R5 measures the largest profile on disk (1.27 GB, which imported in about 9.7 min on this phone class).
6. #282 and #195: what pass numbers, or is "record a number" enough? Did lane B already run the MC-3618 re-measure (no result file found)? #195: which "large" profile is the bar (`m2-mix18k`, 1.27 GB, or smaller)?
7. #281: is a post-exit native abort with no visible effect a defect to fix, or is "no dialog and no data loss" the close condition?
8. #255 and #197: which of D2, D3, D4 and C2 (and DV-A, DV-R) must pass before closing; the D2 time budget number (plan `%TEMP%\risu-b715\c375d\`); may a padded MP4 stand in for a playable 1 GiB video?
9. #194: still wanted given the fork's Android app is a Tauri APK and the hosted build is private LAN/VPN (MC-2063 left an open question)? If yes, the run is a web build plus Node server on phone 2 Firefox and needs guard forms the template lacks.
10. #950: still applicable after V2.1 plugin execution was retired (MC-349), or does the sandboxed-plugin API it targets still run?
11. #237: now a fix ticket for both defects (Realm card clip and Trash tab 200%)? Then it is sizing, not a device check; which viewport and font set is the target?
12. #992: what is "the unreviewed key-notice behaviour change from #1007" (the PR text does not show it)? Lane A or the device session should read the diff before R3.
13. Which unlabelled Note 9 items (#508, #931, #303, #301, #363, #816, #751, #349 tracker rows) join the queue?
14. Phone 1 reset: lane A or the device session performs it before a second parallel run.

## 6. Issues that could close from PC or record evidence alone

If the maintainer rules so (each is a closure ruling, not new evidence): #885 (report-only per MC-4761/4762), #688 (PR #815 plus the PC benchmarks), #148 (accept #150 data, then the plan is the next work, not a device check), #221 (the 2026-11-28 median and 12 of 12 opens under 200 ms, if the thumbnail row and the anomaly are dispositioned), #194 (decline or park), and #237 after a PC row. These need a device only for information. #166, #195, #197, #255, #281, #282 each owe a device observation by their own text and cannot close on PC evidence.

## 7. Records

MC block 5620 to 5629 is reserved in `Agents/mc/device-queue.md`; no ruling was given in this session. Resume card `%TEMP%\risu-b715\handoffs\sessions\device-queue-plan.md`.
