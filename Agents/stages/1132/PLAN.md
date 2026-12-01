STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1132 plan: hash on the write path in Rust (feasibility candidate 3)

Designer plan, 2026-12-01. Worktree `claude/1132-rust-hash`, base `84305ee89` (clean). Read-only; no device or build run. The orchestrator copied this file into place (the designer has no write grant).

Labels: MEASURED (recorded run), ESTIMATED (derived by arithmetic from MEASURED), VERIFIED (source read this session), INFERRED, UNKNOWN.

## Summary

- Recommendation: **NO-GO, close #1132 as not planned.** Existing Note 9 numbers already settle it. In-page hashing is 5-14 % of a large asset save on Android, and the base64 bridge is the rest. The one call site Rust could take (b, pieces >= 16 MiB) saves at most about 0.8 s per 64 MiB asset in the foreground (ESTIMATED). The save stays page-driven, so a screen-off save still stops when the page freezes.
- 1033 stage B does no content hashing: the key is `'assets/' + name` (`nativeImportPlan.ts:90`), and the only Rust "digest" is a SipHash of the entry name (`native_import.rs:162-164, 326-329`).
- New fact: resolved `sha2 0.10.9` uses its **software** core on aarch64 unless feature `asm` (`sha2-asm`) is on (`sha2-0.10.9/src/sha256.rs:3-30`, `Cargo.toml:49-51, 88-90`). The lock entry has no `sha2-asm` (`Cargo.lock:4008-4012`). A naive `sha2` slice could be slower than `crypto.subtle` on the phone. `ring 0.17.14` (via rustls, Android TLS) is the in-tree candidate with a hardware path (INFERRED).
- Stale premise: the #301 CPU profile is a **PC Chrome** debug build, not a Note 9 profile (`Findings-2026-11-28-large-save-301.md:9, 24`: "Phone not measured"). The feasibility note's line 32 and the ticket brief say otherwise.
- A parked smallest slice (one stateless `digest_chunked` command), its tests and the reopen trigger are kept below so nobody has to redo this work.

## Requirements and scope

Decide go/no-go with numbers, cover each call site, and, if go, give the smallest slice. In scope: the SHA-256 and CRC call sites named in the brief, plus one the brief missed: Studio "Check bytes" (`studio/assets/assetHashJob.ts:5,279`, worker `assetHash.worker.ts:22`). That one is a read-path hash, so it is out of scope (Open item 3). Out of scope: native importers that parse containers, the export writer (candidate 2) and #301 JS cuts. Compatibility: MC-175/MC-223 are unaffected because digests are byte-identical by construction or not touched. MC-350: no storage format change. D8 = MC-5410 (JS fallback, shared vectors; inherited from `stages/1033/PLAN.md:32`).

## Approach and stages

### (1) 1033 stage B and hashing (REOPENED)

- `stages/1033/PLAN.md:34` lists "hashing" out of scope.
- The planner key is `'assets/' + name` (`src/ts/drive/nativeImportPlan.ts:90`). The `.bin` entry name is already the upstream hash name and is not recomputed.
- The Rust job holds `digest: u64` = `name_digest` over a `RandomState` SipHash of the name bytes (`src-tauri/src/native_import.rs:162-164, 326-329, 853`). It re-checks a header and is not a content hash.
- `asset_batch.rs` has no SHA (grep `sha2|sha256|\bdigest`: 0 matches).
- Export read: `inlayBackupCodec.ts:66` hashes inlay bytes only.
- Verdict: no hash pass exists on the restore path for Rust to absorb. Candidate 3's "hash in the same pass" (feasibility line 30) has no consumer today.

### (2) Call sites: moves / stays

Note 9 inputs, all MEASURED:

