# Rust feasibility Slice 0: Note 9 device rows N5, f, c (2026-11-30)

Ticket #1011 (Refs only; nothing here closes #1011, #190 or #949). Follows `Findings-2026-11-29-rust-migration-feasibility.md` section 4. These are records, not decisions: D2, D6 and D7 stay open for the maintainer.

## 0. Evidence base

- Diagnostic code: branch `claude/1011-slice0`, APK built from `8b6fe8172` (dirty=false, as reported by lane A), release build re-signed with the persistent test key, signed APK sha256 prefix `2b44952c...ed88` (`apk-readback match=yes` on every run). The diag code is reverted on the branch before this PR (MC-5430) and never merges to main.
- Device: Note 9 SM-N960N (phone 2), Android 10 (SDK 29), WebView 156.0.8078.47, synthetic fixture only, Wi-Fi off, USB attached and powered (battery 100 %), one device session (Device run 12). Raw runner records are in `Agents/stages/1011/slice0-results/`; the runner recorded observations and judged nothing.
- Fixture: `fixture.bin` 1,610,612,736 bytes, sha256 `b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae` (checked on the PC and on the device), 144 ranges, 1,100,021,776 bytes per loop. The probe copies the ranges to a scratch directory with `sync_all` per file, deletes the previous loop, and records counters and a 1 Hz JSONL sample natively.
- Probe tests: `cargo test --lib diag_copy_probe` 19 passed. Kotlin compiled on the build. The Kotlin unit test K1 and the Kotlin mutants M21/M22 were NOT run.
- Resolved on the build (reported by lane A, not re-checked): tauri 2.12.7 (the recipe expected 2.12.1), tauri-runtime-wry 2.12.5, tauri-plugin-fs 2.6.0, tauri-plugin-dialog 2.8.1, sha2 0.10.9.
- Labels: MEASURED (a recorded number, n shown), VERIFIED, INFERRED, UNKNOWN. Every device number is n=1 per row, one phone, USB attached.

## 1. Results

| Row | Condition | Observation (MEASURED, n=1) |
|---|---|---|
| N5-path | fixture by path (app external cache dir), arm fgs (KeepAliveService dataSync), screen off 200.9 s | Native copy ran through the whole hidden window: 21 loops wholly inside it, 8.9 to 9.4 s copy time per loop (visible loops 2 to 4 about 9.1 s), largest gap between progress updates 1151 ms, `suspendedMs` 0 to 1, pid unchanged, state `running` at wake. Rate 23.1 GB / 189.98 s = 121.6 MB/s hidden, 120.5 MB/s visible. Loop 1 (cold) 8.83 s. |
| N5-SAF | `content://` URI from the dialog plugin picker (maintainer tap), fgs, 202.1 s | Same: opened once in 23 ms, 21 loops wholly hidden, 122.5 MB/s, largest gap 1126 ms, job still running at wake and until cancelled, pid unchanged. The picker reply was a bare JSON string `content://com.android.providers.downloads.documents/document/msf%3A6038`. |
| f | SAF descriptor, page `location.reload()` at +30 s, then 141.9 s screen off | The job and runId survived the reload (loop 4 to 5, files 458 to 673 across it, 1 Hz samples continuous, largest gap 1138 ms). The page boot stopped KeepAliveService, as Gate 1 finding F1 predicted (absent at the first read after reload); `arm('fgs')` restored it. Hidden rate 121.4 MB/s. |
| c, arm none (no FGS) | path, screen off 202.2 s, `dumpsys battery unplug` view | Job kept running with no foreground service, pid unchanged, no gap over 1.15 s. Hidden loops 10.6 to 11.1 s (101.8 MB/s) against 123.3 MB/s visible: 17 % slower, n=1, unexplained. Minutes after the arm's measured window the app process was gone and the launcher showed (cause not determined; did not recur in the later runs). |
| c, arm fgs | same | 122.7 MB/s hidden, largest gap 1132 ms. |
| c, arm fgs-wakelock | same, PARTIAL_WAKE_LOCK held | 122.8 MB/s hidden, largest gap 1185 ms. The wake lock (acquired about 4 min earlier) was visible in `dumpsys power` at wake. |

## 2. What this answers

