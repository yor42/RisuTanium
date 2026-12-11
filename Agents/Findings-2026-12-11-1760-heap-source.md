# Findings 2026-12-11: heap source for MEASURE builds and device rows (#1760)

Measurement and tooling only; no application code or guard change. Decision MC-10520 (`Agents/mc/1760.md`).

## Setup (MEASURED)
- Code: origin/main `dab3af3e1` (tools unchanged since CHORE-664); APK `risu-devbatch\measure-signed.apk`, sha256 `2DB57103846FF9A0984E68EBC8852BF9473DECFDFE0A198B27B7D3ED62AB65B3` (the device batch's signed MEASURE build, from main `7e0535e23`), fresh install by the reset helper, empty synthetic app.
- Phone 2, serial `2ac80128013f7ece`, Note 9 SM-N960N, Android System WebView `com.google.android.webview` 156.0.8078.47. Lease `r1760` (queued behind two holders), device-runner dispatch `t1760-dev1`, port 6311, helper start/end both `ok`, end census equal to the baseline, Wi-Fi off at start and end. Raw result: `%TEMP%\risu-1760\run\result.md` (scratch, not in the repository).
- Dispatch bookkeeping: `finish --id t1760-dev1` was run without `--status`, so the controller recorded the dispatch as `failed`; the run itself completed (rows R0-R5, no refusal). Not corrected (no verb to reopen).

## Candidates
| Source | Works on Note 9 WebView 156 | Measures | Noise | Guard (adbg) |
|---|---|---|---|---|
| `performance.memory.usedJSHeapSize` | Reads, but constant **21,700,000** at idle, after 300k-object alloc, after 50 MiB ArrayBuffers, after release (MEASURED); `JSON.stringify(performance.memory)` is `{}` | nothing usable | n/a | n/a (in page) |
| CDP `Runtime.getHeapUsage` (`heap-read.mjs`) | **Yes** | renderer V8 heap used/total bytes, plus DOM nodes/documents/listeners | 13.26 to 13.34 MB over 5 reads taken after a collection (about 0.1 MB); two reads before a collection 13.79 and 13.82 MB | allowed: `forward --no-rebind tcp:<own> localabstract:webview_devtools_remote_<pid>` and `forward --remove` (r21 kit forms) |
| CDP `HeapProfiler.collectGarbage` (`--gc`) | **Yes** | retained size after collection (13.84 to 13.25 MB idle; 13.36 to 13.25 MB after dropping the 300k objects (26.5 MB peak before the release)) | low | same forward |
| CDP `Memory.getDOMCounters` | **Yes** (nodes 1141, documents 2, listeners 114 constant at idle) | DOM size | none | same forward |
| `dumpsys meminfo` PSS (`meminfo-snapshot.ps1`) | **Yes**; app and owned sandbox sections both found | whole-process PSS; the **sandbox** (renderer) block: JS, ArrayBuffer and native memory land in its `privateOther` and `totalPss`, not its `javaHeap` row (about 1 MB throughout) | high on the sandbox: idle 152.3, 138.2, 138.3 MB over three reads 5 s apart (14 MB first-read drift); app block 200 to 202 MB, steady | allowed (`dumpsys meminfo`, form used by `meminfo-snapshot.ps1` and #1715) |
| `/proc/<pid>/smaps_rollup` | NOT RUN: guard allows only `oom_score_adj`, `cgroup`, `stat` under `/proc` (`adbg.mjs` header and `cat` rule) | would give PSS without dumpsys | n/a | **refused by design**; a guard change is not this ticket's |
| `performance.measureUserAgentSpecificMemory` | NOT RUN. Needs `crossOriginIsolated`; a search of `server`, `src-tauri/tauri.conf.json` and the vite config found no COOP/COEP header (INFERENCE: the page is not isolated). Changing app headers is out of scope | would be a whole-agent memory breakdown | n/a | n/a |

## Load response (MEASURED, same session)
| State | CDP heap used / total (MB) | sandbox PSS (MB) | app PSS (MB) | `performance.memory` |
|---|---|---|---|---|
| idle (before GC) | 13.8 / 17.8 | 151.3 (first read), 138.2 settled | 208.6, then 200.3 | 21.7 |
| +300,000 V8 objects | 26.5 / 38.6 | 159.4 | 199.0 | 21.7 |
| +50 MiB ArrayBuffers | 26.6 / 28.9 | 202.7 | 198.9 | 21.7 |
| both released, then `--gc` | 13.4 to 13.25 / 16.5 to 14.6 | 137.1 | 198.9 | 21.7 |

Reading: the CDP heap sees V8 allocations (+12.7 MB, matching 300k small objects) and returns to the idle value after `--gc`; it does not see ArrayBuffers (+0.04 MB). The sandbox PSS sees both (+21 MB for the objects, +43 MB for the buffers) but its noise (about 14 MB between idle reads) is as large as a small V8 delta. The app-process PSS does not respond to page memory. These are single-phone, single-run numbers on a Note 9 (hardware floor, not a ratio argument); they establish the mechanism, not a threshold.

## Recommendation (MC-10520)
Report two numbers per heap row: **retained JS heap** from `heap-read.mjs --gc` (before, peak sample, after) and **sandbox PSS** from `meminfo-snapshot.ps1` (median of at least three reads; peak from `pss-sampler.ps1`). Never `performance.memory`. Documented in `Agents/Tools/device/README.md` ("Heap source for MEASURE probes and device rows"). No new guard form is named, so `BRIEF-TEMPLATE.md` is unchanged: the forward forms go in the row's own forms in section 2, and the tools route their own adb through the guard.

## Limits
- One phone, one run, an empty app: absolute values for a loaded library will differ. The peak between two heap reads is not seen; a row that needs the peak must sample (heap-read in a loop outside frame runs, or an in-page `performance.now()` probe that calls nothing heavy).
- A forced collection changes the state under test; read the no-`--gc` peak first, `--gc` last.
- `smaps_rollup` and `measureUserAgentSpecificMemory` were not tried; reasons above.