| Input | Value | Source |
|---|---|---|
| JS `Sha256`, foreground | 78-88 MiB/s (11-13 ms/MiB); warm 18.2 ms per 2 MiB (9 ms/MiB) | Report 60 via feasibility line 32; `Findings-2026-11-28-async-measurements.md:13` |
| JS `Sha256`, screen off | about 7 MiB/s | Report 60 via feasibility line 32 |
| `crypto.subtle` | 615-760 MiB/s streaming; 11.6 ms per 2 MiB wall | `async-measurements.md:13` (secure context true on `http://tauri.localhost`, so `subtle` exists in the Android app) |
| Bridge: 1 MiB base64 invoke | median 192 ms | `async-measurements.md:15` |
| Bridge: 16 B round trip | 10 ms | `async-measurements.md:15` |
| Page-driven export loop | about 13 MB/s, about 77 ms/MiB | feasibility line 31 |

Android writes go as base64 `write_chunk` in 1 MiB chunks (`tauriByteTransport.ts:44, 337-342`). Assets are non-durable (`tauriDurableWrite.ts:46-49`).

| Site | Today | Decision | Numbers |
|---|---|---|---|
| (a) `saveAssetBytes` `globalApi.svelte.ts:395`, < 16 MiB | `subtle` on the app; hash before any I/O so `noteAndSettleAssetWrite` (`:407`) and the `has` skip (`:418`) run first | **Stays** | At 16 MiB: `subtle` takes 21-93 ms; transport takes 1.2-3.1 s (ESTIMATED), so the hash is at most 3-7 %. A Rust hash would have to come after the write, which reorders the note-before-I/O invariant and replaces `has` with temp+rename. A software `sha2` may lose to `subtle`. |
| (b) `saveAssetFromPieces` `:540-606`, >= 16 MiB (`assetHash.ts:30`); callers `characterCards.ts:984`, `modules.ts:557`, `processzip.ts:2006`, and `saveAssetFromBlob` `:680` (7 UI pickers) | Pure-JS incremental `Sha256` (`:583-588`) runs in series with the writes: `hash.update` runs before `await writer.write`, and the writer holds one pending piece (`tauriByteTransport.ts:398-406`) | **Only candidate; not worth it** | 64 MiB in the foreground: hash 0.58-0.82 s against transport 4.9-12.3 s (ESTIMATED), share 5-14 %. Rust saves at most that, minus a native re-read plus hash. Screen off: the JS hash at 7 MiB/s is about 9 s, but the transport is page-driven and freezes at hidden +60 s in either design, so Rust changes no screen-off outcome. How often it happens is UNKNOWN; it needs a >= 16 MiB asset in an imported card, module or zip, or a picked file. `.bin` restore goes through the native copy and does not hash. |
| (c) `unitDigest` `codec/reuse.ts:34-36`, sync, called from `put` `:178-182` and about 15 more sites (`scoped.ts:632`, `baseContent.ts:233`, `previousOfTree.ts`, `fastForward/*`, `oldData/*`) | Synchronous inside the staged encoder; the bytes are born in JS | **Stays** | A 2.7 MB unit costs 24-35 ms in JS (ESTIMATED). Sending those bytes to Rust costs about 200-500 ms (ESTIMATED from 77-192 ms/MiB). An async invoke cannot sit inside a sync `put`. Strictly worse. The JS-only cuts are #301 options B, C and E (`large-save-301.md:93-97`). |
| (d) themePack `install.ts:104-138`, `apply.ts:372,408`; `chatDraftStore.ts:29`; `stdioSpec.ts:66`; `parser.svelte.ts:1331`; `inlayBackupCodec.ts:66` | `subtle` or small inputs | **Stays** | Theme-pack hash is 186 ms of a 1.23-1.35 s PC apply and is not the D1 cost (feasibility line 77). |
| CRC `format/frame.ts`, `drive/rtb/crc32Running.ts` | Bytes in JS, sync | **Stays** | Same bridge argument as (c). #301 option C (slicing-by-8) is the JS answer. |

### (3) Recommendation and options

| Option | What | Verdict |
|---|---|---|
| **A (recommended)** | Close #1132 as not planned. Record the reopen trigger below. No device time. | Gain is at most 0.8 s on a rare 64 MiB save; the cost is a Tier 2 dual implementation and a new native command. |
| B | Run N9a/N9b first, then decide | Only useful if lane A doubts the 77-192 ms/MiB bridge figures. N9 cannot turn a 5-14 % share into a win. |
| C | Build the parked slice (below) | Not recommended. |

