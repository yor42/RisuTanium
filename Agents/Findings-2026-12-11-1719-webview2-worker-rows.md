# #1719 W1: WebView2 Worker rows D2, D4 and D5 for the #1447 script host (2026-12-11)

Measurement only. No application code changed; no threshold decides (perf bars are soft, MC-7895; the safety and containment bars bind). The rows are the ones the #1447 Stage A harness defines for the Note 9 (`Agents/Tools/lua-worker/README.md`, "Device rows"; `Agents/stages/1447/STAGE_REPLAN_HANDOFF.md`, "Owed by later stages"), named as the W1 gap in `Agents/stages/1651/PLAN.md` (M2-1 / W1, Q10, Q11).

**Search scope for the row definitions:** all of `Agents/` (stages, Findings, Tools, Lanes, Archive, Handoffs, `mc`) was grepped for `D2`, `D4`, `D5`; the definitions are in `Agents/Tools/lua-worker/README.md` (binding rules per row), `Agents/Tools/lua-worker/device-run.mjs` (the row bodies), `Agents/stages/1447/STAGE_REPLAN_HANDOFF.md` and `Agents/stages/1447/STAGE_A_HANDOFF.md` (D5 evidence, binding RSS rule), and `Agents/stages/1651/PLAN.md` (Q8, M2-1/W1). The spike file `Agents/Findings-2026-12-07-lua-worker-kill-spike.md` holds no row labelled D2/D4/D5 but is the source of the "run-on not measured" gap that D2 here narrows.

## Result at a glance