- **N5 (decides #190, candidate 1):** a native-only copy from an open descriptor ran through a hidden, screen-off window longer than 120 s with the page untouched, at a steady rate (path case n=1, SAF case n=1, USB attached). It also continued without the foreground service in the none arm. This meets the necessary condition of section 3.2 of the feasibility study; it does not close #190, because the database decode and commit tail still run in the page.
- **Rate (candidate 1 gain):** about 120 MB/s native with sync per file, against the page-driven loop of about 13 MB/s on export (different workload and direction; a ratio only, ESTIMATED, not a like-for-like import figure). The MC-328 per-file-sync figure of 43 MiB/s was measured another way in `/data/local/tmp`; the probe rate is higher. Loop 1, read cold, was 8.8 to 10.2 s against 8.9 to 9.4 s for later loops (up to about 13 % slower in the c-none and f runs), which argues against a large page-cache effect (INFERRED; the effect of `posix_fadvise(DONTNEED)` on this filesystem was not checked).
- **f:** a descriptor opened natively once (23 to 50 ms, one UI-thread hop) from a picked `content://` document survives a page reload, because Rust owns the `File`. The page's own boot stop of the keep-alive service is real: a design that depends on the service must re-arm it after a reload.
- **c:** the CPU-suspend half is INCONCLUSIVE: `suspendedMs` was 0 in every arm because USB held the CPU awake, so a wake lock could not show a difference (the Gate 1 F5 rule). Variant U (cable out) was not run. No arm showed a progress gap over 1.2 s. The half of c that asks about the page's 60 s freeze edge is NOT answered: these rows deliberately ran no page JavaScript during the hidden window, so whether the page froze in these runs is UNKNOWN.

## 3. Not shown, and anomalies

- Not run: unplugged screen-off and Doze (row h), Android 15 `onTimeout` (row i), hash in the same pass (`hashOnPass` was never enabled), the whole `.bin` import, a real container, content providers other than the Downloads provider, other phones and WebView versions, rows N6 to N9.
- The none-arm process disappearance and its 17 % slower hidden loops are unexplained single observations; do not interpret them.
- The runner's record spells the wake-lock tag `risutanium:diagNumbers`. The source tag is `risutanium:diag1011`. On the pinned signed APK (sha256 prefix `2b44952c4628`) the dex holds `risutanium:diag1011` and no `diagNumbers`, so the record's spelling is a transcription artifact (VERIFIED on the APK; how the artifact arose was not traced). **Corrected 2026-12-01: the "transcription artifact" claim is wrong, see section 6.**
- Runner deviations with no effect on data or lease: `battery unplug` used in the N5-SAF row by script reuse, one refused lease renew from a stale helper, samples read over CDP timed out in the first run (JSONL pull substituted as the brief allowed), and `typeof window.__risuDiag1011` is `'object'`, not `'function'` (brief wording; `arm` is a function).

## 4. Consequences for the open decisions (recommendations only)

- D2 (import behaviour screen-off): not decided here. The native probe kept going, but the page-side tail was not tested. Evidence still needed before planning Slice 1: row h (cable out, Doze) with the same probe, and a page-side probe through a hidden window if the page freeze edge matters to the decision.
- D7 (wake lock): no evidence that a wake lock helps; the question is untested on battery. **Superseded 2026-12-01: see section 6.**
- Slice 1 (native `.bin` import asset copy) is no longer blocked on N5 and f. It stays Tier 2 critical and unplanned until the maintainer asks for it.

## 6. Corrections, 2026-12-01 (records PR; sections 0 to 5 above are left as written)

- **Wake-lock tag (section 3).** The claim that `risutanium:diagNumbers` is a transcription artifact is not supported. The raw `dumpsys power` captures hold that spelling themselves: `run-2/fgswl-t5-power.txt` and `run-2/fgswl-t7-power.txt` (scratch, outside the repository) and `run-5/fgswl-t5-power.txt` and `run-5/fgswl-t7-power.txt`, each with `PARTIAL_WAKE_LOCK 'risutanium:diagNumbers'` (uid 10459, pkg `io.github.yor42.risutanium`), and only in the fgs-wakelock arm. What stays true: the pinned APK (sha256 prefix `2b44952c4628`) holds `risutanium:diag1011` and no `diagNumbers`. The lock is therefore the app process's own (uid and package), but where the tag text `diagNumbers` comes from is UNKNOWN: a capture-side rewrite of the digits is possible and unproven. Treat the tag as unexplained, not as a transcription error.
- **D7 (section 4).** The statement that the wake-lock question is untested on battery is superseded. Device run 13 (variant U, cable out, n=1 per arm, phone 2) measured `suspendedMs` 313699 (none), 381207 (fgs control) and 0 (fgs-wakelock), with largest progress gaps of about 61 s, 61 s and 1.1 s. That meets the condition of MC-5417 (a battery-powered test shows a benefit) for one phone, one run per arm; MC-5419 then accepted a wake lock held only while a native import runs. Doze deep idle, other phones and the page-side tail were not covered. Source for the run 13 figures: lane A's judgement of 2026-11-30, from the scratch result `slice0-u-result.md`.