Reopen trigger: reopen only if (i) Android writes stop going through base64 (a raw-body or native-read path), so a measured end-to-end Note 9 save of a 64 MiB asset puts the JS hash at 25 % or more of wall time in the foreground; or (ii) a native importer reads asset bytes that never enter JS. In case (ii) the hash belongs inside that importer's slice, not in a separate one.

### Parked smallest slice (if reopened)

Design D-1, stateless, one new command:

- `digest_chunked(key, id) -> String`. It resolves `key` (`resolve_key`), checks the id (`temp_name_for`), streams the temp file `risu-write-<id>.tmp` through SHA-256 in 1 MiB reads and returns 64 lowercase hex digits. No state is held between invokes, so a reloaded page leaves only a temp file, which the boot sweep removes (`is_temp_name`, `chunked_io.rs:5-7`).
- Page side: `PieceWriter` gets an optional `digestHex?(): Promise<string>`, implemented only by `createChunkedWriter`. It flushes the pending piece with `last=false`, then calls `digest_chunked`.
- `saveAssetFromPieces` skips `Sha256` when `digestHex` exists. It then:
  1. computes the key as today (`assets/<hex>.<ext>`);
  2. calls `noteAndSettleAssetWrite(key)`, then `beforeFinish`;
  3. calls `finish(key)`, which sends an **empty last chunk** with `finalKey`. That path already exists: `pending ??= new Uint8Array(0)` (`tauriByteTransport.ts:420`). It reuses the rename-or-discard and `ungated_write_refusal` in `write_chunk_final_with` (`chunked_io.rs:97-196, 228`).
- Ordering, abort (`writer.abort` deletes the temp, `:425-432`), `AssetSourceChangedError` (source or `beforeFinish` errors) and `sizeBound` threshold semantics are unchanged.
- The Node store and the web build keep the JS `Sha256` (D8).
- Digest identity by construction: Rust hashes the bytes on disk, which are the bytes the chunks appended. It is checked against shared vectors.
- Hash core: decide between `ring::digest::SHA256` (already compiled for Android via rustls, `src-tauri/Cargo.toml:46-52`, `Cargo.lock:3534, 3626`) and `sha2` with `asm`. Use plain `sha2` only if PC check P3 shows the software core beats `subtle` on the phone.

### (6) PC-side checks owed (no device time)

- P1: `cargo tree --target aarch64-linux-android -i ring` and `-i sha2 -e features` in a scratch copy with a fresh lock. The lock is untracked (`C:\Projects\RisuAI\src-tauri\Cargo.lock`, last written 2026-11-18, absent from the worktree), and its versions float.
- P2: `cargo build --target aarch64-linux-android` with each chosen crate (`sha2` with `asm` needs the `sha2-asm` C/asm build under the NDK). Build proof is UNKNOWN today.
- P3: a scratch benchmark outside the tree of `ring` vs `sha2` software vs `sha2` `asm` on PC as a ratio baseline. P1-P3 run only on reopen.

### (7) Tier and contract

The parked slice would be **Tier 2** (MC-2746, `gates.md:15`):

- It adds a Tauri command and changes the `PieceWriter` contract.
- Who computes the asset key (format) changes, which sits in the persisted write and asset lifecycle.
- The key bytes stay identical and the note-before-rename and temp+rename order stay unchanged. The changed critical contract is "asset key derivation and its order against `noteAndSettleAssetWrite`". The failure scenario: the key is noted after the rename, so a sweep deletes a live asset. Gate 2 therefore needs `opus-reviewer`, not native Sonnet.

Closing (option A) changes no code. Closing the issue by hand is an "always ask" item under MC-2744.

## Expected files (parked slice only)

