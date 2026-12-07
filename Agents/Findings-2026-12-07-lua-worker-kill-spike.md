# #1447 entry gate: can a Lua Worker be killed? (spike, 2026-12-07)

Entry-gate spike for #1447 (scripts as tools, follow-up of #1270). It answers one question and decides nothing else: **can a release-profile module Worker that runs wasmoon be stopped by `Worker.terminate()` while Lua is hanging, on the Note 9 and on the PC?** No application code was written, and no product decision is taken here. The #1270 plan's entry condition is in `Agents/stages/1270/PLAN.md`, section "Follow-up ticket: scripts" (advisor NI-1): four hang shapes, a tap answered during the hang, CPU back to idle, and 20 kill cycles that leak nothing. If any shape survives `terminate()`, the ticket stops and main-thread Lua is never a fallback.

## Verdict

**PASS on both platforms. All four hang shapes stop on `terminate()`.** The gate is met; #1447 may be planned on a Worker-plus-terminate design. The result does not license anything beyond that: it says nothing about the sandbox allowlist, the consent model, the 64 KiB result cut or the `.rtb` consent clear, all of which stay open in the re-plan.

| Row | Platform | A plain loop | B `pcall` loop | C `__gc` finalizer loop | D slow `string.find` | tap during the hang | 20 kill cycles |
|---|---|---|---|---|---|---|---|
| PC-1447-1 | PC Chrome, production-built worker | PASS | PASS | PASS | PASS | PASS (28-41 ms) | PASS (+4.67 MiB / 20) |
| DV-1447-1, -2 | Note 9 phone 1, MEASURE release APK | PASS \* | PASS | PASS | PASS | PASS | PASS (−6.4 MiB / 20) |

\* Shape A stops — it never approaches one core again — but unlike B, C and D it did not settle to the idle reading in either run that measured it (65.6% at 6-9.6 s after the kill in run 3; 22.9% and 20.6% at about +7 s and +14 s in run 4, against an idle 3.3-4.6%). No explanation is evidenced. See DV-1447-1.

Two qualifications that the re-plan should carry, neither of them a failure:

- **The kill is not observably instantaneous.** On the Note 9 the first measurement window after `terminate()` (a 3 s window beginning about 0.5 s after the kill) averages about half a core for every shape. On the PC the post-kill window begins about 1.5 s after the kill, so a run-on shorter than that would not have been seen. Run-on time was not measured on either platform.
- Shape A's residual above, which no run explains.

## What was run

The scratch harness lives outside the repository, under `%TEMP%\risu-1447\harness`, and nothing in it ships:

- `worker.js`, built by Vite in production mode (`NODE_ENV=production`, minified, ES2022, one chunk: `dist/k1447-worker.js`, 146,121 bytes) so the Worker under test is a release-profile bundle, not a dev-server module graph. It imports `wasmoon` 1.16.0 (the version the lockfile pins and `node_modules` holds) and passes the shipped `glue.wasm` URL to the `LuaFactory` constructor, as `src/ts/process/scriptings.ts:1485` does (`const _luaFactory = new LuaFactory(luaWasmUrl)`; the app takes that URL from a module-level import, the harness from its `init` message).
- `page.js`, injected into the page under test over CDP. It creates each Worker from a Blob URL of that bundle (`type: 'module'`), adds a 220x90 px red button with a `pointerdown` counter, and samples a 50 ms interval's own drift as a main-thread lag monitor.
- `run-pc.mjs` (PC rows) and, for the device, `run-note9.mjs`, `run-note9-cpu.mjs`, `run-note9-cpu2.mjs`, `run-note9-cpu3.mjs` and `run-note9-cycles.mjs`, each writing one JSON result.

Each row starts a fresh Worker, `init`s the engine (`openStandardLibs: true`, `injectObjects: false`, `enableProxy: false`), runs one Lua chunk with `doStringSync`, and the harness then taps, kills and measures. A Worker is never reused after a kill.

The four hang shapes, verbatim:

