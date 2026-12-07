# Why the manual orphan-sweep plan costs 5.4 to 5.7 s per 1,000 files on the Note 9 (#1459)

Date: 2026-12-07. Investigation only: no application, Rust or rule change. Closes #1459. Base: origin/main `e52eb133a`. Decisions: none new (no `Agents/mc/1459.md`). Perf bars are soft (MC-7895); PC numbers are best-case hardware.

## 1. Answer

The "plan" the maintainer sees on the phone is two steps, and the second one is the slow one. `runManualCleanUp` (`src/ts/storage/store2/maintenance.ts`, `runManualCleanUp`) runs the sweep's `plan` round, then calls `sizeAssets` to fill the "about 194.9 MiB" in the confirm. On Tauri `sizeAssets` (`sweep/assetSize.ts`, `sumPerName`) sizes the planned names **one at a time**: a `for` loop that awaits `tauriAssetSize(key)` per name, which is one `invoke('read_range', {len: 0})` (`tauriByteTransport.ts`, `statStoredSize` to `requestPiece`). So 49,826 candidates cost 49,826 strictly sequential bridge round trips (`maxInFlight` 1, measured below). The census scan and the dry-run never size anything and never call the probe, which is why they are 70 to 250 times cheaper.

The JS-side plan logic itself (listing, closure keep-set, candidate filter, decision) is the dry-run's own work and is cheap.

## 2. Evidence

All numbers from `Agents/Findings-2026-12-03-phone-7-measure.md` §3 (Note 9, MEASURE release build, synthetic fixtures) unless marked.

| Claim | Evidence | Label |
|---|---|---|
| The popup-to-popup "plan" time includes the sizing | The timed interval is "looking popup to confirm popup" (that file §3 table); the confirm is shown only after `sizeAssets` returns (`maintenance.ts`, call order: `round({step:'plan'})`, `sizeAssets`, `ui.confirm`). | VERIFIED (source) |
| The plan round alone is the dry-run's work | `runRound` for `step:'plan'` returns right after the age decision (`sweep/run.ts`, `if (manual?.step === 'plan')`): gate, listing, closure keep-set, fences, one filter. It does no per-asset I/O. The dry-run (`sweep/dryRun.ts`) runs the same listing and keep-set. Dry-run total: 2.9 / 3.6 / 4.4 s at 50k / 100k / 200k. | VERIFIED (source) + measured |
| The gap is per-file and constant | Plan minus dry-run: 266 s / 49,826 = 5.3 ms; 562 s / 100,062 = 5.6 ms; 1,119 s / 200,062 = 5.6 ms per file. The plan time is 5.40, 5.65, 5.61 s per 1,000 at the three sizes. A fixed or sub-linear cost (listing, keep-set) cannot produce a constant per-file slope. | Computed from measured |
| It is waiting, not JS CPU | Longtasks in the plan: 3, 467 ms total at 50k; 4, 944 ms at 100k; 4, 1,794 ms at 200k (max 305 / 534 / 1,119 ms). That is about 0.2 % (0.16 to 0.17 %) of the 269 to 1,123 s. The page is idle between invokes. | Measured |
| The JS loop adds almost nothing per name | PC scratch harness (node vitest, in-memory `sizeOf`, then removed; not committed): `sizeAssets` with the real `sumPerName` over 50,000 and 200,000 names made exactly 50,000 and 200,000 probe calls, `maxInFlight` 1, 3.6 s and 13.8 s on PC, about 0.07 ms per name including an event-loop yield every 200 names. That is under 2 % of the phone's 5.3 ms. (PC, best-case hardware; JS only, no bridge.) | Measured on PC |
| 5.3 ms per call is a plausible bridge round trip | Invoke round trip with a 16 B payload to a missing command: median 10.0 ms, p95 17.9 (`Agents/Findings-2026-12-01-android-byte-transport.md`, from async-measurements row 1, Note 9, WebView 156). On Android every invoke goes through `window.ipc.postMessage` and a JNI hop (same file, items 1 to 3). `read_range` itself is an open, fstat and a 56-byte trailer (`src-tauri/src/chunked_io.rs`, `read_range`), cheap next to that. Our 5.3 ms is below the 10 ms median, so the probe is bridge-bound; the two were different builds and days, so this is corroboration, not proof. | INFERRED |
| Delete is the same class | Delete costs 6.98 to 7.12 s per 1,000 files; its batches are bounded by `REMOVE_BATCH_MAX` (`sweep/run.ts`); the per-batch `casCommit` probe is taken from the header comment of `run.ts`, not traced. It was not investigated here (see §5). | Not investigated |

What was **not** run: a device row that times the sizing loop directly (the 12-04 build exposes only `__risuImportBench` and `__risuSweepDryRun`, neither times `sizeAssets`). The cause above therefore rests on the source reading, the constant per-file slope, the longtask evidence and the invoke latency from another run. One device row under the playground rules would settle it (proposed as step 1 of the follow-up).

## 3. Why the dry-run and census are cheap

`orphans({measureBytes:false})` and `run()` stop before sizing; the census even skips byte measurement by flag. The only per-asset work anywhere on the manual path outside the delete is `sizeAssets`. The size is a display hint only ("never a gate", header of `assetSize.ts`).

## 4. Recommended fix (a follow-up ticket, not this PR)

Options, cheapest and lowest risk first:

1. **Bounded concurrency in `sumPerName` (JS only).** Probe N names in flight (start with 8, tune 4 to 16), keep the 200-name pace, `shouldStop` check per batch, sum order irrelevant. Expected gain is up to about N times on the loop if the native side parallelises (`spawn_blocking`, so it does); the same file reports small reads at 73 to 83 files/s with 1 in flight against 384 to 401 with 16 (about 5x, one older run on an older build), and a restore-style write estimate of up to 2.8x with 4 in flight (ESTIMATED there, not measured), so about 3 to 5x here is a guess (ESTIMATED, not measured). 50k would go from about 4.5 min to roughly 1 to 1.5 min.
2. **One native call returning sizes** (a Tauri `list_sized`-style command mirroring the Node store's `listSized`, which the Node branch of `sizeAssets` already uses in one request). Removes the per-file bridge cost entirely (one invoke for the whole set). Larger change: new Rust command, capability and tests, plus cross-page behavior. Do only if option 1 stays too slow.
3. **Do not size above a count** (confirm says "size unknown" over e.g. 5,000 names). Product choice: the maintainer's call.

Risk: low for option 1. `sizeAssets` runs after the plan, outside the gate, before the confirm; it reads only metadata, never deletes, never writes, and any failure already degrades to `bytes: null`. The contracts stay untouched: GC safety, the 24 h rule, the plan/delete names and every delete path. Things the follow-up must keep: a stop (Cancel) ends sizing promptly, no confirm after Cancel (invariant in `maintenance.ts`), a missing file counts 0, and a non-missing rejection still gives `null`. Memory is bounded by N pending probes. Tests: extend `assetSize` tests with a fake probe tracking max in flight, stop mid-batch and an error in one probe.

Delete's 7 s per 1,000 deserves its own look afterwards (per-batch `casCommit` probe, resident check and remove bridge calls); changing it is a critical-contract change (delete path, `opus-reviewer`), so it is a separate ticket and not proposed here.

## 5. Gaps

- No direct device timing of `sizeAssets`; step 1 of the follow-up should add a measure-only timing around it (plan round, sizing, confirm) and one Note 9 run at about 10k files (synthetic).
- The 5.3 ms vs 10 ms invoke figures come from different runs; the match is order-of-magnitude.
- Automatic pass cost was not part of this question (it does no sizing).