- `src-tauri/src/chunked_io.rs`: `digest_file_with` plus the command wrapper.
- `src-tauri/src/lib.rs` (handler registration).
- `src-tauri/Cargo.toml`: one direct dependency.
- `src/ts/storage/tauriByteTransport.ts`, `src/ts/storage/store/contract.ts`, `src/ts/globalApi.svelte.ts`.
- New shared vectors: `src/ts/storage/tests/sha256Vectors.json`, read by Rust through `include_str!` in the same way as `assetKeyParity.json` (`asset_batch.rs:1636`).
- Tests beside each of these.

## Invariants and compatibility

- I1: asset key = `assets/<SHA-256 hex of all bytes>.<ext>` on every platform.
- I2: `noteAndSettleAssetWrite(key)` runs before the call that renames or discards.
- I3: on any failure the temp is removed, or the boot sweep removes it, and nothing is stored under the key.
- I4: an existing key is kept and never replaced.
- I5: the Node and web builds are unchanged.
- I6: `ungated_write_refusal` applies to the final key.

`.bin` and `.rtb` bytes are unchanged.

## Acceptance scenarios

- S1: identical digests for the vector set from Rust, `Sha256`, `subtle` and `node:crypto`.
- S2: on Tauri, a piece save uses the Rust digest and returns the same key as `saveAsset` on the joined bytes.
- S3: the note comes before the final chunk.
- S4: abort or a source error leaves no temp file and no key.
- S5: an existing key is kept.
- S6: Node and no-bridge builds use the JS path.

## Required tests (parked slice; none written in this ticket)

Existing coverage: no shared SHA vector file exists. `assetHash.test.ts` checks against `node:crypto` and two published constants (`:56-58`). `assetKeyParity.json` covers key rules only.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1 vectors (TS) | guard | passes on `84305ee89` (JS already agrees with node:crypto) | `sha256Vectors.json`: empty; 1 B; 55, 56, 63, 64, 65 B; 1 MiB -1, 1 MiB, 1 MiB +1; 2 MiB + 3. Patterned bytes `(i*31+7)&255` with expected hex from `node:crypto`, generated by a checked-in generator test |
| T2 | S1 vectors (Rust, `include_str!`) | guard | new file; cannot run on base | same file; also fed in 1 MiB and odd splits through `digest_file_with` over a fake `FileOps` |
| T3 | S2 key parity | **regression reproducer, DESIGNED, NOT DEMONSTRATED** | on base, a `createHasher`/`Sha256` spy seam in `assetPieceSave.test.ts` shows `update` called on a Tauri-transport writer that offers `digestHex`. The intended defect: the page hashes in JS although a native digest exists. Expected failure: spy call count > 0. Base has no `digestHex` member to consult, so the assertion fails on behaviour, not on import | real `createChunkedWriter` over the mocked invoke used by `assetPieceSave.test.ts`; pieces at 1 MiB +-1 |
| T4 | S3 order | guard (passes before and after) | asserts the call log `[digest_chunked, note, beforeFinish, write_chunk(last, finalKey)]`; on base the order without `digest_chunked` already holds | same harness |
| T5 | S4 abort and source error | guard | passes on base | Rust: temp absent after `abort_chunk_key`; TS: `AssetSourceChangedError` with no `write_chunk(last)` |
| T6 | S5 kept key | guard | existing `chunked_io.rs` test of "an existing final target is kept" covers it; rerun | existing |
| T7 | S6 fallback | guard | Node store (`nodeHttpStoreUpload.test.ts` pattern) still hashes in JS | existing harness |
| D1 | N9 / P3 | diagnostic | none | see rows |

## Mutants to kill (parked slice)

- M1: `digest_file_with` skips the final partial read. Fails T2 (65 B, 1 MiB+1).
- M2: TS skips `digestHex` and uses an empty digest. Fails T3 and T1.
- M3: `noteAndSettleAssetWrite` moved after `finish`. Fails T4.
- M4: `digestHex` flushes the pending piece with `last=true`. Fails T4 (rename before note) and T3.
- M5: Rust uppercases the hex. Fails T2 and the T3 key parity.
- M6: abort no longer removes the temp. Fails T5.

