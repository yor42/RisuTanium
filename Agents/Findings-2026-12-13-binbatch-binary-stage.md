# Findings 2026-12-13: binbatch (#1922, #1923, #1928, #1941, #1696)

Batch session binbatch, branch `claude/binbatch`, base origin/main 6fbd439b9. Maintainer decisions are MC-11400 to MC-11404 (`Agents/mc/binbatch.md`, and `Agents/mc/1923.md` on PR #1974). Device rows ran on the two Note 9s (SM-N960N) under the note9 lease pool, with synthetic data only. Raw results are scratch files under `%TEMP%\risu-binbatch\` and are named per section below; they are not in the repository.

## Outcome per ticket

| Ticket | Outcome | Decision |
|---|---|---|
| #1923, the 1 MiB `BINARY_MIN_BYTES` floor | Lowered to 256 KiB in PR #1974, open for merge (Tier 2, both gates [EDITORIAL], device rows D1 and D2 pass, CI green) | MC-11402 |
| #1941, batch commits waiting for the ack | No change. A batch held across a hide commits about 40 ms after resume; closes with this evidence | MC-11400 |
| #1928, store2 `unitDigest` | No change. The digest is not the bottleneck; heavy-character re-encoding goes to #1967 | MC-11401 |
| #1922, Android picker export over base64 | No change. The measured split shows staged appends would save little (about 46 s to 31 to 38 s); closes, and a native `.rtb` asset route is filed as #1985 | MC-11403, superseded by MC-11405 |
| #1696, binary WebMessage spike | Answered by PR #1708 and #1709; closes with this evidence | MC-11404 |

## Audit and dedupe

- **#1696.** PR #1708 merged the spike dark (`Agents/Findings-2026-12-11-1696-binary-stage.md`). #1709 then built D2 as the staged routes S2 (chunked writer), S3 (asset batch) and S5 (store2 batch), shipped in release builds (MC-10200, MC-10283). The S6 audit (PR #1924) found two kinds of write still unstaged: picker exports (#1922) and writes under 1 MiB (#1923).
- **#1923, #1941 and #1922** share the binary stage mechanism. **#1928** is separate: the synchronous store2 encoder.

## #1923: staged against base64 for single durable writes (D23)

Note 9 phone 2 (serial 2ac8...), RS build of 6fbd439b9 (dispatch rbb-dev1 input; the run records the APK hash). Each cell has n=15 over 3 passes, with 0 discarded and every read-back exact. Values are wall time in ms. Source: `device\run1\result.md`, `device\run1\d23\d23-summary.json` and `device\run1\d23r4\`.

| Size | Base64 median (min to max) | Staged median (min to max) | Staged/base64 |
|---|---|---|---|
| 64 KiB | 33.4 (27.9 to 41.0) | 32.0 (26.2 to 50.6) | 0.958 |
| 256 KiB | 63.4 (37.1 to 102.8) | 39.5 (27.7 to 113.9) | 0.623 |
| 512 KiB | 115.7 (73.7 to 140.7) | 53.6 (28.6 to 87.7) | 0.463 |
| 1 MiB | 217.3 (146.6 to 257.4) | 67.5 (54.2 to 94.7) | 0.311 |
| 2 MiB | 368.7 (281.0 to 384.5) | 96.8 (91.3 to 113.5) | 0.263 |
| 4 MiB | 641.6 (539.7 to 675.3) | 135.0 (127.5 to 165.9) | 0.21 |

At 64 KiB the two routes tie. From 256 KiB, staged is clearly faster. PR #1974 moves the floor to 256 KiB.

The binding rows for PR #1974 ran on the RS build of d86d2989d, on serial 2ac8.... Source: `device\run2\d1923-summary.txt` and `d1-verdict.json`/`d2-verdict.json`.

- **D1 PASS.** A 409600-byte persona picture (the D1 route in the harness README) went out as one framed hold: one frame at offset 0, acked 0, and the commit answered. There was no route switch and the route never latched. After a force-stop and relaunch (the harness sequence), the read-back SHA-256 equalled the frame body and the source.
- **D2 PASS.** A restore of 28 assets of 307200 bytes each (the D2 fixture) sent its tail batch as one frame, acked 0 and committed. The final sample had the probe on and was not latched. All 28 assets were hash-exact after a restart.

## #1941: a batch held across a hide (D41)

Same phone and build as D23. There were 24 attempts covering store2 and asset batches, each held at the ack or before the commit across a HOME-key hide of 5, 30 or 90 s. Every attempt committed 31 to 64 ms after resume. No attempt resent on base64 or latched, every read-back was exact, and stage entries went from 1 to 0. The 60 s stage age cap did not fire even at 90 s: an aged entry is evicted only at the next put (`chunk_stage.rs`), and we infer that the hidden page posted none; no put during the hide was observed either way. If another write's put evicts the held frame first, the commit's missing-frame fault resends on base64 (MC-10281), so no data is lost in either case. Source: `device\run1\result.md` and `device\run1\d41\*-final.json`.

## #1928: `unitDigest` in the store2 save pass (PC)

The measurement used the real encoder: a MEASURE build of 6fbd439b9 on PC Chrome with the Node server and `__risuSavePassMeter`. The tree had 500 characters, 180 modules, 2615 chats and 43,689 messages (457.5 MB on disk). Each shape ran n=3. Source: `pc1928b\result.md`.

| Shape | `unitDigestMs` median | Pass total median | Puts |
|---|---|---|---|
| New Chat, normal character | 1.5 | 14.5 ms | 54 |
| Same edit, character with 55.8 MiB of chat | 172.0 | 696.2 ms | 1876 |

- The encoder yields at stage boundaries on an 8 ms budget, so the digest runs between yields. A single stage cannot be split and may exceed 8 ms; the longest task was not measured.
- Encoding (136 ms) and the other per-unit work cost about as much as the digest (172 ms). A faster or off-thread hash would remove at most about a quarter of the heavy pass.
- The heavy character's unchanged chats are re-put on every pass (1850 puts for a 5-unit edit). We infer the cause is memo coverage rather than hashing; the meter does not count memo hits, so #1967 measures it first.
- The owned SHA-256 core measured about 110 MiB/s on the PC (`pc1928\result.md`).
- The append-a-message shape was not measured: the harness has no driver for it.
- These are PC numbers, not phone numbers. The Note 9 is expected to hash more slowly (not measured here), but the digest's share of the pass is what matters here.

## #1922: Android export (D22)

The library was a synthetic `.bin` from `synth-bin-gen.mjs --seed 1337 --scale device-units --assets 200 --asset-bytes 1048576-2097152`: 359140465 bytes, 500 characters, 714 assets (command and hash in `device\run2\d22-prep-gen.json`). It was imported through the app's own restore screen with an in-page File, since `import-bin.ps1` needs `run-as` and so a debuggable build. The phone was the other Note 9 (serial 29f3...) with the RS build of d86d2989d. Exports went through the system save sheet to /sdcard/Download. Source: `device\run3\result.md` and `device\run4\result.md`.

Wall time runs from the final confirm click to the done phase; the next column subtracts the time the picker was open.

| Export | Rep | Wall ms | Without picker | Output bytes | PSS peak app / sandbox MiB |
|---|---|---|---|---|---|
| `.rtb` | 1 | 50291 | 45302 | 368558811 | 293 / 1479 |
| `.rtb` | 2 | 50558 | 45621 | 368558811 | 283 / 408 |
| `.bin` | 1 | 29656 | 24964 | 440627263 | 274 / 518 |
| `.bin` | 2 | 30737 | 25702 | 440627258 | 274 / 481 |

The dd ceiling to /sdcard (256 MiB, bs=1M, conv=fsync) was 182, 188 and 182 MB/s over three runs.

- **The `.rtb` export runs at about 7.7 MiB/s** (368558811 bytes in 45.3 to 45.6 s). That is of the same order as the D23 base64 writes (about 6.2 MiB/s at 4 MiB), but faster: D23 writes are durable single-file writes, while export appends sync only at the close, so the transport share of the `.rtb` time is not shown by these numbers. By source, `.rtb` writes every byte through `TauriWriter`, then `export_append_b64` as base64 (`exportWriters.ts`, `putViaAppendCommand`); on device this is inferred, since `.rtb` emits no writer stats.
- **The `.bin` export writes its assets through the native exporter.** The page writes the database and the page entries (cold payloads and inlays): in the ring, `export page entries staged`, then `nativeExportStart`, then `export assets done, native state=done`. So `.bin` is not the #1922 path.
- **Expected gain: not established.** At the D23 staged 4 MiB rate (about 29.6 MiB/s), the transport alone for this library would take about 12 s; the non-transport work (encode, gzip, sealing) in the 45 s is unmeasured. MC-11403 therefore puts a measure-only split ahead of the fix: a page-side timer of every `export_append_b64` call (wait time against total) on the same library.
- **Sandbox PSS.** The `.rtb` rep 1 sandbox PSS peaked at 1479 MiB, against 408 MiB in rep 2. It is not explained; the per-sample series is in `device\run4\pss-d22-rtb-r1.tsv`.
- **Missing library.** Between run 3 and run 4 the phone's app data went missing ("No saved data was found"), and the library was imported again. The cause was not investigated.

## Device incidents

- **Run 2, phone 2ac8....** The installed app was signed with a key other than the test keystore. The reinstall used `-AllowClear`, which wiped the app data on that phone (the orchestrator ruled it allowed under MC-1666: `pm clear` and app-storage edits on the two Note 9s).
- **Run 3.** The `.rtb` export was not measured there: the default steps missed at "Settings", and the one override missed after a manual UI probe had left dialogs open. The driver's default steps assume an open home drawer. The working path on this layout is Menu > Settings > Backup & Files > Save RisuTanium Backup (.rtb) > YES.
- **No refusals.** No guard refusal occurred in any run, and the end censuses of runs 1, 3 and 4 reported the baseline equal (run 2's end census file is in `device\run2\census-end.txt`). Each D22 cell has n=2. Writer stats are absent for both formats in this build's export ring.

## #1922: the `.rtb` time split (run 6, added after the maintainer's first decision)

The `.rtb` export was run again on the same phone, build and library, with a page-side IPC timer. On Android, Tauri posts every command through `window.ipc.postMessage` and delivers each reply through the callback map, so the timer wraps both. It records, per command, the calls, the message characters and the time from post to reply. n=2. Source: `device\run6\result.md` and `d22-rtb-r1-final.json` (rep 2 in `rep2\`).

| Measure | Rep 1 | Rep 2 |
|---|---|---|
| Wall without the picker | 45923 ms | 45226 ms |
| First append, after the confirm click | +9114 ms (the picker included) | +8549 ms |
| `export_append_b64` calls / message characters | 111 / 491445778 | 111 / 491445774 |
| Sum of append waits (post to reply) | 20613 ms | 20977 ms |
| Median / max single append wait | 174 / 354 ms | 179 / 383 ms |
| Sum of gaps between appends | 20972 ms | 20633 ms |
| `get_assets_batch` calls / waits | 93 / 12532 ms | 93 / 11718 ms |
| `read_store2_units` calls / waits | 339 / 7651 ms | 339 / 7502 ms |

- **How much the appends are.** The appends carry about 3.2 MiB each, at about 17 MiB/s. They are under half the export; the other half is page work between appends, which overlaps the asset and store2 reads.
- **What staging would save.** At the D23 staged rate (about 118 ms per 3.2 MiB, durable), the 21 s of appends would become about 13 s, or less, since the export syncs only at the close. Dropping the page's base64 encode saves a little more. The export would go from about 46 s to roughly 31 to 38 s. The earlier 15 to 20 s estimate does not hold.
- **Decision.** No staged export commit is built (MC-11405). #1985 proposes a native asset route for `.rtb` like `.bin`'s (measure first), which takes both the reads and the appends off the WebView.
- **Timer limits.** It records post-to-reply time on the page, which includes the transfer of the base64 text, the native decode and the write; it does not split those. The page's encode time lies inside the gaps, not measured separately.
