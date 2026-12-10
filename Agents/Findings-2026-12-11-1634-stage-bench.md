# #1634 .bin/.rtb CPU stages: phone and host stage benchmark, 2026-12-11

Ticket: yor42/RisuTanium #1634 (import/export CPU stages). This first PR carries only the measurement (MC-10230); it changes no application code. Labels: MEASURED (a run recorded in the evidence below), SOURCE (read in code), INFERENCE (reasoned, not measured).

## Setup

| Item | Value |
|---|---|
| Bench | `stage-bench.js`, IIFE bundle, 286,658 bytes, sha256 `12cf2b6cf61c2de8f1a72d2aa34db57b65d1eed93035e7f571c0d36896c43df9`; defines `globalThis.__risuStageBench({scale, runs, stages})`. Built from worktree 1634 at origin/main 79672b44d. It imports the production functions; only the slicing-by-8 CRC and the stage glue are bench code. |
| Phone | Note 9 phone 2 (SM-N960N), Android 10, WebView Chrome 156, 8 cores, deviceMemory 4. Wi-Fi off, one lease, synthetic data only. App build irrelevant to the bench (pinned APK: signed release build of main 731afeefd, sha256 `6b3a3c67...aaa3e1`; the page only hosts the eval). |
| Host | i9-13900KF, Node 24.19 (plain node, not vitest). Best-case hardware: a lower bound for the phone. |
| Method | 1 warm-up dropped, 3 measured runs per stage, medians. Each stage a separate CDP eval. |
| Fixture | seeded synthetic (LCG seed 12345, 3000-word vocabulary), 485 characters, 36,604,957 bytes msgpack (34.9 MiB), 15,165,300 bytes gzip; rtb blocks 4 x 4 MiB text; CRC 128 x 1 MiB random; AEAD 4 x 1 MiB; SHA 4 MiB. |
| Evidence (local, not in repo) | `%TEMP%\risu-b715\1634\` : `dev-run2\phone-{crc,rtbBlocks,aead,sha,binImport,binExport}.json`, `bench\host-node.json`, `phone-vs-host.md`, `bench-report.md`, `sizing.md`, `dev-run2\result.md` |

The first device attempt (`dev-run`) stopped on the lock screen with no stage run. The retry (`dev-run2`) woke the screen with KEYCODE_WAKEUP and KEYCODE_MENU and took a screenshot after each stage; the app was in front each time, every run exited 0 with errors `[]`.

## Phone vs host medians (MEASURED)

| Stage | Phone | Host (node) | Phone/host |
|---|---|---|---|
| CRC-32 repo byte table, 128 MiB | 449.4 ms, longest call 3.6 ms | 203.1 ms | 2.2x |
| CRC-32 slicing-by-8, same input | 159.4 ms, longest call 1.4 ms | 64.0 ms | 2.5x |
| CRC byte/slicing ratio | 2.82 (CRC equal: true) | 3.17 | |
| .rtb block deflate L1, per 4 MiB block | 155.5 ms (longest 159.9) | 56.9 ms | 2.7x |
| .rtb block inflate, per 4 MiB block | 83.6 ms | 32.4 ms | 2.6x |
| noble AES-GCM seal / open per MiB | 74.6 / 74.7 ms (longest call 78.4) | 12.7 / 13.0 ms | 5.9x |
| WebCrypto AES-GCM seal / open per MiB | 1.8 / 3.1 ms | 0.75 / 0.71 ms | 2.4x / 4.4x |
| SHA-256 owned core, 4 MiB | 36.2 ms | 23.8 ms | 1.5x |
| SHA-256 `crypto.subtle`, 4 MiB | 4.6 ms | 2.7 ms | 1.7x |
| .bin export `encodeRisuSaveStreamed`, one sync call | 2,629 ms (component medians: msgpack 220.5, gzip 2,352.3) | 723 ms (msgpack 20.9, gzip 711.0) | 3.6x |
| .bin import decode `streamBinDatabase`, one pass | 1,105.5 ms (inflate 655.5, CRC 55.1, msgpack residual 417.7) | 342.5 ms | 3.2x |
| .bin import: longest block between yields | 35.1 ms (longest Gunzip push 14.8) | 9.75 ms | 3.6x |

Notes on the table:
- The phone/host ratio across these stages is 1.5x to 5.9x (MEASURED). The sizing packet's 8-10x (INFERENCE from the #166 table) does not hold for these stages. Host figures in the sizing packet that differ from `host-node.json` are superseded by the latter (the sizing used a different fixture; for example noble 28 ms/MiB there against 12.7 here).
- `maxSyncBlockMs` for the .bin import is the longest gap between yields; the bench yields on a microtask, so real timer clamping is not included. The msgpack share is a residual (total minus separately timed inflate and CRC) and also absorbs yields and per-character copies.
- Phone first-run dispersion for WebCrypto AES was 56.7, 14.1, 19.0 ms total (`dev-run2\result.md`); the median is quoted.
- The `binImport` phone JSON also ran `binExportGzip`: 2,550.5 ms (n 498 in that file), consistent with the 2,629 ms of the dedicated `binExport` run.

## What the numbers say

1. .bin export is the largest single main-thread freeze measured. `encodeRisuSaveStreamed` is one synchronous call (SOURCE: `risuSave.ts`, one production call site in `backuplocal.ts`, used when the database has no upstream SaveKV blocks; otherwise `writeRisuSaveV0` gzips the whole buffer in one `compressSync` call, a second main-thread gzip path not benchmarked here); on the phone it held the main thread for 2,629 ms for 34.9 MiB of msgpack. Gzip is 2,352 ms of it, msgpack encode 221 ms (MEASURED; component medians, so they do not sum exactly to the total). Gzip is therefore about 90% of the freeze. A library larger than the fixture scales roughly linearly (INFERENCE; not measured at a larger size; on phone 1 a 500-character profile with 44.6 MB output took 3.5 s from writer opened to database encoded, an interval that also includes the collection tail: Findings-2026-12-07-phone-storage-349.md).
2. .rtb block deflate costs 155.5 ms per 4 MiB block on the phone, inflate 83.6 ms; deflate is one synchronous `deflateSync` call per block (SOURCE: `zip64Writer.ts`), so each block is a freeze of about 155 ms. The reader pushes inflate in slices with awaits between them (SOURCE: `zip64Reader.ts`), so 83.6 ms is the per-block total, not one freeze; its longest single call was not measured separately (the 159.9 ms longest block is deflate).
3. noble AES-GCM costs 74.6 ms per MiB sealed or opened on the phone, with 1 MiB chunks (SOURCE: `encryptingSink.ts`): 1 GiB is about 76 s of main thread (INFERENCE, linear). noble runs only where `crypto.subtle` is absent, such as a plain-HTTP LAN origin (SOURCE: `aead.ts` per sizing). The app WebView origin has `crypto.subtle`: WebCrypto and subtle SHA-256 ran on the phone, not skipped (MEASURED). The maintainer seals or opens .rtb over a plain-HTTP LAN server page (MC-10231), so noble stays a candidate.
4. .bin import decode costs 1,105.5 ms per pass on the phone, in small slices (longest 35.1 ms between yields). Import runs this decode three times: `readBinDatabaseOmitted`, the P1b dry pass and the P2 commit pass (SOURCE: sizing section 1, `backuplocal.ts`, `importStream.ts`). Inflate is 59% of a pass (655.5 of 1,105.5 ms). The P1b and P2 passes also resolve and encode characters, work not included in this figure. The pass is long in total but not a long freeze.
5. CRC-32: the repo byte table runs 3.5 ms/MiB on the phone; slicing-by-8 gives the identical CRC at 1.25 ms/MiB (ratio 2.82; equality asserted by the bench on lengths 0, 1, 7, 8, 9, 15, 1000, 4097, 1 MiB and on the final CRC).
6. SHA-256: the owned core costs 36.2 ms per 4 MiB against 4.6 ms for `crypto.subtle`; the owned core runs only when `crypto.subtle` is missing (SOURCE: `assetHash.ts`).

## Not measured

- Whole real import and export pipelines on the phone; the bench times the stage functions, not `Zip64Writer`/`readEntry`, `exportCopyOf` or cold collection.
- IPC and fsync (the commit tail: Findings-2026-12-07-import-commit-tail.md; #1709's area).
- PSS and any peak memory (Chromium `performance.memory` is quantized; `heapMBAfter` only coarse).
- .rtb CRC share inside the real "Copy files" phase; the real P1b resolve/encode share of a pass.
- Whether the app WebView exposes a global `Buffer` polyfill, which would change the packr path (UNCERTAIN; the bench ran with whichever the page has).
- Larger-library scaling.

## Disclosures

- Bundle-time stubs (never executed in the measured paths): `./database.svelte`, `localforage`, `./store/appStore`, `./savePark`, `compression-streams-polyfill/ponyfill`. `appIntl.svelte.ts` is bundled for real with a `$state` shim prepended, which is why the bundle carries the locale tables.
- The host Node run needs a harness-only replacement of `Buffer.prototype.utf8Write` (Node 24 throws on a length past the buffer end); it is in `run-node.mjs`, not in the bundle, and does not apply to the phone.
- The bench exists only in `%TEMP%` scratch. It is not in the repository and not durable; rebuilding needs `bench/build.mjs` from that folder.
- Host run-to-run: 3 runs each; no spread is claimed beyond the per-run values kept in the JSONs.

## Consequences (maintainer decisions, MC-10230 to MC-10233)

Next PR: S-B, the .bin export gzip worker. #1634's agreed scope is S-B, S-C (.rtb block deflate/inflate worker), S-E (noble AEAD worker), S-A (faster CRC-32, not a worker) and S-D (.bin import gunzip worker), one PR each. The order after S-B is not decided. See `Agents/mc/1634.md` and `Agents/stages/1634/STAGE_HANDOFF.md`.
