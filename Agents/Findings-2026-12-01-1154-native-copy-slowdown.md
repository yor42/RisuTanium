# Findings: why the native import copy slows with file count (#1154)

Date 2026-12-01. Read-only investigation, no device run, no app-code change. Source read at commit `05c20713e` (origin/main, after #1153). Evidence below is source reading and arithmetic on the DQ-R15 row D4 samples (`Agents/Findings-2026-12-01-dq-r15-device.md`, Row B, D4); nothing here is measured by this session. Synthetic data only.

## Verdict

**No source mechanism that makes per-file cost grow with the number of files was found.** Every per-entry step in the Rust copy, the page driver and the keep-alive service is constant or amortised constant in the count of files already written (table below). The slowdown is therefore, in order of likelihood, a device or file-system effect of a very large flat directory with one fsync per file (H1), or a time-based effect that only looks count-based (H2, H3). No hypothesis is established. No fix is proposed; a measurement row that separates the hypotheses is proposed below. Confidence: no N-dependent step was found in the Rust, page and keep-alive code that was read (see "Not read"; independently checked by a doc-verifier pass); the ranking of H1 to H4 is INFERRED.

## What the D4 samples say

Counter bytes at each sample (D4, plugged; the lock `risutanium:nativeImport` was held and `KeepAliveService` listed early on). The screen was off (Dozing, `KEYCODE_SLEEP` 12:49:59) for about one minute, 12:49:59 to 12:50:59, inside the first two minutes, then on for the rest; the counter read is page-side and was stale while dozing (44.7 MiB frozen, then 76.1 MiB at wake), so early-window rates carry that uncertainty (D4 record, lines 81-82). Mean entry 4 KiB (a generator draw of 2 to 6 KiB, not measured), so files = bytes / 4 KiB; the counter total 597.0 MiB bounds the 70 other assets at about 11 MiB, a shift of about 2 percent.

| window (MiB counter) | seconds | MiB/s | files/s | ms per file | mean files written |
|---|---|---|---|---|---|
| first 58 s | 58 | 0.73 | about 187 | about 5.3 | about 5k |
| 12:50:00 to 12:50:59 (doze minute, counter 44.7 to 76.1 MiB, not a clean rate) | about 59 | about 0.54 | about 138 | about 7 | about 15k |
| 79.9 to 276.1 | 586 | 0.335 | 86 | 11.7 | about 46k |
| 276.1 to 378.1 | 565 | 0.181 | 46 | 21.6 | about 84k |
| 378.1 to 451.5 | 528 | 0.139 | 36 | 28.1 | about 106k |
| 451.5 to 517.7 | 574 | 0.115 | 30 | 33.9 | about 124k |
| 517.7 to 578.0 | 565 | 0.107 | 27 | 36.6 | about 140k |
| 578.0 to 594.1 | 156 | 0.103 | 26 | 37.8 | about 150k |

Reading: the first minute matches SP2's 5.3 ms per file (SP2: `Agents/Findings-2026-11-30-rust-slice1-spike.md:43` and `Agents/stages/1033/STAGE_HANDOFF.md:148`: 4,000 ranges of about 92 KB, 5 loops that overwrote the same files, so its directory never held more than 4,000 names and its renames replaced existing targets; it shows no flatness out to 150k, so the match is weak evidence), and the 17,070-asset run (about 117 s, about 6.9 ms per file including 70 larger files, assuming an empty starting store) is consistent with it. After that the per-file cost rises: about 0.14 ms per thousand files over the first 46k, about 0.26 to 0.32 up to about 124k, then about 0.12 to 0.17, flattening toward about 38 ms. Count and elapsed time are perfectly confounded in this one run, so the data cannot say which one drives the slowdown.

## Per-file steps and their dependence on N (source)

`process_entry` (`src-tauri/src/native_import.rs:1102-1176`), then `write_one_streamed` (`src-tauri/src/asset_batch.rs:299`) and `RealOps` (`src-tauri/src/durable_write.rs:164-205`):

| step | where | cost vs files already written |
|---|---|---|
| progress atomics, `processed` counter | `native_import.rs:1105-1106` | constant |
| source `fstat` every 256 entries | `:52`, `:1107-1113` | constant (about 590 calls in the run) |
| one `read_at` of header plus body (4 to 6 KiB), sequential offsets | `:1122`, `read_full_at` `:109` | constant in N; the 647 MB source is read once, front to back |
| key guard `prepare_put`, `ungated_write_refusal` | `:1133`; `store2_gate.rs:148` | string work, constant |
| `compare` (open and byte-compare an existing target) | `:1147` | only for entries the page marked observed; a fresh store has none; not N-growing |
| `DirState::ensure` | `asset_batch.rs:220`, `ensure` `:234-257` | `HashSet` hit on the one directory `assets/`, constant |
| temp name, `create_new` open, write, `sync_all` (`create_synced`) | `asset_batch.rs:318-324`; `durable_write.rs:165-169` | constant in our code; kernel cost depends on the file system (H1) |
| `rename(temp, target)` in the same directory | `asset_batch.rs:349` (`rename_with_retry`); `durable_write.rs:191` | constant in our code; kernel directory insert and delete (H1) |
| `touched` set insert | `:1168` | `BTreeSet` holding one path, constant |
| directory flush | `:1193-1206` | once at the end, not per file |
| status poll every 500 ms | `nativeImport.ts:74,574`; `native_import.rs:521-558` | constant; the invalid page is empty here |
| page side per poll (`onBytes`) | `nativeImport.ts:580` | constant; plan pages are dropped once sent, no per-file page state during the copy |
| keep-alive poll every 15 s | `NativeImportKeepAlive.kt:9` | constant |

Layout: keys are `assets/<name>` with no fan-out (`nativeImportPlan.ts:90`), so all 150,070 files land in one directory `assets/`. Default workers are 1 (`nativeImport.ts:76`), so the copy is one thread in plan order.

## Not read (so not excluded)

The Tauri plugin-fs wrapper that opens the source (`native_import_open_uri` `:1318-1329`, `native_import_open_path` `:1352`), the Android kernel and FUSE behaviour of the source folder under `/sdcard/Documents`, and `KeepAliveService.kt` beyond its poll constant.

## Ranked hypotheses

1. **H1, a large flat directory plus one fsync and one rename per file on the data partition (F2FS or ext4 with file-based encryption).** Each file is a create into `assets/`, a data and inode `fsync`, and a same-directory rename. Directory insert and journal or checkpoint cost can depend on directory size and dirty node state; a near-linear rise that flattens is a shape such an effect can have. For: nothing in our code scales with N, and the only per-file calls whose cost the kernel decides are create, fsync and rename; the early rate equals SP2's flat figure. Open: which file system `/data` is on the Note 9, and whether the cost follows directory size or only time. Separators: M1 and M2.
2. **H2, a time-based device effect** (storage-side throttling, F2FS background GC or checkpointing, dirty-page writeback debt, controller write amplification from tens of thousands of small synced writes). Battery was 36.5 C at about 13:11, which argues against CPU thermal throttling, but storage-side throttling is not visible there. Count and time are confounded in D4. Separator: M3.
3. **H3, source-side cost:** reading the 647 MB file through the `/sdcard` FUSE path with page-cache pressure grows with position in the file, not with N. Separator: M4.
4. **H4, process-level scheduling or doze-like restrictions.** Least likely over the whole run (the lock was held and the screen was on after the first minute), but the screen was off for about one minute early. D4's unplugged variant remains unmeasured. Separator: the per-step log below.

H1 and H2 are not exclusive. If H1 is confirmed, the structural levers are the flat 150k directory (store layout, a persisted-format question for the maintainer, MC-350) and the per-file fsync (a durability contract, critical-contract review); neither is a small fix.

## Proposed measurement row N1 (next measure-build device run)

MEASURE-gated (`MEASURE` build constant, page constant `src/ts/process/memory/measureFlag.ts:9`; `native_import.rs` has no measure gate and `Cargo.toml` no measure feature, so the Rust-side timers need their own gate, a Cargo feature or a flag the page sends with `native_import_copy`, otherwise release builds carry them). One device (Note 9, plugged, screen on), n = 3 per cell, interleaved order, `assets/` reset between runs under the repo device rules.

Log (behind `MEASURE`, through the existing `note` channel, no logcat spam): per 1,000 entries, elapsed ms split into source read, create, write, `sync_all`, `rename` and other (an `Instant` per phase accumulated in `Shared`, exposed by `native_import_status` under MEASURE only); files written so far; `/proc/self/stat` CPU ticks and `/proc/self/io` counters at each 10,000; battery temperature at 10,000-entry marks; once, `mount` for `/data` and `stat -f` on the app data directory (file system type).

Fixture: `Agents/Tools/save-gen/synth-bin-gen.mjs` with a new MEASURE-only scale of N tiny assets of 2 to 6 KiB and nothing else (`SCALES` has an `additional` count, `:160-174`; the D4 generator command is in the run5 directory under `%TEMP%\risu-dq15dev\`, not in the repo, so a generator change is needed before the run: `additionalSize()` (`synth-bin-gen.mjs:468-473`) is fixed at 16 KiB to 8 MiB with no per-scale size knob, and `additional` assets are spread over characters by lognormal weights (`:480-484`), so a 2 to 6 KiB band and 150k entries need more than a `SCALES` entry).

Cells:
- M1: pre-fill 0, 50k and 100k files in `assets/` (an earlier native import of other names), then time a fixed 5,000-entry copy. Flat across pre-fills means per-file cost does not follow directory size (supports H2 or H3); rising supports H1.
- M2: the same 150k entries with keys fanned to 32 sub-directories under `assets/` (measure-only plan shape through the existing `key` field; no persisted-format change in the measurement build). A flat rate at 150k supports H1 as directory size.
- M3: a 5,000-entry copy at T0, and again after a 150k copy has finished plus 10 idle minutes, to separate lasting directory size from transient writeback debt.
- M4: source read only (no writes) for 150k entries, to price H3.
- The per-step split says which kernel call carries the growth.

Cost: each 150k cell is up to about 50 minutes; run them as separate dispatches under one lease and start with M1 plus the log (about 25 minutes).

## Fix proposal

None; no mechanism in our code is established. Options to price only after N1 names the step: fewer synced calls per file (a durability contract change), an assets sub-directory fan-out (a persisted-format change, a maintainer decision), or batched renames. Each needs its own ticket and plan.

## Leftovers

- The file systems of `/data` and the source folder are unread (N1 reads them).
- The 17,070-asset baseline's files are 48 to 130 KiB (about 87 KiB mean) on an empty store, so it is not a 4 KiB comparison.
- Not stated above: the page holds `names` and `backupEntries` (150k each) during the copy (memory only, not per poll); M2 needs a page change to the plan key (`nativeImportPlan.ts:90`); whether `compare` was false for every entry in D4 depends on the page's held judge, which D4 did not record.
- D4's unplugged variant remains unmeasured (DQ-R15 leftover).
