# #2396 / #2462 probes F-P1 and F0 on a Note 9 (phone 1), 2026-12-21

Refs #2462, #2396, #2111. Docs only; no application code in this PR. Packet: `Agents/stages/2396/SIZING-native-restore.md` (sections 4, 7, 9). Inputs: `Findings-2026-12-20-2396-restore-background-probes.md` (P1..P5), `Findings-2026-12-20-2396-p6-audible-page.md`, `Findings-2026-12-21-2396-rtbaudible-device.md`. Labels: MEASURED (a run, evidence below), SOURCE-READ, INFERRED.

## 1. Answer

1. **F-P1: a text-reply put variant does not keep the restore writing while hidden.** MEASURED, 2 runs per arm, Home arm only: the control and the text-put arms behave the same. Writes run about 55 MiB/s in front, fall to about 22 MiB/s for about 60 s after Home, and had stopped by 68 to 75 s after Home (the `df /data` steps are 16 to 21 s long; the transition step's average puts the stop at about 60 s, INFERRED); they resume at once (about 55 MiB/s) when the app is brought back. So H1 (the b64 put reply, a JSON array, is what a frozen page never gets) is **not supported as the cause**; H2 (renderer throttle) or H3 (Blob slice reads) remain. Caveat in section 3: the variant path was not counted natively.
2. **F0: a native copy thread keeps writing while hidden and while the screen is off.** MEASURED on the same phone: a scratch native copy of small files wrote about 42 MiB/s (about 450 files/s) in front, in the Home arm (240 s) and in the screen-off arm (300 s) with the page-started keep-alive foreground service running (as in a restore), with no stall and no tick gap (largest 1-second tick 1,004 ms). Hidden speed equals native in-front speed for the first 190 s of every arm; every arm then slowed to about 32 MiB/s at the end of the first pass over the source set (section 2), so the whole-arm averages of the 240 and 300 s arms are 35 to 37 MiB/s. The wake lock was the only variable.
3. **No stall and no meaningful rate difference with or without the wake lock on this phone, but this phone is USB-powered with adb attached.** Fed arms held `risutanium:nativeImport` (PARTIAL_WAKE_LOCK, `dumpsys power`); unfed arms held no app lock (the screen-off ones only the system `DOZE_WAKE_LOCK` of DreamManager, with `mWakefulness=Dozing` and `mHoldingWakeLockSuspendBlocker=false`, and still wrote on, consistent with USB power); the Home arms had the screen on. Fed against unfed: 41.9 against 41.7 MiB/s (Home) and 43.7 against 42.1 and 41.9 (screen off, one fed run). Whether the lock matters on battery is not measured here (the earlier slice-0 run 13 stalled without it).
4. **Native in front was not faster than the page loop.** About 42 MiB/s for this scratch loop against 53 to 55 MiB/s for the page-driven restore on the same phone (df rates in the F-P1 arms); different workloads (a synthetic small-file copy against an `.rtb` restore), so the scratch loop was not faster than the page loop, nothing more. The gain of F is the hidden state (about 42 MiB/s against 0 from about 70 s after hiding), not in-front speed.
5. **Recommendation: build F** (own ticket). The maintainer's answers to the open section 9 questions are in section 5 and `Agents/mc/nativeprobe.md`.

## 2. Evidence

Build: scratch builds from `origin/main` `88847bcdc25b17520fc3eac0b34001653270ca1b`, never committed, test-signed, `-Kind release`, in a scratch worktree under `%TEMP%`. Scratch edits (all in the discarded worktree): the restore tone compiled out; `put_assets_batch_b64_text` (the same write, reply as one JSON text) plus a one-line switch in `sendB64` (`globalThis.__probeTextPut`); a native module `probe_f0.rs` (make 80,000 synthetic files of 4 KiB to 1 MiB, mean about 96 KB, about 7.7 GB, in a flat directory; copy loop with 4 workers: read the file, write a temp file, `sync_all`, rename into the destination; byte and file counters; 1 s sampler); the byte counter of the F0 job read by the existing `nativeImportCopiedBytes` JNI poll when no import runs (so a fed arm takes the lock through the unchanged `NativeImportKeepAlive` policy, an unfed arm publishes -1); a page hook `window.__npKA` returning `keepAliveHost()` so a CDP session can start the keep-alive service the way the page does. Build 1 (APK sha256 `6EE0A7DF1FF42039BD2D52787C355DBFC2251A0631C994DD5152968A3F888899`) served F-P1; the bridge check showed no `__risuTaniumKeepAlive` object (the host uses a channel), so build 2 (sha256 `B0960D90FA6D46A996438499B1AF4FBEFFC836236FEDF9D9C615307BD33D324F`, the `__npKA` hook added) served F0. Device: Note 9 phone 1 (`29f3cde9193f7ece`, Android 10), leased through workflow-control, all adb through adbg, Wi-Fi off read back at start and end, synthetic data only, one device-tester per dispatch (`nprobe-2`..`nprobe-7`), `pm clear` by the reset helper at the end. Phone 2 was not used (phone 1 was the grant). The phone was USB-powered, 30 to 33 C battery, and the fixture was the 450k synthetic `.rtb` (41,110,218,419 bytes) pushed once (about 33 MB/s, 1,243 s).

### F-P1 (restore, Home arm, `df /data` per step)

| Arm | Run | In front (MiB/s) | After Home (MiB/s, 3 steps) | Stopped by (s after Home) | Written while hidden | Back in front (first full steps) |
|---|---|---|---|---|---|---|
| control | C1 | 55 | 22 | by 75 s | about 1.3 GiB | 54, 53 |
| text put | V1 | 55 | 22 | by 72 s | about 1.3 GiB | 55, 56 |
| text put | V2 | 55 | 22 | by 71 s | about 1.3 GiB | 57, 55 |
| control | C2 | 53 | 22 | by 68 s | about 1.3 GiB | 55, 55 |

HOME was sent about 31 s after the sampler start (shortly after the first Copy-files counter); the app was brought to front at about 330 s. Each "by" time is the start of the first near-zero `df` step, bounded below by the step before it; the step-average estimate of the stop is about 60 s after Home in all four runs. Raw: `%TEMP%\risu-nativeprobe\run2\{C1,V1}`, `run3\{V2,C2}` (`df.csv`, `events.csv`, `series.csv`, `snap/`). The page counter was read over CDP but is not a progress signal while hidden (as in P1/P2/P6).

### F0 (native small-file copy, rate after the first byte)

| Arm (label) | Run | Duration | MiB/s (first 170 s; FRONT-U 119 s) | files/s (same window) | Largest 1 s tick | App wake lock |
|---|---|---|---|---|---|---|
| in front, unfed (FRONT-U) | 1 | 120 s | 41.8 | 450 | 1,000 ms | none |
| Home, unfed (HOME-U) | 1 | 240 s | 41.7 | 448 | 1,002 ms | none |
| Home, fed (HOME-F) | 1 | 240 s | 41.9 | 450 | 1,004 ms | `risutanium:nativeImport` held |
| screen off, unfed (OFF-U1, OFF-U2) | 2 | 300 s | 42.1 and 41.9 | 452 and 450 | 1,001 and 1,000 ms | none |
| screen off, fed (OFF-F1) | 1 | 300 s | 43.7 | 470 | 1,000 ms | `risutanium:nativeImport` held |

Every hidden arm sent HOME or SLEEP about 12 s after the arm start, before the first byte was written (first bytes 15 to 25 s), so all writes happened hidden; the app was brought back after the duration. Every 240 s and 300 s arm slowed to about 32 MiB/s (about 345 files/s) from about 200 s on, in fed and unfed alike, at the same cumulative size (7.3 to 7.4 GiB, 78,000 to 79,700 files): the end of the first pass over the 80,000-file, 7.7 GB source set, after which the loop overwrites existing names. The cause is not separated (pass boundary, flash or thermal); the 120 s in-front arm cannot show it. HOME arms had the screen on; only the screen-off arms read `mWakefulness=Dozing`. Raw: `%TEMP%\risu-nativeprobe\run5\{FRONT-U,HOME-U,HOME-F}`, `run7\{OFF-U1,OFF-F1,OFF-U2}` (`*-status.json` holds every 1 s sample, `snap/*-power.txt` the `dumpsys power` text).

## 3. What this does not show (disclosures)

- **F-P1 path use was not counted.** A page invoke hook and a resource-timing observer both stayed empty (Tauri's IPC does not appear through either), so no instrument counted the text calls. Support: the switch was read true on the page (`flag:true`), a sanity invoke of `put_assets_batch_b64_text` with a bad body returned "the batch is not valid base64: Invalid byte 33, offset 0" (the command is in the build), and the source chain (SOURCE-READ, not counted) is `src/ts/drive/backuplocal.ts` -> `writeAssetBatchB64` -> `sendB64` whenever the binary stage is not usable (hidden pages are not "visible", `binaryCandidate`). A native call counter would settle it and was not built.
- F-P1 ran the Home arm only (no screen-off arm), on one phone, 2 runs per arm; the hidden rates have a 16 to 21 s `df` resolution. The variant flag was read true in V1 at hook time and in V2 before the chooser and after, and the sanity invoke ran in V2 only.
- F0 is a synthetic native copy, not an `.rtb` restore: no `.rtb` read through a content URI, no CRC, no inflate, no directory flush, no Blob; 4 workers; the first pass creates files and later passes replace the same names; the source set (7.7 GB) may be partly in the page cache. Real `.rtb` entries come from a 41 GB file that cannot be cached. Hidden `.rtb`-shaped native speed stays INFERRED.
- Each F0 arm after the first showed 16 to 25 s of zero writes at the start, after the previous arm's destination was deleted (probably deferred discard of the deleted files, INFERRED); rates are computed from the first byte. It hit fed and unfed arms alike.
- One run per arm except the unfed screen-off arm (2). The phone was USB-powered with adb attached; a battery run is not measured.
- Not comparable across phones: the earlier D rows (`rtbaudible`) ran on phone 2, much slower. The P6 tone numbers (about 18 to 21 MiB/s hidden) are from the P6 phone and were not re-measured on phone 1 here.
- Build 1 and 2 are scratch builds from `origin/main` with the tone compiled out, so the control arm is the no-tone state.
- One runner wrote the lease token into a scratch script for a few seconds and overwrote it; the lease has ended.

## 4. Verdict on H1 and on F

- **H1:** the b64 reply path is not the (only) cause of the hidden stop. Writes stop at about 60 to 75 s after hiding with or without the text reply, and the page-side layers (H2, H3) were not separated.
- **F:** a native job keeps writing hidden and screen off, at the native in-front rate, on this phone. This is the first non-audio path that does.

## 5. Packet section 9: maintainer answers (2026-12-21, AskUserQuestion)

| Question | Answer |
|---|---|
| Q4/Q8/Q9 build F (native copy loop only, Android only, JS loop kept for desktop, Node, web and as fallback) | **Build F as its own ticket.** Tone D stays until F ships. |
| Q6 wake lock for the restore job | **Allow during the native restore job only**, same rule as the native import (the job's own byte counter takes it, no page input does). |
| Q7 sealed restores | **Hand the unwrapped content key to the native job** (stage F4; security-critical, designer and advisor challenge). |
| Q5 progress while hidden | **Notification line from the native counter**; wording through `ui-copy`. |
| Q1..Q3 (D not wanted, F-P1 first, E not wanted) | Already ruled before this ticket (packet header, the maintainer 2026-12-21). |

Recorded as MC-14290..MC-14293 in `Agents/mc/nativeprobe.md` (lane A folds them).

## 6. For the F ticket

- Native `.rtb` reader, sealed key handoff (never persisted, zeroized, never logged), deflated entries, content-URI grant lifetime over hours, folded-key order and mode-1 CRC: unchanged from packet section 4.2.
- Device rows to carry: hidden restore on the real `.rtb` shape (the 450k fixture), battery (unplugged) screen-off with and without the lock, kill and rerun (P7), a restore started hidden.
- Scratch tooling to reuse (not committed, `%TEMP%\risu-nativeprobe`): `drv/np-arm.js`, `drv/np-f0.js`, `drv/an.mjs`, `drv/an-f0.mjs`, `drv/sum.mjs`, `build-probe.ps1`.