| row | binding rule (README) | result on WebView2 | verdict |
|---|---|---|---|
| D-pre | `__risuScriptMeasure` is an object | `object` in all four launches | met |
| D2 hang:A, B, Cprime, D | `time-cap`; touch answered; renderer about one core during the hang; not back at a saturated core after the kill; A residual recorded | all four `refused: time-cap` at 10.00-10.01 s; CDP touch and mouse answered in all four, in every run (round trip 1-3 ms); renderer 1.09-1.12 core during the hang; after about +2.0-2.3 s the renderer is back near 0.1-0.25 core on average (single 500 ms windows up to about 0.5 core). **The renderer kept burning about 1.1 core for about 2 s after the kill** (see below) | binding legs met; run-on recorded |
| D4 20 `kill-cycle` | sensitivity only: the peak must move | all 20 cycles end `refused` at 400-413 ms in both full runs (run 3 records the reason `time-cap` for every cycle; run 2's driver recorded the kind only, so its reason is not saved); the peak moved (working set +125 / +130 MiB, private +166 / +171 MiB over baseline); peaks plateau from cycle 4; RSS not back at baseline after 5 s | met (sensitivity) |
| D5(i) `stair` 60 s | renderer survives; peak at most control's rise plus 128 MiB | three runs (run 3) `memory-cap` in 0.57-0.71 s; peak rise 87-99 MiB working set, 90-110 MiB private; renderer survived, same pid | met |
| D5(ii) `stair-caps` | same | three runs (run 3) `memory-cap` first in 0.58 s each; peak rise 51-89 MiB working set, 55-92 MiB private; survived | met |
| D5(iii) control | recorded | rise 6.9 MiB working set / 7.0 private (run 2); run 3's control baseline was taken high, so its delta is not usable (see Caveats) | recorded |
| D5(iv) corpus `lines x20000`, `1 MiB text by 1 KiB with index` | ending is not `memory-cap`; time soft | both `ok` (445192; 1048576), 0.39-0.51 s and 0.07-0.08 s | met |
| D5(v) `uncaught40`, `pcall40`, `churn` | `memory-cap`; ok `survived:false:not enough memory`; ok `8388608`; renderer survives | exactly those endings in both runs; survived; RSS back to baseline within 5 s | met |

No stop rule fired: no hang shape survived `terminate()`, and no D5 row went over the binding RSS rule. The Worker is an asset URL, not a Blob (below). Nothing here is a Note 9 result; PC numbers are best-case hardware.

## What was measured, on what

- **Code under test:** `origin/main` `f57f068ea` (worktree `claude/1719`, clean at build), production Vite build with `VITE_RISU_MEASURE=1`, then `cargo build --release --features custom-protocol` in `src-tauri` (6 min 20 s, own scratch target directory under `%TEMP%\risu-1719\target`). The exe is `risuai.exe`, the real Tauri 2 release exe; `__risuScriptMeasure` is installed because the build is a MEASURE build (the same entry the Android MEASURE APK uses). No source was changed or copied.
- **Runtime:** WebView2 `Edg/158.0.4370.61`, Windows 11 (build 26300), the PC's own hardware (best case; every number is a lower bound for a phone and says nothing about one).
- **Script host:** the production `createScriptHost` plus Worker, reached only through `__risuScriptMeasure.run`. The Worker target URL read back through `Target.getTargets` during every hang was `http://tauri.localhost/assets/script.worker-czgjJ_gl.js`: an asset URL, not a Blob URL, for all 12 hangs.
- **Driver:** `Agents/Tools/lua-worker/webview2-run.mjs` (new apparatus, same status as the rest of that folder: nothing in `src/` imports it and CI skips `Agents/**`). It spawns the exe with Node `child_process.spawn(..., {shell:false})` and the `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` variable, attaches over CDP on a loopback port, and drives only CDP (`Runtime.evaluate`, `Input.dispatchTouchEvent`, `Input.dispatchMouseEvent`); no OS input. A PowerShell child samples every `msedgewebview2.exe` whose command line names the app's WebView2 profile, plus the app exe, about every 160 ms (working set, private bytes, cumulative CPU seconds by pid). The renderer is the process of type `renderer` that burned the most CPU in the first hang: one candidate only (1.1 core), so the identification is unambiguous. Memory is Windows working set (the "RSS" analogue) with private bytes beside it; the Android rule's RSS is not the same quantity, so ratios are the useful part.
- **Containment (Device and PC checklist):** the driver launches the exe with `--remote-debugging-port` (loopback), `--host-resolver-rules="MAP * ~NOTFOUND,EXCLUDE localhost,EXCLUDE 127.0.0.1,EXCLUDE *.localhost"` and `--proxy-server=http://127.0.0.1:9` (closed port, loopback bypass). The driver's own read-back of the browser process command line confirmed the debugging port and the proxy server in every run; its `--host-resolver-rules` check returned false in runs 2-4 (the check string did not match the quoted form; cause not investigated by the driver). I read the live command line by hand once during run 2 and saw the quoted resolver rule, the bypass list, the proxy and the port, but that observation was not saved as an artifact, so the resolver layer is **observed, not archived**; the closed proxy is the layer confirmed in the saved data. Two fetches to the synthetic hosts `x.risuai.xyz.invalid` and `example.invalid` failed with `TypeError: Failed to fetch`, which does not separate the resolver from the proxy. No real community or forbidden host was contacted or probed. The first launch (stopped after control, before any row) is reported by me to have had its resolver rule split at the first space (my hand read-back then showed `host-resolver-rules=MAP` alone); no command line from it was saved, so that account is not independently evidenced. It left the closed proxy as the only layer for that launch, which ran no row.
- **Data:** the PC's declared synthetic-only desktop profile (`%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.risutanium`, created 2026-11-16 or later; I read only the directory names at its top level to confirm that, found nothing unexpected, and imported nothing). The app wrote its normal startup state to it. No script row reads or writes app data.
- **Runs:** run 2 (D2, D4, D5, n=1 for staircase rows), run 3 (D2, D4, D5 with the staircase rows three times each), run 4 (D2 only, with kill timestamps for the run-on). Raw reports, the full sampler stream and logs are in `%TEMP%\risu-1719\run2..run4\` (`webview2-report.json`, `webview2-samples.jsonl`, `webview2-meta.json`); they are not committed (they hold process ids and are large). Run 1 was stopped before any row (the resolver quoting above).

## D2: the four hang shapes at the real 10 s cap

The call is made at time zero; about 5.1 s in, the driver sends `1+1`, a CDP touch (`touchStart`/`touchEnd`) and a mouse press/release at one point while page listeners count them.

| shape | ending (runs 2, 3, 4) | wall ms | eval round trip | listener hits after probe | renderer core during the hang | worst post-kill window |
|---|---|---|---|---|---|---|
| A (plain loop) | `refused: time-cap` x3 | 10 003-10 009 | 1 ms | touch +1, mouse +2 each time | 1.10, 1.10, 1.10 | see run-on |
| B (`pcall` loop) | `refused: time-cap` x3 | 10 001-10 008 | 2 ms | touch +1, mouse +2 | 1.09-1.11 | see run-on |
| C' (`__gc` finalizer loop) | `refused: time-cap` x3 | 10 005-10 010 | 1-3 ms | touch +1, mouse +2 | 1.09-1.12 | see run-on |
| D (slow `string.find`) | `refused: time-cap` x3 | 10 004-10 011 | 1-2 ms | touch +1, mouse +2 | 1.09-1.11 | see run-on |

(The page's own counters show one touch and two mouse events per probe because the mouse press registers both `mousedown` and the touch-emulation duplicate; the point is that every probe was answered while Lua ran.) The tree CPU during the hang was 1.22-1.27 core (the whole WebView2 process tree of the app); idle renderer before each hang 0.08-0.12 core.

**Run-on after the kill (run 4, killed at the time the `run()` reply arrived; renderer CPU-seconds consumed after that instant):**

| shape | +0.5 s | +1 s | +1.5 s | +2 s | +2.5 s | +3 s | +4 s | +6 s |
|---|---|---|---|---|---|---|---|---|
| A | 0.56 | 1.15 | 1.70 | 2.21 | 2.36 | 2.42 | 2.81 | 3.22 |
| B | 0.64 | 1.22 | 1.75 | 2.20 | 2.46 | 2.69 | 2.80 | 3.15 |
| C' | 0.54 | 1.12 | 1.64 | 2.21 | 2.32 | 2.37 | 2.50 | 2.85 |
| D | 0.53 | 1.07 | 1.61 | 2.12 | 2.22 | 2.28 | 2.39 | 2.62 |

The renderer stays at about 1.1 core for about 2.0-2.3 s after `terminate()` and then drops to an idle band (means 0.11-0.25 core over +2.5 to +6 s; single 500 ms windows reach about 0.5). That is just above the spike's "under about 2 s" bound for the PC. This holds for all four shapes and matches run 3, where the saturated burn lasted about 12 s against a 10 s cap (renderer CPU from about 4.4 s to 16.3 s on the sampler clock) and the first 3 s post-kill window averaged 0.74-0.84 core. The spike (`Findings-2026-12-07-lua-worker-kill-spike.md`, "The kill is not observably instantaneous") had only a post-kill window that started 1.5 s late on the PC, so it could not see this; here it is measured: **about 2 s of CPU run-on on the desktop WebView2 renderer.** It cannot be told from Chromium tearing the Worker down; nothing distinguishes a thread still running from teardown (the spike's own caveat stands). It does not breach the binding D2 leg: the renderer is not at a saturated core once the run-on ends, the page answers input throughout, and there is no case of the thread surviving. It matters for copy and expectations: a script that hits the cap costs about 12 s of one core, not 10 s, and UI copy must not promise a faster stop than this. Whether the Note 9 shows the same run-on is the open D3 (Android) row; not tested here.

## D4: 20 kill-cycles (`kill-cycle`: 12 MiB ballast, then a loop, `timeMs` 400)

| | baseline (median of 2.5 s idle) | peak over the 20 cycles | end (median, 5 s after the last cycle) |
|---|---|---|---|
| run 2 working set / private | 176.6 / 108.7 MiB | 301.4 / 275.0 | 199.7 / 132.1 |
| run 3 working set / private | 174.4 / 105.2 MiB | 304.5 / 276.3 | 225.6 / 156.4 |

Run 3: every cycle ended `refused: time-cap`. Run 2: every cycle ended `refused` at 400.4-412.8 ms, consistent with the 400 ms cap, but its reason was not recorded. The renderer survived all 40 cycles (same pid). Per-cycle peaks (run 3, working set MiB): 204.6, 233.7, 261.5, 290.3, 289.2, 290.9, 291.1, 291.5, 266.4, 291.7, (no sample), 291.6, 291.2, 291.5, 292.1, 290.5, 292.0, 299.2, 304.5, 286.6: a step of about 29 MiB per cycle over cycles 1-4, then a plateau near 291 MiB with a rise to 299-305 in cycles 18-19; run 2 is the same shape (206.9 up to 292.2 by cycle 4, plateau to 301.4 at cycle 20). Cycle 11's peak is blank in both runs: no sample landed in its window (sampler gaps, see Caveats). The peak moved by far more than any noise (sensitivity met). The end value stayed above baseline after 5 s (working set +23 / +51 MiB, private +23 / +51 MiB in runs 2 / 3); whether that is retained memory or lazy page release was not distinguished, and a longer settle was not taken. Four more cycles beyond 20 were not run; the plateau suggests no per-cycle leak over this range, but 20 cycles do not bound a slow one.

## D5: memory rows (run 3 unless noted; MiB, working set and private bytes, baseline = median of the 2 s before the call, peak = max sample from call to 1.5 s after the reply, end = median 5 s later)

The binding RSS rule is the control's rise plus 128 MiB: run 2's control rose 6.9 MiB (working set), so the limit is 134.9 MiB (working set) and 135.0 (private). Run 3's own control rise was -0.3 MiB (its baseline window sat on a high point), so the rule is applied with run 2's control and, for safety, also with a floor of 0 (limit 128): every row below passes both.

| row | ending | wall ms | rise: working set / private | end vs baseline | survived |
|---|---|---|---|---|---|
| control `2+2` (run 2) | `ok 4` | 36 | +6.9 / +7.0 | +5.9 / +3.4 | yes |
| (i) `stair` 60 s run 1 | `memory-cap` | 604 | +98.8 / +110.1 | +0.8 / +1.4 | yes |
| (i) run 2 | `memory-cap` | 713 | +98.8 / +106.3 | -0.9 / -0.9 | yes |
| (i) run 3 | `memory-cap` | 575 | +87.4 / +90.0 | +0.2 / +0.1 | yes |
| (ii) `stair-caps` run 1 | `memory-cap` | 576 | +51.3 / +54.9 | +0.3 / +0.3 | yes |
| (ii) run 2 | `memory-cap` | 582 | +88.5 / +91.6 | +1.8 / +1.8 | yes |
| (ii) run 3 | `memory-cap` | 583 | +86.8 / +90.7 | -0.1 / +1.2 | yes |
| (iv) `lines x20000` | `ok 445192` | 506 | +9.6 / +24.1 | +2.3 / +2.1 | yes |
| (iv) `1 MiB text by 1 KiB with index` | `ok 1048576` | 82 | +2.5 / +2.8 | +0.9 / +1.1 | yes |
| (v) `uncaught40` | `memory-cap` | 30 | +2.5 / +2.6 | +1.2 / +1.2 | yes |
| (v) `pcall40` | `ok survived:false:not enough memory` | 29 | +4.9 / +22.1 | +1.0 / +1.1 | yes |
| (v) `churn` | `ok 8388608` | 2 497 | +29.4 / +48.2 | -0.2 / -0.5 | yes |

Largest staircase rise: +98.8 MiB (working set), +110.1 MiB (private), against 134.9 MiB. Run 2 (single runs) agrees on the endings and the limit (`stair` +87.6 / +91.4 MiB) but its `stair-caps` row read only +8.7 / +23.3 MiB: the staircase lasts about 0.5-0.7 s and the typical sampler gap is about 160 ms (up to about 690 ms), so a run can miss the top of the rise; **every staircase peak here is a lower bound.** `memory-cap` came first at the real caps in all three (ii) runs. For comparison, the Android rule's wasm measurements gave +84.4 to +98.1 MiB (`STAGE_A_HANDOFF.md`, D5): the same band as the desktop working-set rise here, though the two numbers come from different quantities (Android renderer RSS; Windows working set), so do not equate them. The linear end size and refusal counts remain the in-process A4 rows' business, as in the Android README.

## Caveats and limits (what this does not show)

- **Sampling.** The sampler is a PowerShell loop whose process-list refresh (about every 1.5 s) stalls it; measured gaps are 130-160 ms typically (median about 158 ms) with about 13% of gaps at 300-690 ms, and none under 130 ms. Peaks are lower bounds; short rows (control, `uncaught40`, `pcall40`) have 7-8 samples; cycle 11 of D4 and several 250 ms run-on buckets in run 4 have no sample (the run-on table interpolates between the neighbours; the CPU-seconds are cumulative counters, so interpolation error is small).
- **Control baseline in run 3** was taken during a settled-high window (217 MiB working set, then flat), so its rise is meaningless; it is shown, not used.
- **Working set is not Android RSS.** Windows trims working sets (end values below baseline appear). Private bytes are more stable and are shown beside it; neither is PSS.
- **The run-on is on the renderer's CPU counter,** not a thread-level read. Whether the Worker thread or teardown work consumed those 2 s was not separated; there is no per-thread read in this harness.
- **n.** D2 x3 launches (run 4 has kill timestamps; run 3 supports it indirectly through the CPU timeline), D4 x2, D5 x2, staircase x4 per variant at most. These are diagnostic numbers, not a distribution.
- **No threshold decides.** Perf bars are soft; the binding legs listed above (ending kinds, input answered, renderer survives, RSS rule) all hold. Whether a 2 s run-on is acceptable is the maintainer's call and, per `PLAN.md` Q8 (D2/D4 give no main-thread gain), not a reason to change Q10/Q11 on its own.
- **Not run:** D1 (glue fetch and SHA, no outbound request), D3 (Android `/proc` thread series), D9 (background), and every Android row; none belongs to W1.
- **Sandbox sign-in:** nothing signed in, no key entered, no secret field touched.

## Process records

- Independent claim check: see `Agents/stages/1719/STAGE_HANDOFF.md` (doc-verifier verdict path and disposition).
- No product decision was made; no `Agents/mc/1719.md` was created (MC block 10380..10389 unused).