| Shape | Lua |
|---|---|
| A plain loop | `while true do end` |
| B `pcall` loop | `local ok, err = pcall(function() while true do end end) return tostring(ok)` |
| C `__gc` finalizer loop | `do local t = setmetatable({}, {__gc = function() while true do end end}); t = nil end collectgarbage("collect") return "collected"` |
| D slow `string.find` | `local s = string.rep("a", 120000) return tostring(string.find(s, ".-.-.-.-.-b"))` |

Shape D hangs inside Lua's C `string.find` with no bytecode executed, so it is the shape a count hook or any in-VM timeout cannot see; shape C hangs inside the collector's finalizer; shape B swallows an error-based abort. A control chunk (`return 2 + 2`) ran in the PC row set and in Note 9 run 1 and returned `4` in both, so "no `returned` message" means the chunk did not finish rather than that the message path is broken. The later Note 9 runs carry no control row; they use the same worker bundle on the same device, so the inference carries, but it rests on those two runs.

**What is not evidence.** The harness's `aliveWorkers` count is bookkeeping: `kill()` sets the record's `killed` flag itself, so the count is 0 by construction and says nothing about the thread. For the same reason the absence of a `returned` message after a kill proves nothing. The evidence that the Lua loop stopped is the CPU reading leaving the saturated state and not coming back, nothing else.

## PC-1447-1 (PC, Chrome, production-built worker)

Build and inputs: worker bundle as above; `glue.wasm` served from the harness's own loopback server (port 6341) and verified in the page by SHA-256 `95f3f19ddb740125883bc41d5ec670cd0828e7b58c8bdad385323cbff497b55c`, 271,581 bytes — byte-identical to `node_modules/wasmoon/dist/glue.wasm`. Chrome was started through `Agents/Tools/chatshell-cdp/launch-chrome.mjs` (loopback-only proxy on 127.0.0.1:63021, `--host-resolver-rules`, read-back recorded in `run1/launch-readback.json`) on the session's own CDP port 9478. The page's `fetch('http://x.risuai.xyz.invalid/a')` failed, which is a weak control — that host fails on any DNS — but the glue came from loopback, so no claim rests on it.

CPU and memory are the summed `KernelModeTime + UserModeTime` and `PrivatePageCount` of that Chrome's own process tree (CIM `Win32_Process`), walked from the launcher's `chrome.pid`, so the renderer is included. `PrivatePageCount` is private committed bytes, not pages and not working set: checked against `Get-Process … PrivateMemorySize64` for the same pid (11,460,608 both ways), after a first run that multiplied it by 4096 and produced absurd figures. Raw: `%TEMP%\risu-1447\run2\pc-result.json`.

| Shape | engine ready | chunk returned before the kill? | CPU during the hang (% of one core) | tap answered during the hang | main-thread drift during the hang | CPU after `terminate()` |
|---|---|---|---|---|---|---|
| Z control | 7 ms | yes, value `4` | — | — | — | — |
| A plain loop | 8 ms | no | 99.6 | 41 ms | 13.6 ms | 0.00 |
| B `pcall` loop | 10 ms | no | 99.0 | 28 ms | 13.3 ms | 0.00 |
| C `__gc` finalizer loop | 12 ms | no | 100.3 | 36 ms | 13.2 ms | 0.42 |
| D slow `string.find` | 9 ms | no | 98.8 | 40 ms | 13.1 ms | 1.28 |

Windows: 3.2-3.4 s during the hang, and 3.7 s beginning at least 1.5 s (plus the CIM query) after `terminate()`. The hang windows sit at one saturated core, which is the Worker thread; after the kill the tree is at or near zero, so the thread is gone rather than detached and still spinning. Because the post-kill window starts 1.5 s late, **the PC data bounds any run-on only at under about 2 s** — it is not evidence that the PC kill is faster than the Note 9's. The taps are CDP `Input.dispatchMouseEvent` on the button, answered in 28-41 ms while Lua was hanging and 28-43 ms right after each kill; the 50 ms sampler never drifted more than 13.6 ms, so the page's main thread was never blocked by the hang.

