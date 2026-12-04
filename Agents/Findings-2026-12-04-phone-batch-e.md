# Findings: phone batch E, owed Note 9 rows of #1234 (S12 + 411 px label), #1267 (S3a-D1) and #1266 (S1-D1), NORMAL release builds

Date 2026-12-04. Docs only; Refs #1234, Refs #1267, Refs #1266, no closing keyword, no application code changed. Session phone-batch-e; two Sonnet runner dispatches (pbe-d1s, pbe-d2s, role `sonnet-coder`, MC-7491), one at a time on phone 2. Runners recorded observations; every judgement is the orchestrator's; lane A decides acceptance.
Raw files stay in `%TEMP%\risu-b715\pbe\` (not committed): `pbe-d1-result.md`, `pbe-d2-result.md`, briefs `common.txt`, `d1.txt`, `d2.txt`, guard log `run\adb-commands.log`, census in `run\`, per-run JSON, CPU profile and per-frame data in `pbe-d2\`, screenshots in `shots\`. Scale: PASS, FAIL, PARTIAL, NOT RUN.

## 1. Build, device, lease

| Item | Value |
|---|---|
| Sources | BASE `c02f5c74e` (first parent of the #1315 merge) and MAIN `f8c5e39b2` (origin/main), detached scratch worktrees under `%TEMP%\risu-b715\pbe`, `node_modules` junction, gitignored generated Android files copied in; `dirty: false` in both build results |
| Builds | `build-apk.ps1 -Kind release` (NORMAL, no `-Measure`), verdict pass; signed with the persistent TEST key (zipalign + apksigner, verify exit 0), never the release key |
| sha256 | BASE unsigned `952825C8...43ECF`, signed `F0B551D3DDE671F4BC8580F1F4A46362CDCE5F3970179F96E2E79CA7785391B9`; MAIN unsigned `9DBD6A0E...BE82F`, signed `D642F72CCBD36DBCC982EFF5A7D11109871C034D8C9D15A9DA4E4266D674AD5C`; the device `base.apk` hash read back equal to MAIN's signed hash (`match=yes`) |
| Leases | `pbe-build` (android-build, heavy-job slot A; released after signing) then `pbe-phone` (note9, phone 2 SM-N960N `2ac80128013f7ece`, ports 6310-6329, own 6311/6312). Helper `start` ok (no reset owed), `end` released clean, census equal |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at start, in each dispatch and at the end; `reverse --list` and `forward --list` empty at the end |
| Thermal | battery 30.2-30.6 C throughout |
| Dispatch note | the first d1 registration used role `device-runner`, whose policy route is Haiku; it was finished `failed` unused and re-registered as `sonnet-coder` (Sonnet) per MC-7491 |

## 2. #1267 S3a-D1: update in place BASE to MAIN (pbe-d1s)

Route: `pm clear`, `install -r` BASE (Success, no signer mismatch), first-run wizard skipped, synthetic state built through the app's own controls, `am force-stop`, `install -r` MAIN over it (Success; no pm clear, no uninstall), relaunch.

| Item | BEFORE (BASE) | AFTER (MAIN) |
|---|---|---|
| Home | Characters (1), "Synthetic Char One" | identical, no first-run wizard, no dialog or error toast |
| Workspaces | "Alpha synthetic", "Beta synthetic", each 0 of 500 files, 0 B of 25.0 MiB; all together 0 B of 100.0 MiB | identical |
| Task preset | "Synthetic preset P1": instructions "Synthetic instructions: answer briefly.", global temperature off, temperature 0.7, global max on | identical |
| Setting | "Remove following messages when a message is removed" true | identical |

- Judgement: **PARTIAL**. Two named workspaces, a task preset with its config values, the character and an ordinary setting all survived the in-place update intact. The row says workspaces "holding data": the workspaces held **no files**, because adding files calls the native picker (NOT RUN, `adb input` to the picker is denied). A workspace with file content and the Skill library (the S3a record type; no UI route located, not attempted) were therefore **not exercised on the device**. Owed: a workspace with files (maintainer-tapped picker or a `.zip` import route) updated in place, and a skill library if a route exists.

## 3. #1266 S1-D1: backup chooser Everything hint (pbe-d1s)

- Route: Settings > Backup & Files in the legacy layout has no chooser; the chooser (`BackupChooserSheet`) is behind "New Settings screen (preview)". The runner turned it on, opened "Make a backup", looked only (Cancel, nothing started or exported), and turned the switch back off (read back false).
- Default selection: `.rtb` recommended, Encrypt unchecked, scope Everything. Hint element `settings-data-chooser-scope-note`, exact text: "A full backup includes your saved Utility conversations, including any file text quoted in them."
- 411 px: box 377.9 x 79.2 px, 3 lines (line height 26.4), `scrollWidth` 378 = `clientWidth` 378, not clipped, dialog needs no scroll. 360 px (held CDP override, cleared and read back): 326.5 x 79.2, 3 lines, `scrollWidth` = `clientWidth`, not clipped, Cancel and Start visible (CDP capture; a first short-session override did not persist and is recorded as a failed attempt).
- Judgement: **PASS** for the row's own clause (wraps, no clipping at phone width).

## 4. #1234 S12: Expand all on the 112-item template, NORMAL build MAIN (pbe-d2s): FAIL

Fixture: preset `P-E1234`, exactly 112 prompt cards (13 default plus 99 plain items added over CDP DOM), all collapsed at the start of each run. Expanded: 107 textareas (5 items have none), 107 overlays. Taps: raw `adb input tap` on the located button (vertical offset 63 px). Sampler: rAF timestamps, `longtask` observer, 100 ms mount poll (textareas and `studio-lt-overlay` inside the list).

| Run | Largest gap (offset vs tap) | Second gap | Gaps over 50 ms | First longtask | Tap to last body | Tap to last overlay |
|---|---|---|---|---|---|---|
| 1 | 189.5 ms (4.3) | 85.0 ms (3870.7) | 19 | 185 ms at 6.2 | 3714.9 ms | 5971.7 ms |
| 2 | 307.8 ms (3532.9, mid-stage, 300 ms longtask) | 188.0 ms (-8.7, the first task) | 12 | 174 ms at 4.7 | 3835.6 ms | 6110.9 ms |
| 3 | 216.5 ms (-5.9) | 81.1 ms (3090.0) | 6 | 206 ms at 4.0 | 3209.0 ms | 5307.2 ms |

- Bar (MC-7120 as amended by A4): largest gap at most 120 ms and no second gap over 100 ms. **All three runs miss the largest-gap clause** (189.5-307.8 ms); the second-gap clause is met in runs 1 and 3 (85.0, 81.1) and **missed in run 2** (188.0 ms, which is the first-task gap, the largest in run 2 being a mid-stage 307.8 ms gap). Before value (batch C, MEASUREMENT build, #1285 only): 160.6-249.4 ms largest, second 130-148 ms. After this fix on a NORMAL build: largest 189.5-307.8 ms (not better), second 81.1-188.0 ms (two of three runs inside the bar). Build flavours differ (batch C was a MEASUREMENT build), so the comparison is indicative.
- The first task still costs a 174-206 ms longtask at the tap (the synchronous path with SYNC_BODIES = 1 plus the 112-card open flush, the plan's unmeasured X). Run 2's 300 ms and 110 ms longtasks at 3.5 s and 4.5 s were not seen in runs 1 and 3 (single phone, no cause identified).
- Collapse all (record only, MC-7122): largest gaps 184.1 / 216.5 / 209.1 ms (run-3 value 209.1, second 56.3).
- Per-body cost evidence (one profiled run, profiler on; largest gap 138.4, second 136.0 ms, so the profiler perturbs it): every staged frame mounted exactly one textarea (one `flushSync` body per frame, the 6 ms budget never batches a second); 3432 ms of body staging for 107 bodies is about 32 ms per body including the frame wait (batch C, before: about 39.7 ms); the colour phase ran 3630-5870 ms, one overlay per frame, about 21 ms per overlay, frames mostly 16-20 ms. Self time top: `(idle)` 43.3%, `(program)` 34.9%, `a` in `nearViewport` 424 ms (5.3%), `layoutDrop` 267 ms (3.3%), `querySelectorAll` 228 ms (includes the page-injected recorders), GC 1.5%. Files `expand-profile.cpuprofile(.top.json, .groups.json)`, `pf-read.json` in `%TEMP%`.
- Time to last body 3.2-3.8 s and to last colour 5.3-6.1 s (plan inference: about 4 s plus about 2 s).
- JUDGEMENT: **FAIL** on the acceptance bar. Per the plan miss path no code was changed. The plan's next levers are: lever 1 synchronous `runOverlay()` in the colour tick, then Stage 2 (d) body split, then (b) field-sizing; a revised bar (plan options A/B/C) is a maintainer question. Lane A decides.
- Label row (owed from #1285), list collapsed, NORMAL build: "Expand all" is one line at **411 px** (rect 125.8 x 44, text 80.3 x 26.4, line height 26.4, nowrap, `scrollWidth` = `clientWidth` = 124) and at **360 px** (held override, cleared and read back, same size, one line): **PASS**. The section title "Prompt template (112 items)" wraps to two lines at both widths (observation).

## 5. State left on phone 2, deviations, owed

1. Phone 2 holds MAIN with the synthetic profile: character "Synthetic Char One", workspaces "Alpha synthetic" and "Beta synthetic", task preset "Synthetic preset P1", presets `New Preset` and `P-E1234` (112 collapsed cards). Settings changed and not restored by design: "Remove following messages when a message is removed" true, "Studio (preview)" on. "New Settings screen (preview)" was restored to off. The helper `end` made no reset because the census matched its baseline.
2. The 360 px screenshots are CDP captures, not adb screencaps.
3. Owed: S3a-D1 with a workspace holding files and a skill library; the S12 bar miss goes to lane A for the lever and bar decision; the PC before/after, Stage 0 and 6x rows of #1234 S1 (handoff item 3) were not part of this batch.
