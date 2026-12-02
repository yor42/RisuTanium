# #1145 stage A handoff: Rust stateless fill and hash (`native_asset_fill`)

Date: 2026-12-02. Branch `claude/1145-a`, base origin/main `fea16cec3` (K merged as PR #1195). PR: `Refs #1145` only (stages B and C remain; the issue stays open). Plan: `PLAN.md` "Stage A: stateless native fill" with amendments A1-A5, Gate-1-accepted; nothing was redesigned. No page wiring (B), no picker opt-in (C), no Kotlin, no manifest, no capability file, no `native_import.rs` edit, no `BLOB_PIECE_BYTES` change.

## Shape decided by the rows

PLAN.md decision rule, inputs from `Agents/Findings-2026-12-02-phone-k-1205.md` (K-1, K-2) and `Agents/Findings-2026-12-02-phone-rows-1204.md` section E (G0):
- Documents (externalstorage) and Downloads: every link opened and sampled at once, at about 30 s and at about 5 min (275-380 s), for 3- and 64-file picks; count and order equal.
- Media documents: opened and sampled at once and at 27 s for a 3-file pick; order equal; no 5 min sample, no 64-file pick, no K-3 (NOT RUN).
- So the rule's first row holds for all three providers at once and at about 30 s: **stateless fill**. Stage A's shape rests on grants that were shown to hold 5 min only for Documents and Downloads; a media URI that expires later than 27 s makes that file `openFailed` or `sourceRead` and the page route takes over silently (MC-6601). B's DB rows on a media provider are the next evidence.

## Completed

- New `src-tauri/src/native_asset.rs`: Tauri command `native_asset_fill(key, id, uri, size, windows)` on a blocking worker.
  - Refusals before any disk access: key must start with `assets/`, pass `ungated_write_refusal` and `resolve_key`; `id` through `chunked_io::temp_name_for`; at most 8 windows of 1-4096 bytes (base64) inside `size`; `size` at most 1 GiB (`overBound`); `export_append::check_target(uri, own)`; an in-process hold refuses a second fill of the same temp (`refused`, detail "busy").
  - The temp (`parent(key)/risu-write-<id>.tmp`) is opened for append, never created (unix `O_NOFOLLOW`): missing gives `tempGone`, not empty or not a regular file gives `tempState`. Then the source opens read-only through `app.fs().open(FilePath::Url)` (`openFailed`); its fstat size must equal `size` (`mismatch`) and every window must match (`mismatch`), before any byte is appended.
  - Copy in 1 MiB pieces; the hash updates over exactly the bytes each read returned; window overlaps are compared on the way (`changed`); after each piece `still_ours` (unix dev/inode of path vs descriptor) and the temp length (another writer gives `tempState`). End: EOF probe, fstat re-check and window re-read (`changed`), final `still_ours` (`tempGone`). No `sync_all`. Write errors of kind `StorageFull`/`QuotaExceeded` give `storageFull`, others `writeFailed`; source read errors `sourceRead`.
  - Answer: `{status:'ok', length, digest (64 lowercase hex), timings{open,read,hash,write,total} (ms)}` or `{status, detail}`. The fill never creates, renames or removes a file; finish, keep-existing, abort and the boot sweep stay `chunked_io`'s. Non-Android: every call answers `refused`.
- `lib.rs`: `mod native_asset;` and one handler `native_asset::native_asset_fill`.
- `Cargo.toml`: `sha2 = "0.11"`.
- `src/ts/storage/tests/sha256Vectors.json` (seeds, lengths, expected hex; xorshift32 rule) and `sha256Vectors.test.ts` (TV1).

## Command surface (security boundary)

Added exactly one app command, `native_asset_fill`, registered in `generate_handler!`. `build.rs` is plain `tauri_build::build()` with no app manifest, so app commands need no capability entry; `src-tauri/capabilities/*.json` are unchanged. It reads only a foreign `content:` URI that `check_target` accepts and writes only into an existing empty temp under `assets/`.

## Deviations from PLAN.md stage A (named)

- The final `still_ours` failure answers `tempGone` (PLAN step 8 grouped it under `changed`); both are silent fallbacks.
- Added: an in-process hold per temp (second fill `refused`), and a per-piece temp length check (`tempState`), for the double-call scenario.
- RF16 "no sync" is structural: the `TempSink` seam has no flush method; the real-fs tests show no temp or folder is ever created.
- RF14 opens a job in the global import slot (no plan) and checks `slot_holds_job`, `copied_bytes` and `status` are unchanged by a fill.

## Versions (build host, worktree lock copied from the main checkout then resolved)

`cargo tree -p sha2@0.11.3 --target aarch64-linux-android`: sha2 0.11.3, digest 0.11.3, cpufeatures 0.3.1, block-buffer 0.12.1, hybrid-array 0.4.15; sha2 0.10.9 remains as another crate's transitive dependency. `Cargo.lock` is untracked.

## Test results

Rust (outside PR CI; this is the only evidence), `src-tauri` of the worktree, `CARGO_TARGET_DIR=%TEMP%\risu-b715\a1145\target`, rustc 1.98.1:
- `cargo test --lib native_asset::`: 28 passed (after the Gate 2 editorial additions).
- `cargo test --lib`: 617 passed, 3 ignored, 0 failed, on the final code.
- `cargo check --lib --target aarch64-linux-android` (NDK 30 clang): finished; no warning in `native_asset.rs` (the 10 warnings are pre-existing).
- No APK build (no device rows for A).

TS (`node node_modules/vitest/vitest.mjs`, never pnpm through the junction):
- `sha256Vectors.test.ts`: 9 passed (node:crypto, the page `Sha256` and `crypto.subtle` against the shared expected hex; the Rust RF1 checks `AssetHasher` against the same hex, so both routes give the same key for the same bytes).
- Source-scan set (every test file calling `readFileSync`, areaParts, StudioPresetAdvancedForm provider, localeParity, the fieldRegistry files, plus the new test): 168 files, 5891 passed, 3 skipped. A first run under load from a parallel cargo mutant run had 1 failed file, unnamed in the captured tail; the rerun passed 168/168.
- svelte-check (8 GB heap): 0 errors, 5 warnings in 3 files, none in a changed file (re-run after the final edit).

Classes: every RF and TV1 test is a guard (the command does not exist on the base, so a base run fails at compile and proves nothing). No regression reproducer applies.

Mutants (scratch copy `%TEMP%\risu-b715\a1145\mut`, script `%TEMP%\risu-b715\a1145\mutants.mjs`): 25 of 25 killed after the test additions below. First run: "EOF probe skipped" and "window check during the copy skipped" survived, masked by the fstat re-check and the post-copy re-read; RF9 gained a provider whose reported size stays while its bytes grow, RF10 a window changed only while its piece is read; both then killed. "Raw host disk-full codes ignored" was equivalent (std maps ENOSPC, EDQUOT and Windows 39/112 to `StorageFull`/`QuotaExceeded`); the raw-code arm was removed and RF11 keeps raw-code cases to pin std's mapping. "Fill syncs the temp" and "fill touches the import slot" are not expressible through the seams (see deviations). After Gate 2 (F1, F2), three more: "window byte bound tightened" and "window text bound tightened" (a full 4096-byte window is now an accepted RF13 case) and "interrupted copy read fails" (new test interrupting each read once), all killed. Known survivors from the reviewer's own mutants: removing the final `still_ours` (the plan's G4 optimisation; the finish fails with ENOENT anyway) and skipping `ungated_write_refusal` (equivalent: it cannot refuse a key that passed the `assets/` prefix).

## Gate 2

Fresh opus-reviewer, contracts asset-lifecycle, persisted-read-write-gc and security-boundary, dispatch `d1145a-gate2-r1`. Round 1: **[EDITORIAL]**, no blockers. Contracts hold; failure scenarios 1-7 (partial write, double call, wrong hash, URI expiry mid-copy, disk full, concurrent same-content saves, security boundary and minimal command surface) found handled. Findings: F1 (4096-byte window bound untested) and F2 (EINTR untested) fixed with tests; F5 (module doc overstated "never a panic" for invoke rejections; `TempState` doc) fixed; F3 (`ungated_write_refusal` cannot refuse an `assets/` key) accepted as defence in depth; F4 carried into stage B below. Report outside the tree: `%TEMP%\risu-b715\a1145\g2\gate2-report-1.md`. The editorial fixes are test additions and comment wording only; no re-gate.

## What stage B needs

- Call shape: `invoke('native_asset_fill', { key, id, uri, size, windows: [{offset, data: base64}] })` after `fillFromNative` sent the empty non-last chunk 0 under the same `key`/`id` (the writer's `assets/incoming-<uuid>` key). Windows: at most 8 of 1-4096 bytes inside `size` (otherwise `refused` before any disk access).
- On `ok`: set the writer offset to `length`, build the key with `assetKeyFor(digest, fileName)`, note and settle, then `finish(key)`. On any other status or a rejection: `abort_chunked(key, id)` and the page route (MC-6601); `storageFull` is the only status shown to the user (MC-6603), with no retry.
- `timings` (ms) feed the MEASURE meter's `rust` field (AM5).
- Non-Android hosts answer `refused`, so B must gate on the Android kind before calling.
- Gate 2 F4: a second fill of the same temp answers `refused` (detail "busy"), and B aborts the temp on every non-`ok` answer, so a re-entrant `fillFromNative` on one writer would remove the temp the first fill holds (the first then fails safely: `tempGone`, or ENOENT at finish). B must refuse a second `fillFromNative` once `started` is set, and B's Gate 2 should check it.

## Unresolved

- Media provider grant past 27 s, media 64-file pick and K-3: NOT RUN; B's DB-1 on a media provider covers part of it.
- Real `still_ours`, provider short reads and the aarch64 SHA-256 rate run only on a device (B's DB rows); the MC-6605 go/no-go is B's.
- Device rows owed by A: none.
