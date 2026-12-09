# #1666 I1 device row: per-plugin host cap on readImage and saveAsset, Note 9, 2026-12-09

Ticket yor42/RisuTanium#1666, PR #1684 (head `24fdef64ef07f4e5e3eb001fda579c8382b0f35f`, branch `claude/1666-i1`). Row owed by MC-9955 and MC-9958 (`Agents/stages/1660/PLAN.md` section 6). This document is docs only; it changes no application code. Labels: MEASURED (raw file named), INFERENCE (reasoned). Perf bars are soft (MC-7895); a data-integrity or hang finding binds, and none occurred.

## 1. Verdict

- **Maintainer verdict (MC-10061, AskUserQuestion 2026-12-09): the cap is accepted** on the numbers below. PR #1684 can merge when lane A decides.
- Readers, 500 `readImage` at once, light reader, burst window only (MEASURED, run A against run C, 3 runs each): frames 30 to 41 become 241 to 266, frames over 50 ms 28 to 38 become 2 to 4, worst frame 184 to 217 ms becomes 100 to 134 ms, burst wall 3.0 to 4.1 s becomes 4.2 to 4.7 s. Results are identical (123,109,732 bytes in every run of both builds, 0 failures).
- Against the plugin-side references measured the same day on this phone (waves of 6: 387 to 392 frames, worst 50 ms, 1 to 2 over 50 ms, 6.5 s; waves of 16: 224 to 246 frames, worst 84 to 100 ms, 3 to 10 over 50 ms, 4.0 to 4.9 s): by burst time, frame count and worst frame the host pool sits next to waves of 16; by frames over 50 ms it sits between them, overlapping both. That is the MC-9958 trigger, so the numbers went to the maintainer twice (once with a first, cold-start head run that was not like for like; once with the repeat in section 4), who accepted.
- The worst frame is one long task at the start of every capped burst (it ends 43 to 48 ms after the burst mark in 3 of 3 runs; INFERENCE: the tail of the light-read result plus the first reads). After it, the rest of the 4.2 to 4.7 s window has 1 to 3 frames over 50 ms (MEASURED, `raw-head-D2-run*.json` recorder arrays).
- The whole-read freeze is unchanged, as the plan said: D1 worst frame 418 to 652 ms (main) and 401 to 688 ms (head). Only the burst after it changed (D1 frames over 50 ms in the window: 32 to 35 become 1).
- Saves, 50 and 128 `saveAsset` at once with distinct bytes (MEASURED, 128 of 128 and 50 of 50 distinct keys in every run, no failures, no key reused from an earlier run): worst frame 100 and 117 ms become 33 to 67 ms, but the burst takes 2.8 and 2.4 times longer (means) (403 to 459 ms become 1037 to 1394 ms for 50; 882 to 905 ms become 1828 to 2608 ms for 128), and whole-call main-thread time doubles (0.40 to 0.43 s become 0.77 to 0.81 s; 0.89 to 0.91 s become 1.31 to 1.61 s). Cause of the doubling is not established (INFERENCE: the 57 to 148 frames now painted during the burst, against 9 to 13 before, account for part of it).

## 2. Builds and run setup

