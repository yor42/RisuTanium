# Findings: why the native import copy slows as the asset count grows (#1154)

Date 2026-12-02. Read-only investigation; no device, no network, no application-code change, no scratch experiment (a Windows NTFS or tmpfs run would say nothing about the phone's ext4, so none was run). Source read at `origin/main` `9a0353e16`. Evidence labels: **READ** (source or a recorded finding read this session), **TESTED** (executed here; nothing below is), **INFERRED** (reasoning or arithmetic, not observed). Synthetic data only. Closing keyword `Refs #1154`.

## Verdict

1. **Our code adds no per-file cost that depends on the file count (READ).** The stage timers account for the whole wall time of a file (sum of the stage means equals the window time, check below), and the three stages that our code alone decides (source read 0.03 ms, write 0.08 ms, other 0.11 ms) stayed flat for 150,026 files. The growth is entirely in three kernel calls: `open(O_CREAT|O_EXCL)` (3.6 to 19.5 ms), `fsync` (2.6 to 5.7 ms) and `rename` (11.8 to 51.9 ms).
2. **The cost follows the number of entries already in the one flat directory (or the file system), not the time since the copy started: INFERRED, medium confidence (about 65 percent).** Two independent runs line up on that axis (table below) and run G started at the cost the D4 run only reached after about 15 minutes.
3. **The mechanism is not established.** The numbers contradict "a slower device" and "a slower CPU", and contradict a plain ext4 htree search as the whole story; they fit kernel-side waiting in the create and rename calls (journal handle or checkpoint waits, cache reclaim). Which of those, and whether the cost is per directory or global, is exactly what decides whether a sharded layout helps. A sharded layout is **not** a safe bet: see option D.
4. **Recommendation: leave the copy as designed until two cheap rows return (R1, R4), then run the decisive row R3 before anyone proposes a layout change.** Confidence in "sharding fixes it": low, about 30 percent. Decision owed to the maintainer: below.

## 1. What happens per file, and in which directory (READ)

Per entry `process_entry` (`src-tauri/src/native_import.rs:1107-1183`): one `read_at` of header plus first body piece (`:1128`), key guard (`:1139`), then `write_one_streamed` (`src-tauri/src/asset_batch.rs:299-359`):

| step | evidence | note |
|---|---|---|
| `DirState::ensure(dir)` | `asset_batch.rs:310`, `:234-257` | a `HashSet` hit after the first file; constant |
| temp name `risu-write-<16 hex>.tmp` | `durable_write.rs:219-222` (random UUID) | **in the target's own directory**: `asset_batch.rs:307-311` (`directory = target.parent()`, `directory.join(temp_name)`) |
| `open(create_new)`, `write_all`, `sync_all` on the file | `durable_write.rs:165-169` (`RealOps::create_synced`); the single-piece path `asset_batch.rs:318-326` (entries of 2 to 6 KiB fit one piece) | one fsync per file; no directory fsync per file |
| `rename(temp, target)` | `asset_batch.rs:349`, `durable_write.rs:191` | same directory; the target name does not exist yet on a fresh import |
| `touched.insert(dir)` | `native_import.rs:1174` | a set of one path |
| directory sync | `flush_directories` `native_import.rs:1200-1213` | once at the end (`dirSyncMs=4.3`, `Agents/Findings-2026-12-02-phone-rows-1204.md:86`) |

Key to path: the plan key is `'assets/' + name` with no fan-out (`src/ts/drive/nativeImportPlan.ts:89-90`); the names are `<64 hex>.<ext>` (`src/ts/assetHash.ts:3`). So **all files land in one directory `assets/`**, in plan (file) order, one worker. Entries in that directory at the end of run G: **221,756** (71,730 before, plus 150,026; findings doc line 87), plus at most one live temp. Both the temp name (random) and the target name (SHA) hash to effectively random positions in an ext4 htree directory (INFERRED from the name shapes; the directory index feature itself is UNREAD, only `mount` options were read).

Per file the kernel therefore sees: create of a random-named entry, a data and inode fsync (a journal commit), a rename that deletes that random entry and inserts the target entry at another random position.

## 2. The numbers against the candidate mechanisms

### 2.1 What the data says (READ from the recorded tables, arithmetic INFERRED)

- The stage means sum to the window time: at 10,000 entries 0.03 + 3.63 + 0.08 + 2.60 + 11.78 + 0.11 = 18.2 ms = the 18,181 ms window; at 150,000 0.03 + 19.51 + 0.08 + 5.62 + 51.85 + 0.11 = 77.2 ms = 77,261 ms. No unaccounted time.
- Growth from the 10k to the 150k mark: create 5.4x, rename 4.4x, fsync 2.2x. The only stage that ends on the device (the flush at the end of the commit) grew least.
- **Two runs on one axis.** Run G started with 71,730 names already in `assets/`; run D4 (`Agents/Findings-2026-12-01-dq-r15-device.md:79-83`) ended with exactly its 150,070 fixture assets, so it started from an empty `assets/` (INFERRED from that end count; same-device identity of the two runs is UNVERIFIED, D4 ran as "phone 2"; D4's build had no stage timers, so D4 gives wall ms per file only):

| entries E in `assets/` | D4 ms/file (10-minute means, `Findings-2026-12-01-1154-native-copy-slowdown.md` table) | G ms/file (single 1,000-file windows, findings doc G) |
|---|---|---|
| about 72k | about 18 (interpolated between 46k: 11.7 and 84k: 21.6) | **16.6** (first window, E = 71.7k) |
| about 82-84k | 21.6 | 18.2 (E = 81.7k) |
| about 102-106k | 28.1 | 24.5 (E = 101.7k) |
| about 122-124k | 33.9 | 25.8 (E = 121.7k) |
| about 150k | 37.8 | 31.8 (E = 151.7k) |
| 222k | not reached | 77.3 |

G sits 8 to 24 percent below D4 at equal E and inside G's own window-to-window swing (see 2.2). Run G did not start fast: at E = 71.7k its first window already cost what D4 reached after about 15 minutes of copying, and D4's first minute at E near 0 to 5k cost 5.3 ms. **A cost driven only by elapsed copy time (a throttle, a thermal or writeback debt that builds while copying) predicts a cheap start for G; it did not have one.** Residual debt from the phone rows that preceded G cannot be excluded from the record (INFERRED).

### 2.2 The alternating phase

Sampled 10k marks (findings doc table): high windows near 60-70k (48-51 s), 110k (64 s) and 140-150k (74-77 s); low windows near 80k (31.8 s), 100k (37.9 s), 120-130k (38-40 s). The doc says all 150 windows alternate; only the 15 sampled rows are in the repo (`g1e\windows-all.csv` is outside it; not read). Something periodic with a period of tens of thousands of files (tens of minutes) rides on the growth. Candidates (all INFERRED, none distinguishable from this data): a journal checkpoint or writeback cycle, memory reclaim of the inode and dentry caches (150k to 222k cached inodes is on the order of 150 to 250 MB of slab; the per-inode figure is an assumption about `ext4_inode_cache`, not measured), background device work, an Android periodic job.

### 2.3 Mechanisms

Each row: what fits, what contradicts. None is TESTED.

| mechanism | fits | contradicts | verdict |
|---|---|---|---|
| **ext4 htree search depth / leaf reads** (`dir_index`; a leaf holds about 50 of these 70-byte-class names, so 222k names are about 4,000 to 6,000 leaf blocks, 16 to 24 MB, a 2-level index) | cost starts rising with directory size | the cost is milliseconds (create +16 ms, rename +40 ms); one or two 4 KiB leaf reads from flash are sub-millisecond (the 0.1 to 1 ms per read figure is an assumption). The tree has no level change between 72k and 222k (the 2-level capacity is about 10 million, assumed 4 KiB blocks, unmeasured). | cannot be the whole growth; the growth is a wait, not a search |
| **jbd2 journal: handle start waits behind a commit, or forced checkpoint when the journal is short of space** | `fsync` forces a commit per file; create and rename start a handle and can block behind the commit in progress; checkpoint writes in-place the random directory-leaf blocks (about 3 leaf modifications per file: temp create, temp delete, target insert); with few leaves they are rewritten repeatedly inside one journal cycle and coalesce, with thousands of leaves they do not, so write cost per file rises with leaf count and then saturates. Explains why the non-fsync stages grow most and why the shape flattens (D4 flattened near 38 ms). | journal size, commit interval and `/proc/fs/jbd2/*` are UNREAD; the saturation point (about 5,000 leaf modifications per journal cycle for a 64 MiB journal, assumed) is a guess; G did not flatten out to 222k (77 ms) | **best fit, unproven** (call it H-J) |
| **Global fs state, not the directory:** inode and bitmap group spread, block allocation as groups fill, slab/dentry/inode reclaim | the two runs track total entries E; periodic reclaim fits the alternation | nothing separates it from H-J without a measurement; sharding would not help it | plausible, merges with H-J |
| **dcache** (150k+ dentries, the temp dentry is replaced by `d_move` at rename) | none | per-op dcache work is O(1) in a hash table (kernel version UNREAD; 4.9 assumed for Android 10); no sign other than memory reclaim | unlikely as a direct cause; reclaim only |
| **Flash or controller throttling, device GC** | a periodic phase could be GC | `fsync`, the stage that ends on the device, grew least (2.2x vs 4.4x and 5.4x); G started high rather than low (2.1) | disfavoured as the main cause; may add the alternation |
| **CPU thermal throttling** (CPU zone 45-48 C during the copy, battery 32.2 to 39.6 C) | the CPU zone reading is warm | `sourceRead`, `write` and `other` (memory copies and syscalls on cached data) stayed flat at 0.03/0.08/0.11 ms for 150k files; a CPU throttle large enough for 5x on create and rename would move them too (small absolute values, so a throttle of a few tens of percent is not excluded) | disfavoured |
| **Source side (H3), keep-alive, doze (H4)** | none | the source read stage is flat; the screen was on and the lock held in G | ruled out for G |
| `noatime`, `noauto_da_alloc` (mount options, READ) | none | `noauto_da_alloc` only removes the implicit flush on rename-over-existing; this copy renames to a new name | no effect expected |

Not known and decisive: ext4 features and journal size of the `dm-3` volume, the kernel version, whether `dm-3` is an encryption layer, free-memory pressure and slab sizes during the copy, the jbd2 commit counters.

## 3. Options

**A. Leave as designed.** Cost: a one-off import of about 150k to 220k asset files takes about 100 minutes on the Note 9 (measured, run G) and about 52 minutes for 150k from an empty store (D4); the copy is resumable and correct. No format, durability or compatibility risk. Fits any real library below roughly 50k files, where the cost per file stays under about 25 ms (table 2.1). Whether the real library is large enough to matter is the maintainer's fact (`project-real-character-counts` memory: 500+ characters, 180 modules; asset count not recorded here).

**B. Temp file in a small separate directory, then rename into `assets/`.** Today the temp entry is created and deleted in the big directory, which is two of the three big-directory modifications per file (INFERRED from the call sequence in section 1). A temp directory on the same mount keeps the rename atomic (a rename across directories of one file system is atomic; EXDEV only if it were another mount: an `assets/`-internal or app-data sibling avoids that) and keeps the order data-sync then rename. What it would save under H-J: about two thirds of the big directory's leaf modifications; under "per directory" the create stage's growth (+16 ms). It does not touch the `rename` insert into the big directory. Failure scenarios and obligations: a crash leaves temps in the new directory, so the startup sweep must cover it (`STARTUP_SWEEP_DIRECTORIES`, `app_fs.rs:75-76`, sweeps listed directories recursively and removes `risu-write-<16 hex>.tmp`, `app_fs.rs:155-214`, so a directory under `assets/` is already covered while one outside the list is not); `list` must not return its entries (`tauriFilesStore.ts:171` skips names matching `ATOMIC_TEMP_NAME_PATTERN` `/^risu-write-[0-9a-f]{16}\.tmp$/`, `tauriAtomicWrite.ts:38`, but it would still descend into an extra directory and return nothing); the end-of-copy directory sync must also flush the temp directory; `write_one_streamed` has only the native import as caller, but its sibling `write_one` (`asset_batch.rs:263`) and `RealOps` serve the batch asset writes, so a change to `RealOps` or the temp placement is not native-import-only. It changes the location of temp files, not a persisted format, but it sits on the durable write path: Tier 2 with a critical-contract review. Expected benefit is unmeasured; do not plan it before R3/R5.

**C. Batch or drop the per-file fsync.** The directory sync is already once at the end (READ), so there is nothing to batch there. The per-file `sync_all` is the durability contract (data on disk before the rename shows the final name). `fsync` is only 5.6 of 77 ms at the end, so removing it saves little directly; the open question is whether the per-file commits are what make create and rename wait (H-J), which only R4 answers. Any real change (one `syncfs` per batch, or sync before rename only for the last piece) lets a crash leave a final name with unsynced bytes, so a resume must not trust names: the page's `compare` runs only for entries the page marked observed (`nativeImportPlan.ts:92-96`), which a resume after a crash would have to widen. Critical contract (durability and commit order); `opus-reviewer`; maintainer decision.

**D. Sharded layout (`assets/<aa>/<sha>.<ext>`), a persisted-layout change. Benefit not established; may be zero under H-J.** Under H-J the number of distinct leaf blocks modified between checkpoints is the same whether 222k names sit in one directory or 32 (the total leaf count is about the same, the writes stay random across them); only a cost that is per directory (lock, tree depth, per-directory structure) improves. R3 decides. What a sharded layout would have to change, with evidence of the key-equals-path assumption:
- **Logical keys cannot change.** The DB, characters, modules, backgrounds and theme packs reference `assets/<sha>.<ext>` strings (`assetHash.ts:3`; `bootstrap.ts:758-762` only normalises legacy paths to `assets/...`); the `.bin` and `.rtb` carry asset names without the prefix (`rtbWriter.ts:43`, `rtbAssetPlan.ts:126`, `backuplocal.ts:1747`), so MC-175 (the upstream `.bin` round trip) needs the logical key and the exported names unchanged. So a shard is a **physical** mapping behind the store, not a key change.
- Every place that turns a key into a path or lists keys must map both ways: the Rust key resolver and guards (`asset_batch.rs:160-167` `prepare_put`/`resolve_key`/`guarded_asset_path`, `app_fs.rs`, `fs_guard.rs`, `chunked_io.rs`, `durable_write.rs` temp placement, `export_append.rs`), the native import plan (`nativeImportPlan.ts:90`) and copy (`DirState`/`flush_directories` already create and flush subdirectories, READ `asset_batch.rs:217-257`, `native_import.rs:1200-1213`), the page store (`tauriFilesStore.ts` `read`, `write`, `list`, `collect`, `openWriter`), the Node server store and route (`server/node/assetRoute.cjs:27-43` and `:166` `HASH_NAMED_ASSET`, `exportJob.cjs:291`, `server.cjs:3045`, `nodeHttpStore.ts:1446-1488`), the asset URL and avatar preview paths, `listSized` users (backup, export preflight, orphan measure and asset-size sweeps `storage/store2/sweep/assetSize.ts:82-88`, `orphanMeasure.ts:110-115`), GC, and the temp sweep (`app_fs.rs`; `hold_assets` at `:318-331` omits the whole `assets` tree while a native import runs).
- `.bin`/`.rtb`: the export reads through the store, so it follows the mapping; the import writes through it. No change to the archive formats if the mapping is exact; a test must round-trip a flat-layout store and a sharded one to the same archive bytes.
- **MC-350 and MC-470:** MC-350 (2026-10-24, Android only, from the first release-signed MVP install) requires an automatic forward migration with no loss and keeps data a build cannot read; MC-470 relaxes it where a full export with assets can be re-imported and the maintainer has not yet installed or imported real data. **Whether the MVP is installed with real data now is not recorded in the files read; the maintainer must say.** If it is, a migration of 100k+ flat files into shards needs a resumable, crash-safe move (rename within one file system, temp-free), a read path that checks both locations until the move finishes, and a never-delete rule for anything it cannot place. If it is not, MC-470 allows a re-import path.
- Cost: Tier 2, critical contract (persisted read/write/GC/asset lifecycle), `opus-reviewer`, `senior-advisor` challenge before implementation, maintainer's decision. Not a small fix.

**E. Fewer files.** Not an option: the file count is the asset count, one file per content-hash key.

## 4. Discriminating device measurement (rows for lane A to queue; not run here)

Common setup: Note 9 on the MEASURE plus `measure` feature build used in run G (stage notes proven there), plugged, screen on, CPU thermal gate as in G, synthetic data, the phone lease and device rules from `docs/workflow/live-checks.md`. Read, per 1,000-file window, `create`, `sync`, `rename` and window ms from the existing `native stage w` notes; also record `/proc/meminfo` (`Slab`, `SReclaimable`, `Dirty`, `Writeback`, `MemAvailable`) at each 10,000 marks if the page can read it (reachability from the app sandbox is UNPROVEN; if not, skip). Interleave arms in the order given; n = 1 per arm for triage, n = 3 for R3.

**R1, state or time (cheap, no code change).** Fixture: `synth-bin-gen.mjs --scale assets-only --assets 5000 --asset-bytes 2048-6144 --seed 4242` (a different seed than G's 1337, so every name is new). Precondition: `assets/` still holds about 221,756 names (verify by a listing first; if not, restore that state or restate E). Arms: (a) import at once; (b) after a reboot of the phone, then the thermal gate; (c) after 30 minutes idle on charger without a reboot. Accept: if arm (a)'s first window shows rename at least about 40 ms and create at least about 15 ms (G's tail was 51.9 and 19.5), the cost belongs to the state, not to the time since a copy started, and the time-only hypothesis (H2) is rejected. If it shows about 12 ms rename and 3.6 ms create (G's start), the cost is a transient of the previous copy and the E-axis reading in 2.1 is wrong. If arm (b) falls to at most half of arm (a), cached inode/dentry/buffer state matters (memory side); if (b) is about equal to (a), the cost sits in the on-disk structure or journal. About 6.5 minutes per arm at 77 ms per file.

**R4, journal coupling (measure-only diagnostic, small Rust change).** Same fixture and store as R1; a measure-only switch in `MeasuredOps::create_synced` that skips `sync_all` (never shippable; the copy is then not crash-safe, which is fine for a disposable store). Arm (a) as R1(a) but with sync skipped. Accept: if rename and create fall to at most about 15 ms and 5 ms at E = 222k, the per-file commit drives the growth (H-J): then C and a fsync-light design are worth a plan. If rename stays near 50 ms, the cost is not the commit and C is not worth it.

**R2a, per-directory vs global (measure-only plan key, page change at `nativeImportPlan.ts:90`).** Same store (E about 222k flat), 5,000 new entries keyed `assets/zz/<name>` into one new empty subdirectory, control arm R1(a). Accept: subdirectory create at most about 5 ms and rename at most about 14 ms while the flat control stays high, the cost is per directory (or per leaf count, which H-J also predicts, so R2a alone does not decide about sharding); if the subdirectory is as slow as the flat control, the cost is global (journal, inode, slab) and no layout change helps.

**R3, the decisive row for sharding (same measure-only plan key).** Reset the app data (the Note 9 playground rules; `pm clear`), then the G fixture (150,026 entries, seed 1337) keyed into 32 new subdirectories `assets/<hh>/<name>` by the first hex byte mod 32, in file order. Accept, comparing with D4 and G at equal total entries: if create and rename at E = 150k stay near the values G and D4 had at E of about 20k (create under 5 ms, rename under 14 ms) the cost is per directory and a physical shard fixes it; if they still rise to 30 ms or more per file by 150k, the cost is global and sharding fails: H-J (random leaf blocks), inode groups, or slab, and the layout change must not be proposed. n = 3 if the first result is borderline. About 45 to 100 minutes per run.

**R5 (only after R3 or R4 point at the directory).** The temp-directory variant of option B in a measure build, same fixture as R3's flat arm from an empty store: accept if the 150k curve falls clearly below D4's 37.8 ms at E = 150k.

Cheapest order: R1 (about 20 minutes with the reboot arm), R4 (about 7), R2a (about 7), then R3.

## 5. Recommendation

- **Now:** option A. No code. Queue R1 and R4 (about 35 minutes, one of them needs a few lines in the measure build). Confidence that the cost is state dependent (E axis) 65 percent; that R4 shows journal coupling 45 percent; that a physical shard removes most of the growth 30 percent; that a temp directory (B) cuts it by more than a third 40 percent. These are priors for ordering the rows, not findings.
- **Do not** start a layout change before R3, because the leaf-count argument in D predicts no gain from sharding if the cost is random-leaf write amplification.
- **Decision the maintainer owes:** (1) whether a one-off import of 150k to 220k files at about 50 to 100 minutes on the Note 9 is acceptable as is (a product call; it depends on how many assets the real library has), and (2) only if R3 shows a per-directory cause, whether to authorise a physical shard (Tier 2 critical contract, MC-350/MC-470 migration terms, which also needs the answer to whether the MVP holds real data now). Option C needs its own durability decision if R4 favours it.

## What was not read

Kernel and ext4 internals (no source or device access: every kernel statement is INFERRED), `native_measure.rs` (so where file close is counted among the stages is unknown), the `Cargo.lock`-resolved crate behaviour (not needed: `std::fs` only), `windows-all.csv` and the ring union outside the repo, the store2/GC code beyond the listed sweep references, the page asset URL builder, `export_append.rs`, `avatar_preview`, `store2_gate.rs`.

## Leftovers

- The same-device identity of the D4 and G runs and the 71,730 starting count's provenance (earlier rows of the same session) are taken from the two findings documents, not verified.
- R1 to R5 are queued by lane A; the measure-only switches in R2a, R3, R4 and R5 need a ticket before the run.