20 kill cycles, each a fresh Worker carrying a 48 MiB Lua ballast string (`__ballast = string.rep("x", 48 * 1048576)`) and then `while true do end`, killed 250 ms in:

- Chrome tree private bytes: 230.5 MiB baseline, 439.7 MiB peak during a cycle, 235.1 MiB after the 20th cycle plus a settle, a `HeapProfiler.collectGarbage` and a second settle.
- Net **+4.67 MiB over 20 cycles (about 239 KiB per cycle)**, against 960 MiB of ballast allocated and discarded. The +209 MiB peak over baseline shows the metric does move with the Worker's memory, so a retention of ballast size would have been visible.
- CPU after the run: 0.00% of one core. A tap was answered in 38 ms.

## DV-1447-1 and DV-1447-2 (Note 9 phone 1, MEASURE release build)

Build and inputs: Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N, Android 10), WebView Chrome/156.0.8078.47, under the `note9` lease with the device guard. The installed build is the MEASURE release APK of `6b8993a10` (signed artifact SHA-256 `a67c2a67…d92b1`, provenance in `%TEMP%\risu-b715\1458\build\result.json`), reused from the #1458 session rather than rebuilt. That this phone ran exactly that APK is the guard's own `apk-readback` line in each run's `adb-commands.log` (`base_apk_sha256=a67c2a67…d92b1 match=yes`); #1458's install record describes the other phone. The MEASURE label (`VITE_RISU_MEASURE=1`) rests on the #1458 build session's `measure_build: true`, not on anything re-derived here; either way it is a release-profile build, never the release key, and not a debug build. `pm clear` ran as part of each lease reset, so the app was at its first-run screen with empty synthetic data.

The glue came from the app itself: the page loaded `http://tauri.localhost/assets/glue-Dlydm7r2.wasm` — the app's **own shipped asset** — in 271,581 bytes with SHA-256 `95f3f19d…97b55c`, the same bytes as the host copy, while `net-status` read `wifi_enabled=off associated=no validated=no` at the start, after the launch and at the end of every run. So a Worker on the device gets wasmoon's wasm out of the APK with Wi-Fi off and no validated network. (`net-status` reads Wi-Fi and validation only; mobile-data state was not read. The conclusion does not depend on it: `tauri.localhost` is served inside the app.)

The row ran five times, because two process filters and one method had to be discarded before the numbers meant anything, and that matters for reading them:

- Run 1 (`note9-result.json`): shapes, taps, screenshots and a first attempt at the 20 kill cycles. Its CPU and memory columns are void — see below — and its tap latencies are inflated, because the harness took an `exec-out screencap` inside the timing block, so 572-699 ms is a tap plus a screenshot. What run 1 does establish, and nothing later contradicts: every shape held the hang, the control chunk returned, and the screenshots show the app drawn normally with the tap counted.
- Run 2 (`note9-cpu-result.json`): taps without a screenshot, plus CPU from `/proc/<pid>/stat`. The tap numbers are good; the CPU numbers are not.
- Runs 3 and 4 (`note9-cpu2-result.json`, `note9-cpu3-result.json`): CPU from `top -b -n 2 -d 3`, second iteration.
- Run 5 (`note9-cycles-result.json`): the 20 kill cycles, with the renderer's RSS read by pid.

