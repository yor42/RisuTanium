# Android byte bridge measurement: binary WebMessage (R3a/R3b) and the base64 write_chunk refresh (R2), 2026-12-09

Ticket #1693 (`Refs #1693`; the maintainer closes the issue). Research and measurement only: no application change is committed, nothing here is a design decision. The go/no-go on a binary channel is the maintainer's (D2 in `Agents/Findings-2026-12-01-android-byte-transport.md`). Entries of this session: `Agents/mc/1693.md` (MC-10100 to 10105).

Labels: MEASURED = a number read from a raw result file named below; INFERRED = reasoning, not shown by a measurement; UNMEASURED = no data.

## 1. Build, device, method

| Item | Value |
|---|---|
| Source | origin/main `ba9f0f3d9` plus an uncommitted diagnostic Kotlin change in a scratch worktree (`DiagBinary.kt`, about 68 lines, and a short branch at the top of `HostMessageListener.onPostMessage`). Not committed, not in this PR. Rust, JS and `Cargo.lock` (tauri 2.12.1, wry 0.57.1, copied from the main checkout's untracked lock) are the unmodified main ones, so `write_chunk` is the shipped code. |
| Build | `build-apk.ps1 -Kind release -Measure` (MEASURE label, no `-MeasureFeature`, so the Rust `write_chunk` path is the production `chunked_io`). Unsigned sha256 `34F8CD5E155ACBE6C09CCA9D56758650428A3C1FC1AE591191DC71CE27CB8705`; signed with the persistent test key by `sign-install.ps1`, signed sha256 `4A1FE9CD39313371951B7A18B300A6614CE2EB5F834EA3AE47951BD24A7AE6CD`. Not a release build. |
| Device | Note 9 phone 1, serial `29f3cde9193f7ece`, model read back as SM-N960N, Android 10 (`run1\result-q1.md`). Phone 2 was leased by another ticket. Wi-Fi off at start and end of every run (`net-status`). |
| WebView | `com.google.android.webview` 156.0.8078.47 (reported by the page and by logcat, `run1\q1-info.json`, `run1\q1-logcat.txt`) |
| Method | Rows ran through `device-runner` subagents under one lease (`p1693-n9`) and the guard. The page side is CDP-evaluated scripts (`%TEMP%\r1693\scripts\`: `prelude.js`, `q1-info.js`, `q2-body.js`, `q3-body.js`; `q2.ps1`, `q3.ps1`, `common.ps1`). Synthetic random bytes, scratch keys `modeldata/risu-1693-*`, removed with `app_fs_remove` after every sample. |
| Memory tool | `Agents/Tools/device/pss-sampler.ps1` at `-SleepMs 500` (about 1.1 s per cycle in practice, 29 and 86 samples). It reports **PSS** (KiB) of the app process and of its WebView sandbox process, not RSS. |
| Thermal | Battery 31.2 to 31.7 C before and after every run (`run8\q2.log`, `run3\q3.log`); the 34.0 C cooling gate never triggered, so no run was delayed. |
| Caveats | One phone, one session, best-case hardware class for the project's floor (the project's low bar is this same Note 9, so these are its own numbers, but it was on USB power with the screen on and Wi-Fi off). The base64 chunk size and the binary message size are not tuned. Absolute numbers do not carry to other phones; ratios inside one run are the evidence. |

Run incidents, so a reader can judge the data: (1) the first Q2 attempt hung because the phone's screen had gone off between runs, and a page whose screen is off does not run timers or receive messages (`run2`, `run4`: 900 s and 120 s CDP timeouts, no data); `Launch` in `common.ps1` now sends `KEYCODE_WAKEUP` and the later runs are clean. (2) The next attempt (`run6`) failed on my script, which sent a write id that was not 16 lowercase hex digits (`refused write id`); fixed, rerun as `run8`. No guard refusal and no device incident in any run. All data below come from `run1`, `run5`, `run8` and `run3`.

## 2. Q1 (R3a): does the Note 9 WebView accept an ArrayBuffer on the existing channel

MEASURED, `run1\q1-info.json`, `run1\q1-logcat.txt`:

- `WebViewFeature.isFeatureSupported(WEB_MESSAGE_ARRAY_BUFFER)` = **true** on WebView 156.0.8078.47.
- With the unmodified `addWebMessageListener(webView, "__risuTaniumHost", {APP_ORIGIN}, listener)` registration, a page `__risuTaniumHost.postMessage(arrayBuffer)` reached `onPostMessage` as `TYPE_ARRAY_BUFFER`; `getArrayBuffer()` returned the right length for 1 B, 1000 B and 65,536 B, and the length echo came back to the page on the same channel. `run5\q2probe.json` extends this: 64 KiB through 8 MiB (9 sizes) all echoed the exact length.
- The existing listener still drops non-string messages (`HostMessageListener.kt` `dispatch`, `message.type != TYPE_STRING`): only the diagnostic branch handled the binary message. The `isMainFrame` and app-origin checks ran first, so the receive was inside the same origin and frame restriction as today's string messages (by reading of the code, `onPostMessage` begins with `acceptsBridgeMessage`; no iframe case was exercised).

So the gate "the feature exists on this phone" is passed. Q2 and Q3 ran.

## 3. Q2 (R3b): binary page-to-native write against base64 `write_chunk`, same session

What each arm times (the two arms do **not** do equal work, see the caveat):

- Binary: `postMessage(ArrayBuffer of S bytes)` to the diagnostic listener, which calls `getArrayBuffer()` and copies it once into a reused direct `ByteBuffer`, then posts the length back. Timed from the page's `postMessage` to the ack. No JNI call, no Rust, no disk.
- Base64: the page encodes S bytes with a copy of `bytesToBase64`, calls `write_chunk` once (new key, `offset 0`, `last: true`, `durable: false`, so the call includes the temp file, the rename and the per-sample cleanup is outside the timer), awaits the answer. Encode is inside the timer.

n = 1 discarded warm-up + 5 measured per size per arm, arms alternating within a size (`run8\q2-result.json`, `q2.log`, script `q2-body.js`). MiB/s per sample, medians in bold:

| Size | Binary MiB/s (5 samples) | Base64 `write_chunk` MiB/s (5 samples) | Ratio of medians |
|---|---|---|---|
| 1 MiB | 86.2, 52.4, 43.5, 71.9, 62.5 (**62.5**) | 6.6, 4.3, 4.5, 4.2, 9.6 (**4.5**) | 13.9x |
| 4 MiB | 78.6, 78.3, 79.8, 73.9, 161.9 (**78.6**) | 9.3, 8.7, 8.3, 9.4, 9.0 (**9.0**) | 8.7x |
| 8 MiB | 100.9, 105.5, 100.0, 146.3, 322.6 (**105.5**) | 13.1, 12.8, 14.4, 21.0, 29.5 (**14.4**) | 7.3x |

The fifth sample of the 8 MiB rows is much faster in both arms (at 4 MiB the base64 fifth sample, 9.0 MiB/s, is not faster); the medians do not use it. Base64 breakdown at 8 MiB (ms, five samples): encode 118, 125, 134, 68, 42; invoke 493, 501, 421, 313, 229.

Main-thread cost, MEASURED in the same runs:

| Size | Longest `onPostMessage` (getArrayBuffer plus copy), 5 samples | Longest gap between `Choreographer` frame callbacks during the message (one frame is 16.7 ms), 5 samples | Page `longtask` entries during the binary arm |
|---|---|---|---|
| 1 MiB | 0.62 to 1.10 ms | 0, 16.8, 16.8, 0, 0 ms | none |
| 4 MiB | 2.19 to 4.34 ms | 16.8 to 33.4 ms | none |
| 8 MiB | 1.83 to 6.79 ms | 16.7 to 50.1 ms | none |

(A `0` gap means the frame callback saw no frame while the screen was static; it is not a faster message.) The whole run had one page `longtask`, outside the binary arms. The Kotlin hold time and the frame gap are different measures: the hold is the work inside the listener on the Android UI thread; the frame gap also contains the WebView compositor and the time the message took to arrive on that thread.

### D3 as numbers (the maintainer decides)

D3 of the 2026-12-01 doc: take B only if R3b is at least 3 times the best R2 serial rate at the same chunk size and no single 4 MiB message holds the main thread over 50 ms.

- Hold, 4 MiB: 2.2 to 4.3 ms in the listener, 16.8 to 33.4 ms longest frame gap. Both are under 50 ms in all five samples. (The 8 MiB frame gap reaches 50.1 ms in four of five samples, i.e. three missed frames; D3 names 4 MiB.)
- Rate, 8 MiB chunk: binary median 105.5 MiB/s against the base64 serial rates of section 4 at the same 8 MiB chunk: 21.8 to 22.1 MiB/s strict serial (A) and 23.5 to 27.3 MiB/s with the next chunk pre-encoded (A2, the shipped writer's shape). Ratio **3.9x to 4.8x** against A2 and A, and 7.3x against the single-call Q2 base64 arm. At 4 MiB the comparable R2 base64 figure was not measured at that chunk size in Q3 (Q3 uses the 8 MiB constant); the Q2 same-session base64 4 MiB figure is 9.0 MiB/s (8.7x).
- Both ratios clear the 3x line with the base64 side measured in this same session on this phone. The margin against the best production-shaped serial figure (A2 at 256 MiB, 27.3 MiB/s) is 3.9x, not a large one, and the binary side lacks the work a real write needs (below).

What the binary arm leaves out, so the ratio is an upper bound for the real design: the JNI hand-off and Rust staging (INFERRED: at least one more memory copy of S bytes in native memory, roughly the cost of the 8 MiB copy this diagnostic already does inside `holdUs`, 1.8 to 6.8 ms), the disk write and fsync on the commit step (the base64 arm includes its disk write; the 2026-12-01 doc recorded native disk copy at about 120 MB/s, so a binary path that also reaches disk is bounded near that), per-message bookkeeping (write id, offset, length check), and any interaction with a busy page (the page was idle in these samples). Per-message ordering against the commit invoke was not exercised. These are UNMEASURED.

## 4. Q3 (R2 refresh): current base64 write throughput at the 8 MiB constants

What ran: the production protocol driven from CDP (`__TAURI_INTERNALS__.invoke('write_chunk' ...)`, random 16-hex write id, offset = bytes sent, 8 MiB chunks = `tauriByteTransport.ts` `WRITE_CHUNK_BYTES`, `last: true` on the final chunk, `durable: false`, base64 encoded inside the timed loop with a JS copy of `bytesToBase64`; `q3-body.js`). This is the same method as `Findings-2026-12-03-phone-7-measure.md` M1-d1, which is the only reason the numbers compare. Three arms, n = 3 each, rotating A, A2, B inside each repetition:

- A: strict serial, encode, send, await, next.
- A2: serial `write_chunk` calls, with the next chunk encoded while the current one is in flight (the shape of `bccb6be64` / #1248 as read by the 2026-12-09 audit; the shipped `createChunkedWriter` itself was not called, because the page cannot import the bundled module).
- B: four files of S/4 written at once, each serial (the cross-file ceiling).

Single 64 MiB file and single 256 MiB file (`run3\q3-64-result.json`, `q3-256-result.json`), MiB/s per run, medians in bold:

| Arm | 64 MiB | 256 MiB |
|---|---|---|
| A strict serial | 16.6, 22.1, 21.8 (**21.8**) | 20.3, 23.1, 22.1 (**22.1**) |
| A2 serial, next chunk pre-encoded | 21.9, 24.4, 23.5 (**23.5**) | 27.2, 27.3, 28.2 (**27.3**) |
| B four files in flight | 30.6, 31.4, 26.6 (**30.6**) | 31.0, 31.8, 31.0 (**31.0**) |

Wall time, 256 MiB: A 12.6, 11.1, 11.6 s; A2 9.4, 9.4, 9.1 s; B 8.3, 8.1, 8.3 s. Per 8 MiB chunk (256 MiB, first repetition): A invoke median 296 ms (max 503), encode median 67 ms; A2 invoke median 279 ms (max 560), encode 34 ms; B per-file invoke medians 958 to 991 ms with four in flight.

"4 in flight" here means four independent files. The ticket's phrase "4-in-flight write_chunk throughput" has no meaning for one file, since the chunk protocol requires contiguous offsets (a same-file overlap needs the Rust contract change that the phone-7 report left open and no command exists); that arm was not run.

Memory, PSS sampled at about 1 Hz during the writes (`run3\pss-64.tsv`, `pss-256.tsv`, columns unix ms, app KiB, sandbox KiB; window per arm from each sample's `startedAt` and `ms`):

| | Idle before (first three samples) | Peak during a 64 MiB write (all arms) | Peak during a 256 MiB write (all arms) |
|---|---|---|---|
| App process PSS | 249 MB | 334 MB | 350 MB |
| WebView sandbox (renderer) PSS | 124 MB | 409 MB | 601 MB |

The renderer is the one that grows: about +285 MB (64 MiB runs) and +467 MB (256 MiB runs, 134 MB idle) over idle; app process +85 to +110 MB. Per arm, the renderer peak in the 256 MiB series was 503 to 558 MB for A, 503 to 601 MB for A2 and 319 to 525 MB for B (windows hold up to 12 samples; the 64 MiB arms hold 0 to 3, so their per-arm peaks are weak and only the whole-run maxima above are quoted). A 1 Hz sampler can miss a short peak, so these are lower bounds on the peaks. The sampler's own adb calls load the phone (the phone-7 report made the same remark).

### Against phone 7 (context only)

`Findings-2026-12-03-phone-7-measure.md` measured on phone 2: serial 15 to 16.6 MiB/s and four files in flight 62.4 MiB/s at 1 GiB (42 to 58 MiB/s at 64 and 256 MiB). Here, on phone 1: serial 21.8 to 22.1 (A), four files 30.6 to 31.0. The ticket brief called the phone-7 numbers pre-#1171, but #1171 (`482128e8c`, 2026-12-01) is an ancestor of phone-7's build `3c3cc2909` and that report states 8 MiB chunks, so **the constants are the same and the comparison is between two phones, two sessions and two builds**, not between two constants. Serial is about 1.4x faster here and the four-file arm is about half as fast; I have no measurement that explains either (INFERRED candidates: the phone, WebView 156.0.8078.47 versus phone 2's build, Rust changes between `3c3cc2909` and `ba9f0f3d9`, sampler load, thermal state; none tested). The consequence for the decision: the cross-file gain over serial is 1.4x here (1.1x against A2) where phone 7 saw 3.9x, so the "about 4x ceiling" of phone 7 should not be quoted as a fixed property of the bridge.

## 5. What the three questions say together

1. The feature exists and works on this phone and WebView (MEASURED).
2. A binary message reached native code at 8 MiB in 74 ms in the single-sample size probe (`run5`; 24.8 to 80 ms across the five Q2 samples) and 105 MiB/s median in Q2, against 22 to 27 MiB/s for the best serial base64 write at the same chunk size and 14 MiB/s for the same-session single-call base64 arm. The binary side excludes JNI, Rust staging and disk, so the gap is an upper bound of the transport difference, not the gain of a finished writer (INFERRED, and the bounded-by-disk argument in section 3).
3. The D3 numbers both pass (hold 2.2 to 4.3 ms and frame gap at most 33.4 ms at 4 MiB; ratio 3.9x to 7.3x). Whether that meets "go" is the maintainer's: the ratio uses an incomplete binary arm, the sample is one phone and one session, and the margin against the best base64 serial figure (3.9x) is smaller than against the single-call figure.
4. The renderer (sandbox) PSS during a 256 MiB write reaches about 600 MB on this phone, of which about 470 MB is above idle. A binary route that avoids the base64 string and its `JSON.stringify` copy should reduce that, but this run did not measure a binary write of 256 MiB, so no memory benefit is claimed (UNMEASURED).
5. Not measured and needed before a design: the real JNI + Rust staging cost, ordering and loss behavior against the commit invoke, page reload or kill mid-message, a hidden or frozen page (a hidden page showed no message delivery at all in run incident 1, as invoke does), and sustained rates over many messages (n per size is five).

## 6. Reproduction and raw data

All raw files are outside the repository, under `%TEMP%\r1693\`: `run1\` (install, Q1), `run5\` (size probe), `run8\` (Q2), `run3\` (Q3, PSS tsv), `run2`, `run4`, `run6` (failed attempts, kept, superseded by `run8` and `run5`), `run9\` (end census and clear). The diagnostic file is `DiagBinary.kt.txt` there (the listener branch is only in the scratch worktree `diag\`; no patch file was saved). The scripts are in `scripts\`. No Plugin Export content was read.

## 7. State left behind

At the end, `pm clear io.github.yor42.risutanium` ran on the disposable target (exit success, `run9\result-end.md`), then the app was force-stopped; Wi-Fi was off and no reverse existed. The reset helper's `end` stopped (exit 3, "no start baseline ... in the run folder") because the start baseline lives in `run1`, not the end run's folder; it released the lease without `--clean`, so **phone 1 showed `needsReset: true`** in a `lease-status` call the orchestrator made afterwards (MEASURED by that call; the call's output is not saved in `run9\`, and `run9\result-end.md` itself says the lease state was not re-checked) and the next holder does its own reset. No end census was compared by the helper. The diagnostic MEASURE APK, signed with the test key, is INFERRED to still be installed on phone 1 (`pm clear` does not uninstall, and no package query ran afterwards); it carries the diagnostic listener: the next holder of phone 1 should reinstall its own pinned APK (the checklist's `install -r` path). Fold 7 and Tab S9 were not touched; no adb forward or reverse of another holder was used or removed.