| Build | Source revision | Unsigned APK SHA-256 | Installed (test-key signed) APK SHA-256 | Notes |
|---|---|---|---|---|
| base (main) | `731afeefd606ce561aad5a8637b0ab7a20311f43` | `E3AD7DB677D7EFA2F864AE3E65A07D84E40A0E21ED86762194E00B51F6CF8628` | `6B3A3C67950FC8AF3B0EA011A06375ADC00C14441364B2BC68DD93605EAAA3E1` | 517.6 s |
| head (PR #1684) | `24fdef64ef07f4e5e3eb001fda579c8382b0f35f` | `4D9D8DBBEEB3F07A1771C0988A0BA306B58A906444EC8795E3A9787A14FD7AE9` | `2C42C2E3D6A7DD81C3E3CF108F5080AA0239CBD68C23E717096A2BA6342E5930` | 404.2 s |

- Both are release-profile MEASURE builds (`build-apk.ps1 -Kind release -Measure`, `VITE_RISU_MEASURE=1`) from isolated detached worktrees under the `android-build` lease (request `1666-dev-build`) and heavy-job slot A (free RAM 16.4 GB at start). The two commits differ only by the PR: `git diff --stat 731afeefd 24fdef64e` is `v3.svelte.ts` (+101 -2), the new test `v3.hostCap.svelte.test.ts` and `Agents/mc/1666.md`. The old #1660 `stageA-measure.apk` (side branch `c98342a5`) was not reused: a build of the PR's own parent `731afeefd` isolates the cap exactly, which the side-branch build could not.
- `sign-install.ps1` needs a device serial, so the builder stopped at the unsigned APKs; this session aligned and signed them with the persistent test key (`apksigner verify` exit 0 for both). The guard's `apk-readback` matched the signed hash on every install.
- Phone: Note 9 phone 2 (SM-N960N, serial `2ac80128013f7ece`), Android 10, WebView 156.0.8078.47, Wi-Fi off before and after (`net-status` `wifi_enabled=off associated=no validated=no`), no foreign reverse, one foreign forward line for the other phone, not touched. Leases `1666-dev-n9a` (runs A and B) and `1666-dev-n9b` (run C), each ended by the reset helper (`status ok`, `released`, `needsReset false`). The helper's end step does not `pm clear`: the app, the fixture plugin and the 500-character synthetic library of run C were left on phone 2 (synthetic, no real data); the next holder's start step or a `pm clear` clears them.
- Library: 500 synthetic characters seeded through the plugin API by the replay fixture (10 `seed` calls, 221,611,085 bytes, "Replay 0" with 400 gallery assets), after a `pm clear`, identical for runs A and C. Install route: the in-page File route over CDP (MC-9951). Fixture: a copy of the #1660 `v3replay.js` with burst start and end marks (epoch ms, `markS`, `markE`) and a `saveAsset` burst (`prep` builds N distinct images outside the recorder; `s8` fires them at once). Recorder: the #1660 page rAF and longtask recorder, changed to keep timestamps so the burst window is isolated by marks, not by row shape.
- Runs: **A** base on a fresh profile, **B** head upgraded in place over A's library (cold app start), **C** head on a fresh profile seeded exactly like A. C is the like-for-like run. B is kept as disclosed data, not used for the verdict.
- Battery temperature rose from 32.7 to 33.5 degrees C across run A and was 34.2 to 34.5 degrees C during run C (run B 33.6 to 34.2), about 1 degree warmer than run A; no cooling gate was used (soft bars, `dumpsys battery` readings only).

## 3. Results (burst window unless stated; ranges over 3 runs, one run for D5; D3 two runs)

| Build (run) | Row | Burst wall ms | Frames | Worst frame ms | Frames >50 | Frames >100 | Longtasks / max ms | TaskDuration s (whole call) | RSS before / after MB |
|---|---|---|---|---|---|---|---|---|---|
| main 731afeefd (runA) | D2 | 2957 to 4107 | 30 to 41 | 183.8 to 216.7 | 28 to 38 | 24 to 36 | 3 to 5/93 to 142 | 3.067 to 4.0661 | 299.1 to 566.9 / 347.6 to 567.2 |
| head 24fdef64e (runC) | D2 | 4186 to 4748 | 241 to 266 | 100.3 to 133.8 | 2 to 4 | 1 | 1/100 to 132 | 3.7097 to 4.153 | 303 to 427.8 / 352.2 to 430.8 |
| main 731afeefd (runA) | D4 | 465 to 546 | 12 | 83.5 to 116.9 | 3 to 5 | 0 to 2 | 0 to 1/0 to 70 | 0.494 to 0.5766 | 290.1 to 347.4 / 314.5 to 376.5 |
| head 24fdef64e (runC) | D4 | 402 to 640 | 24 to 37 | 16.8 to 50.1 | 0 to 1 | 0 | 1/54 to 72 | 0.4844 to 0.7042 | 286.6 to 344.8 / 319.4 to 377.7 |
| main 731afeefd (runA) | D1 | 3264 to 3713 | 34 to 37 | 417.9 to 651.6 | 32 to 35 | 28 to 31 | 4 to 5/408 to 650 | 4.3193 to 4.6664 | 286.3 to 631.3 / 458.5 to 631.9 |
| head 24fdef64e (runC) | D1 | 3651 to 4096 | 217 to 243 | 400.8 to 687.5 | 1 | 1 | 2/405 to 688 | 4.4108 to 4.4384 | 285.5 to 542.7 / 410.5 to 545.1 |
| head 24fdef64e (runB) | D2 | 3776 to 4186 | 221 to 245 | 100.5 to 150.7 | 1 to 2 | 1 | 1/89 to 158 | 3.465 to 3.6591 | 215.8 to 360.6 / 230.5 to 363.6 | cold start
| head 24fdef64e (runB) | D1 | 3823 to 4202 | 227 to 248 | 100.2 to 116.8 | 1 to 2 | 1 | 1/101 to 125 | 3.6874 to 3.9497 | 221.4 to 355.4 / 255.2 to 358.4 | cold start, 397 KB whole read
| main 731afeefd (runA) | D3-cap6 | 6523 to 6644 | 387 to 392 | 50.1 to 50.3 | 1 to 2 | 0 | 0 to 1/0 to 91 | 4.6163 to 4.7188 | 278.3 to 409.8 / 355.1 to 412.4 |
| main 731afeefd (runA) | D3-cap16 | 4007 to 4915 | 224 to 246 | 83.5 to 100.2 | 3 to 10 | 0 to 1 | 1/51 to 71 | 3.3324 to 4.1057 | 344.3 to 352.6 / 346.9 to 514.7 |
| base (runA) | D5 M=20 pass 1 / pass 2 | 281 / 265 | 13 / 10 | 33.4 / 50.1 | 0 / 1 | 0 / 0 | 1/471 ; 0/0 | 1.3651 | 286 / 401.6 |
| head (runC) | D5 M=20 pass 1 / pass 2 | 173 / 125 | 11 / 7 | 734.9 / 16.8 | 1 / 0 | 1 / 0 | 1/723 ; 0/0 | 1.4866 | 289.5 / 459 |
| base (runA) | D5 M=100 pass 1 / pass 2 | 853 / 658 | 17 / 13 | 317.4 / 100.3 | 8 / 4 | 6 / 2 | 1/314 ; 0/0 | 2.163 | 398.1 / 532.7 |
| head (runC) | D5 M=100 pass 1 / pass 2 | 811 / 582 | 49 / 35 | 501.1 / 16.8 | 1 / 0 | 1 / 0 | 1/501 ; 0/0 | 2.2546 | 458.4 / 507 |
| base (runA) | D5 M=400 pass 1 / pass 2 | 2345 / 2172 | 25 / 23 | 334.1 / 183.8 | 23 / 20 | 20 / 19 | 3/333 ; 2/92 | 5.1148 | 527.9 / 677.7 |
| head (runC) | D5 M=400 pass 1 / pass 2 | 3252 / 3408 | 191 / 201 | 551.1 / 33.4 | 2 / 0 | 1 / 0 | 1/546 ; 0/0 | 6.6033 | 503.9 / 620.2 |
| main 731afeefd (runA) | S50 | 403 to 459 | 9 to 10 | 100.2 to 100.3 | 4 to 5 | 1 to 2 | 0/0 | 0.4008 to 0.4293 | 352.8 to 366.6 / 305 to 320.4 |
| head 24fdef64e (runC) | S50 | 1037 to 1394 | 57 to 81 | 33.4 to 67.1 | 0 to 1 | 0 | 0/0 | 0.7727 to 0.8129 | 360.2 to 389 / 326.9 to 420.9 |
| main 731afeefd (runA) | S128 | 882 to 905 | 12 to 13 | 116.8 to 117 | 8 to 10 | 5 to 6 | 0/0 | 0.8888 to 0.9134 | 370 to 402.6 / 381.7 to 412 |
| head 24fdef64e (runC) | S128 | 1828 to 2608 | 104 to 148 | 50.1 to 66.8 | 1 to 3 | 0 | 0/0 | 1.3097 to 1.6086 | 332.8 to 443.3 / 325.2 to 381.9 |
| head 24fdef64e (runB) | S50 | 1234 to 1519 | 71 to 87 | 33.4 to 50 | 0 | 0 | 0/0 | 0.8012 to 0.8524 | 245.9 to 287.3 / 250 to 323.2 | cold start
| head 24fdef64e (runB) | S128 | 2980 to 3772 | 174 to 218 | 33.5 to 67 | 0 to 2 | 0 | 0/0 | 1.621 to 2.04 | 281.8 to 290.6 / 299.9 to 319.4 | cold start

Notes: the D5 head and base rows list pass 1 / pass 2 of the repeat. In the D5 and D1 head rows the single long frame (435 to 735 ms in pass 1) is the guest-side tail of the whole read, which the window mark does not exclude; it is the same freeze the plan expects to stay. D3 rows are the plugin-side waves reference on the base build only (MEASURED, run A). Run B rows are cold-start head rows: its whole read was 397 KB because the characters had not been loaded since the restart (against 13.0 MB in A and C), so its D1 and D5 are not comparable and its D5 returned "no gallery character"; its D2, D4 and saves agree with run C in shape.

Idle 30 s after the rows (MEASURED, D9): main 1787 frames, worst 66.9 ms, 0 longtasks, renderer RSS 272 MB after GC; head 1776 frames, worst 116.9 ms, 2 longtasks (max 124 ms), 282 MB after GC. Renderer RSS peaks were sampled once or not at all (the adb `ps` call is slow): D1 and D2 after-burst RSS 350 to 630 MB on both builds with no difference worth reporting (before/after columns above).

## 4. Surprises and disclosures

1. The first head run (B) was not like for like: after an upgrade in place the app restarts with the characters unloaded, so `getDatabase()` returned 397 KB and the gallery row found no character. Run C repeated the head on a fresh seeded profile; the verdict uses C.
2. The plan said D1 and D5 keep a 400 to 600 ms worst frame from the whole read. Confirmed (D1 head 401 to 688 ms), and the window mark does not remove it, because the read's guest-side task finishes after the burst mark.
3. Cap versus a barrier-wave cap: the host pool is a sliding window and finishes about 27 to 37 percent faster than plugin-side waves of 6 (4.2 to 4.7 s against 6.5 s) with a worse worst frame (100 to 134 ms against 50 ms); the plan's own caution (section 2, "the margin is narrow") held.
4. Whole-call main-thread time for the saves roughly doubles under the cap (section 1); not explained.
5. Run C disclosures: one invalid guard call (`reverse-dummy`, no device effect, not logged); a second forward/remove cycle to clear the measurement switch. Run B: the first D2 call ran without `RPID` and was rerun (files are from the second call; the first output was overwritten). Run A: the app was installed before the run; the pinned APK went over it, then one `pm clear`.
6. No renderer crash, hang, failed call or data-integrity finding in any run (events arrays empty; every call settled; identical byte totals).
7. Not done: no D6 to D8 rows (not part of this row); D3 only on the base build; no repeat of run A after C (an A-B-A order check), so run-order drift (about 1 degree warmer in C) is not excluded; no rows on phone 1 or any other device.

## 5. Evidence (scratch, outside the repository, `%TEMP%\risu-b715\1666-dev\`)

`build-result.md` (builds), `apk\` (the four APKs), `runA\run-result.md`, `runB\run-result.md`, `runC\run-result.md` with `raw-<build>-<row>-run<N>.json` per measured call (recorder arrays included), `table.md` (section 3, generated by `agg.mjs` from the raw files), `dev\` (scripts and the fixture copy), `brief-run*.md`, `disp-*.json`.