**Why the discarded measurements were bad, since the mechanism matters more than the fact.** In runs 1 and 2 the *process filter* excluded the renderer; the sampling method was not at fault. The app's WebView renderer is `com.google.android.webview:sandboxed_process0:org.chromium.content.app.SandboxedProcessService0:0` — its name does **not** contain the package string. Run 1 filtered `top` output with `grep io.github.yor42.risutanium`; run 2 matched `/proc/<pid>/cmdline` against the same package string. Both therefore sampled the app's own process (plus the measurement's own shell), which is not where the Lua heap or the Worker thread lives, and both reported no load during a provably saturated hang. `top`'s first iteration is not the culprit: with a filter that includes `sandboxed`, iteration 1 shows the renderer at 93-127%. The one method that failed on its own terms is `dumpsys cpuinfo`, tried alongside the good `top` reading in run 3: it reported 0% for every process in that run's windows and listed stale pids, so it was dropped. Run 3's and run 4's `top` figures are the ones used.

The lesson for a later row is the filter, not the tool: **match `sandboxed`/`webview` as well as the package, and sanity-check any CPU reading against a window you know is busy.**

| Shape | engine ready | chunk returned before the kill? | tap answered during the hang | pointer lag during the hang | main-thread drift during the hang |
|---|---|---|---|---|---|
| Z control (run 1) | 82 ms | yes | — | — | — |
| A plain loop | 98-110 ms | no | 83 ms | 21 ms | 6 ms |
| B `pcall` loop | 105-111 ms | no | 63 ms | 7 ms | 7 ms |
| C `__gc` finalizer loop | 100-106 ms | no | 73 ms | 8 ms | 16 ms |
| D slow `string.find` | 67-105 ms | no | 74 ms | 5 ms | 18 ms |

Engine-ready ranges span runs 1 to 3; tap and drift figures are run 2's (the run with no screenshot in the timing block). Taps are CDP `Input.dispatchTouchEvent`; "tap answered" is the wall time from dispatching the touch to seeing the counter rise, "pointer lag" is the event's own timestamp to its handler.

**The tap is answered during the hang; the millisecond figure is harness-dominated and should not be read as a latency measurement.** Three baseline taps with nothing running answered in 129, 134 and 149 ms, and the after-kill taps in the same run in 135-141 ms — both *slower* than the 63-83 ms during the hangs, which a hang cannot cause. The baseline taps were the first interactions after injection (pointer lag 72/21/26 ms) and the harness polls on a fixed cadence. What the data supports: during every hang the page answered within the same order of magnitude as when idle, with a pointer lag of 5-21 ms. `tap-hang-A.png` confirms it visually for shape A — the first-run language screen and the "No saved data" dialog are drawn normally and the button reads `K1447 tap 1` while the plain loop spins. It is a still image: one counted increment, not sustained interactivity.

CPU (`top -b -n 2 -d 3`, second iteration, renderer plus app process; the figures also include the measurement's own `sh`/`grep` lines, worth 0-1 point): idle 3.3-4.6%, and **100.6-102% during every hang shape**, which `top` attributes to the renderer process, not to the app's own. After `terminate()`, run 4 took four back-to-back windows per shape, each a 3 s window ending at the time given:

| Shape | during the hang | window ending +3.6 s | +7.2 s | +10.8 s | +14.4 s |
|---|---|---|---|---|---|
| A plain loop | 101.2 | 54.2 | 22.9 | 9.3 | 20.6 |
| B `pcall` loop | 102.0 | 50.9 | 4.2 | 4.3 | 5.6 |
| C `__gc` finalizer loop | 100.6 | 49.9 | 2.6 | 3.9 | 3.3 |
| D slow `string.find` | 101.6 | 50.2 | 5.6 | 4.5 | 2.9 |

**No shape is ever near one core again after the kill**, which is what the gate asks. Two readings need stating precisely rather than smoothing over:

- The first window after every kill sits at about half the hang reading (49.9-54.2 against 100.6-102), uniformly across all four shapes. That window covers roughly 0.5 s to 3.6 s after the kill — `top` starts about half a second after the kill call — so it accounts for about 1.5 core-seconds of work in a 3 s span. **What that work is was not determined**: a thread running on for a second or two, Chromium tearing the Worker down and releasing a wasm heap, or a window artefact all fit. A later row should time it directly, for example with a monotonic in-Worker heartbeat whose last message dates the stop.
- Shape A then read 22.9, 9.3 and 20.6 instead of settling like B, C and D, with the renderer at 19.0% in the last window. Run 3, which took a single window 6-9.6 s after each kill, likewise read 65.6% for A and 2.6-4.6% for B, C and D. So **A showed a non-idle residual after the kill in both runs that measured it, and B, C and D in neither.** It is an order of magnitude below the hang and never approaches a core, so the kill is not in doubt; the residual is unexplained, and no hypothesis in this document is evidenced.

**DV-1447-2, 20 kill cycles (run 5, `note9-cycles-result.json`).** Run 1 also ran this row and its figure is void: it summed `top` RES over the package-name filter above, so it watched the app's shell and two helper processes and never saw the ballast at all — its "peak" during a live 24 MiB-ballast Worker (266.0 MiB) was *below* its own idle baseline (270.1 MiB). Run 5 measures the renderer by pid. Each cycle is a fresh Worker that allocates a 24 MiB Lua ballast string (`string.rep("x", 24 * 1048576)`) then runs `while true do end`, killed 400 ms later:

- Renderer RSS (pid 18609, **the same pid at baseline and at the end**, so the renderer did not restart and "recover" memory by dying): 212.8 MiB baseline, 328.3 MiB peak during a live cycle, **206.4 MiB after the 20th cycle** plus an 8 s settle, a `HeapProfiler.collectGarbage` and a second settle. Net −6.4 MiB against 480 MiB of ballast allocated and discarded.
- The +115 MiB peak over baseline is the sensitivity check this row needs: the metric does move with the Worker's memory, so a per-cycle retention would have shown. The peak also holds steady rather than climbing (327.4, 328.3, 319.0, 318.5 MiB at cycles 5, 10, 15, 20).
- `dumpsys meminfo` for that renderer pid: TOTAL PSS 163,399 KiB before, 150,709 KiB after; native heap 1,292 KiB before, 1,328 KiB after.
- Engine ready 487 ms on the first cycle, then 248-345 ms, with no upward drift across the 20.
- The app's own (non-renderer) process rose 262.7 to 272.5 MiB across the run while the renderer fell, for a net +3.1 MiB over all four processes. The Worker does not live in that process, so it is not part of the leak claim either way; it is in the JSON and a reader will see it.

Battery 100% throughout, 31.1 °C at the start of the first run and 33.2 °C at the end of the last, so no thermal-throttling window applies.

## Limitations

- The 20-cycle leak rows are process-level private-bytes/RSS measurements, not allocator audits: they bound the leak per cycle, they do not prove zero bytes retained.
- Kill latency is not measured on either platform. The Note 9's half-core first window bounds the work at about 1.5 core-seconds in the 0.5-3.6 s span after the kill; the PC's window starts 1.5 s late, so it bounds run-on only at under about 2 s. Nothing distinguishes a thread still running from Chromium tearing one down.
- Shape A's post-kill residual on the Note 9 (65.6% in run 3; 22.9% and 20.6% in run 4) is unexplained.
- Perf numbers are soft (MC-7895) and PC numbers are best-case hardware: the engine-ready times above are a floor, not a budget for #1447.
- The spike exercises `terminate()` only. The count-hook early error, the environment allowlist, the in-Worker serialization and 64 KiB cut, the consent hash and the `.rtb` consent clear are all untested here and stay open in the re-plan.
- The harness injects its own Worker into the app page; it does not exercise any app code path that would create such a Worker, because none exists yet. Blob-URL module Workers were used so one bundle runs on both platforms; a shipped implementation would create the Worker from a built asset URL, which is a narrower case, but it is not what was measured.
- Two of the five device runs produced numbers that looked like a pass and meant nothing — 0% CPU during a saturated hang, and a −1.1 MiB "no leak" on processes that never held the data. Both were caught by asking what the sampled process set actually contained, not by a number looking wrong. A later stage measuring this subsystem should assume the same trap.
- The Android rows reused the #1458 session's MEASURE release APK (`6b8993a10`) instead of building one for this branch. The spike tests wasmoon and the Worker, which that branch does not touch, and the artifact's provenance is recorded above; a row that depends on branch code must not reuse it.
- Mobile-data state was not read on the device (Wi-Fi off and no validated network were).