## Note 9 rows for lane A (not run in this ticket)

- **N9a** (the deciding row, if option B): diagnostic build, screen on, then screen off over USB with the page visible before the lock. Hash 4 MiB pieces x 16 with: Rust `ring`, Rust `sha2` (software), page JS `Sha256`, page `subtle`. Report MiB/s, median of 5.
- **N9b**: end-to-end `saveAssetFromBlob` of a 64 MiB synthetic file, today's JS path, screen on, with marks for hash time vs `write_chunk` time.
- **Pass for GO** (reopen): N9b hash share >= 25 % of wall time and N9a Rust >= 3x JS. Otherwise close as not planned. With the bridge at 77-192 ms/MiB, a share >= 25 % requires a JS hash at or under about 26-64 MiB/s, below the MEASURED 78-88.
- Screen off: the page freezes at +60 s for both designs. Record it but do not use it as a pass criterion.
- **N7**: empty-command invoke x 1000, median and p95. It is irrelevant to this candidate, because only (c) is many small calls and (c) is excluded on structure. It belongs to candidates 8-11.

## Risks and trade-offs

- R1: the bridge numbers come from two setups (a missing-command invoke and the SAF export loop). The conclusion holds across the range 77-192 ms/MiB.
- R2: how often a >= 16 MiB asset is saved is UNKNOWN. Even if it happens often, each save gains at most 5-14 %.
- R3: closing loses nothing, because the parked slice is recorded here.
- R4: software `sha2` on aarch64 could make a naive Rust port slower than today's `subtle` path for (a).

## Premises

| Premise | Status |
|---|---|
| 1033 stage B hashing | REOPENED |
| sha2 software core on aarch64 without `asm` | VERIFIED by Gate 1; enabling `asm` also adds the sha2-asm native crate, whose NDK build is unproven (crate source `C:\Users\yor42\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\sha2-0.10.9` and lock) |
| ring in the lock via rustls; Android TLS is rustls | REOPENED (`src-tauri/Cargo.toml:46-52`) |
| ring has an ARMv8 SHA path | INFERRED, not read |
| (a), (b) and (c) code paths and sync `put` | REOPENED |
| Chunk protocol and empty last chunk | REOPENED |
| No shared SHA vectors file exists | REOPENED |
| #301 profile hardware | REOPENED and corrected (PC) |
| Note 9 throughput and bridge numbers | INHERITED FROM SIZING (feasibility and async-measurements; not re-run) |
| Report 60 streaming vs microbench disagreement (78-88 vs about 110 MiB/s JS; 615-760 vs about 172 MiB/s subtle) | INHERITED, unresolved; both used as a range |

## Open items

1. Maintainer (AskUserQuestion; scope, and closing by hand is always-ask): "Close #1132 as not planned (Recommended), or run N9a/N9b first?"
2. The feasibility note's line 32 and orchestrator fact 3 call the #301 profile a Note 9 debug build. Primary source says PC Chrome (`large-save-301.md:9, 24`). The correction belongs to whoever owns that Findings file.
3. Studio "Check bytes" (`assetHashJob.ts`) reads on-disk assets across the bridge only to hash them. This is the one place where a native digest returns 32 bytes instead of moving the file. It is a read path, not candidate 3, and unmeasured. Lane A may file it as a separate idea; no recommendation either way.
4. Repository write refused: the Orchestrator copies this file to `C:\Projects\RisuAI\.claude\worktrees\1132-rust-hash\Agents\stages\1132\PLAN.md` itself (or registers a grant).

Artifacts: `C:\Users\yor42\AppData\Local\Temp\risu-1132\PLAN.md` (this file) only.

## Disposition (2026-12-01)

Gate 1: [EDITORIAL], no-go sound (`gate1-report.md`; wording corrections applied). Maintainer (AskUserQuestion, 2026-12-01): close #1132 as not planned; no Note 9 rows queued. MC-6340 in `Agents/mc/1132.md`. The #301 profile correction (PC Chrome, not Note 9) is for the owner of the feasibility findings file.
