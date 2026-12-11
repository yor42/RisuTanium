# Agents/Tools/lua-worker: acceptance harness of the pure-script Worker (#1447 Stage A)

Apparatus, not application code and not part of any build: nothing in `src/` imports it, and it holds no `*.test.*` or `*.spec.*` file (the root vitest glob would collect them; see `../README.md`). Every output goes under `%TEMP%` (default `%TEMP%\lua-worker\out`); the scripts refuse an output path inside the checkout. CI skips `Agents/**`, so none of this runs in CI.

The Lua sources are the ones the unit tests use: `src/ts/process/mcp/script/tests/luaFixtures.ts` (Node 24 type stripping loads it from the `.mjs` files). The code under test is the production host, Worker shell and glue asset.

## Files

| file | job |
|---|---|
| `pc/index.html`, `pc/entry.ts` | the scratch page; it imports the real `createScriptHost` and `SCRIPT_CAPS` and exposes `window.__luaHarness.run` |
| `pc-build.mjs` | a production Vite build of that page with the repository `vite.config.ts` (`node pc-build.mjs [--out <dir>]`) |
| `pc-serve.mjs` | a loopback static server (`node pc-serve.mjs <dir> [--port 6301]`), a background job |
| `pc-run.mjs` | P1 over CDP |
| `device-run.mjs` | one device or PC row through `__risuScriptMeasure` over CDP |
| `device-procstat.mjs` | the D3 loop over `/proc/<pid>/task/*/stat` |
| `rss.mjs` | renderer RSS by pid |
| `webview2-run.mjs` | D2, D4 and D5 on the desktop MEASURE release exe (WebView2), over CDP (#1719); see `Agents/Findings-2026-12-11-1719-webview2-worker-rows.md` |

Device calls go through the guard (`docs/workflow/live-checks.md`): set `LUA_HARNESS_ADB` to the JSON array of the `adbg.mjs` command line up to and including its `--`. The tools never call `adb` directly. Lease the device, use synthetic data only, and run one device-runner subagent per run.

## P1, the PC row (acceptance)

1. `node pc-build.mjs`, then `node pc-serve.mjs <out>` as a background job.
2. `node ../chatshell-cdp/launch-chrome.mjs` as a background job (loopback-only proxy, fail closed).
3. `node pc-run.mjs --page http://127.0.0.1:6301/`.

Legs: `return 2+2` gives `4`; the environment in the real Worker (removed names are nil); shapes A, B, C' and D at the real 10 s cap end `time-cap` while the page answers a CDP evaluate about 5 s in; Chrome tree CPU during the hang and in three 3 s windows after the kill (recorded; the spike's windows); the glue request is seen and is a `glue-*.wasm` asset (this leg fails if the Worker interception missed); no request left the loopback origin. A hang leg passes only if the control leg returned `4` in the same run and the Chrome tree used at least 0.5 core during the hang, so a Worker that never ran cannot pass. The run uses `Target.setAutoAttach` with `waitForDebuggerOnStart` and `flatten`, enables `Fetch` with pattern `*` on the page, tries `Fetch` and `Network` on every Worker session, and always sends `Runtime.runIfWaitingForDebugger` even if an enable fails (printed as `INFO attached`); the glue and no-request legs record what saw the requests and any blocking limitation.

## Device rows (Note 9, MEASURE build)

Install a release-profile MEASURE build (`VITE_RISU_MEASURE=1`) of the A branch. `device-run.mjs --row <row>` calls `__risuScriptMeasure.run` (the device carries RSS and the ending kind only; the linear end size and the refusal counts come from the in-process A4 rows for the same fixture, and that the device ends the same way is INFERRED from the identical Wasm and Lua program, not measured) (`D-pre` is `typeof __risuScriptMeasure === 'object'`; the script reports `missing` when it is not). The renderer is the process whose cmdline holds `sandboxed` or `webview`: read it by pid and check every metric against a window known to be busy.

| row | what | label |
|---|---|---|
| D-pre | `__risuScriptMeasure` is an object on the Android MEASURE APK | binding; if not, the plan's C-4 fallback applies |
| D1 | Wi-Fi and data off; `control` gives `ok '4'`; the glue is fetched from the app origin; the SHA-256 of that asset equals `node_modules/wasmoon/dist/glue.wasm`; no request leaves the app | binding; `wallMs` soft (MC-7895) |
| D2 | `hang:A`, `hang:B`, `hang:Cprime`, `hang:D` at the real caps; a CDP touch about 5 s in | binding: `time-cap`, the touch is answered, renderer CPU about one core during the hang and not back at a saturated core after the kill; shape A residual is recorded, not judged |
| D3 | `device-procstat.mjs` during shapes A and D | diagnostic, no pass rule |
| D4 | 20 `kill-cycle` rows, RSS at baseline, peak and end | sensitivity only: the peak must move |
| D5(i) | `stair` (`timeMs` 60 000) | binding: renderer survives, RSS peak at most the control's plus 128 MiB; ending kind, time and RSS recorded (linear end size and refusal counts: in-process A4 rows, device equality INFERRED) |
| D5(ii) | `stair-caps` | same binding rule; which ending came first recorded (`memory` is "not reported" on `time-cap`) |
| D5(iii) | `control` RSS peak in the same session | recorded |
| D5(iv) | `corpus:lines x20000` and `corpus:1 MiB text by 1 KiB with index` | binding: the ending is not `memory-cap`; time soft, `time-cap` acceptable |
| D5(v) | `uncaught40`, `pcall40`, `churn` | binding: ending kinds (`memory-cap`; ok `survived:false:not enough memory`; ok `8388608`) and the renderer survives; within 1 s is soft (MC-7895); RSS back near baseline is recorded |
| D9 | `hang:D`, send the app home for 30 s, return; record `t1 - t0` and renderer CPU while backgrounded | recorded; a late timer with a busy core goes to the maintainer as the background question |

Ticket stop rule: any hang shape that survives `terminate()`, or D5 over the binding RSS rule, stops the ticket. There is never a main-thread fallback.
